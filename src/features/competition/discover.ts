/**
 * Detección automática de competidores y relleno de sus fichas a partir de los comentarios de los seguimientos.
 * Fuentes (todas dentro de la app; la IA funciona sin Internet):
 *  1. Publicaciones de la competencia que se siguen: el autor de la página es un competidor; lo que él responde es
 *     información oficial (pagos, plazos, precios) y lo que dicen sus clientes, su reputación.
 *  2. Menciones en los comentarios («me envían todo con La Bodega del Chago»).
 *  3. La IA de la app extrae nombres de negocios de los comentarios sobre compras; solo se aceptan los que aparecen
 *     literalmente en el texto (así no inventa).
 * Lo que el usuario corrige en una ficha (`manual`) no se sobrescribe; lo que elimina (`ignored`) no se vuelve a crear.
 */
import { checkAI, COMMERCE_TOPIC } from '@/features/ai/guard'
import { detectRivals } from '@/features/comments/analysis'
import { brandIn, brandKeys, phraseNotName } from '@/features/comments/normalize'
import { normL, sentiment } from '@/features/comments/text'
import type { Comment } from '@/features/comments/types'
import { aiAuto, generate, parseJsonLoose } from '@/features/ai/engine'
import { deliveryHoursIn, paymentsIn, placesIn, pricesIn, PROVINCES, type Province } from './data'
import { newCompetitor, type Competitor, type PriceRef } from './store'
import { extractCombos } from './combos'

/** Nombre o dominio reducido a letras y números, sin artículos ni terminación del dominio («La Bodega del Chago» y «labodegadelchago.com» → «bodegadelchago»). */
const SOCIAL_HOST = /(^|\.)(facebook|fb|instagram|tiktok|youtube|twitter|x|t|telegram|wa|whatsapp|linktr|google|bing|duckduckgo)\.(com|me|ee|org)$/i
const flatName = (s0: string) => {
  let s = String(s0 || '').trim()
  // un dominio suelto («labodegadelchago.com») se trata como dirección
  if (!/\s/.test(s) && /^[\w-]+(\.[\w-]+)*\.[a-z]{2,6}(\/\S*)?$/i.test(s)) s = 'https://' + s
  // una dirección: el nombre del sitio (sin «www.» ni terminación); en una red social, el usuario de la página
  // («facebook.com/TigreBurger» → «tigreburger»); páginas genéricas de la red (anuncios, grupos, perfil sin nombre) no sirven
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s), host = u.hostname.replace(/^(www|m|web|es-la|es)\./i, '')
      if (SOCIAL_HOST.test(host)) {
        const seg = u.pathname.split('/').filter(Boolean)[0] || ''
        s = /^(ads|groups|events|watch|profile\.php|people|pages|sharer|share|search|p|reel|reels|explore|hashtag|s)$/i.test(seg) ? '' : seg.replace(/^@/, '')
      } else s = host.replace(/\.(com|net|org|shop|store|online|info|cu|es|us|mx|app|co|biz)(\.[a-z]{2})?$/i, '')
    } catch { s = '' }
  }
  return normL(s).replace(/^(la|el|los|las|the)\s+/, '').replace(/^(la|el|los|las)(?=[a-z]{5,})/, '').replace(/[^a-z0-9ñ]/g, '')
}
/** ¿Es el mismo negocio aunque esté escrito distinto? (espacios, tildes, artículo, dominio o un nombre dentro del otro) */
export function sameBusiness(a: string, b: string) {
  const x = flatName(a), y = flatName(b)
  if (x.length < 4 || y.length < 4) return false
  // un nombre dentro del otro solo si es casi todo el otro y lo que sobra no es un número («cubakilos» ↔ «cubakilosstore»; no «supermarket» ↔ «supermarket23»)
  const [s, l] = x.length <= y.length ? [x, y] : [y, x]
  return x === y || (s.length >= 7 && l.includes(s) && s.length / l.length >= 0.6 && !/^\d+$/.test(l.replace(s, '')))
}
/** ¿Alguno de sus nombres, otros nombres o su sitio coincide con este nombre o dominio? */
export const isSameCompetitor = (c: Pick<Competitor, 'name' | 'aliases' | 'url'>, ...names: string[]) => [c.name, ...c.aliases, c.url || ''].filter(Boolean).some((n) => names.some((m) => m && sameBusiness(n, m)))

export const keyOf = (s: string) => normL(s).replace(/^(la|el|los|las)\s+/, '').replace(/[^a-z0-9ñ ]/g, '').replace(/\s+/g, ' ').trim()
type C = Comment & { _postAuthor?: string }
export interface Candidate { name: string; aliases: Set<string>; comments: C[]; official: C[]; viaPost: boolean }

