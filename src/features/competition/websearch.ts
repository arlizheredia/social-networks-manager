/**
 * Investigación en Internet: la extensión busca en Google (en una pestaña de tu Chrome, como una búsqueda
 * normal) por cada provincia y tipo de negocio, lee los sitios encontrados y la IA de la app (local) decide cuáles son
 * competidores y rellena su ficha. Los nuevos quedan «por confirmar»: el usuario los confirma o los descarta.
 */
import { onPublisherProgress, publisherCommand, publisherCommandRetry as retryCmd, useExtension } from '@/features/extension/bridge'
/** Búsquedas y lecturas con reintentos ante problemas de conexión. */
const publisherCommandRetry = (cmd: string, job?: unknown, timeoutMs?: number, onWait?: (msg: string) => void) => retryCmd(cmd, job, timeoutMs, onWait, publisherCommand)
import { aiAuto, generate, parseJsonLoose } from '@/features/ai/engine'
import { normL } from '@/features/comments/text'
import { pricedItems, PROVINCES, ratingIn, type Province } from './data'
import { brandSummary, mergeBrand, profileFromSite, summarizeBrand, type SitePage } from './brandsite'
import { badComboName, combosOutsideEast, extractCombos, isArticleUrl, MAX_COMBOS, provOfCombo, validCombo, isFoodCombo, structuredCombos, topProducts, type Combo, type StoreProduct } from './combos'
import { isDue, markRead, pagesSig, planFor, usePlanOff, withDiag, type DiagStep } from './plan'
import { diaSignals } from './diaspora'
import { applyFaq, faqFromPages, FAQ_PATHS, FAQ_URL_RE, TOPIC_LABEL, type FaqInfo } from './faq'
import { aiReady, recordNewSites } from './googleMode'
import { applyDetails, readComboPage, detailTargets, fromSitemap, logCombos, rememberPages, SITEMAP_PATHS, urlKey } from './comboDetail'
import { isSameCompetitor, keyOf } from './discover'
import { versionAtLeast } from './siteAudit'
import { accountMatches, cadenceOf, feedLinksOf, isSocialNet, notOffTopic, ownerMatches, ownerOf, SOCIAL_EXT_VERSION, feedUrls, pickFromFeed, postFromPage, postKey, profileFromPost, profileLink, profilesFrom, siteProfiles, suspectAccount, type PostStats, type SocialPost, type SocialProfile } from './social'
import { newCompetitor, sharedLogos, useCompetition, type BrandProfile, type Competitor } from './store'

/** Provincia con la que se abren las tiendas que piden la ubicación para mostrar productos (la primera del análisis). */
const region = () => useCompetition.getState().provinces[0] || 'Holguín'

export interface SearchHit { query: string; pos: number; title: string; url: string; snippet: string }
export interface WebCandidate { domain: string; url: string; name: string; hits: SearchHit[]; provinces: Province[] }

/** Consultas por provincia: combos a domicilio y envíos de alimentos (con Zelle, el pago de la diáspora). */
export function buildQueries(provinces: readonly Province[]) {
  const ps = provinces.length ? provinces : PROVINCES
  // provincias agrupadas con OR (2 consultas como mucho): mucho más rápido que una por provincia
  const groups = ps.length <= 2 ? [ps] : [ps.slice(0, Math.ceil(ps.length / 2)), ps.slice(Math.ceil(ps.length / 2))]
  return groups.map((g) => `tienda online combos a domicilio ${g.join(' OR ')} Cuba`)
}

/**
 * Búsquedas de sitios web de tiendas online parecidas a la marca: lo que vende (sus productos más frecuentes en los
 * combos), dónde entrega (cada provincia) y «tiendas como <marca>». Van de lo más general a lo más concreto.
 */
export function similarQueries(brand: string, bp: Pick<BrandProfile, 'combos' | 'coverage'>, provinces: readonly Province[]) {
  const ps = provinces.length ? provinces : PROVINCES
  const covered = ps.filter((p) => bp.coverage?.[p])
  const target = covered.length ? covered : ps
  const prods = topProducts((bp.combos || []).filter((c) => isFoodCombo(c)), 6).map((x) => x.product.toLowerCase()).filter((x) => x.length >= 4)
  const q = [
    ...buildQueries(ps),
    `tiendas online como ${brand} combos Cuba`,
    // preguntas abiertas: van en el modo IA de Google (si está disponible) y sus fuentes se leen como siempre
    ...(aiReady() ? [...target.slice(0, 3).map((p) => `¿Qué tiendas online envían combos de comida a domicilio a ${p}, Cuba?`), `¿Qué tiendas online parecidas a ${brand} venden combos de comida para enviar a Cuba?`] : []),
    ...target.map((p) => `tienda online combos de comida a domicilio ${p} Cuba`),
    `${brand} alternativas tienda online envíos a Cuba`,
    ...prods.slice(0, 3).map((x, i) => `comprar ${x} online con entrega a domicilio en ${target[i % target.length]} Cuba`),
    `supermercado online con entrega en ${target.join(' OR ')} Cuba`,
    `enviar combos de alimentos a ${target.join(' OR ')} desde el exterior tienda online`,
  ]
  return [...new Set(q)]
}
/**
 * Qué búsquedas se hacen en esta actualización: las ya hechas en los últimos 7 días (la extensión las tiene guardadas:
 * no consultan Google y vuelven a dar sus resultados) y, como mucho, «nuevas» búsquedas no hechas o caducadas. Así cada
 * actualización amplía la búsqueda sin disparar la verificación de Google.
 */
export function pickQueries(all: string[], done: Record<string, number>, nuevas = 5, now = Date.now()) {
  const fresh = (q: string) => !!done[q] && now - done[q] < 7 * 864e5
  const pending = all.filter((q) => !fresh(q)).sort((a, b) => (done[a] || 0) - (done[b] || 0))
  const run = new Set([...all.filter(fresh), ...pending.slice(0, nuevas)])
  return { queries: all.filter((q) => run.has(q)), pending: Math.max(0, pending.length - nuevas) }
}

/** Sitios que no son negocios de la competencia: redes, buscadores, noticias, directorios, marketplaces, gobierno. */
const NOT_BUSINESS = /(^|\.)(facebook|fb|instagram|tiktok|youtube|twitter|x|linkedin|pinterest|reddit|quora|whatsapp|telegram|t|wikipedia|wikiwand|ecured|google|bing|duckduckgo|yahoo|amazon|ebay|mercadolibre|aliexpress|temu|revolico|tripadvisor|booking|trustpilot|scamadviser|yelp|cibercuba|14ymedio|diariodecuba|cubadebate|granma|juventudrebelde|cubanet|martinoticias|eltoque|adncuba|periodicocubano|cubaencuentro|cubahora|radiorebelde|elnuevoherald|cnn|bbc|elpais|infobae|scribd|medium|blogspot|wordpress|gob|gov|onei|minrex|mincin)\./i
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase() } catch { return '' } }
const rootDomain = (h: string) => h.split('.').slice(-3).join('.').replace(/^(m|shop|tienda|store)\./, '')

/** Agrupa los resultados por sitio y descarta lo que no es un negocio, tu marca y lo ya descartado. */
export function candidatesFrom(hits: SearchHit[], opts: { brandDomains: string[]; brandKeys: string[]; ignored: string[]; terms?: string[] }): WebCandidate[] {
  const ign = new Set(opts.ignored.map(keyOf))
  const by = new Map<string, WebCandidate>()
  hits.forEach((h) => {
    const d = rootDomain(host(h.url))
    if (!d || NOT_BUSINESS.test(d + '.') || NOT_BUSINESS.test(host(h.url) + '.')) return
    if (opts.brandDomains.some((b) => d === b || d.endsWith('.' + b)) || opts.brandKeys.some((k) => d.replace(/[^a-z0-9]/g, '').includes(k.replace(/[^a-z0-9]/g, '')))) return
    const name = businessName(d, [h.title])
    if (ign.has(keyOf(name)) || ign.has(keyOf(d))) return
    const c = by.get(d) || { domain: d, url: (() => { try { return new URL(h.url).origin } catch { return h.url } })(), name, hits: [], provinces: [] }
    c.hits.push(h)
    // la provincia sale del resultado; de la consulta solo si buscaba una sola provincia
    const qp = PROVINCES.filter((p) => normL(h.query).includes(normL(p)))
    PROVINCES.forEach((p) => { if ((normL(h.snippet + ' ' + h.title).includes(normL(p)) || (qp.length === 1 && qp[0] === p)) && !c.provinces.includes(p)) c.provinces.push(p) })
    by.set(d, c)
  })
  // más parecidos a la marca: aparecen en más búsquedas (distintas), sus resultados nombran lo que ella vende y salen más arriba
  const like = (c: WebCandidate) => new Set(c.hits.map((h) => h.query)).size * 3 + (opts.terms || []).filter((t) => t && c.hits.some((h) => normL(h.title + ' ' + h.snippet).includes(t))).length
  return [...by.values()].sort((a, b) => like(b) - like(a) || b.hits.length - a.hits.length || Math.min(...a.hits.map((x) => x.pos)) - Math.min(...b.hits.map((x) => x.pos)))
}

/**
 * Nombre comercial a partir del sitio: el trozo del título que contiene el nombre del dominio
 * («Combos a Cuba | Dímelo Cubano» → «Dímelo Cubano»); si no hay, el propio dominio («cubakilos.com» → «Cubakilos»).
 */
export function businessName(domain: string, titles: string[]) {
  const label = domain.split('.')[0], k = label.replace(/[^a-z0-9]/g, '')
  const flat = (x: string) => normL(x).replace(/[^a-z0-9]/g, '')
  for (const t of titles) for (const seg of t.split(/\s[|\-–—·:]\s|,\s/)) { const f = flat(seg); if (f && f.length <= k.length + 6 && (f.includes(k) || (k.includes(f) && f.length >= k.length * 0.75))) return seg.trim().slice(0, 60) }
  return label.charAt(0).toUpperCase() + label.slice(1)
}

const SELLS = /(combo|combos|alimentos|comida|mercado|supermercado|tienda|envio|envios|domicilio|entrega|delivery|carne|pollo|aseo|canasta)/g
const CUBA = /(cuba|habana|santiago|holguin|guantanamo|granma|bayamo|tunas|camaguey|matanzas|cubanos?)/
/** Sin IA: parece competidor si habla de vender o enviar alimentos/combos y menciona Cuba. */
export const looksCompetitor = (text: string) => { const t = normL(text); return (t.match(SELLS) || []).length >= 3 && CUBA.test(t) }

/** Señales de un sitio: cuántas palabras de venta/envío tiene y si habla de Cuba. */
export function signals(text: string) { const t = normL(text); return { sells: new Set(t.match(SELLS) || []).size, cuba: CUBA.test(t) } }
/** Reglas: «sí» claro, «no» claro o dudoso (solo los dudosos van a la IA). */
export function ruleVerdict(text: string): 'si' | 'no' | 'duda' {
  const { sells, cuba } = signals(text)
  if (cuba && sells >= 4) return 'si'
  if (sells < 2 || (!cuba && sells < 3)) return 'no'
  return 'duda'
}
const textOf = (c: WebCandidate, pages: SitePage[]) => [...c.hits.map((h) => `${h.title}. ${h.snippet}`), ...pages.map((p) => `${p.title}. ${p.text}`)].join('\n').replace(/\s+/g, ' ')

/**
 * Decide qué sitios son competidores. Rápido: las reglas resuelven los casos claros y la IA de la app revisa
 * solo los dudosos, todos en una única consulta.
 */
async function classifyAll(list: { c: WebCandidate; pages: SitePage[] }[], brand: string, step: (s: string, pct?: number) => void) {
  const out = new Map<string, { ok: boolean; name: string; why: string }>()
  const doubt: typeof list = []
  list.forEach(({ c, pages }) => {
    const text = textOf(c, pages), v = ruleVerdict(text), name = businessName(c.domain, [...pages.map((p) => p.title), ...c.hits.map((h) => h.title)])
    if (v === 'duda') doubt.push({ c, pages })
    out.set(c.domain, { ok: v === 'si', name, why: v === 'si' ? 'Vende o envía combos/alimentos con entrega en Cuba.' : '' })
  })
  if (doubt.length && aiAuto()) {
    const lbl = `Revisando ${doubt.length} sitio${doubt.length === 1 ? '' : 's'} dudoso${doubt.length === 1 ? '' : 's'}…`
    step(lbl, 80)
    try {
      const txt = await generate('Clasificas negocios. Respondes solo JSON.',
        `Marca de referencia: ${brand} (combos de alimentos con entrega a domicilio en Cuba).\n${doubt.map((d, k) => `${k + 1}. ${d.c.domain}: ${textOf(d.c, d.pages).slice(0, 260)}`).join('\n')}\n\n¿Cuáles venden combos, alimentos o productos con entrega en Cuba? Responde {"competidores":[números]}`,
        { maxTokens: 40, onProgress: (x) => step(lbl, 80 + 10 * x) })
      const j = parseJsonLoose<{ competidores?: number[] }>(txt)
      ;(j?.competidores || []).forEach((n) => { const d = doubt[n - 1]; if (d && signals(textOf(d.c, d.pages)).cuba) out.set(d.c.domain, { ...out.get(d.c.domain)!, ok: true, why: 'La IA lo identifica como tienda con entregas en Cuba.' }) })
    } catch { /* sin IA: los dudosos quedan fuera */ }
  }
  return out
}

/** Combos de varias páginas, sin repetir (mismo nombre y precio). */
export function combosOf(pages: SitePage[], prev: Combo[] = []) {
  // primero los que declara la tienda en sus datos (catálogo de WooCommerce o Shopify, JSON-LD): nombre y precio exactos;
  // del texto, solo los que no estén ya (por su nombre)
  const structured = structuredCombos(pages.flatMap((p) => [...(p.products || []), ...(p.ld || [])]))
  const out = [...structured, ...prev.filter((x) => !structured.some((y) => normL(y.name) === normL(x.name)))]
  // (los artículos del blog o la revista del sitio no son su catálogo: sus combos no cuentan)
  pages.filter((p) => !isArticleUrl(p.url)).forEach((p) => extractCombos(p.title + '\n' + p.text, p.url).forEach((c) => { if (!out.some((x) => normL(x.name) === normL(c.name) && (structured.includes(x) || Math.abs(x.price - c.price) < 0.01))) out.push(c) }))
  // si alguna página del sitio dice que sus combos solo se entregan fuera del oriente, eso vale para todos sus combos
  const outside = pages.some((p) => combosOutsideEast(p.title + '\n' + p.text))
  // (lo que no es un combo válido no se guarda; los de aseo y otros que no son de comida se conservan)
  // la provincia que nombra cada combo manda: «… (La Habana)» no se entrega en el oriente; «… Granma», sí
  return out.filter((c) => (c.food === false ? !badComboName(c.name) : validCombo(c))).slice(0, MAX_COMBOS).map((c) => {
    const prov = provOfCombo(c.name, c.url)
    const area = prov ? ((PROVINCES as readonly string[]).includes(prov) ? undefined : 'fuera' as const) : outside ? 'fuera' as const : c.area
    const { area: _a, ...rest } = c
    return { ...rest, ...(prov ? { prov } : {}), ...(area ? { area } : {}) }
  })
}

/**
 * Páginas de combos de un sitio entre las leídas: su dirección habla de combos u ofertas, o tienen varios combos con
 * precio. Se guardan en la ficha para leerlas primero en las siguientes búsquedas.
 */
export function comboPagesOf(ps: SitePage[], site = '') {
  const origin = (() => { try { return new URL(site).host.replace(/^www\./, '') } catch { return '' } })()
  return ps.filter((p) => {
    if (!/^https?:/.test(p.url)) return false
    try { const h = new URL(p.url).host.replace(/^www\./, ''); if (origin && h !== origin) return false } catch { return false }
    const path = (() => { try { return decodeURIComponent(new URL(p.url).pathname + new URL(p.url).search) } catch { return p.url } })()
    if (path.replace(/\/$/, '') === '') return false // la portada no es una página de combos
    if (isArticleUrl(p.url)) return false // ni un artículo de su blog
    return /combo|oferta|paquete|jaba|canasta|cesta|kit/i.test(path) || extractCombos(p.title + '\n' + p.text, p.url).length >= 2
  }).map((p) => p.url.split('#')[0])
}
/**
 * Direcciones habituales de la página de combos en las tiendas de envíos a Cuba (WordPress/WooCommerce, Shopify,
 * Odoo…): se prueban cuando la portada no enlaza la página de combos (menús que se pintan con JavaScript).
 */
export const COMBO_PATHS = ['/combos/', '/combos-comida-cuba/', '/combos-comida/', '/combos-alimentos/', '/combos-de-comida/', '/combos-cuba/', '/categoria-producto/combos/', '/product-category/combos/', '/collections/combos', '/shop/category/combos', '/tienda/combos/']
/** ¿Una página probada es de verdad una página de combos? (con combos con precio y no un «no encontrada») */
export const isComboPage = (p: Pick<SitePage, 'url' | 'title' | 'text'>) => {
  const t = (p.title + '\n' + p.text).slice(0, 20000)
  if (isArticleUrl(p.url)) return false
  if (/(p[aá]gina no encontrada|page not found|\b404\b|no se encontr[oó] (la p[aá]gina|nada)|nothing (was )?found)/i.test(t.slice(0, 3000))) return false
  return /combo/i.test(t) && (extractCombos(t, p.url).length >= 1 || pricedItems(t).length >= 2)
}
/**
 * Prueba en el sitio de cada competidor sin páginas de combos conocidas las direcciones habituales (una vez al mes) y
 * devuelve las que tienen combos: así se encuentran aunque la portada no las enlace.
 */
async function probeComboPages(list: Competitor[], step: (s: string, pct?: number) => void): Promise<Map<string, string[]>> {
  const todo = list.filter((c) => /^https?:/.test(c.url || '') && !(c.catalogUrls || []).length && !(c.combos || []).length && Date.now() - (c.combosProbedAt || 0) > 30 * 864e5).slice(0, 8)
  const found = new Map<string, string[]>()
  if (!todo.length) return found
  step(`Buscando la página de combos en el sitio de ${todo.length} competidor${todo.length === 1 ? '' : 'es'}…`, 52)
  const sites = todo.flatMap((c) => { const o = new URL(c.url).origin; return COMBO_PATHS.map((path, i) => ({ key: `p:${c.id}:${i}`, urls: [o + path], per: 1 })) })
  // (de 24 en 24: la extensión lee como mucho 24 sitios por encargo)
  const got: { key: string; pages: SitePage[] }[] = []
  for (let i = 0; i < sites.length; i += 24) {
    const rs = await publisherCommandRetry('sites', { sites: sites.slice(i, i + 24), perSite: 1 }, 6 * 60_000, (msg) => step(msg)).catch(() => null)
    got.push(...((rs?.ok ? (rs.sites as { key: string; pages: SitePage[] }[]) : []) || []))
  }
  todo.forEach((c) => {
    const pages = got.filter((x) => x.key.startsWith(`p:${c.id}:`)).flatMap((x) => x.pages || []).filter(isComboPage)
    found.set(c.id, [...new Set(pages.map((p) => p.url))].slice(0, 2))
  })
  return found
}

/**
 * Tiendas que solo están en redes (Instagram, Facebook, TikTok) citadas por el modo IA de Google: su nombre sale de la
 * frase que las cita («Torres Nexus: Ofrece combos de alimentos… en Holguín») y su cuenta del enlace. Solo si la frase
 * habla del negocio y no son la marca, un competidor que ya existe (por nombre o por su cuenta) ni uno descartado.
 */
export function socialShopsFromAi(hits: (SearchHit & { mode?: string })[], o: { brandKeys: string[]; ignored: string[]; known: Competitor[] }): Competitor[] {
  const out: Competitor[] = []
  const flat = (x: string) => normL(x).replace(/[^a-z0-9]/g, '')
  const bk = o.brandKeys.map(flat).filter((k) => k.length >= 4)
  const ign = new Set(o.ignored.map(keyOf))
  hits.filter((h) => h.mode === 'ai').forEach((h) => {
    const acc = profileLink(h.url)
    if (!acc || !isSocialNet(acc.network)) return
    const m = String(h.snippet || '').match(/(?:^|\s)([A-ZÁÉÍÓÚÑ0-9][^\s:]*(?: [^\s:]+){0,3}):\s+(.{20,})/)
    if (!m || !/(combo|envi|entrega|tienda|aliment|domicilio|mercado)/i.test(normL(m[2]))) return
    const name = m[1].trim()
    if (bk.some((k) => flat(name).includes(k) || flat(acc.handle).includes(k)) || ign.has(keyOf(name))) return
    const all = [...o.known, ...out]
    if (all.some((c) => isSameCompetitor(c, name, '') || (c.socials || []).some((p) => p.network === acc.network && flat(p.handle) === flat(acc.handle)))) return
    out.push(newCompetitor(name, { source: 'web', status: 'pendiente', detectedAt: Date.now(), lastSeen: Date.now(), mentions: 0, url: acc.url,
      socials: profilesFrom([acc.url]).map((p) => ({ ...p, source: 'google' as const, confirmed: false })), model: m[2].slice(0, 200),
      web: { query: h.query, snippet: h.snippet, evidence: {} } }))
  })
  return out
}

/** Extensión que lee el mapa del sitio (sitemap.xml). */
export const SITEMAP_EXT_VERSION = '2.7.1'
type SitesOut = { key: string; pages: SitePage[] }[]
const readSitesJob = async (sites: { key: string; urls: string[]; per: number }[], step: (s: string) => void) => {
  const out: SitesOut = []
  for (let i = 0; i < sites.length; i += 24) {
    const rs = await publisherCommandRetry('sites', { sites: sites.slice(i, i + 24), perSite: 1 }, 6 * 60_000, (msg) => step(msg)).catch(() => null)
    out.push(...((rs?.ok ? (rs.sites as SitesOut) : []) || []))
  }
  return out
}
/**
 * Catálogo completo de combos de los competidores confirmados:
 * 1) mapa del sitio (una vez al mes, hasta 6 competidores por actualización): sus páginas de categorías y de combos;
 * 2) página de cada combo sin contenido o que solo está en el mapa del sitio (hasta 10 por competidor y 30 en total):
 *    lo leído se recuerda y completa sus combos (contenido, peso, precio por libra) y añade los que faltaban.
 */
export async function readComboDetails(list: Competitor[], step: (s: string) => void, now = Date.now()): Promise<Competitor[]> {
  if (!useExtension.getState().publisher) return list
  const off = usePlanOff.getState().off
  let next = list.map((c) => ({ ...c }))
  const sited = next.filter((c) => c.status !== 'pendiente' && /^https?:/.test(c.url || '') && !/(facebook|instagram|tiktok|t\.me)\./.test(c.url || ''))
  const idx = (id: string) => next.findIndex((x) => x.id === id)
  // 1) mapa del sitio
  if (versionAtLeast(useExtension.getState().publisher, SITEMAP_EXT_VERSION)) {
    const due = sited.filter((c) => off || now - (c.sitemapAt || 0) > 30 * 864e5).sort((a, b) => (a.sitemapAt || 0) - (b.sitemapAt || 0)).slice(0, 6)
    if (due.length) {
      step(`Leyendo el mapa del sitio de ${due.length} competidor${due.length === 1 ? '' : 'es'}…`)
      const got = await readSitesJob(due.map((c) => ({ key: 'sm:' + c.id, urls: SITEMAP_PATHS.map((p) => new URL(c.url).origin + p), per: SITEMAP_PATHS.length })), step)
      const res = new Map(due.map((c) => [c.id, fromSitemap(got.find((x) => x.key === 'sm:' + c.id)?.pages.map((p) => p.text).join('\n') || '', c.url)]))
      // mapas dentro del mapa (índices): los de productos y categorías
      const kids = due.filter((c) => res.get(c.id)!.children.length && !res.get(c.id)!.products.length)
      if (kids.length) {
        const got2 = await readSitesJob(kids.map((c) => ({ key: 'sm2:' + c.id, urls: res.get(c.id)!.children, per: res.get(c.id)!.children.length })), step)
        kids.forEach((c) => { const r2 = fromSitemap(got2.find((x) => x.key === 'sm2:' + c.id)?.pages.map((p) => p.text).join('\n') || '', c.url); res.set(c.id, { children: [], catalog: [...res.get(c.id)!.catalog, ...r2.catalog].slice(0, 5), products: r2.products }) })
      }
      due.forEach((c) => {
        const i = idx(c.id), r = res.get(c.id)!, read = !!got.find((x) => x.key === 'sm:' + c.id)?.pages.length
        next[i] = withDiag({ ...next[i], sitemapAt: now, comboUrls: r.products.length ? r.products : next[i].comboUrls, catalogUrls: mergeCatalog(next[i], r.catalog) },
          [{ key: 'sitemap', status: r.products.length || r.catalog.length ? 'ok' : read ? 'vacio' : 'noexiste', note: r.products.length || r.catalog.length ? `${r.products.length} página${r.products.length === 1 ? '' : 's'} de combos y ${r.catalog.length} categoría${r.catalog.length === 1 ? '' : 's'}` : read ? 'El mapa del sitio no tiene páginas de combos' : 'No tiene mapa del sitio (sitemap.xml)' }], now)
      })
    }
  }
  // 2) página de cada combo: primero a quien le faltan más
  const plan = next.filter((c) => sited.some((x) => x.id === c.id) && !(c.manual || []).includes('combos'))
    .map((c) => ({ c, urls: detailTargets(c, off ? 24 : 10, now) })).filter((x) => x.urls.length)
    .sort((a, b) => b.urls.length - a.urls.length)
  let left = off ? 120 : 30
  const jobs: { id: string; urls: string[] }[] = []
  plan.forEach((p) => { const u = p.urls.slice(0, left); left -= u.length; if (u.length) jobs.push({ id: p.c.id, urls: u }) })
  if (!jobs.length) return next
  step(`Leyendo la página de ${jobs.reduce((a, j) => a + j.urls.length, 0)} combos…`)
  const sites = jobs.flatMap((j) => Array.from({ length: Math.ceil(j.urls.length / 6) }, (_, k) => ({ key: `d:${j.id}:${k}`, urls: j.urls.slice(k * 6, k * 6 + 6), per: Math.min(6, j.urls.length - k * 6) })))
  const got = await readSitesJob(sites, step)
  jobs.forEach((j) => {
    const pages = got.filter((x) => x.key.startsWith(`d:${j.id}:`)).flatMap((x) => x.pages || [])
    const byKey = new Map(pages.map((p) => [urlKey(p.url), p]))
    const read = j.urls.map((u) => { const p = byKey.get(urlKey(u)); return p ? { url: u, ...readComboPage(p) } : { url: u, ok: false as const } })
    const i = idx(j.id), c = next[i]
    const comboPages = rememberPages(c.comboPages, read.some((r) => r.ok) ? read : [], now)
    const combos = applyDetails(c.combos || [], comboPages, now)
    const n = read.filter((r) => 'c' in r && r.c || 'more' in r && r.more?.length).length, full = read.filter((r) => 'c' in r && r.c && r.c.items.length >= 2).length
    next[i] = withDiag({ ...c, comboPages, combos, comboLog: logCombos(c.comboLog, combos, now) },
      [{ key: 'detail', status: n ? 'ok' : read.some((r) => r.ok) ? 'vacio' : 'error', note: n ? `${n} de ${j.urls.length} página${j.urls.length === 1 ? '' : 's'} leída${j.urls.length === 1 ? '' : 's'} · ${full} con su contenido` : read.some((r) => r.ok) ? 'Sus páginas de combos no muestran contenido ni precio' : 'No se pudieron leer las páginas de sus combos' }], now)
  })
  return next
}