/**
 * Solo empresas, sitios y páginas de venta (no personas): el nombre lleva una señal de negocio, es un dominio
 * o tiene forma de marca (DimeCuba, Kanasta24, iTENCEL). «Harry Landy Smith» o «Holguín en fotos» no pasan.
 */
const BUSINESS = /(^|[^a-z])(tiendas?|store|shop|shopping|market|mercado|mercadito|super|supermercado|minimarket|bodegas?|combos?|envios?|express|delivery|mipymes?|pymes?|agencias?|online|comercial|comercializadora|distribuidora|importadora|cafeteria|restaurante|panaderia|dulceria|carniceria|ferreteria|farmacia|remesas|cargo|courier|paqueteria|ventas?|servicios|food|foods|group|grupo|sa|srl|ltd|llc|inc)($|[^a-z])/
export function isBusinessName(name: string) {
  const raw = String(name || '').trim(), n = normL(raw)
  if (raw.length < 3) return false
  if (phraseNotName(raw)) return false
  if (/\.(com|net|org|cu|shop|store|online|es|us)\b/i.test(raw)) return true // dominio
  if (BUSINESS.test(n)) return true
  if (/\d/.test(raw) || /[a-z][A-Z]/.test(raw) || /^[A-Z]{2,}[a-z]*[A-Z]/.test(raw) || /^i?[A-Z]{3,}$/.test(raw.replace(/\s+/g, ''))) return true // Kanasta24, DimeCuba, iTENCEL
  return false
}
/**
 * Fichas «por confirmar» que repiten a un competidor que ya existe (con otro nombre o por su sitio): se quitan y, si la
 * ficha existente no tenía sitio, se queda con el de la repetida.
 */
export function dedupePending(list: Competitor[]) {
  const keep = list.filter((c) => c.status !== 'pendiente')
  let changed = false
  const out = keep.map((c) => ({ ...c }))
  list.filter((c) => c.status === 'pendiente').forEach((p) => {
    const same = out.find((c) => c.status !== 'pendiente' && isSameCompetitor(c, p.name, ...p.aliases, p.url || ''))
    if (!same) { out.push(p); return }
    changed = true
    if (!/^https?:/.test(same.url || '') && /^https?:/.test(p.url || '')) same.url = p.url
    same.aliases = [...new Set([...same.aliases, p.name, ...p.aliases])].filter((a) => keyOf(a) !== keyOf(same.name))
  })
  return changed ? out : list
}

/** Quita fichas detectadas automáticamente que no son negocios (las confirmadas o corregidas se respetan). */
export const pruneNonBusiness = (list: Competitor[]) => list.filter((c) => c.source === 'manual' || c.status === 'confirmado' || (c.manual?.length ?? 0) > 0 || !!c.url || isBusinessName(c.name) || c.aliases.some(isBusinessName)
  // con datos propios (varias menciones, su página seguida, combos o precios) se conserva: no se pierde de un análisis a otro
  || (!phraseNotName(c.name) && ((c.mentions || 0) >= 2 || !!c.page || !!c.combos?.length || c.prices.length > 0)))

const median = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] }
const COMMERCE = /(combo|combos|tienda|bodega|market|mercado|envio|envian|entrega|compro|compra|pido|pedido|precio|zelle|paypal|delivery|mipyme|negocio|pagina|agencia)/

/* ---------- Nombre corto de un competidor («la bodega» por «La Bodega del Chago») ---------- */
const SHORT_NOUN = /^(la|el)\s+(bodega|bodeguita|tienda|tiendita|mercadito|mercado|agencia|shop|market|store|cafeteria|mipyme)\b/
/** Compras y envíos (no la bodega de la libreta: «los mandados», «la cuota», «la canasta normada»). */
const BUY_CTX = /(compro|compre|compramos|compran|pedi|pido|pedido|me envian|me mandan|mandan|envian|envio|envios|combo|combos|zelle|paypal|precio|cobran|llego|llegan|entrega|entregan|domicilio|pagina|online|en linea|whatsapp)/
const RATION = /(libreta|normad|cuota|canasta basica|bodeguero|los mandados|el pan de la bodega|arroz de la bodega|lo de la bodega)/
/**
 * Nombres cortos de los competidores: «la bodega» para «La Bodega del Chago», si ningún otro competidor empieza igual.
 * En los comentarios solo cuenta en una conversación de compras o envíos (en Cuba «la bodega» es también la de la libreta).
 */
export function shortNames(list: Pick<Competitor, 'id' | 'name' | 'aliases'>[]) {
  const by = new Map<string, string[]>()
  list.forEach((c) => [c.name, ...c.aliases].forEach((n) => { const m = normL(n).match(SHORT_NOUN); if (m && normL(n).split(/\s+/).length >= 3) { const k = m[0]; if (!(by.get(k) || []).includes(c.id)) by.set(k, [...(by.get(k) || []), c.id]) } }))
  return new Map([...by].filter(([, ids]) => ids.length === 1).map(([k, ids]) => [k, ids[0]]))
}
/** ¿El comentario se refiere al competidor por su nombre corto? */
export function mentionsShort(text: string, short: string) {
  const t = normL(text)
  return new RegExp('(^|[^a-z])' + short.replace(/\s+/g, '\\s+') + '($|[^a-z])').test(t) && BUY_CTX.test(t) && !RATION.test(t)
}

/** Competidores que aparecen en los comentarios, con sus comentarios de evidencia. */
export async function findCandidates(all: C[], opts: { ignored?: string[]; known?: Competitor[]; onStep?: (s: string, frac?: number) => void; /** false = sin la IA (rápido, en segundo plano) */ ai?: boolean } = {}): Promise<Candidate[]> {
  const bk = brandKeys(), ignored = new Set((opts.ignored || []).map(keyOf))
  const isBrand = (n: string) => !!n && brandIn(normL(n), bk)
  const authors = new Set(all.map((c) => keyOf(c.authorName)).filter(Boolean))
  const out = new Map<string, Candidate>()
  const knownKeys = new Set((opts.known || []).flatMap((f) => [f.name, ...f.aliases]).map(keyOf))
  const add = (name: string, cs: C[], official: C[] = [], viaPost = false) => {
    const k = keyOf(name)
    if (k.length < 3 || ignored.has(k) || isBrand(name)) return
    // por ahora solo empresas, sitios y páginas de venta: las personas no son competidores
    if (!knownKeys.has(k) && !(opts.known || []).some((f) => isSameCompetitor(f, name)) && (!isBusinessName(name) || authors.has(k) && !BUSINESS.test(normL(name)))) return
    const cur = out.get(k) || { name, aliases: new Set<string>(), comments: [], official: [], viaPost: false }
    cur.aliases.add(name)
    if (name.length > cur.name.length && /[A-ZÁÉÍÓÚÑ]/.test(name)) cur.name = name
    cs.forEach((c) => { if (!cur.comments.includes(c)) cur.comments.push(c) })
    official.forEach((c) => { if (!cur.official.includes(c)) cur.official.push(c) })
    cur.viaPost ||= viaPost
    out.set(k, cur)
  }
  // 1. páginas de la competencia que se siguen
  const byPost = new Map<string, C[]>()
  all.forEach((c) => { const pa = (c._postAuthor || '').trim(); if (pa && !isBrand(pa)) byPost.set(pa, [...(byPost.get(pa) || []), c]) })
  byPost.forEach((cs, pa) => add(pa, cs.filter((c) => keyOf(c.authorName) !== keyOf(pa)), cs.filter((c) => keyOf(c.authorName) === keyOf(pa)), true))
  // 2. menciones (heurística de nombres propios y comparaciones)
  detectRivals(all).forEach((r) => add(r.name, all.filter((c) => r.ids.includes(c.id))))
  // fichas que ya existen: sus menciones por nombre o alias
  const shorts = shortNames(opts.known || [])
  ;(opts.known || []).forEach((f) => {
    const ks = [f.name, ...f.aliases].map(keyOf).filter((k) => k.length >= 3)
    const sh = [...shorts].filter(([, id]) => id === f.id).map(([k]) => k)
    const cs = all.filter((c) => ks.some((k) => keyOf(c.text).includes(k)) || sh.some((k) => mentionsShort(c.text, k)))
    if (cs.length) add(f.name, cs)
  })
  // 3. la IA lee los comentarios sobre compras y extrae nombres de negocios
  if (opts.ai !== false && aiAuto()) {
    const seen = new Set([...out.values()].flatMap((x) => x.comments.map((c) => c.id)))
    const pool = all.filter((c) => !c.isTeam && c.text && !seen.has(c.id) && COMMERCE.test(normL(c.text)) && /[A-ZÁÉÍÓÚÑ][\p{L}]+/u.test(c.text.slice(1))).slice(0, 30)
    for (let i = 0; i < pool.length; i += 10) {
      const batch = pool.slice(i, i + 10)
      opts.onStep?.(`Buscando competidores en los comentarios (${Math.min(i + 10, pool.length)} de ${pool.length})…`, (0.6 * i) / pool.length)
      try {
        const txt = await generate(
          'Extraes nombres de empresas, tiendas online o páginas de venta que venden o envían productos. Nunca nombres de personas. Respondes solo JSON.',
          `Comentarios:\n${batch.map((c, j) => `${j + 1}. ${c.text.replace(/\s+/g, ' ').slice(0, 280)}`).join('\n')}\n\nDevuelve {"negocios":[{"n":número del comentario,"nombre":"nombre exacto como aparece"}]}. Si no hay ninguno, {"negocios":[]}. No incluyas personas.`,
          { maxTokens: 160 })
        const j = parseJsonLoose<{ negocios?: { n?: number; nombre?: string }[] }>(txt)
        ;(j?.negocios || []).forEach((x) => {
          const c = batch[(x.n || 0) - 1], nm = String(x.nombre || '').trim()
          // solo si el nombre aparece tal cual en el comentario y no es una persona que comenta
          if (!c || nm.length < 3 || nm.length > 50 || !keyOf(c.text).includes(keyOf(nm)) || authors.has(keyOf(nm)) || keyOf(nm).split(' ').every((w) => w.length < 4)) return
          add(nm, [c])
        })
      } catch { /* sin IA o respuesta inválida: seguimos con lo detectado */ }
    }
  }
  return [...out.values()].filter((x) => x.comments.length + x.official.length > 0)
}