/** Páginas de combos de la ficha: primero las que indicó el usuario, después las encontradas (como mucho 5). */
export function mergeCatalog(c: Pick<Competitor, 'catalogUrls' | 'manual'>, found: string[]) {
  const key = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').toLowerCase()
  const out: string[] = []
  ;[...(c.catalogUrls || []), ...found].forEach((u) => { if (u && !isArticleUrl(u) && !out.some((x) => key(x) === key(u))) out.push(u) })
  return out.slice(0, 5)
}
/** Logo del sitio (su icono) si aún no tiene el de su red social. */
const siteLogo = (c: Pick<Competitor, 'logo' | 'logoFrom'>, ps: SitePage[]) => {
  if (c.logoFrom === 'red' && c.logo) return {}
  const icon = (ps[0] as SitePage & { meta?: { icon?: string } } | undefined)?.meta?.icon
  return /^https?:\/\//.test(icon || '') ? { logo: icon, logoFrom: 'sitio' as const } : {}
}
/** Direcciones que se leen de su sitio: la portada primero (es la que se mide), después sus páginas de combos. */
/** Páginas de preguntas frecuentes o de formas de pago entre las leídas (para leerlas siempre). */
const FAQ_RE = /pregunta|faq|frecuente|formas?-de-pago|metodos?-de-pago|como-comprar|como-pagar/i
export const infoPagesOf = (ps: SitePage[], prev: string[] = []) => [...new Set([...prev, ...ps.map((p) => p.url).filter((u) => FAQ_RE.test(u))])].slice(0, 3)
/** Lo que se lee de su sitio: portada, páginas de combos y su página de preguntas frecuentes o formas de pago. */
const siteSeeds = (c: Pick<Competitor, 'url' | 'catalogUrls' | 'infoUrls'>) => [...new Set([c.url, ...(c.catalogUrls || []).filter((u) => !isArticleUrl(u)), ...(c.infoUrls || []).slice(0, 1)].filter((u): u is string => !!u && /^https?:/.test(u)))]

/** Lo que devuelve la extensión por cada sitio: sus páginas y, si se pidió, el catálogo de la tienda (extensión 2.7.0+). */
type SiteResult = { key: string; pages: SitePage[]; store?: string; products?: StoreProduct[] }
/** Páginas de un sitio con el catálogo de su tienda en la primera (así lo usa todo lo que lee páginas). */
export const resultPages = (x?: SiteResult | null): SitePage[] => {
  if (!x) return []
  const ps = x.pages || []
  if (!x.products?.length) return ps
  return ps.length ? [{ ...ps[0], products: x.products }, ...ps.slice(1)] : [{ url: x.products[0].url, title: '', text: '', products: x.products }]
}
const resultsOf = (rs: { ok?: boolean; sites?: unknown } | null | undefined) => new Map(((rs?.ok ? (rs.sites as SiteResult[]) : []) || []).map((x) => [x.key, x]))
const FAQ_URL = /pregunta|faq|frecuente|formas?-de-pago|metodos?-de-pago|pagos?|como-comprar|como-pagar|envios?|entregas?|ayuda|help|shipping/i
/** «Leída /en/preguntas-frecuentes · 15 preguntas (cobertura, plazos, pagos…)». */
export const faqNote = (f: FaqInfo) => `Leída ${(() => { try { return new URL(f.urls[0]).pathname } catch { return f.urls[0] } })()} · ${f.items.length} preguntas (${[...new Set(f.items.map((x) => x.topic).filter((t) => t !== 'otros'))].slice(0, 5).map((t) => TOPIC_LABEL[t].split(' (')[0].toLowerCase()).join(', ')}).`

/**
 * Preguntas frecuentes de la marca y de la competencia, sin indicar la página: primero las de las páginas leídas en
 * esta actualización (el sitio enlaza su página de preguntas frecuentes); si no estaban y les toca (cada semana sin
 * encontrarlas, cada mes si ya se tienen), su página guardada o, si no hay, las direcciones habituales
 * (/preguntas-frecuentes, /faq, /ayuda…).
 */
export async function readFaqs(o: { brand?: { url: string; profile: BrandProfile; pages: SitePage[] }; competitors: Competitor[]; pagesOf: (id: string) => SitePage[]; max?: number }, step: (s: string, pct?: number) => void) {
  const now = Date.now()
  const res = { brand: null as null | { info: FaqInfo | null; pages: SitePage[]; tried: boolean }, comps: new Map<string, { info: FaqInfo | null; tried: boolean }>() }
  type T = { id: string; origin: string; urls: string[] }
  const todo: T[] = []
  const originOf = (u: string) => { try { return new URL(u).origin } catch { return '' } }
  if (o.brand && /^https?:/.test(o.brand.url)) {
    const b = o.brand, info = faqFromPages(b.pages, now)
    if (info) res.brand = { info, pages: [], tried: true }
    else if (now - Math.max(b.profile.faq?.at || 0, b.profile.faqTriedAt || 0) >= 7 * 864e5 || usePlanOff.getState().off) todo.push({ id: 'brand', origin: originOf(b.url), urls: (b.profile.faq?.urls || []).filter((u) => FAQ_URL_RE.test(u)) })
  }
  let n = 0
  o.competitors.filter((c) => /^https?:/.test(c.url || '') && c.status !== 'pendiente').forEach((c) => {
    const info = faqFromPages(o.pagesOf(c.id), now)
    if (info) { res.comps.set(c.id, { info, tried: true }); return }
    if (isDue(c, 'faq', now) && n < (o.max ?? 8)) { n++; todo.push({ id: c.id, origin: originOf(c.url!), urls: [...new Set([...(c.faq?.urls || []), ...(c.infoUrls || [])])].filter((u) => FAQ_URL_RE.test(u)).slice(0, 3) }) }
  })
  if (todo.length) {
    step(`Leyendo las preguntas frecuentes de ${todo.length} sitio${todo.length === 1 ? '' : 's'}…`, 80)
    // su página guardada (si la hay) o una por dirección habitual
    const sites = todo.flatMap((t) => (t.urls.length ? [{ key: `f:${t.id}:0`, urls: t.urls, per: t.urls.length }] : FAQ_PATHS.map((p, i) => ({ key: `f:${t.id}:${i}`, urls: [t.origin + p], per: 1 }))))
    const got: { key: string; pages: SitePage[] }[] = []
    for (let i = 0; i < sites.length; i += 24) {
      const rs = await publisherCommandRetry('sites', { sites: sites.slice(i, i + 24), perSite: 1 }, 6 * 60_000, (msg) => step(msg)).catch(() => null)
      got.push(...((rs?.ok ? (rs.sites as { key: string; pages: SitePage[] }[]) : []) || []))
    }
    todo.forEach((t) => {
      const ps = got.filter((x) => x.key.startsWith(`f:${t.id}:`)).flatMap((x) => x.pages || [])
      const info = faqFromPages(ps, now)
      if (t.id === 'brand') res.brand = { info, pages: info ? ps.filter((p) => info.urls.includes(p.url)) : [], tried: true }
      else res.comps.set(t.id, { info, tried: true })
    })
  }
  return res
}

/**
 * Diagnóstico de la lectura de su sitio: si se pudo leer, el catálogo de la tienda, los combos y la página de preguntas
 * frecuentes o pagos.
 */
export function siteDiag(c: Competitor, x: SiteResult | undefined, tried: boolean): Omit<DiagStep, 'at'>[] {
  if (!tried) return []
  const ps = resultPages(x)
  const out: Omit<DiagStep, 'at'>[] = []
  // (sitio bloqueado o sin texto: sus combos se toman de sus publicaciones y de Telegram en el análisis)
  if (!ps.some((p) => p.text)) out.push({ key: 'site', status: x ? 'bloqueado' : 'error', note: x ? 'El sitio no devolvió texto (protegido o página en blanco): sus combos se toman de sus redes y de Telegram.' : 'No se pudo leer su sitio (no responde, lo bloquea o no se dio permiso): sus combos se toman de sus redes y de Telegram.' })
  else out.push({ key: 'site', status: 'ok', note: `${ps.filter((p) => p.text).length} página${ps.filter((p) => p.text).length === 1 ? '' : 's'} leída${ps.filter((p) => p.text).length === 1 ? '' : 's'}.` })
  if (x?.store) { const n = structuredCombos(x.products || []).length; out.push({ key: 'catalog', status: n ? 'ok' : 'vacio', note: `Tienda ${x.store === 'shopify' ? 'Shopify' : 'WooCommerce'}: ${x.products?.length || 0} productos, ${n} combo${n === 1 ? '' : 's'}.` }) }
  const combos = combosOf(ps)
  if (ps.some((p) => p.text) || x?.store) out.push(combos.length ? { key: 'combos', status: 'ok', note: `${combos.length} combo${combos.length === 1 ? '' : 's'} con precio.` } : { key: 'combos', status: 'vacio', note: 'Ninguna página leída tiene combos con precio.' })
  const fi = faqFromPages(ps)
  const faq = fi ? ps.find((p) => p.url === fi.urls[0]) : ps.find((p) => FAQ_URL.test(p.url))
  if (fi && faq) out.push({ key: 'faq', status: 'ok', note: faqNote(fi) })
  else if (faq) out.push({ key: 'faq', status: 'ok', note: `Leída ${(() => { try { return new URL(faq.url).pathname } catch { return faq.url } })()}${c.payments.length ? ` · Pagos: ${c.payments.slice(0, 4).join(', ')}` : ''}.` })
  else if (ps.some((p) => p.text) && !(c.infoUrls || []).length) out.push({ key: 'faq', status: 'vacio', note: 'No se encontró su página de preguntas frecuentes o formas de pago.' })
  return out
}

/** Mezcla en la ficha lo encontrado en Google (resultados) y en su sitio (páginas), sin tocar lo corregido a mano. */
export function mergeFound(c: Competitor, hs: SearchHit[], ps: SitePage[]): Competitor {
  const docs: SitePage[] = [...ps, ...hs.map((h) => ({ url: h.url, title: h.title, text: h.snippet }))]
  const all = docs.map((d) => d.title + '\n' + d.text).join('\n')
  const prof = profileFromSite(docs), man = new Set(c.manual || [])
  const items = pricedItems(ps.map((p) => p.text).join('\n') + '\n' + hs.filter((h) => !/trustpilot|review/i.test(h.url)).map((h) => h.snippet).join('\n'))
  const revHit = hs.find((h) => /trustpilot|google\.|reviews?|opiniones/i.test(h.url + ' ' + h.title) && ratingIn(h.title + ' ' + h.snippet) != null)
  const rating = revHit ? ratingIn(revHit.title + ' ' + revHit.snippet) : ratingIn(all)
  return {
    ...c,
    // sus páginas de combos: las indicadas por el usuario y las encontradas en su sitio
    catalogUrls: mergeCatalog(c, comboPagesOf(ps, c.url)),
    infoUrls: infoPagesOf(ps, c.infoUrls),
    ...siteLogo(c, ps),
    // sus redes sociales: los enlaces de su sitio y de su ficha
    socials: siteProfiles({ ...c, socials: profilesFrom(c.refUrls || [], c.socials || []) }, ps.flatMap((p) => p.social || [])), ...(ps.length ? { socialSiteAt: Date.now() } : {}),
    provinces: man.has('provinces') ? c.provinces : PROVINCES.filter((x) => c.provinces.includes(x) || prof.coverage[x]),
    payments: man.has('payments') ? c.payments : [...new Set([...c.payments, ...prof.payments])],
    deliveryHours: man.has('deliveryHours') || c.deliveryHours ? c.deliveryHours : prof.deliveryHours,
    // lo leído de nuevo en su sitio sustituye a lo leído antes (así se corrigen nombres de producto mal cortados)
    prices: man.has('prices') ? c.prices : ((keep) => [...keep, ...items.filter((x) => !keep.some((y) => Math.abs(y.price - x.price) < 0.01)).map((x) => ({ product: x.product, price: x.price, currency: x.currency, note: 'Publicado en su sitio' }))].slice(0, 8))(items.length ? c.prices.filter((y) => y.note !== 'Publicado en su sitio') : c.prices),
    rating: man.has('rating') || c.rating != null ? c.rating : rating,
    reputation: man.has('reputation') ? c.reputation : [...new Set([c.reputation, revHit ? `Reseñas: ${host(revHit.url)}${rating != null ? ` (${rating}/5)` : ''}` : ''].filter(Boolean))].join(' · ').slice(0, 300),
    url: c.url || (hs[0] ? (() => { try { return new URL(hs[0].url).origin } catch { return '' } })() : ''),
    // con su sitio leído de nuevo, sus combos se rehacen (así desaparecen los leídos mal antes, p. ej. un descuento)
    combos: man.has('combos') ? c.combos : ps.length ? combosOf(docs) : combosOf(docs, c.combos || []),
    lastSeen: Date.now(),
  }
}

/**
 * Búsquedas dentro de su sitio para lo que sigue faltando después de leerlo: «site:dominio combos» si no se encontraron
 * combos y «site:dominio preguntas frecuentes OR formas de pago OR envíos» si no se encontraron sus formas de pago.
 * Mucho más preciso que probar direcciones a ciegas: Google conoce las páginas aunque el menú no las enlace.
 */