/** Datos que se deducen de las evidencias de un competidor. */
async function profileOf(c: Candidate, provinces: readonly Province[], useAi = true) {
  const texts = [...c.official, ...c.comments].map((x) => x.text)
  const prov = new Set<Province>()
  texts.forEach((t) => { placesIn(t).forEach((p) => prov.add(p.province)); PROVINCES.forEach((p) => { if (normL(t).includes(normL(p))) prov.add(p) }) })
  // lo que responde la propia página es lo más fiable: pagos, plazos y precios oficiales
  const payments = [...new Set(texts.flatMap(paymentsIn))]
  const hours = median([...c.official.flatMap((x) => deliveryHoursIn(x.text)), ...c.comments.flatMap((x) => deliveryHoursIn(x.text))])
  const prices: PriceRef[] = []
  ;[...c.official, ...c.comments].forEach((x) => pricesIn(x.text).slice(0, 2).forEach((p) => {
    const i = x.text.indexOf(p.raw), before = x.text.slice(Math.max(0, i - 50), i).replace(/.*[.!?\n]/s, '').replace(/\b(a|en|por|sale|cuesta|vale|de|el|la|los|las|un|una)\s*$/i, '').trim()
    if (!prices.some((r) => Math.abs(r.price - p.value) < 0.01)) prices.push({ product: before.slice(-40) || 'Precio mencionado', price: p.value, currency: p.currency, note: `${c.official.includes(x) ? 'Publicado por la página' : 'Mencionado por ' + (x.authorName || 'un cliente')}` })
  }))
  const pos = c.comments.filter((x) => sentiment(x.text).label === 'positivo').length, neg = c.comments.filter((x) => sentiment(x.text).label === 'negativo').length
  const worst = c.comments.filter((x) => sentiment(x.text).label === 'negativo').sort((a, b) => (b.reactions || 0) - (a.reactions || 0))[0]
  let reputation = c.comments.length ? `En los comentarios: ${pos} a favor y ${neg} en contra de ${c.comments.length}.${worst ? ` Queja destacada: «${worst.text.replace(/\s+/g, ' ').slice(0, 120)}».` : ''}` : ''
  let model = ''
  if (useAi && aiAuto() && texts.length) {
    try {
      const txt = await generate(
        'Eres analista de mercado en Cuba. Resumes en una frase corta, en español, solo con lo que dicen los textos. Si no hay datos, respondes "sin datos".',
        `Negocio: ${c.name}\nTextos sobre él:\n${texts.slice(0, 10).map((t) => '- ' + t.replace(/\s+/g, ' ').slice(0, 220)).join('\n')}\n\n¿Cuál es su propuesta de valor (qué ofrece y por qué lo eligen)?`,
        { maxTokens: 70 })
      const m = String(txt || '').replace(/\s+/g, ' ').replace(/^["«]|["»]$/g, '').trim()
      if (!/sin datos/i.test(m)) model = checkAI(m, { min: 12, max: 220, topic: COMMERCE_TOPIC, source: c.name + ' ' + texts.join(' '), grounded: 0.4 })
    } catch { /* sin propuesta */ }
  }
  if (!model && c.official.length) model = `Lo que publica la página: «${c.official[0].text.replace(/\s+/g, ' ').slice(0, 140)}»`
  if (!reputation && c.official.length) reputation = 'Sin opiniones de clientes en los comentarios seguidos.'
  const combos = c.official.flatMap((x) => extractCombos(x.text))
  return { combos, provinces: PROVINCES.filter((p) => prov.has(p) && provinces.includes(p)).length ? PROVINCES.filter((p) => prov.has(p)) : [...prov], payments, deliveryHours: hours, prices: prices.slice(0, 6), reputation, model }
}

/** Crea o actualiza las fichas con lo detectado. Respeta los campos corregidos a mano. */
export async function autoFillCompetitors(all: C[], known: Competitor[], opts: { ignored?: string[]; provinces: readonly Province[]; onStep?: (s: string, frac?: number) => void; /** false = sin la IA */ ai?: boolean; /** estado de las fichas nuevas (p. ej. «pendiente» de confirmar) */ status?: Competitor['status']; /** de dónde salen las fichas nuevas */ origin?: Competitor['origin'] }) {
  const cands = await findCandidates(all, { ignored: opts.ignored, known, onStep: opts.onStep, ai: opts.ai })
  const next = pruneNonBusiness(known), created: string[] = [], updated: string[] = []
  // la propuesta redactada por la IA solo para los 3 más mencionados (cada consulta a la IA tarda segundos)
  const top = new Set([...cands].sort((a, b) => (b.comments.length + b.official.length) - (a.comments.length + a.official.length)).slice(0, 3).map((c) => c.name))
  for (const [ci, c] of cands.entries()) {
    opts.onStep?.(`Rellenando la ficha de ${c.name}…`, 0.6 + (0.4 * ci) / Math.max(1, cands.length))
    const known0 = next.find((f) => isSameCompetitor(f, c.name, ...c.aliases))
    const p = await profileOf(c, opts.provinces, opts.ai !== false && top.has(c.name) && !known0?.model)
    const ck = keyOf(c.name), aliases = [...c.aliases].filter((a) => keyOf(a) !== ck)
    const i = next.findIndex((f) => [f.name, ...f.aliases].some((n) => keyOf(n) === ck || [...c.aliases].some((a) => keyOf(a) === keyOf(n))) || isSameCompetitor(f, c.name, ...c.aliases))
    const mentions = c.comments.length + c.official.length
    if (i < 0) {
      const sample = [...c.comments].filter((x) => x.text).sort((a, b) => (b.reactions || 0) - (a.reactions || 0))[0]
      next.push(newCompetitor(c.name, { aliases, ...p, source: 'detectado', detectedAt: Date.now(), lastSeen: Date.now(), mentions, page: c.viaPost,
        ...(opts.status ? { status: opts.status } : {}), ...(opts.origin ? { origin: opts.origin } : {}),
        ...(sample ? { evidence: `${sample.authorName ? sample.authorName + ': ' : ''}${sample.text.replace(/\s+/g, ' ').slice(0, 160)}` } : {}) }))
      created.push(c.name)
      continue
    }
    const f = next[i], man = new Set(f.manual || [])
    const merged: Competitor = {
      ...f,
      aliases: man.has('aliases') ? f.aliases : [...new Set([...f.aliases, ...aliases])].filter((a) => keyOf(a) !== keyOf(f.name)),
      provinces: man.has('provinces') ? f.provinces : PROVINCES.filter((x) => f.provinces.includes(x) || p.provinces.includes(x)),
      payments: man.has('payments') ? f.payments : [...new Set([...f.payments, ...p.payments])],
      deliveryHours: man.has('deliveryHours') || !p.deliveryHours ? f.deliveryHours : p.deliveryHours,
      prices: man.has('prices') ? f.prices : [...f.prices, ...p.prices.filter((x) => !f.prices.some((y) => Math.abs(y.price - x.price) < 0.01))].slice(-8),
      reputation: man.has('reputation') || !p.reputation ? f.reputation : p.reputation,
      model: man.has('model') || !p.model ? f.model : p.model,
      combos: man.has('combos') ? f.combos : [...(f.combos || []), ...p.combos.filter((x) => !(f.combos || []).some((y) => y.name === x.name && y.price === x.price))].slice(0, 30),
      lastSeen: Date.now(), mentions: (f.mentions || 0) + mentions, page: f.page || c.viaPost,
    }
    next[i] = merged
    updated.push(f.name)
  }
  return { competitors: next, created, updated }
}