export function siteQueries(c: Pick<Competitor, 'url' | 'combos' | 'payments' | 'manual'>) {
  const d = /^https?:/.test(c.url || '') ? rootDomain(host(c.url)) : ''
  if (!d || NOT_BUSINESS.test(d + '.')) return []
  const man = new Set(c.manual || []), out: { kind: 'combos' | 'info'; q: string }[] = []
  if (!man.has('combos') && !(c.combos || []).length) out.push({ kind: 'combos', q: `site:${d} combos` })
  if (!man.has('payments') && !c.payments.length) out.push({ kind: 'info', q: `site:${d} preguntas frecuentes OR formas de pago OR envíos` })
  return out
}
/** Busca dentro del sitio de cada competidor lo que le falta, lee las páginas encontradas y devuelve las fichas actualizadas. */
export async function searchInSites(list: Competitor[], step: (s: string, pct?: number) => void, maxQueries = 6): Promise<Competitor[]> {
  const asks = list.flatMap((c) => siteQueries(c).map((x) => ({ c, ...x }))).slice(0, maxQueries)
  if (!asks.length) return []
  const who = [...new Set(asks.map((a) => a.c))]
  step(`Buscando en Google dentro del sitio de ${who.length} competidor${who.length === 1 ? '' : 'es'}…`)
  const r = await publisherCommandRetry('search', { queries: asks.map((a) => a.q), parallel: 1, delay: [2500, 5000], pages: 1 }, 6 * 60_000, (msg) => step(msg))
  const hits = (r.results as SearchHit[]) || []
  const found = new Map<string, string[]>()
  asks.forEach((a) => {
    const d = rootDomain(host(a.c.url)), known = new Set([...(a.c.catalogUrls || []), ...(a.c.infoUrls || []), a.c.url].map((u) => (u || '').replace(/\/$/, '')))
    const urls = hits.filter((h) => h.query === a.q && rootDomain(host(h.url)) === d && !known.has(h.url.replace(/\/$/, '')))
      .map((h) => h.url.split('#')[0]).filter((u) => (a.kind === 'combos' ? /combo|oferta|paquete|jaba|canasta|cesta|categor|category|collection|tienda|shop/i : FAQ_URL).test(u))
    found.set(a.c.id, [...new Set([...(found.get(a.c.id) || []), ...urls.slice(0, 3)])])
  })
  const toRead = who.filter((c) => found.get(c.id)?.length)
  let res = new Map<string, SiteResult>()
  if (toRead.length) {
    step(`Leyendo ${toRead.length === 1 ? 'las páginas encontradas' : `las páginas encontradas de ${toRead.length} competidores`} dentro de su sitio…`)
    const rs = await publisherCommandRetry('sites', { sites: toRead.map((c) => ({ key: c.id, urls: found.get(c.id)!.slice(0, 4), per: Math.min(4, found.get(c.id)!.length) })), province: region(), perSite: 4 }, 6 * 60_000, (msg) => step(msg)).catch(() => null)
    res = resultsOf(rs)
  }
  return who.map((c) => {
    const ps = resultPages(res.get(c.id)).filter((p) => p.text)
    const urls = found.get(c.id) || []
    let n: Competitor = c
    if (ps.length) {
      const prof = profileFromSite(ps), man = new Set(c.manual || [])
      const combos = (c.combos || []).length || man.has('combos') ? c.combos : combosOf(ps)
      n = { ...c, combos,
        payments: man.has('payments') ? c.payments : [...new Set([...c.payments, ...prof.payments])],
        provinces: man.has('provinces') ? c.provinces : PROVINCES.filter((x) => c.provinces.includes(x) || prof.coverage[x]),
        deliveryHours: man.has('deliveryHours') || c.deliveryHours ? c.deliveryHours : prof.deliveryHours,
        catalogUrls: mergeCatalog(c, comboPagesOf(ps, c.url)), infoUrls: [...new Set([...(c.infoUrls || []), ...ps.map((p) => p.url).filter((u) => FAQ_URL.test(u))])].slice(0, 3) }
    }
    const got = [(n.combos || []).length > (c.combos || []).length ? `${(n.combos || []).length} combos` : '', n.payments.length > c.payments.length ? `pagos: ${n.payments.slice(0, 4).join(', ')}` : ''].filter(Boolean)
    const paths = urls.map((u) => { try { return new URL(u).pathname } catch { return u } }).slice(0, 3).join(', ')
    const st: Omit<DiagStep, 'at'> = r.blocked && !hits.length ? { key: 'siteSearch', status: 'bloqueado', note: 'Google pidió verificación; se reintentará.' }
      : !urls.length ? { key: 'siteSearch', status: 'vacio', note: `Google no encontró en su sitio páginas de ${siteQueries(c).map((x) => (x.kind === 'combos' ? 'combos' : 'pagos o envíos')).join(' ni de ')}.` }
      : { key: 'siteSearch', status: got.length ? 'ok' : 'vacio', note: `Encontradas: ${paths}${got.length ? ` · ${got.join(' · ')}` : ' (sin datos nuevos)'}.` }
    return withDiag(markRead(n, r.blocked && !hits.length ? [] : ['siteSearch']), [st])
  })
}

/**
 * Busca de nuevo un competidor concreto con los datos de su ficha (nombre, otros nombres y enlace): una búsqueda
 * por nombre (como mucho 3), su sitio si no se conocía, y la lectura de sus páginas de combos y precios.
 */
/** Señales de la portada de su propio sitio (no de una red social ni de otra web que hable de él). */
function siteAuditOf(pages: SitePage[], urls: (string | undefined)[]) {
  const doms = urls.filter(Boolean).map((u) => rootDomain(host(u!))).filter((d) => d && !NOT_BUSINESS.test(d + '.'))
  return pages.map((p) => p.audit).find((a) => a && doms.includes(rootDomain(host(a.url)))) || null
}

/**
 * Dominios probables del sitio de un competidor a partir de su nombre («La Bodega del Chago» → labodegadelchago.com,
 * bodegadelchago.com…). Google no siempre los devuelve; se prueban leyendo la portada y solo valen si nombran al competidor.
 */
export function guessDomains(c: Pick<Competitor, 'name' | 'aliases'>) {
  const out: string[] = []
  ;[c.name, ...c.aliases].slice(0, 3).forEach((n) => {
    const base = normL(n).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim()
    if (!base) return
    const words = base.split(' '), noArt = words[0] && /^(la|el|los|las)$/.test(words[0]) ? words.slice(1) : words
    const slugs = [...new Set([words.join(''), noArt.join(''), noArt.join('-')])].filter((s) => s.length >= 6 && s.length <= 40)
    slugs.forEach((s) => ['com', 'net', 'shop', 'store'].forEach((tld) => out.push(`https://${s}.${tld}/`)))
  })
  return [...new Set(out)].slice(0, 8)
}
/** ¿La página es del competidor? (su nombre, sin espacios, aparece en el título o al principio del texto) */
const pageOf = (c: Pick<Competitor, 'name' | 'aliases'>, p: SitePage) => { const flat = (x: string) => normL(x).replace(/[^a-z0-9]/g, ''); const t = flat(p.title + ' ' + p.text.slice(0, 3000)); return [c.name, ...c.aliases].some((n) => { const f = flat(n).replace(/^(la|el|los|las)/, ''); return f.length >= 5 && t.includes(f) }) }
/** ¿Responde el dominio? (petición sin CORS: falla si el dominio no existe o no contesta) */
export async function reachable(url: string, ms = 6000) {
  try { await fetch(url, { mode: 'no-cors', cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(ms) }); return true } catch { return false }
}
/** Prueba los dominios probables y devuelve el primero que es del competidor (con sus páginas). */
async function findOwnSite(c: Competitor, step: (s: string, pct?: number) => void): Promise<{ url: string; pages: SitePage[] } | null> {
  // primero se comprueba desde la app qué dominios existen (sin permisos: una petición opaca); solo esos se leen con la extensión,
  // así no se pide permiso para dominios que no existen
  const urls = (await Promise.all(guessDomains(c).map(async (u) => ((await reachable(u)) ? u : '')))).filter(Boolean).slice(0, 3)
  if (!urls.length) return null
  step(`Probando el sitio propio de ${c.name}…`)
  const rs = await publisherCommandRetry('sites', { sites: urls.map((u) => ({ key: u, urls: [u], per: 1 })), perSite: 1 }, 3 * 60_000, (msg) => step(msg))
  if (!rs.ok) return null
  for (const x of (rs.sites as { key: string; pages: SitePage[] }[]) || []) {
    const p = (x.pages || []).find((pg) => pageOf(c, pg))
    if (p) { try { return { url: new URL(p.url).origin, pages: x.pages } } catch { /* */ } }
  }
  return null
}

export async function researchCompetitor(c: Competitor, onStep?: (s: string, pct?: number) => void): Promise<{ competitor: Competitor; hits: number; pages: number; error: string }> {
  const step = onStep || (() => {})
  if (!useExtension.getState().publisher) return { competitor: c, hits: 0, pages: 0, error: 'La búsqueda en Internet necesita la extensión de Chrome.' }
  const names = [...new Set([c.name, ...c.aliases].map((x) => x.trim()).filter((x) => x.length >= 3))].slice(0, 3)
  const queries = names.map((n, i) => (i === 0 ? (aiReady() ? `¿Qué combos de comida vende ${n} para enviar a Cuba, a qué precio, con qué formas de pago y plazo de entrega, y qué opinan sus clientes?` : `"${n}" combos precios contenido libras Zelle opiniones`) : `"${n}" combos Cuba`))
  step(`Buscando «${c.name}» en Internet…`, 5)
  const offP = onPublisherProgress((t) => { const m = t.match(/\((\d+) de (\d+)\)/); if (t) step(t, m ? 5 + (45 * (+m[1] - 1)) / +m[2] : undefined) })
  let r: Awaited<ReturnType<typeof publisherCommand>>
  try { r = await publisherCommandRetry('search', { queries, parallel: 1, delay: [2500, 5000] }, 5 * 60_000, (msg) => step(msg)) } finally { offP() }
  const all = (r.results as SearchHit[]) || []
  const keys = names.map((n) => normL(n)), flat = (x: string) => normL(x).replace(/[^a-z0-9]/g, '')
  const refs = (c.refUrls || []).filter((u) => /^https?:\/\//.test(u))
  const doms = [...new Set([c.url, ...refs].filter(Boolean).map((u) => rootDomain(host(u))).filter((d) => d && !/^(facebook|fb|instagram|tiktok)\./.test(d)))]
  // resultados que hablan de él: sus dominios (enlace y referencias), o su nombre en el título o el fragmento
  const hs = all.filter((h) => doms.includes(rootDomain(host(h.url))) || keys.some((k) => normL(h.title + ' ' + h.snippet).includes(k)) || names.some((n) => flat(host(h.url)).includes(flat(n)) && flat(n).length >= 5))
  // su sitio: el enlace de la ficha o un dominio con su nombre que no sea una red ni un directorio
  let url = c.url
  // sin enlace: la primera referencia que no sea una red social
  if (!url) { const ref = refs.find((u) => !NOT_BUSINESS.test(rootDomain(host(u)) + '.')); if (ref) { try { url = new URL(ref).origin } catch { /* */ } } }
  if (!url) { const own = hs.find((h) => !NOT_BUSINESS.test(rootDomain(host(h.url)) + '.') && names.some((n) => flat(host(h.url)).includes(flat(n).slice(0, 8)))); if (own) { try { url = new URL(own.url).origin } catch { /* */ } } }
  // Google no lo devolvió: se prueban los dominios con su nombre (labodegadelchago.com…)
  if (!url) { const own = await findOwnSite(c, step); if (own) url = own.url }
  let ps: SitePage[] = []
  // sin página de combos conocida: se prueban las direcciones habituales de su sitio
  let catalogUrls = c.catalogUrls
  if (url && !(catalogUrls || []).length && !refs.some((u) => /combo/i.test(u))) {
    const pr = await probeComboPages([{ ...c, url, combosProbedAt: 0 }], step).catch(() => null)
    const f = pr?.get(c.id) || []
    if (f.length) catalogUrls = f
  }
  // primero las referencias (tal cual, incluidas páginas de Facebook o dinámicas: se abren en una pestaña), luego su sitio
  const sites = [
    ...(refs.length ? [{ key: 'ref', urls: refs.slice(0, 6), per: Math.min(8, refs.length + 2), render: true }] : []),
    // su sitio: la portada, sus páginas de combos (las indicadas y las encontradas antes) y las páginas de los resultados
    ...(url ? [{ key: 'site', urls: [...new Set([...siteSeeds({ url, catalogUrls, infoUrls: c.infoUrls }), ...hs.filter((h) => rootDomain(host(h.url)) === rootDomain(host(url))).map((h) => h.url)])].slice(0, 6), per: 6, store: true }] : []),
  ]
  let res = new Map<string, SiteResult>()
  if (sites.length) {
    step(refs.length ? `Leyendo las direcciones de referencia de ${c.name}…` : `Leyendo el sitio de ${c.name}…`, 60)
    const rs = await publisherCommandRetry('sites', { sites, province: region(), perSite: 5 }, 6 * 60_000, (msg) => step(msg))
    res = resultsOf(rs)
    ps = [...res.values()].flatMap((x) => resultPages(x))
  }
  step('Actualizando la ficha…', 90)
  const site = siteAuditOf(ps, [url])
  let competitor = hs.length || ps.length ? { ...mergeFound({ ...c, url, catalogUrls, combosProbedAt: catalogUrls !== c.catalogUrls ? Date.now() : c.combosProbedAt }, hs, ps), ...(site ? { site } : {}) } : { ...c, url }
  // sus preguntas frecuentes: de lo leído o, si no estaban, de su página guardada o las direcciones habituales
  if (url) {
    const fr = await readFaqs({ competitors: [{ ...competitor, status: 'confirmado', reads: { ...(competitor.reads || {}), faq: 0 } }], pagesOf: () => ps }, step).catch(() => null)
    const f = fr?.comps.get(c.id)
    if (f?.info) competitor = withDiag(markRead(applyFaq(competitor, f.info), ['faq']), [{ key: 'faq', status: 'ok', note: faqNote(f.info) }])
    else if (f) competitor = markRead(competitor, ['faq'])
  }
  // diagnóstico: búsqueda por su nombre y lectura de su sitio
  competitor = withDiag(markRead(competitor, url ? ['deep', 'site'] : ['deep']), [
    r.ok ? { key: 'deep', status: hs.length ? 'ok' : 'vacio', note: hs.length ? `${hs.length} resultado${hs.length === 1 ? '' : 's'} en Google con su nombre.` : 'Google no devolvió resultados con su nombre.' } : { key: 'deep', status: r.blocked ? 'bloqueado' : 'error', note: String(r.error || 'No se pudo buscar en Google.').slice(0, 140) },
    ...(url ? siteDiag(competitor, res.get('site'), true) : [{ key: 'site' as const, status: 'noexiste' as const, note: 'No se encontró su sitio web (ni en Google ni con dominios de su nombre).' }]),
  ])
  // lo que sigue faltando (combos o formas de pago): búsqueda dentro de su sitio
  if (url && !r.blocked && siteQueries(competitor).length) {
    step('Buscando lo que falta dentro de su sitio…', 93)
    const [upd] = await searchInSites([competitor], step, 2).catch(() => [])
    if (upd) competitor = upd
  }
  return { competitor, hits: hs.length, pages: ps.length, error: r.ok ? (hs.length || ps.length ? '' : 'El buscador no devolvió resultados sobre este competidor.') : String(r.error || 'No se pudo buscar en Google.') }
}

/**
 * Investigación en profundidad de los competidores principales (hasta 5): una búsqueda en Google por cada uno
 * («"Fagales Market" combos precios Zelle opiniones») y la lectura de sus páginas de combos y precios. Rellena
 * precios con su producto, pagos, plazos, provincias y la calificación de sus reseñas (sin tocar lo corregido).
 */
async function deepen(list: Competitor[], step: (s: string, pct?: number) => void): Promise<{ list: Competitor[]; deepened: string[] }> {
  // según el plan: a quien le faltan datos que da esta búsqueda (sitio, precios, pagos, combos) y, después, el que hace
  // más tiempo que no se busca (cada 7 días si le faltan datos, cada 30 si no)
  const targets = planFor(list.filter((c) => c.status !== 'pendiente' || c.source === 'web'), 'deep', 5)
  if (!targets.length) return { list, deepened: [] }
  // (una pregunta al modo IA de Google: junta precios, pagos, plazos y opiniones; si no responde, va como búsqueda normal)
  const qOf = (c: Competitor) => (aiReady() ? `¿Qué combos de comida vende ${c.name} para enviar a Cuba, a qué precio, con qué formas de pago y plazo de entrega, y qué opinan sus clientes?` : `"${c.name}" combos precios contenido libras Zelle opiniones`)
  step(`Buscando en Internet datos de ${targets.length} competidor${targets.length === 1 ? '' : 'es'}…`, 92)
  const r = await publisherCommandRetry('search', { queries: targets.map(qOf), parallel: 1, delay: [2500, 5000] }, 8 * 60_000, (msg) => step(msg))
  const hits = ((r.results as SearchHit[]) || [])
  // sin sitio y sin resultados con su dominio: se prueban los dominios con su nombre
  for (const [i, c] of targets.entries()) {
    if (c.url || c.refUrls?.length) continue
    const own = await findOwnSite(c, step).catch(() => null)
    if (own) targets[i] = { ...c, url: own.url }
  }
  list = list.map((c) => targets.find((t) => t.id === c.id) || c)
  const domOf = (c: Competitor) => (c.url ? rootDomain(host(c.url)) : '')
  const mine = (c: Competitor) => hits.filter((h) => h.query === qOf(c) && ((domOf(c) && rootDomain(host(h.url)) === domOf(c)) || normL(h.title + ' ' + h.snippet).includes(normL(c.name))))
  // páginas de combos/precios de su sitio (de los resultados o la portada)
  const sites = targets.filter((c) => c.url || c.refUrls?.length).map((c) => ({ key: c.id, urls: [...new Set([...siteSeeds(c), ...(c.refUrls || []), ...mine(c).filter((h) => domOf(c) && rootDomain(host(h.url)) === domOf(c)).map((h) => h.url)].filter(Boolean))].slice(0, 6), per: 6, render: !!c.refUrls?.length, store: !!c.url }))
  let res = new Map<string, SiteResult>()
  if (sites.length) {
    step('Leyendo las páginas de combos y precios de la competencia…', 95)
    const rs = await publisherCommandRetry('sites', { sites, province: region(), perSite: 5 }, 8 * 60_000, (msg) => step(msg))
    res = resultsOf(rs)
  }
  const deepened: string[] = []
  const out = list.map((c) => {
    if (!targets.includes(c)) return c
    const hs = mine(c), ps = resultPages(res.get(c.id))
    const d: Omit<DiagStep, 'at'> = r.ok || hits.length ? { key: 'deep', status: hs.length ? 'ok' : 'vacio', note: hs.length ? `${hs.length} resultado${hs.length === 1 ? '' : 's'} en Google con su nombre.` : 'Google no devolvió resultados con su nombre.' }
      : { key: 'deep', status: r.blocked ? 'bloqueado' : 'error', note: String(r.error || 'No se pudo buscar en Google.').slice(0, 140) }
    if (!hs.length && !ps.length) return withDiag(r.blocked ? c : markRead(c, ['deep']), [d])
    deepened.push(c.name)
    const site = siteAuditOf(ps, [c.url])
    const n = { ...mergeFound(c, hs, ps), ...(site ? { site } : {}) }
    return withDiag(markRead(n, c.url ? ['deep', 'site'] : ['deep']), [d, ...(c.url ? siteDiag(n, res.get(c.id), true) : [])])
  })
  return { list: out, deepened }
}

/** Consultas sobre la propia marca: su sitio, pagos, envíos y opiniones. */
export const buildBrandQueries = (brand: string, _provinces: readonly Province[]) => [`${brand} combos a domicilio`, `${brand} opiniones`, ...(aiReady() ? [`¿Qué opinan los clientes de ${brand}? Opiniones, reseñas y quejas`] : [])]

/**
 * Investigación en Internet con Google (por medio de la extensión), sin que el usuario indique direcciones:
 *  1. busca la marca y la competencia por provincia;
 *  2. reconoce los sitios de la marca (dominios con su nombre) y lo que otros sitios dicen de ella (reseñas);
 *  3. lee esos sitios y los de los competidores encontrados, con un solo permiso;
 *  4. rellena la ficha de la marca y las de la competencia (las nuevas quedan por confirmar).
 */
export async function researchOnWeb(opts: {
  provinces: readonly Province[]; brand: string; brandKeys: string[]; brandProfile: BrandProfile
  competitors: Competitor[]; ignored: string[]; onStep?: (s: string, pct?: number) => void; maxNew?: number
  /** Tiempo de la actualización: las lecturas opcionales (búsqueda dentro de sus sitios, búsqueda por su nombre) se omiten si se acaba. */
  budget?: { over: (reserveMs?: number) => boolean }
  /**
   * Guarda lo leído hasta ahora (la ficha de la marca y las de la competencia) tras cada fase: si se recarga o se cierra
   * la página, no se pierde y, al reanudar, lo ya leído no se vuelve a leer (cada lectura queda anotada en el plan).
   */
  checkpoint?: (p: { brandProfile?: BrandProfile; competitors?: Competitor[] }) => void
}): Promise<{ brandProfile: BrandProfile; brandFound: string[]; competitors: Competitor[]; found: string[]; refreshed: string[]; blocked: boolean; error: string }> {
  const step = opts.onStep || (() => {})
  const none = { brandProfile: opts.brandProfile, brandFound: [], competitors: opts.competitors, found: [], refreshed: [], blocked: false }
  if (!useExtension.getState().publisher) return { ...none, error: 'La búsqueda en Internet necesita la extensión de Chrome.' }
  // tiendas online parecidas a la marca (unas pocas búsquedas nuevas en cada actualización)
  const done = useCompetition.getState().webQueries || {}
  const pick = pickQueries(similarQueries(opts.brand, opts.brandProfile, opts.provinces), done)
  const bq = buildBrandQueries(opts.brand, opts.provinces), cq = pick.queries
  step('Buscando en Internet tu marca y la competencia…', 2)
  // la extensión avisa «Buscando en Google (2 de 4)…»: de ahí sale el porcentaje de la búsqueda
  const offP = onPublisherProgress((t) => { const m = t.match(/\((\d+) de (\d+)\)/); if (t) step(t, m ? 2 + (50 * (+m[1] - 1)) / +m[2] : undefined) })
  let r: Awaited<ReturnType<typeof publisherCommand>>
  try { r = await publisherCommandRetry('search', { queries: [...bq, ...cq], parallel: 1, delay: [2500, 5000] }, 12 * 60_000, (msg) => step(msg)) } finally { offP() }
  const hits = (r.results as SearchHit[]) || []
  // las búsquedas que dieron resultados quedan anotadas (las demás se repiten en la próxima actualización)
  const ran = new Set(hits.map((h) => h.query))
  if (ran.size) useCompetition.setState((s) => ({ webQueries: Object.fromEntries(Object.entries({ ...(s.webQueries || {}), ...Object.fromEntries(cq.filter((q) => ran.has(q) && !(done[q] && Date.now() - done[q] < 7 * 864e5)).map((q) => [q, Date.now()])) }).filter(([, t]) => Date.now() - t < 60 * 864e5)) }))
  if (!hits.length) return { ...none, blocked: !!r.blocked, error: String(r.error || 'Google no devolvió resultados.') }
  const bk = opts.brandKeys.map((k) => k.replace(/[^a-z0-9]/g, '')).filter((k) => k.length >= 4)
  const isBrandDomain = (d: string) => bk.some((k) => d.replace(/[^a-z0-9]/g, '').includes(k))
  // sitios de la marca: dominios con su nombre que no son redes, noticias ni directorios
  const brandDomains = [...new Set(hits.map((h) => rootDomain(host(h.url))).filter((d) => d && isBrandDomain(d) && !NOT_BUSINESS.test(d + '.')))]
  // el sitio de la marca: el que encuentra Google y, si no aparece, el guardado en su ficha
  const brandOrigins = [...new Set([...brandDomains.map((d) => hits.find((h) => rootDomain(host(h.url)) === d)!).map((h) => { try { return new URL(h.url).origin } catch { return '' } }),
    ...(opts.brandProfile.urls || []).map((u) => { try { return new URL(u).origin } catch { return '' } })].filter(Boolean))]
  // lo que otros sitios dicen de la marca (reseñas, directorios, noticias)
  const mentions = hits.filter((h) => bq.includes(h.query) && !brandDomains.includes(rootDomain(host(h.url))) && bk.some((k) => normL(h.title + ' ' + h.snippet).replace(/[^a-z0-9 ]/g, '').replace(/ /g, '').includes(k)))
  const known = new Map(opts.competitors.map((c) => [host(c.url) && rootDomain(host(c.url)), c]))
  // las más parecidas a la marca primero: aparecen en más búsquedas y sus resultados hablan de lo que ella vende
  const terms = ['combo', 'domicilio', 'cuba', ...topProducts((opts.brandProfile.combos || []).filter((c) => isFoodCombo(c)), 8).map((x) => normL(x.product))]
  const cands = candidatesFrom(hits.filter((h) => cq.includes(h.query)), { brandDomains, brandKeys: opts.brandKeys, ignored: opts.ignored, terms })
  // qué modo aportó cada sitio nuevo (para comparar el modo IA con la búsqueda normal)
  { const modeOf = (d: string) => { const ms = new Set(hits.filter((h) => rootDomain(host(h.url)) === d).map((h) => (h as SearchHit & { mode?: string }).mode || 'normal')); return ms.has('normal') ? 'normal' : 'ai' }
    const fresh = cands.filter((c) => !known.has(c.domain)); recordNewSites({ ai: fresh.filter((c) => modeOf(c.domain) === 'ai').length, normal: fresh.filter((c) => modeOf(c.domain) === 'normal').length }) }
  // un sitio de un competidor que ya existe (aunque con otro nombre: «La Bodega del Chago» ↔ labodegadelchago.com) no
  // crea otra ficha por confirmar: si a su ficha le faltaba el sitio, se le pone
  const owner = (c: WebCandidate) => opts.competitors.find((x) => (host(x.url) && rootDomain(host(x.url)) === c.domain) || isSameCompetitor(x, c.name, c.domain))
  const attach = new Map<string, string>()
  cands.forEach((c) => { const o = owner(c); if (o && !/^https?:/.test(o.url || '') && !attach.has(o.id)) attach.set(o.id, c.url) })
  if (attach.size) opts = { ...opts, competitors: opts.competitors.map((x) => (attach.has(x.id) ? { ...x, url: attach.get(x.id)! } : x)) }
  const fresh = cands.filter((c) => !known.has(c.domain) && !owner(c)).slice(0, opts.maxNew ?? 15)
  // los confirmados con sitio propio (una página cada uno: su portada, para la ficha y la comparativa de sitios)
  // (según el plan: a quien le toca —cada 2 días si le faltan combos, pagos o provincias; cada 7 si no—, primero los
  // que tienen más datos por completar y después los que hace más tiempo que no se leen)
  let withSite = planFor(opts.competitors.filter((c) => c.url && /^https?:/.test(c.url) && c.status !== 'pendiente' && !NOT_BUSINESS.test(rootDomain(host(c.url)) + '.')), 'site', 12)
  // sin página de combos conocida: se prueban las direcciones habituales (…/combos/, …/combos-comida-cuba/…)
  const probed = await probeComboPages(withSite, step).catch(() => new Map<string, string[]>())
  if (probed.size) {
    const upd = (c: Competitor) => (probed.has(c.id) ? { ...c, combosProbedAt: Date.now(), catalogUrls: mergeCatalog(c, probed.get(c.id)!) } : c)
    opts = { ...opts, competitors: opts.competitors.map(upd) }
    withSite = withSite.map(upd)
  }
  const sites = [
    ...(brandOrigins.length || opts.brandProfile.catalogUrls?.length ? [{ key: 'brand', urls: [...brandOrigins.slice(0, 2), ...(opts.brandProfile.catalogUrls || []).slice(0, 4)], per: 8 }] : []),
    ...fresh.map((c) => ({ key: c.domain, urls: [c.url], per: 1 })),
    // los confirmados con sitio: su portada y sus páginas de combos (la extensión sigue primero los enlaces de combos)
    ...withSite.map((c) => ({ key: 'id:' + c.id, urls: siteSeeds(c), per: 4, store: true })),
  ]
  let pages = new Map<string, SitePage[]>(), raw = new Map<string, SiteResult>()
  if (sites.length) {
    step(`Leyendo ${sites.length} sitio${sites.length === 1 ? '' : 's'} encontrado${sites.length === 1 ? '' : 's'}…`, 55)
    // cada sitio leído suma su parte (55 % → 78 %)
    let readN = 0
    const offS = onPublisherProgress((t) => { if (/^Leyendo /.test(t)) { readN++; step(t, 55 + Math.min(23, (23 * readN) / Math.max(1, sites.length * 1.5))) } })
    let rs: Awaited<ReturnType<typeof publisherCommand>>
    try { rs = await publisherCommandRetry('sites', { sites, province: region(), perSite: 2 }, 8 * 60_000, (msg) => step(msg)) } finally { offS() }
    raw = resultsOf(rs)
    pages = new Map([...raw.values()].map((x) => [x.key, resultPages(x)]))
  }
  /* ---- preguntas frecuentes de la marca y de la competencia (sin indicar la página) ---- */
  let faqs: Awaited<ReturnType<typeof readFaqs>> | null = null
  if (!r.blocked && !opts.budget?.over(8 * 60_000)) {
    const bUrl = brandOrigins[0] || opts.brandProfile.urls?.[0] || ''
    faqs = await readFaqs({ brand: bUrl ? { url: bUrl, profile: opts.brandProfile, pages: pages.get('brand') || [] } : undefined, competitors: opts.competitors, pagesOf: (id) => pages.get('id:' + id) || [] }, step).catch(() => null)
    // su página de preguntas frecuentes entra en la ficha de la marca (cobertura por municipios, plazos, pagos…)
    if (faqs?.brand?.pages.length) pages.set('brand', [...(pages.get('brand') || []), ...faqs.brand.pages])
  }
  /* ---- ficha de la marca ---- */
  let brandProfile = opts.brandProfile, brandFound: string[] = []
  const bPages = pages.get('brand') || []
  const bSnips: SitePage[] = hits.filter((h) => bq.includes(h.query) && (brandDomains.includes(rootDomain(host(h.url))) || mentions.includes(h))).map((h) => ({ url: h.url, title: h.title, text: h.snippet }))
  if (bPages.length || bSnips.length) {
    step('Completando la ficha de tu marca…', 92)
    const det = profileFromSite([...bPages, ...bSnips])
    // reseñas: sitios de opiniones que mencionan la marca
    const rev = [...new Set(mentions.map((h) => host(h.url)).filter((x) => /(trustpilot|google|yelp|tripadvisor|scamadviser|sitejabber|reviews?)/.test(x)))]
    if (rev.length) { det.reviews = [det.reviews, ...rev].filter(Boolean).join(', '); det.evidence.reviews = mentions.find((h) => rev.includes(host(h.url)))?.snippet || det.evidence.reviews || '' }
    // el resumen de la IA solo se rehace si cambió lo leído (ahorra una consulta lenta)
    const sig = [...bPages, ...bSnips].map((p) => p.url + ':' + p.text.length).sort().join('|')
    const summary = brandSummary(opts.brandProfile.summary) && opts.brandProfile.sig === sig ? opts.brandProfile.summary : await summarizeBrand([...bPages, ...bSnips], opts.brand, step)
    const { found, evidence, ...profile } = det
    brandFound = found
    const bItems = pricedItems(bPages.map((p) => p.text).join('\n')).map((x) => ({ product: x.product, price: x.price, currency: x.currency, note: 'Publicado en su sitio' }))
    const site = siteAuditOf(bPages, brandOrigins) || opts.brandProfile.site || null
    brandProfile = { ...mergeBrand(opts.brandProfile, { ...profile, ...(summary ? { summary } : {}) }), site, ...(bItems.length && !(opts.brandProfile.manual || []).includes('prices') ? { prices: bItems } : {}), combos: applyDetails(combosOf(bPages), opts.brandProfile.comboPages), sig, urls: brandOrigins.length ? brandOrigins : opts.brandProfile.urls,
      // sus cuentas en redes enlazadas desde su sitio (las indicadas a mano se conservan)
      dia: diaSignals(bPages, site, [...new Set([...(opts.brandProfile.payments || []), ...(profile.payments || [])])], combosOf(bPages).length),
      socials: siteProfiles({ name: opts.brand, aliases: [], url: brandOrigins[0] || opts.brandProfile.urls?.[0] || '', socials: opts.brandProfile.socials || [] }, bPages.flatMap((p) => p.social || [])), evidence, analyzedAt: Date.now(), ...((({ logo }) => (logo ? { logo } : {}))(siteLogo({}, bPages) as { logo?: string })),
      pages: [...bPages.map((p) => ({ url: p.url, title: p.title, chars: p.text.length })), ...mentions.slice(0, 6).map((h) => ({ url: h.url, title: `${h.title} (mención)`, chars: h.snippet.length }))] }
  }
  // (si esta vez no se encontraron, se conservan las de antes)
  if (faqs?.brand) brandProfile = { ...brandProfile, ...(faqs.brand.info ? { faq: faqs.brand.info } : { faqTriedAt: Date.now() }) }
  /* ---- competidores ---- */
  let next = [...opts.competitors]; const found: string[] = [], refreshed: string[] = []
  const verdicts = await classifyAll(fresh.map((c) => ({ c, pages: pages.get(c.domain) || [] })), opts.brand, step)
  for (const c of fresh) {
    const ps = pages.get(c.domain) || []
    const v = verdicts.get(c.domain)!
    if (!v.ok) continue
    const p = profileFromSite(ps.length ? ps : c.hits.map((h) => ({ url: h.url, title: h.title, text: h.snippet })))
    next.push(newCompetitor(v.name, {
      url: c.url, aliases: [c.domain], provinces: PROVINCES.filter((x) => p.coverage[x] || c.provinces.includes(x)), payments: p.payments, deliveryHours: p.deliveryHours,
      prices: [], coverage: Object.entries(p.coverage).map(([k, x]) => `${k}: ${x}`).join('; '), reputation: p.reviews ? `Reseñas: ${p.reviews}` : '',
      model: v.why, source: 'web', status: 'pendiente', detectedAt: Date.now(), lastSeen: Date.now(), mentions: 0,
      combos: combosOf(ps.length ? ps : c.hits.map((h) => ({ url: h.url, title: h.title, text: h.snippet }))), site: siteAuditOf(ps, [c.url]),
      web: { query: c.hits[0]?.query || '', snippet: c.hits[0]?.snippet || '', evidence: p.evidence }, socials: siteProfiles({ name: c.name, aliases: [], url: c.url }, ps.flatMap((x) => x.social || [])), catalogUrls: comboPagesOf(ps, c.url).slice(0, 5), infoUrls: infoPagesOf(ps), ...siteLogo({}, ps),
    }))
    found.push(v.name)
  }
  // tiendas que solo están en redes y que cita el modo IA de Google («Torres Nexus: Ofrece combos…» con su Instagram):
  // quedan por confirmar, con su cuenta (sin sitio web no aparecían como candidatas)
  socialShopsFromAi(hits.filter((h) => cq.includes(h.query) || bq.includes(h.query)), { brandKeys: opts.brandKeys, ignored: opts.ignored, known: next }).forEach((c) => { next.push(c); found.push(c.name) })
  withSite.forEach((c) => {
    const ps = pages.get('id:' + c.id)
    const i = next.findIndex((x) => x.id === c.id)
    if (!ps?.length) { next[i] = withDiag(markRead(next[i], ['site']), siteDiag(next[i], raw.get('id:' + c.id), true)); return }
    // mismas páginas que en la última lectura (y misma versión de la lectura): no se procesa de nuevo
    const sig = pagesSig(ps)
    if (c.siteSig === sig) {
      next[i] = withDiag(markRead({ ...next[i], lastSeen: Date.now(), siteSame: (c.siteSame || 0) + 1 }, ['site']), [{ key: 'site', status: 'ok', note: `Sin cambios desde la última lectura (${ps.length} página${ps.length === 1 ? '' : 's'}): se conservan sus datos` }])
      return
    }
    const p = profileFromSite(ps), man = new Set(c.manual || [])
    next[i] = { ...c, siteSig: sig, siteSame: 0, provinces: man.has('provinces') ? c.provinces : PROVINCES.filter((x) => c.provinces.includes(x) || p.coverage[x]),
      payments: man.has('payments') ? c.payments : [...new Set([...c.payments, ...p.payments])],
      deliveryHours: man.has('deliveryHours') || !p.deliveryHours ? c.deliveryHours : p.deliveryHours, lastSeen: Date.now(), site: siteAuditOf(ps, [c.url]) || c.site || null, socials: siteProfiles(c, ps.flatMap((x) => x.social || [])),
      // sus páginas de combos y sus combos (rehechos con lo leído; lo corregido a mano se respeta)
      catalogUrls: mergeCatalog(c, comboPagesOf(ps, c.url)), infoUrls: infoPagesOf(ps, c.infoUrls), ...siteLogo(c, ps),
      ...(man.has('combos') || !combosOf(ps).length ? {} : (() => { const cs = applyDetails(combosOf(ps), c.comboPages); return { combos: cs, comboLog: logCombos(c.comboLog, cs) } })()) }
    // su sitio visto por el comprador de fuera (diáspora)
    next[i] = { ...next[i], dia: diaSignals(ps, next[i].site, next[i].payments, (next[i].combos || []).length) }
    next[i] = withDiag(markRead(next[i], ['site']), siteDiag(next[i], raw.get('id:' + c.id), true))
    refreshed.push(c.name)
  })
  // sus preguntas frecuentes: cobertura, pagos y plazo salen de ellas (lo corregido a mano se respeta)
  faqs?.comps.forEach((f, id) => {
    const i = next.findIndex((x) => x.id === id)
    if (i < 0) return
    next[i] = f.info ? withDiag(markRead(applyFaq(next[i], f.info), ['faq']), [{ key: 'faq', status: 'ok', note: faqNote(f.info) }])
      : withDiag(markRead(next[i], ['faq']), [{ key: 'faq', status: 'vacio', note: next[i].faq ? 'Esta vez no se pudo leer su página de preguntas frecuentes: se conservan las de antes.' : 'No se encontró su página de preguntas frecuentes (ni enlazada desde su sitio ni en las direcciones habituales).' }])
  })
  opts.checkpoint?.({ brandProfile, competitors: next })
  /* ---- catálogo completo: mapa del sitio y página de cada combo (contenido y peso que el listado no trae) ---- */
  if (!r.blocked && !opts.budget?.over(7 * 60_000)) {
    try { next = await readComboDetails(next, (x) => step(x, 88)) } catch { /* se queda lo leído */ }
    // también los de la marca (su contenido y peso hacen falta para sus publicaciones y su precio por libra)
    if (/^https?:/.test(brandProfile.urls?.[0] || '') && !(brandProfile.manual || []).includes('combos')) {
      try {
        const bc = { ...newCompetitor(opts.brand, { id: 'brand:', status: 'confirmado', url: brandProfile.urls![0] }), combos: brandProfile.combos || [], comboPages: brandProfile.comboPages, comboUrls: brandProfile.comboUrls, sitemapAt: brandProfile.sitemapAt } as Competitor
        const [b2] = await readComboDetails([bc], (x) => step(x, 89))
        if (b2) brandProfile = { ...brandProfile, combos: b2.combos, comboPages: b2.comboPages, comboUrls: b2.comboUrls, sitemapAt: b2.sitemapAt }
      } catch { /* se queda lo leído */ }
    }
  }
  opts.checkpoint?.({ brandProfile, competitors: next })
  /* ---- lo que sigue faltando: búsqueda dentro de su sitio («site:dominio combos», «… preguntas frecuentes») ---- */
  if (!r.blocked && !opts.budget?.over(6 * 60_000)) {
    const ss = planFor(next.filter((c) => c.status !== 'pendiente' && siteQueries(c).length), 'siteSearch', 4)
    if (ss.length) {
      const upd = await searchInSites(ss, (x) => step(x, 90)).catch(() => [] as Competitor[])
      upd.forEach((u) => { const i = next.findIndex((x) => x.id === u.id); if (i >= 0) { next[i] = u; refreshed.push(u.name) } })
    }
  }
  opts.checkpoint?.({ competitors: next })
  /* ---- en profundidad: precios, pagos, plazos y reseñas de los principales ---- */
  let deep: { list: Competitor[]; deepened: string[] } = { list: next, deepened: [] }
  if (!r.blocked && !opts.budget?.over(5 * 60_000)) { try { deep = await deepen(next, step) } catch { /* se queda lo que hay */ } }
  else if (opts.budget?.over(5 * 60_000)) step('Búsqueda por nombre de la competencia: se deja para la próxima actualización (tiempo agotado)', 96)
  return { brandProfile, brandFound, competitors: deep.list, found, refreshed: [...new Set([...refreshed, ...deep.deepened])], blocked: !!r.blocked, error: r.ok ? '' : String(r.error || '') }
}

/**
 * Referentes del sector: negocios parecidos a la marca (combos y comida a domicilio en las provincias del análisis)
 * que venden solo por Facebook o Instagram. Se buscan con pocas búsquedas nuevas por vez (las de la última semana salen
 * de lo guardado) y se guardan; en cada actualización se leen hasta 4, los que hace más tiempo que no se leen.
 * No son competidores con ficha: solo enriquecen el estudio de dinámicas.
 */
async function findReferents(comps: Competitor[], step: (s: string, pct?: number) => void) {
  const st = useCompetition.getState()
  const provs = st.provinces.length ? st.provinces : PROVINCES
  const all = provs.flatMap((p) => [`combos de comida a domicilio ${p} Cuba facebook`, `combos a domicilio ${p} Cuba instagram`])
  const done = st.webQueries || {}
  const pick = pickQueries(all, done, 2)
  let found = st.socialRefs || []
  if (pick.queries.length) {
    step('Buscando negocios parecidos en Facebook e Instagram…', 26)
    const r = await publisherCommandRetry('search', { queries: pick.queries, parallel: 1, delay: [2500, 5000], pages: 1 }, 6 * 60_000, (msg) => step(msg))
    const hits = (r.results as SearchHit[]) || []
    const ran = new Set(hits.map((h) => h.query))
    const ownUrls = new Set(comps.flatMap((c) => (c.socials || []).map((p) => p.url.toLowerCase())))
    hits.forEach((h) => {
      const acc = profileLink(h.url) || profileFromPost(h.url)
      if (!acc || acc.network === 'tiktok' || ownUrls.has(acc.url.toLowerCase()) || found.some((x) => x.url === acc.url)) return
      if (comps.some((c) => accountMatches(c, acc.handle, h.title))) return
      // solo negocios del sector: venden o envían combos o comida y hablan de Cuba
      const sg = signals(`${h.title} ${h.snippet}`)
      if (sg.sells < 2 || !sg.cuba) return
      const name = (h.title.split(/\s[|·•–-]\s|\s\(@/)[0] || acc.handle).replace(/\s*\|\s*(Facebook|Instagram).*$/i, '').trim().slice(0, 60) || acc.handle
      found = [...found, { network: acc.network, url: acc.url, handle: acc.handle, name, at: 0 }]
    })
    useCompetition.setState((s) => ({ socialRefs: found.slice(-12), webQueries: { ...(s.webQueries || {}), ...Object.fromEntries(pick.queries.filter((q) => ran.has(q) && !(done[q] && Date.now() - done[q] < 7 * 864e5)).map((q) => [q, Date.now()])) } }))
  }
  // los que hace más tiempo que no se leen
  const chosen = [...found].sort((a, b) => a.at - b.at).slice(0, 4)
  if (chosen.length) useCompetition.setState((s) => ({ socialRefs: (s.socialRefs || []).map((x) => (chosen.some((c) => c.url === x.url) ? { ...x, at: Date.now() } : x)) }))
  return chosen
}

/**
 * Dinámicas en redes sociales de la competencia, competidor por competidor:
 *  1. sus cuentas: las que enlaza su sitio y, si faltan, las que se encuentran en Google y llevan su nombre;
 *  2. sus últimas publicaciones: la sección de reels o vídeos de cada cuenta (TikTok, Instagram y Facebook);
 *  3. de ellas, las de más actividad, que se abren una a una para leer me gusta, comentarios, reproducciones y texto.
 * Se abren en pestañas de tu navegador (con tus sesiones): lo que la red muestra a un visitante.
 */
export async function researchSocial(opts: { competitors: Competitor[]; onStep?: (s: string, pct?: number) => void; maxCompetitors?: number; perAccount?: number
  /** Solo estos competidores (botón «Completar ahora» de su ficha): sin referentes del sector ni turnos. */
  only?: string[]
  /** La marca y sus cuentas: sus publicaciones se leen igual (punto de partida para las propuestas de contenido). */
  brand?: { name: string; socials: SocialProfile[] } }): Promise<{ posts: SocialPost[]; competitors: Competitor[]; error: string; brandSocials?: SocialProfile[] }> {
  const step = opts.onStep || (() => {})
  if (!useExtension.getState().publisher) return { posts: [], competitors: opts.competitors, error: 'La búsqueda en redes sociales necesita la extensión de Chrome.' }
  if (!versionAtLeast(useExtension.getState().publisher, SOCIAL_EXT_VERSION)) return { posts: [], competitors: opts.competitors, error: `Para leer los reels de la competencia, actualiza la extensión de Chrome a la versión ${SOCIAL_EXT_VERSION} o superior (Ajustes › Extensión).` }
  // sus cuentas en Facebook, Instagram y TikTok: las ya encontradas y las que haya en su ficha (su enlace o sus direcciones de referencia)
  let competitors = opts.competitors.map((c) => ({ ...c, socials: profilesFrom([c.url || '', ...(c.refUrls || [])], (c.socials || []).filter((p) => isSocialNet(p.network))) }))
  // confirmados primero; después los sin confirmar (también entran en el informe)
  // por turnos: primero los que nunca se leyeron (o sin cuentas encontradas) y los que hace más tiempo que no se leen;
  // confirmados antes que los sin confirmar. Así, con muchos competidores, todos se cubren en pocas actualizaciones
  // (antes eran siempre los mismos 12 y el resto nunca se leía)
  const lastRead = (c: Competitor) => Math.max(c.socialTriedAt || 0, ...(c.socials || []).map((p) => p.at || 0))
  const main = opts.only ? competitors.filter((c) => opts.only!.includes(c.id)) : [...competitors].sort((a, b) => Number(a.status === 'pendiente') - Number(b.status === 'pendiente') || lastRead(a) - lastRead(b) || (b.mentions || 0) - (a.mentions || 0)).slice(0, opts.maxCompetitors ?? 15)
  { const now = Date.now(); main.forEach((c0) => { const c = competitors.find((x) => x.id === c0.id); if (c) { c.socialTriedAt = now; c.reads = { ...(c.reads || {}), social: now } } }) }
  /** Diagnóstico de cada competidor leído (se guarda al final en su ficha). */
  const diag = new Map<string, Omit<DiagStep, 'at'>[]>()
  const note = (id: string, d: Omit<DiagStep, 'at'>) => diag.set(id, [...(diag.get(id) || []).filter((x) => x.key !== d.key), d])
  let error = ''
  // 1. sus redes en su propio sitio: los iconos y enlaces de la portada (mucho más rápido que buscarlas en Google, y
  //    son las oficiales). Una vez por semana, solo si le falta alguna red; si la portada no las muestra sin abrirla
  //    (las pinta con JavaScript), se abre en una pestaña
  const NETS = ['facebook', 'instagram', 'tiktok'] as const
  const missing = (c: Competitor) => NETS.some((n) => !(c.socials || []).some((p) => p.network === n))
  const fromSite = async (list: Competitor[], render: boolean | 'force') => {
    if (!list.length) return [] as Competitor[]
    const rs = await publisherCommandRetry('sites', { sites: list.map((c, i) => ({ key: 's' + i, urls: [c.url], per: 1, render })), perSite: 1 }, 5 * 60_000, (msg) => step(msg))
    const got = new Map(((rs.ok ? (rs.sites as { key: string; pages: SitePage[] }[]) : []) || []).map((x) => [x.key, x.pages]))
    return list.filter((c0, i) => {
      const cur = competitors.find((x) => x.id === c0.id)!
      const ps = got.get('s' + i) || []
      if (!ps.length) { note(cur.id, { key: 'socialSite', status: 'error', note: 'No se pudo abrir la portada de su sitio.' }); return false }
      const before = (cur.socials || []).length
      cur.socials = siteProfiles(cur, ps.flatMap((p) => p.social || []))
      cur.socialSiteAt = Date.now()
      const fromSiteN = cur.socials.filter((p) => p.source === 'sitio').length
      note(cur.id, fromSiteN ? { key: 'socialSite', status: 'ok', note: `Su sitio enlaza: ${cur.socials.filter((p) => p.source === 'sitio').map((p) => p.network).join(', ')}${cur.socials.length > before ? ' (nuevas)' : ''}.` } : { key: 'socialSite', status: 'vacio', note: 'Su sitio no enlaza sus redes (ni con iconos).' })
      return missing(cur)
    })
  }
  // (también una vez al mes si tiene cuentas sin confirmar: las que enlaza su sitio quedan confirmadas y sustituyen a las de Google)
  const unconfirmed = (c: Competitor) => (c.socials || []).some((p) => p.confirmed === false)
  const toRead = main.map((c) => competitors.find((x) => x.id === c.id)!).filter((c) => /^https?:\/\//.test(c.url || '') && !profileLink(c.url) && ((missing(c) && Date.now() - (c.socialSiteAt || 0) > 7 * 864e5) || (unconfirmed(c) && Date.now() - (c.socialSiteAt || 0) > 30 * 864e5)))
  if (toRead.length) {
    step(`Buscando los enlaces a sus redes en el sitio de ${toRead.length} competidor${toRead.length === 1 ? '' : 'es'}…`, 2)
    const still = await fromSite(toRead, true)
    // los que siguen sin todas sus redes: la portada abierta en una pestaña (con los iconos ya pintados)
    if (still.length) await fromSite(still.slice(0, 8), 'force')
  }
  // 2. cuentas que siguen faltando: «<competidor> facebook», «… instagram», «… tiktok» (como se buscaría a mano), solo para las
  //    redes que le faltan; solo se asocian las cuentas que llevan su nombre
  // (como mucho 30 búsquedas: una por red que falte en cada competidor; Google las guarda 7 días en la extensión)
  const asks = main.flatMap((c) => NETS.filter((n) => !c.socials.some((p) => p.network === n)).map((n) => ({ c, n, q: `${c.name} ${n}` }))).slice(0, 30)
  /** Otras cuentas candidatas de cada competidor y red (por si la primera resulta ser de otra persona). */
  const spare = new Map<string, SocialProfile[]>()
  if (asks.length) {
    step(`Buscando las cuentas en redes de la competencia (${asks.length} búsquedas)…`, 3)
    const off = onPublisherProgress((t) => { const m = t.match(/\((\d+) de (\d+)\)/); if (t) step(t, m ? 3 + (22 * (+m[1] - 1)) / +m[2] : undefined) })
    let r: Awaited<ReturnType<typeof publisherCommand>>
    try { r = await publisherCommandRetry('search', { queries: asks.map((a) => a.q), parallel: 1, delay: [2500, 5000], pages: 1 }, 8 * 60_000, (msg) => step(msg)) } finally { off() }
    if (!r.ok) error = String(r.error || '')
    ;((r.results as SearchHit[]) || []).forEach((h) => {
      const a = asks.find((x) => h.query === x.q)
      const acc = profileLink(h.url) || profileFromPost(h.url)
      if (!a || !acc || acc.network !== a.n || !accountMatches(a.c, acc.handle, h.title)) return
      const cur = competitors.find((x) => x.id === a.c.id)!
      if ((cur.socialsRejected || []).includes(acc.url)) return
      // encontrada en Google: queda «por confirmar» (se lee igual; el usuario la confirma o la descarta en su ficha)
      const g = { ...acc, followers: null, source: 'google' as const, confirmed: false }
      if (!cur.socials.some((p) => p.network === acc.network)) cur.socials.push(g)
      else if (!cur.socials.some((p) => p.url === acc.url)) { const k = cur.id + '|' + acc.network, l = spare.get(k) || []; if (!l.some((x) => x.url === acc.url)) spare.set(k, [...l, g]) }
    })
    // diagnóstico: qué redes se buscaron en Google y cuáles se encontraron
    const byC = new Map<string, typeof asks>()
    asks.forEach((a) => byC.set(a.c.id, [...(byC.get(a.c.id) || []), a]))
    byC.forEach((l, id) => {
      const cur = competitors.find((x) => x.id === id)!
      const got = l.filter((a) => cur.socials.some((p) => p.network === a.n && p.source === 'google')).map((a) => a.n)
      const miss = l.filter((a) => !got.includes(a.n)).map((a) => a.n)
      note(id, !r.ok && !(r.results as SearchHit[] | undefined)?.length ? { key: 'socialGoogle', status: r.blocked ? 'bloqueado' : 'error', note: String(r.error || 'No se pudo buscar en Google.').slice(0, 140) }
        : { key: 'socialGoogle', status: got.length ? 'ok' : 'vacio', note: `${got.length ? `Encontradas (por confirmar): ${got.join(', ')}.` : ''}${miss.length ? ` Sin cuenta con su nombre en: ${miss.join(', ')}.` : ''}`.trim() })
    })
  }
  // 2b. referentes del sector: negocios parecidos a la marca que solo venden por Facebook o Instagram (no tienen
  //     sitio web y no son competidores con ficha): se estudian sus dinámicas. Unas pocas búsquedas nuevas por vez.
  const refs = opts.only ? [] : await findReferents(competitors, step)
  // 3. últimas publicaciones de cada cuenta (y sus seguidores)
  const accounts = [
    ...main.flatMap((c0) => { const c = competitors.find((x) => x.id === c0.id)!; return c.socials.filter((p) => isSocialNet(p.network)).slice(0, 3).map((p) => ({ c, p })) }).slice(0, 40),
    ...refs.map((r) => ({ c: newCompetitor(r.name, { id: 'ref:' + r.url, status: 'pendiente' }) as Competitor, p: { network: r.network, url: r.url, handle: r.handle, followers: null } as SocialProfile })),
    // las cuentas de la marca (sus publicaciones son el punto de partida de las propuestas de contenido)
    ...(opts.only ? [] : (opts.brand?.socials || []).filter((p) => isSocialNet(p.network)).slice(0, 3).map((p) => ({ c: newCompetitor(opts.brand!.name, { id: 'brand:', status: 'confirmado', url: '' }) as Competitor, p }))),
  ]
  const brandSocials = (opts.brand?.socials || []).map((x) => ({ ...x }))
  const posts: SocialPost[] = []
  if (accounts.length) {
    step(`Abriendo las últimas publicaciones de ${accounts.length} cuenta${accounts.length === 1 ? '' : 's'} de la competencia…`, 28)
    const { parseProfile } = await import('./influencers')
    const picks: { c: Competitor; p: SocialProfile; url: string; label: string; ref?: boolean; spare?: boolean; reread?: SocialPost; brand?: boolean }[] = []
    const logoNet = new Map<string, string>()
    const before = new Map(competitors.map((c) => [c.id, { logo: c.logo, logoFrom: c.logoFrom }]))
    /** Abre la página de publicaciones de cada cuenta; devuelve las que hay que probar en su lugar (la siguiente candidata de las descartadas). */
    const fedOk = new Map<string, string[]>()
    const readFeeds = async (list: { c: Competitor; p: SocialProfile }[]) => {
      const retry: { c: Competitor; p: SocialProfile }[] = []
      // (con la foto de perfil de cada cuenta en pequeño: es el logo del competidor)
      // (reels y muro en Facebook e Instagram: las ofertas suelen ir en fotos y textos, no en reels)
      const rs = await publisherCommandRetry('sites', { sites: list.map(({ p }, i) => { const urls = feedUrls(p); return { key: 'a' + i, urls, per: urls.length, render: 'force', wait: p.network === 'instagram' ? 6000 : 4500 } }), perSite: 2, avatars: true }, 12 * 60_000, (msg) => step(msg))
      type FeedPage = SitePage & { meta?: Record<string, string>; posts?: { url: string; label: string }[] }
      const feeds = new Map(((rs.ok ? (rs.sites as { key: string; pages: FeedPage[] }[]) : []) || []).filter((x) => x.pages.length).map((x) => [x.key, { ...x.pages[0], posts: x.pages.flatMap((pg) => pg.posts || []) } as FeedPage]))
      // seguidores de cada cuenta y, de sus últimas publicaciones, las de más actividad
      list.forEach(({ c, p }, i) => {
        const pg = feeds.get('a' + i)
        if (!pg) return
        const pr = parseProfile(p.network, pg as never)
        // la marca: sus seguidores, su ritmo y sus últimas publicaciones
        if (c.id === 'brand:') {
          const k = brandSocials.findIndex((x) => x.url === p.url)
          const cadence = cadenceOf(feedLinksOf(pg.posts || [], p.network, p.handle))
          if (k >= 0) brandSocials[k] = { ...brandSocials[k], followers: pr.followers ?? brandSocials[k].followers, at: Date.now(), ...(cadence ? { cadence } : {}) }
          pickFromFeed(pg.posts || [], p.network, 6, p.handle).filter((l) => !l.spare).forEach((l) => picks.push({ c, p, url: l.url, label: l.label, brand: true }))
          return
        }
        // referente del sector: solo sus publicaciones (si es una cuenta activa y con público)
        if (c.id.startsWith('ref:')) {
          if (/(this account is private|esta cuenta es privada|cuenta privada)/i.test(String(pg.text || '').slice(0, 2000)) || (pr.followers != null && pr.followers < 300)) return
          pickFromFeed(pg.posts || [], p.network, 4, p.handle).filter((l) => !l.spare).forEach((l) => picks.push({ c, p, url: l.url, label: l.label, ref: true }))
          return
        }
        const cur = competitors.find((x) => x.id === c.id)!
        // una cuenta privada o casi sin seguidores no es la oficial del negocio (alguien usó su nombre): se descarta,
        // no se vuelve a asociar y se prueba la siguiente que encontró Google
        const fromUser = (c.refUrls || []).some((u) => profileLink(u)?.url === p.url)
        if (!fromUser && (/(this account is private|esta cuenta es privada|cuenta privada)/i.test(String(pg.text || '').slice(0, 2000)) || (pr.followers != null && pr.followers < 100))) {
          cur.socials = cur.socials.filter((x) => x.url !== p.url)
          cur.socialsRejected = [...new Set([...(cur.socialsRejected || []), p.url])].slice(-30)
          note(cur.id, { key: 'feeds', status: 'vacio', note: `@${p.handle} (${p.network}) descartada: cuenta privada o casi sin seguidores.` })
          const next = (spare.get(cur.id + '|' + p.network) || []).shift()
          if (next) { cur.socials.push(next); retry.push({ c: cur, p: next }) }
          return
        }
        // ritmo de publicación contado en su cuadrícula (TikTok e Instagram: la fecha va en el enlace)
        const cadence = cadenceOf(feedLinksOf(pg.posts || [], p.network, p.handle))
        // ¿es de verdad su cuenta? (solo las sin confirmar): descripción ajena al negocio, perfil personal o seguidores
        // que no cuadran con sus otras redes. Si parece que no, no se leen sus publicaciones hasta que el usuario la confirme
        const suspect = p.confirmed === false ? suspectAccount(p, pr, String(pg.text || ''), cur.socials.filter((x) => x.url !== p.url)) : ''
        cur.socials = cur.socials.map((x) => (x.url === p.url ? { ...x, followers: pr.followers ?? x.followers, bio: pr.bio || x.bio, at: Date.now(), ...(cadence ? { cadence } : {}), ...(suspect ? { suspect } : {}) } : x))
        if (!suspect) cur.socials = cur.socials.map((x) => { if (x.url !== p.url || !x.suspect) return x; const { suspect: _s, ...rest } = x; return rest })
        if (suspect) { note(cur.id, { key: 'feeds', status: 'vacio', note: `@${p.handle} (${p.network}) parece que no es suya (${suspect}): confírmala en su ficha para leerla.` }); return }
        fedOk.set(cur.id, [...(fedOk.get(cur.id) || []), p.network])
        // logo: la foto de perfil de su red (Facebook antes que Instagram, Instagram antes que TikTok)
        const pic = (pg.meta as { avatarData?: string } | undefined)?.avatarData
        const rank = (n?: string) => (n === 'facebook' ? 0 : n === 'instagram' ? 1 : 2)
        if (pic?.startsWith('data:image') && (cur.logoFrom !== 'red' || rank(p.network) <= rank(logoNet.get(cur.id)))) { cur.logo = pic; cur.logoFrom = 'red'; logoNet.set(cur.id, p.network) }
        pickFromFeed(pg.posts || [], p.network, opts.perAccount ?? (p.network === 'tiktok' ? 4 : 6), p.handle).forEach((l) => picks.push({ c, p, url: l.url, label: l.label, spare: l.spare }))
      })
      return retry
    }
    const retry = await readFeeds(accounts)
    if (retry.length) { step(`Probando otras ${retry.length} cuenta${retry.length === 1 ? '' : 's'} de la competencia…`, 50); await readFeeds(retry) }
    main.forEach((c) => {
      const tried = accounts.filter((a) => a.c.id === c.id).map((a) => a.p.network), ok = fedOk.get(c.id) || []
      if (!tried.length) return
      if (ok.length) note(c.id, { key: 'feeds', status: 'ok', note: `Leídas: ${[...new Set(ok)].join(', ')}${tried.some((n) => !ok.includes(n)) ? ` · no se pudieron abrir: ${[...new Set(tried.filter((n) => !ok.includes(n)))].join(', ')}` : ''}.` })
      else if (!diag.get(c.id)?.some((d) => d.key === 'feeds')) note(c.id, { key: 'feeds', status: 'error', note: `No se pudieron abrir sus cuentas (${[...new Set(tried)].join(', ')}): ¿sesión cerrada o la red pidió verificación?` })
    })
    // la misma foto en varios competidores es la de la cuenta conectada en el navegador, no su logo: se quita (vuelve el de antes)
    const shared = sharedLogos(competitors)
    competitors.forEach((c) => {
      if (!c.logo || !shared.has(c.logo)) return
      const b = before.get(c.id)
      if (b?.logo && b.logoFrom !== 'red') { c.logo = b.logo; c.logoFrom = b.logoFrom } else { delete c.logo; delete c.logoFrom }
    })
    // 4. cada publicación elegida: actividad, texto y fecha. Muestra repartida entre competidores (por turnos): en
    //    Facebook e Instagram hasta 24 por red (5 de cada uno); en TikTok, 10 (3 de cada uno); los referentes, aparte
    const CAP = { facebook: [24, 5], instagram: [24, 5], tiktok: [10, 3] } as const
    // cada publicación una sola vez (aunque salga en el muro y en los reels, o en varias cuentas) y sin volver a abrir
    // las leídas en los últimos 3 días (se conservan sus datos): así se leen otras
    const recent = new Set((useCompetition.getState().socialPosts?.posts || []).filter((p) => p.source === 'perfil' && Date.now() - p.at < 3 * 864e5).map((p) => postKey(p.url)))
    const seenK = new Set<string>()
    for (let i = picks.length - 1; i >= 0; i--) { const k = postKey(picks[i].url); if (recent.has(k)) picks.splice(i, 1) }
    picks.splice(0, picks.length, ...picks.filter((x) => { const k = postKey(x.url); return !seenK.has(k) && !!seenK.add(k) }))
    const todo = (['facebook', 'instagram', 'tiktok'] as const).flatMap((net) => {
      const [cap, each] = CAP[net]
      const byComp = new Map<string, typeof picks>()
      picks.filter((x) => x.p.network === net && !x.ref && !x.spare && !x.brand).forEach((x) => byComp.set(x.c.id, [...(byComp.get(x.c.id) || []), x]))
      const out: typeof picks = []
      for (let k = 0; k < each && out.length < cap; k++) for (const l of byComp.values()) { if (l[k] && out.length < cap) out.push(l[k]) }
      return out
    }).concat(picks.filter((x) => x.ref).slice(0, 12), picks.filter((x) => x.brand).slice(0, 12))
    // publicaciones leídas cuando tenían menos de una semana: se vuelven a leer al cumplirla (su actividad ya es la real)
    const stored = useCompetition.getState().socialPosts?.posts || []
    const now0 = Date.now()
    const ids = new Set(main.map((c) => c.id))
    stored.filter((p) => p.source === 'perfil' && !p.referent && !p.early && p.postedAt && p.at - p.postedAt < 7 * 864e5 && now0 - p.postedAt >= 7 * 864e5 && now0 - p.postedAt < 45 * 864e5 && !todo.some((t) => postKey(t.url) === postKey(p.url)))
      .map((p) => { const c = competitors.find((x) => x.name === p.who && ids.has(x.id)); const pr = c?.socials.find((x) => x.url === p.account) || c?.socials.find((x) => x.network === p.network); return c && pr ? { c, p: pr, url: p.url, label: '', reread: p } : null })
      .filter((x): x is NonNullable<typeof x> => !!x).slice(0, 10).forEach((x) => todo.push(x))
    /** Lee publicaciones y se queda con las que son de la cuenta (su autor); devuelve cuántas se descartaron por competidor. */
    const other = new Map<string, number>()
    const readPosts = async (list: typeof todo, pct: number) => {
      if (!list.length) return
      const rp = await publisherCommandRetry('sites', { sites: list.map((t, i) => ({ key: 'r' + i, urls: [t.url], per: 1, render: t.p.network === 'facebook' || t.p.network === 'instagram' ? 'force' : true, wait: 3500 })), perSite: 1 }, 12 * 60_000, (msg) => step(msg, pct))
      const pages = new Map(((rp.ok ? (rp.sites as { key: string; pages: (SitePage & { meta?: Record<string, string>; stats?: PostStats })[] }[]) : []) || []).map((x) => [x.key, x.pages[0]]))
      list.forEach((t, i) => {
        const pg = pages.get('r' + i)
        if (!pg) return
        const o = ownerOf(t.url, pg)
        // de otra cuenta (la red la recomienda dentro de su página): no cuenta
        if (ownerMatches(t.c, t.p, o) === false) { other.set(t.c.id, (other.get(t.c.id) || 0) + 1); return }
        const post = postFromPage(t.c, t.p.network, t.url, pg, t.label)
        const r = t.reread
        posts.push({ ...post, account: t.p.url, ...(o ? { owner: o.handle || o.name || o.id } : {}), ...(t.ref ? { referent: true } : {}),
          ...(r ? { postedAt: post.postedAt ?? r.postedAt, text: post.text || r.text, early: { at: r.at, reactions: r.reactions, comments: r.comments, shares: r.shares, views: r.views } } : {}) })
      })
    }
    if (todo.length) {
      step(`Leyendo ${todo.length} publicaciones y reels de la competencia y del sector…`, 60)
      await readPosts(todo, 60)
      // segunda ronda: a quien le quedaron menos de 2 publicaciones suyas sobre el negocio, otras de su cuadrícula
      const good = (id: string) => posts.filter((p) => !p.referent && !todo.find((t) => t.reread && postKey(t.url) === postKey(p.url)) && p.who === competitors.find((c) => c.id === id)?.name && notOffTopic(p.text)).length
      const more = main.filter((c) => good(c.id) < 2).flatMap((c) => picks.filter((x) => x.c.id === c.id && x.spare).slice(0, 3)).slice(0, 12)
      if (more.length) { step(`Leyendo otras ${more.length} publicaciones (las primeras no eran suyas o no trataban del negocio)…`, 80); await readPosts(more, 80) }
    }
    main.forEach((c) => {
      const n = posts.filter((p) => !p.referent && p.who === c.name).length, chosen = picks.filter((x) => x.c.id === c.id).length
      const x = other.get(c.id) || 0, xs = x ? ` · ${x} descartada${x === 1 ? '' : 's'}: eran de otras cuentas` : ''
      if (accounts.some((a) => a.c.id === c.id)) note(c.id, n ? { key: 'posts', status: 'ok', note: `${n} publicaci${n === 1 ? 'ón leída' : 'ones leídas'} (recientes y las de más actividad)${xs}.` } : { key: 'posts', status: chosen ? 'omitido' : 'vacio', note: chosen ? 'Sus publicaciones recientes ya se leyeron hace poco o entran en la próxima actualización.' : 'No se encontraron publicaciones en sus cuentas (¿sesión cerrada?).' })
    })
  }
  // sin cuentas: nada que leer
  main.forEach((c) => { const cur = competitors.find((x) => x.id === c.id)!; if (!cur.socials.length && !diag.get(c.id)?.some((d) => d.key === 'feeds')) note(c.id, { key: 'feeds', status: 'noexiste', note: 'No se le conoce ninguna cuenta en Facebook, Instagram ni TikTok.' }) })
  competitors.forEach((c) => { if (diag.has(c.id)) c.diag = withDiag(c, diag.get(c.id)!).diag })
  step('Redes sociales de la competencia revisadas', 100)
  return { posts, competitors, error: posts.length || !error ? '' : error, ...(opts.brand ? { brandSocials } : {}) }
}
