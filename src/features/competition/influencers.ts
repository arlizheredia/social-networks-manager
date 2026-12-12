/**
 * Influencers por provincia como posibles colaboradores de la marca.
 *
 *  Fase 1 · candidatos: quienes ya recomiendan la marca en los comentarios de los seguimientos, las páginas que
 *           publican en ellos y búsquedas en Google por provincia y red (Instagram, TikTok, Facebook,
 *           Telegram y la diáspora con raíces en la provincia), con los seguidores que muestra Google.
 *  Fase 2 · se lee el perfil público con la extensión (biografía y seguidores) y la IA de la app los clasifica (tipo,
 *           tema y riesgo) con una respuesta JSON validada; los filtros de riesgo marcan lo político o polémico.
 *  Fase 3 · colaboración sugerida, código de seguimiento y medición: las publicaciones de la colaboración entran en
 *           un seguimiento de comentarios y se cuentan comentarios, opinión y usos del código.
 *
 * Todo se puntúa con datos (0–100): tema, provincia, audiencia, relación con la marca y riesgo. Ningún texto libre de
 * la IA llega a la ficha ni al informe. Solo perfiles públicos: los clientes de los comentarios entran como
 * «embajadores» porque ya hablan en público de la marca.
 */
import { lazyStorage, syncAcrossTabs } from '@/lib/lazyStorage'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { normL, sentiment } from '@/features/comments/text'
import { aiAuto, embed, generate, parseJsonLoose, sim as simOf } from '@/features/ai/engine'
import { brandIn, brandKeys } from '@/features/comments/normalize'
import { gather } from '@/features/comments/report'
import { addPosts, saveTracking, runTracking, useTR } from '@/features/comments/tracking'
import { publisherCommand, publisherCommandRetry, onPublisherProgress, useExtension } from '@/features/extension/bridge'
import { MUNICIPALITIES, PROVINCES, type Province } from './data'
import { download, esc } from '@/lib/util'
import { downloadWord, printPdf } from '@/lib/docexport'
import { refRegistry } from '@/lib/refs'
import { badge, cover, kpiRow, rep } from '@/lib/reportUi'
import type { SearchHit } from './websearch'
import { versionAtLeast } from './siteAudit'
import { getPrefs } from '@/features/comments/prefs'
import { useCompetition } from './store'
import { cadenceOf, dateFromLink, engagementOf, feedLinksOf, feedUrls, mentionsIn, pickFromFeed, postFromPage, type PostStats } from './social'
import { brandSummary } from './brandsite'
import { aiReady } from './googleMode'

export type Net = 'instagram' | 'tiktok' | 'facebook' | 'telegram'
export type InfStatus = 'revisar' | 'contactado' | 'colaborando' | 'descartado'
export type InfKind = 'creador' | 'medio' | 'negocio' | 'persona' | 'embajador' | 'cuenta'
export const NET_TXT: Record<Net, string> = { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', telegram: 'Telegram' }
export const STATUS_TXT: Record<InfStatus, string> = { revisar: 'Por revisar', contactado: 'Contactado', colaborando: 'Colaborando', descartado: 'Descartado' }
export const KIND_TXT: Record<InfKind, string> = { creador: 'Creador de contenido', medio: 'Medio o página local', negocio: 'Negocio', persona: 'Persona', embajador: 'Cliente embajador', cuenta: 'Cuenta (no es una persona)' }
/** Personas (lo que se busca como colaborador) frente a medios y negocios. */
export const isPerson = (x: Pick<Influencer, 'kind'>) => x.kind === 'creador' || x.kind === 'persona' || x.kind === 'embajador'
/* ---------- Objetivo: de la configuración (cliente o marca, términos y enfoque de los informes) y de la ficha de la marca ---------- */
/** Palabras vacías que no describen el objetivo. */
const STOPW = new Set('para pero como sobre entre desde hasta donde cuando porque tambien todos todas este esta estos estas ellos ellas nuestro nuestra nuestros cliente clientes marca marcas comentario comentarios relacionado relacionados relacionadas informe informes redes social sociales publicacion publicaciones general otros otras cosas tema temas hacia segun mientras siempre nunca mucho muchos mucha muchas cada sitio pagina web oficial online venta ventas vende venden ofrece ofrecen precio precios entrega entregas domicilio pedido pedidos rapido rapida calidad servicio servicios cuba cubano cubana cubanos'.split(' '))
/** Temas para encontrar candidatos en las búsquedas cuando no hay enfoque configurado (no es un criterio de selección). */
const DEFAULT_GOAL = ['comida', 'alimentos', 'combos', 'familia', 'cocina', 'remesas']
export interface Objective { brand: string; terms: string[]; keywords: string[]; text: string; fromSettings: boolean }
let goalCache: { sig: string; o: Objective } | null = null
/** Objetivo actual: la marca y sus términos (relación directa) y las palabras del enfoque y de lo que vende la marca. */
export function objective(): Objective {
  const r = getPrefs().report, bp = useCompetition.getState().brand
  const summary = brandSummary(bp.summary)
  const sig = [r.client, r.terms, r.focus, summary].join('|')
  if (goalCache?.sig === sig) return goalCache.o
  const brand = r.client || r.terms.split(',')[0]?.trim() || ''
  const terms = [...new Set([brand, ...r.terms.split(',')].map((t) => t.trim()).filter((t) => t.length >= 3))]
  const brandWords = new Set(terms.flatMap((t) => n(t).split(/\s+/)))
  const words = (t: string) => n(t).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 4 && !STOPW.has(w) && !brandWords.has(w) && !/^\d+$/.test(w))
  // palabras del enfoque de los informes y del resumen del sitio de la marca (no los productos de sus combos)
  const kw = [...new Set([...words(r.focus || ''), ...words(summary)])].slice(0, 12)
  // sin enfoque configurado no hay criterio de palabras: cuentan la marca y el criterio fijo (ayuda a las familias…)
  const keywords = kw
  const o = { brand, terms, keywords, fromSettings: kw.length > 0, text: [brand, r.focus, summary, keywords.join(', '), 'ayuda a las familias cubanas, compra de comida desde el exterior y envío de combos de comida a Cuba'].filter(Boolean).join('. ') }
  goalCache = { sig, o }
  return o
}
/** Palabras del objetivo que aparecen en un texto (por la raíz: «alimento» encuentra «alimentos»). */
export const goalMatches = (text: string, o = objective()) => { const t = n(text); return o.keywords.filter((k) => t.includes(k.length > 6 ? k.slice(0, -2) : k)) }
/** Siempre cuenta (además del objetivo configurado): promover la ayuda a las familias cubanas, comprar comida desde el
 *  exterior y enviar combos de comida a Cuba. */
export const BASE_TOPICS = ['ayuda a la familia', 'compra desde el exterior', 'combos y envíos']
/** ¿Tiene que ver con el objetivo? (o ya habla de la marca o la recomienda, o se parece por significado) */
export const relevant = (x: Pick<Influencer, 'goal' | 'brandMention' | 'kind' | 'sim' | 'topics'>) => x.brandMention || x.kind === 'embajador' || (x.goal?.length ?? 0) > 0 || x.topics.some((t) => BASE_TOPICS.includes(t)) || (x.sim ?? 0) >= 0.8
/**
 * Se queda en la lista: personas relacionadas con el objetivo (combos de comida, ayuda a las familias cubanas) y sin
 * contenido político ni para adultos; siempre los añadidos a mano y aquellos con los que ya se trabaja.
 */
/** Seguidores mínimos para proponer a alguien como influencer. */
export const MIN_FOLLOWERS = 1000
/** Audiencia y provincia: con pocos seguidores (o sin el dato) o sin provincia, no se propone. */
export const enoughReach = (x: Pick<Influencer, 'followers' | 'provinces'>) => (x.followers ?? 0) >= MIN_FOLLOWERS && x.provinces.length > 0
/** Algo que el usuario hizo con el perfil (añadirlo, editarlo, contactarlo, notas, código, publicaciones): no se pierde. */
const touched = (x: Influencer) => !!x.manual || !!x.rescued || !!x.edited?.length || x.status !== 'revisar' || !!x.notes || !!x.code || !!x.postUrls?.length
/**
 * Los que ya están en la lista se conservan: ningún proceso los quita por cambiar las reglas o su puntuación. Solo
 * salen los perfiles que ya no existen (no disponibles) con los que el usuario no hizo nada.
 */
const keepExisting = (x: Influencer) => !(x.gone || useInfluencers.getState().gone.includes(x.id)) || touched(x)
/**
 * Por qué un candidato nuevo no entra en la lista ('' = entra). Persona o creador con audiencia en las provincias,
 * 1000 seguidores o más y sin riesgo; el tema (comida, familia…) ya no es obligatorio: solo sube su puntuación (un
 * creador local de humor o de vida en Cuba sirve para una marca de combos). Los mencionados por la competencia no
 * necesitan provincia (ya trabajan en este mercado).
 */
export function rejectReason(x: Influencer): string {
  if (x.gone || useInfluencers.getState().gone.includes(x.id)) return 'perfil no disponible'
  if (!(x.network in NET_TXT)) return 'red no admitida'
  // (los que ya colaboran con la marca entran siempre, aunque sean un negocio o su perfil no diga la provincia)
  if (x.manual || x.rescued || x.edited?.length || x.kind === 'embajador' || x.status === 'contactado' || x.status === 'colaborando' || withBrand(x)) return ''
  if (x.kind === 'negocio') return 'es un negocio'
  if (x.kind === 'medio') return 'es un medio o una página de noticias'
  if (!isPerson(x)) return 'no se sabe si es una persona'
  if (x.risk.length) return `riesgo: ${x.risk[0]}`
  if (!x.provinces.length && !x.evidence.some((e) => e.source === 'competencia')) return 'sin provincia del oriente'
  if (x.followers == null) return x.profileAt ? 'seguidores sin dato' : 'perfil aún sin leer'
  if (x.followers < MIN_FOLLOWERS) return `menos de ${MIN_FOLLOWERS} seguidores`
  return ''
}
const keepPerson = (x: Influencer) => !rejectReason(x)

export interface Evidence { text: string; url: string; source: 'google' | 'perfil' | 'comentarios' | 'directorio' | 'competencia' | 'redes' | 'marca' }
/** Colabora con la marca: lo menciona o etiqueta la marca en sus publicaciones. */
export const withBrand = (x: Pick<Influencer, 'evidence'>) => x.evidence.some((e) => e.source === 'marca')
/** Calidad de su audiencia, medida en sus últimas publicaciones. */
export interface InfQuality {
  at: number; posts: number
  /** interacción media (mediana) por cada 1000 seguidores */
  er: number | null
  /** publicaciones por semana (último mes) */
  perWeek: number | null
  /** parte de sus publicaciones que hablan de Cuba o de las provincias (0–1) */
  local: number
  /** última publicación vista */
  last: number | null
  flags: string[]
  /** Lo que dice de la competencia o de la marca en esas publicaciones (a quién nombra y en qué tono). */
  about?: { who: string; brand?: boolean; tone: 'positivo' | 'negativo' | 'neutro'; url: string; text: string; at: number | null }[]
}
export const LOW_ER = 'interacción muy baja para sus seguidores (posibles seguidores comprados)'
export const INACTIVE = 'sin publicar en los últimos 60 días'
export interface InfParts { topic: number; province: number; audience: number; relation: number; risk: number }
export interface Influencer {
  id: string; name: string; handle: string; network: Net; url: string
  provinces: Province[]; diaspora: boolean
  followers: number | null
  evidence: Evidence[]
  topics: string[]
  kind: InfKind
  risk: string[]
  /** Competidores que aparecen junto a él (posible colaboración con la competencia). */
  rivals: string[]
  brandMention: boolean
  score: number; parts: InfParts
  status: InfStatus
  /** Código de la colaboración (para medir ventas y menciones). */
  code?: string
  notes?: string
  /** Publicaciones de la colaboración y su seguimiento de comentarios. */
  postUrls?: string[]; trackId?: string
  foundAt: number; updatedAt: number; profileAt?: number; aiAt?: number
  /** Tema según la IA (validado). */
  aiTopic?: string
  /** Del perfil público: foto o logo, biografía y categoría («Creador digital», «Salón de belleza»…). */
  avatar?: string; bio?: string; category?: string
  /** Formas de contacto públicas (WhatsApp, teléfono, correo, otras redes, web). */
  contacts?: Contact[]
  /** Añadido a mano por su enlace (cuenta siempre como persona). */
  manual?: boolean
  /** Versión de la lectura del perfil (las anteriores se vuelven a leer). */
  profV?: number
  /** Directorios de influencers donde aparece (Modash, Heepsy…). */
  dirs?: string[]
  /** Palabras del objetivo (configuración) que aparecen en su perfil. */
  goal?: string[]
  /** Parecido por significado con el objetivo (IA local, 0–1). */
  sim?: number
  /** La página del perfil no está disponible (cuenta borrada, suspendida o inexistente). */
  gone?: boolean
  /** Datos del perfil corregidos por el usuario: las búsquedas y las nuevas lecturas del perfil ya no los cambian. */
  edited?: InfField[]
  /** Perfiles del mismo influencer en otras redes, unificados en esta ficha (se pueden volver a separar). */
  alts?: Influencer[]
  /** Rescatado por el usuario de los candidatos que no pasaron. */
  rescued?: boolean
  /** Por qué no pasó (en la lista de candidatos descartados). */
  why?: string
  /** Calidad de su audiencia (interacción real, ritmo, si habla de Cuba). */
  quality?: InfQuality
}
/** Datos del perfil que el usuario puede corregir. */
export type InfField = 'name' | 'followers' | 'provinces' | 'diaspora' | 'category' | 'bio' | 'contacts'
export const FIELD_TXT: Record<InfField, string> = { name: 'nombre', followers: 'seguidores', provinces: 'provincias', diaspora: 'diáspora', category: 'categoría', bio: 'descripción', contacts: 'contactos' }
/** Devuelve `y` con los datos corregidos a mano de `x` (lo que el usuario cambió no lo sobrescribe la detección). */
function keepEdited(x: Pick<Influencer, 'edited'> & Partial<Influencer>, y: Influencer): Influencer {
  if (!x.edited?.length) return y
  const o = { ...y, edited: x.edited } as Record<string, unknown>
  x.edited.forEach((k) => { o[k] = x[k] })
  return o as unknown as Influencer
}
export interface Contact { type: 'whatsapp' | 'telefono' | 'correo' | 'instagram' | 'tiktok' | 'facebook' | 'telegram' | 'web'; value: string; url: string }
export const CONTACT_TXT: Record<Contact['type'], string> = { whatsapp: 'WhatsApp', telefono: 'Teléfono', correo: 'Correo', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', telegram: 'Telegram', web: 'Web' }
/** Contactos de un texto (biografía) y de los enlaces del perfil. */
export function contactsFrom(text: string, links: string[] = [], self?: { network: Net; handle: string }): Contact[] {
  const out: Contact[] = []
  const add = (c: Contact) => { if (!out.some((x) => x.type === c.type && x.value.toLowerCase() === c.value.toLowerCase())) out.push(c) }
  links.forEach((h) => {
    try {
      if (h.startsWith('mailto:')) return add({ type: 'correo', value: h.slice(7).split('?')[0], url: h })
      if (h.startsWith('tel:')) { const v = h.slice(4); return add({ type: 'telefono', value: v, url: h }) }
      const u = new URL(h), host = u.hostname.replace(/^www\./, '')
      if (host === 'wa.link') return add({ type: 'whatsapp', value: 'wa.link' + u.pathname, url: u.href })
      if (/wa\.me|whatsapp/.test(host)) { const num = (u.pathname.replace(/\D/g, '') || u.searchParams.get('phone') || '').replace(/\D/g, ''); if (num) return add({ type: 'whatsapp', value: '+' + num, url: `https://wa.me/${num}` }) }
      // otras redes y webs: solo si la biografía las nombra (los enlaces del pie de página o de anuncios no son contactos)
      const bio = n(text)
      const pr = profileOf(h)
      if (pr) { if (!(self && pr.network === self.network && pr.handle === self.handle.toLowerCase()) && bio.includes(n(pr.handle))) add({ type: pr.network, value: (pr.network === 'facebook' ? '' : '@') + pr.handle, url: pr.url }); return }
      const dom = host.split('.').slice(-2).join('.')
      const base = n(dom.split('.')[0])
      if (!/(facebook|instagram|tiktok|youtube|t\.me|google|meta|apple|bing|microsoft|threads|muse\.ai|a\.co|amzn)/.test(host) && base.length >= 4 && bio.includes(base)) add({ type: 'web', value: host, url: u.origin })
    } catch { /* enlace no válido */ }
  })
  const t = String(text || '')
  // WhatsApp o teléfonos de Cuba (+53 5xxxxxxx) y de fuera (+1 …)
  for (const m of t.matchAll(/(whatsapp|wa|tel[eé]fono|tel|cel|m[oó]vil)?[:\s.]*(\+?\s?(?:53|1|34)[\s-]?\(?\d{1,3}\)?[\s-]?\d{3}[\s-]?\d{3,4}|\b5\d{7}\b)/gi)) {
    const num = m[2].replace(/[^\d+]/g, ''), wa = /wa|whatsapp/i.test(m[1] || '') || /whatsapp/i.test(t)
    if (num.replace(/\D/g, '').length >= 8) add(wa ? { type: 'whatsapp', value: num.startsWith('+') ? num : '+53' + num, url: `https://wa.me/${(num.startsWith('+') ? num : '53' + num).replace(/\D/g, '')}` } : { type: 'telefono', value: num, url: `tel:${num}` })
  }
  for (const m of t.matchAll(/[\w.+-]+@[\w-]+\.[\w.]{2,}/g)) add({ type: 'correo', value: m[0], url: `mailto:${m[0]}` })
  for (const m of t.matchAll(/\bwa\.(link|me)\/[\w+]+/gi)) add({ type: 'whatsapp', value: m[0], url: 'https://' + m[0] })
  // @usuario de otra red citado en la biografía («IG: @x», «Instagram @x»)
  // solo la palabra suelta seguida de «:» o «@» («IG: @x», «Instagram @x»), no «ig» dentro de «digital»
  for (const m of t.matchAll(/(?<![\p{L}\d])(instagram|ig|tiktok|tik tok|telegram)(?![\p{L}\d])\s*(?::\s*@?|@)\s*([\w.]{3,30})/giu)) {
    const net = /^(ig|instagram)$/i.test(m[1]) ? 'instagram' : /tik/i.test(m[1]) ? 'tiktok' : 'telegram'
    const h = m[2].replace(/\.$/, '')
    if (!(self && self.network === net && self.handle.toLowerCase() === h.toLowerCase())) add({ type: net, value: '@' + h, url: net === 'instagram' ? `https://www.instagram.com/${h}/` : net === 'tiktok' ? `https://www.tiktok.com/@${h}` : `https://t.me/${h}` })
  }
  return out.slice(0, 8)
}

/** Resumen de la última búsqueda: resultados de Google, perfiles reconocidos y los que no lo son (para añadirlos a mano). */
export interface SearchSummary { results: number; profiles: number; added: number; blocked: boolean; others: { url: string; title: string; query: string }[]; /** perfiles quitados porque su página no está disponible */ gone?: number
  /** candidatos por fuente y pasos (comentarios, Google, directorios, competencia, búsqueda en las redes, perfiles leídos, IA, audiencia medida) */
  phases?: { comments: number; google: number; dirs: number; rivals: number; places: number; read: number; ai: number; quality: number }
  /** candidatos nuevos que no entraron, por motivo */
  rejectedBy?: Record<string, number> }
interface InfState { /** Candidatos de la última búsqueda que no pasaron (con su motivo): se pueden rescatar. */ rejected?: Influencer[]; /** Papelera: eliminados, no disponibles o unidos a otro (se pueden restaurar en Ajustes › Datos). */ trash?: { item: Influencer; at: number; why: string }[]; list: Influencer[]; lastSearch: { at: number; key: string; summary?: SearchSummary } | null; busy: string | null; pct: number; /** perfiles que ya no existen o no están disponibles (no se vuelven a añadir) */ gone: string[]; /** parejas de perfiles que el usuario dijo que no son la misma persona */ notSame: string[] }
export const useInfluencers = create<InfState>()(persist(() => ({ list: [] as Influencer[], lastSearch: null as InfState['lastSearch'], busy: null as string | null, pct: 0, gone: [] as string[], notSame: [] as string[] }), {
  name: 'snm.influencers', version: 1, storage: lazyStorage(), partialize: (s) => ({ list: s.list, lastSearch: s.lastSearch, gone: s.gone, notSame: s.notSame, trash: (s as InfState).trash, rejected: (s as InfState).rejected }),
  merge: (saved, cur) => ({ ...cur, ...(saved as Partial<InfState>), notSame: (saved as Partial<InfState>)?.notSame || [] }),
}))
const setInf = useInfluencers.setState
syncAcrossTabs('snm.influencers', useInfluencers)
export const updateInfluencer = (id: string, p: Partial<Influencer>) => setInf((s) => ({ list: s.list.map((x) => (x.id === id ? rescore({ ...x, ...p, updatedAt: Date.now() }) : x)) }))
/** Lleva influencers a la papelera (no se borran: se pueden restaurar). */
const infTrash = (s: InfState, items: Influencer[], why: string) => [...items.map((item) => ({ item, at: Date.now(), why })), ...(s.trash || []).filter((t) => !items.some((x) => x.id === t.item.id))].slice(0, 3000)
/** El usuario rescata un candidato descartado: entra en la lista y ya no se quita por las reglas. */
export const rescueInfluencer = (id: string) => setInf((s) => {
  const x = (s.rejected || []).find((y) => y.id === id)
  if (!x) return {}
  const { why: _w, ...rest } = x
  return { rejected: (s.rejected || []).filter((y) => y.id !== id), list: [...s.list.filter((y) => y.id !== id), rescore({ ...rest, rescued: true, updatedAt: Date.now() })].sort((a, b) => b.score - a.score) }
})
export const trashInfluencers = (items: Influencer[], why: string) => { if (items.length) setInf((s) => ({ trash: infTrash(s, items, why) })) }
export const restoreInfluencer = (id: string) => setInf((s) => {
  const t = (s.trash || []).find((x) => x.item.id === id)
  if (!t) return {}
  return { list: [t.item, ...s.list.filter((x) => x.id !== id)], trash: (s.trash || []).filter((x) => x.item.id !== id), gone: s.gone.filter((g) => g !== id) }
})
export const removeInfluencer = (id: string) => setInf((s) => { const x = s.list.find((y) => y.id === id); return { list: s.list.filter((y) => y.id !== id), ...(x ? { trash: infTrash(s, [x], 'eliminado') } : {}) } })
/** Borra toda la lista (y la fecha de la última búsqueda, para que la próxima empiece de cero). */
export const clearInfluencers = () => setInf((s) => ({ list: [], lastSearch: null, trash: infTrash(s, s.list, 'lista vaciada') }))

/* ---------- Datos de provincia ---------- */
const DEMONYM: Record<Province, string[]> = {
  'Las Tunas': ['tunero', 'tunera', 'tuneros'], Granma: ['granmense', 'bayames', 'bayamesa', 'manzanillero'], Holguín: ['holguinero', 'holguinera', 'holguineros'],
  'Santiago de Cuba': ['santiaguero', 'santiaguera', 'santiagueros'], Guantánamo: ['guantanamero', 'guantanamera', 'guantanameros', 'baracoense'],
}
const AMBIG = new Set(['colombia', 'mella', 'yara', 'guisa', 'moa', 'cueto', 'banes', 'antilla', 'guama', 'jobabo', 'amancio', 'pilon', 'songo-la maya'])
const n = (s: string) => normL(s)
/** Provincias que nombra un texto (provincia, gentilicio o municipio inequívoco). */
export function provincesIn(text: string): Province[] {
  const t = ' ' + n(text) + ' '
  return PROVINCES.filter((p) => t.includes(' ' + n(p) + ' ') || t.includes(n(p)) || DEMONYM[p].some((d) => t.includes(d))
    || MUNICIPALITIES[p].some((m) => !AMBIG.has(n(m)) && n(m).length >= 5 && t.includes(' ' + n(m) + ' ')))
}
const DIASPORA = /(miami|hialeah|florida|tampa|orlando|houston|texas|las vegas|kentucky|new jersey|nueva york|new york|estados unidos|ee\. ?uu|usa\b|espana|madrid|barcelona|mexico|canada|chile|uruguay|desde fuera|en el exterior|emigrad|exiliad|cubano en|cubana en|cubanos en)/
/** Lo que interesa a la marca (combos de alimentos para las familias en Cuba). */
const TOPICS: { k: string; re: RegExp; w: number }[] = [
  { k: 'comida', re: /(comida|cocina|receta|cocinar|food|foodie|chef|gastronom|alimento|mercado|compras|cooking)/, w: 30 },
  { k: 'familia', re: /(familia|family|mama|madre|mom|abuela|hijos|hogar|casa|parenting)/, w: 15 },
  { k: 'diáspora', re: DIASPORA, w: 20 },
  { k: 'vida en Cuba', re: /(vida en cuba|cuba real|desde cuba|en cuba|cubano|cubana|cubanos|cubanisimo)/, w: 20 },
  { k: 'combos y envíos', re: /(combo|envio|envios|remesa|paquete|encargo|tienda online)/, w: 25 },
  { k: 'compra desde el exterior', re: /((compr|pid|encarg)\w*\W+(\w+\W+){0,3}(desde|en)\W+(el\W+)?(exterior|fuera|afuera|miami|usa|estados unidos|espana))|((envi|mand|llev)\w*\W+(\w+\W+){0,2}(comida|combo|combos|alimentos|paquete|paquetes|jaba)\W+(\w+\W+){0,2}cuba)|((comida|combos?|alimentos|paquetes?|jabas?)\W+(a|para|hacia)\W+cuba)|(tienda\W+online\W+(para|en)\W+cuba)/, w: 30 },
  { k: 'ayuda a la familia', re: /((ayud|apoy|mand|envi|llev)\w*\W+(\w+\W+){0,3}(familia|familiares|mama|abuela|abuelo|hijos|los mios|cuba))|(familias? (en|de) cuba)|remesa/, w: 30 },
  { k: 'vlog', re: /(vlog|vlogger|youtuber|tiktoker|influencer|creador de contenido|creadora de contenido|content creator|blogger)/, w: 15 },
  { k: 'humor', re: /(humor|comedia|comico|risa|memes)/, w: 8 },
]
const RISK: { k: string; re: RegExp }[] = [
  { k: 'contenido político', re: /(dictadura|regimen|patria y vida|castro|diaz[- ]canel|revolucion|comunis|gobierno cubano|protesta|presos politicos|libertad para cuba|mincult|partido comunista)/ },
  { k: 'polémica o denuncias', re: /(estafa|estafador|denuncia|fraude|polemica|escandalo|demanda)/ },
  { k: 'contenido para adultos', re: /(onlyfans|\+18|xxx|contenido adulto|sexy|hot)/ },
]
const MEDIA = /(noticias|periodico|diario|radio|television|\btv\b|canal informativo|revista|news|informativo)/
const BUSINESS = /(tienda|shop|store|envios a cuba|combos a cuba|mercado online|agencia|remesas|delivery|ventas al por mayor|mipyme)/
const CREATOR = /(vlog|youtuber|tiktoker|influencer|creador|creadora|creacion de contenido|content creator|blogger|streamer|figura publica|personaje publico)/

/* ---------- Perfil a partir de un enlace ---------- */
const BAD_FB = /^(groups|events|watch|photo|photos|story\.php|permalink\.php|share|sharer|reel|reels|marketplace|hashtag|login|help|pages|gaming|stories|ads|business|policies)$/i
export function profileOf(url: string, title = ''): { network: Net; handle: string; url: string; post?: boolean } | null {
  let u: URL
  try { u = new URL(url) } catch { return null }
  const host = u.hostname.replace(/^(www|m|web|mobile)\./, '').toLowerCase()
  const seg = u.pathname.split('/').filter(Boolean)
  const fromTitle = (title.match(/\(@([\w.]{2,30})\)/) || title.match(/@([\w.]{2,30})/) || [])[1]
  if (host === 'instagram.com') {
    const own = seg[0] && !['p', 'reel', 'reels', 'explore', 'stories', 'tv', 'accounts', 'popular', 'directory', 'about', 'legal', 'developer', 'web', 'topics', 'direct', 'challenge', 'privacy', 'session', 'emails'].includes(seg[0].toLowerCase())
    const h = own ? seg[0] : fromTitle
    return h ? { network: 'instagram', handle: h.toLowerCase(), url: `https://www.instagram.com/${h}/`, post: !own || seg.length > 1 } : null
  }
  if (host === 'tiktok.com') {
    const h = (seg.find((x) => x.startsWith('@')) || '').slice(1) || fromTitle
    return h ? { network: 'tiktok', handle: h.toLowerCase(), url: `https://www.tiktok.com/@${h}`, post: seg.length > 1 } : null
  }
  if (host === 't.me' || host === 'telegram.me') {
    const h = seg[0] === 's' ? seg[1] : seg[0]
    return h && !['joinchat', 'addstickers', 'share'].includes(h) && !h.startsWith('+') ? { network: 'telegram', handle: h.toLowerCase(), url: `https://t.me/${h}` } : null
  }
  if (host === 'facebook.com' || host === 'fb.com') {
    if (seg[0] === 'profile.php') { const id = u.searchParams.get('id'); return id ? { network: 'facebook', handle: id, url: `https://www.facebook.com/profile.php?id=${id}` } : null }
    const h = seg[0] === 'p' ? seg[1] : seg[0]
    return h && !BAD_FB.test(h) && !/^\d+$/.test(h) ? { network: 'facebook', handle: h.toLowerCase(), url: `https://www.facebook.com/${h}`, post: seg.length > (seg[0] === 'p' ? 2 : 1) } : null
  }
  return null
}
/** Seguidores que muestra un texto («12 K seguidores», «1,2 M followers», «3.400 suscriptores»). */
export function followersIn(text: string): number | null {
  const m = String(text || '').match(/([\d]+(?:[.,]\d+)*)\s*(k|mil|m|mill(?:ones|ón)?|mln)?\s*(?:de\s+)?(seguidores|followers|suscriptores|subscribers|miembros|members|me gusta|likes)/i)
  if (!m) return null
  let num = m[1], mult = 1
  const suf = (m[2] || '').toLowerCase()
  if (suf === 'k' || suf === 'mil') mult = 1e3
  else if (suf) mult = 1e6
  // «1.234» con punto de miles; «1,2» o «1.2» decimal con sufijo
  if (mult > 1) num = num.replace(',', '.')
  else num = num.replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')
  const v = Math.round(parseFloat(num) * mult)
  return isFinite(v) && v > 0 ? v : null
}
/** Nombre legible a partir del usuario («tuamiganaty» → «Tuamiganaty»; «holguinero.miami» → «Holguinero Miami»). */
const prettyHandle = (h: string) => h.replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim()
/** ¿Parece un titular o una publicación y no un nombre? (etiquetas, puntos suspensivos, frases largas) */
/** Títulos de los paneles de la red con la sesión abierta: nunca son el nombre del perfil. */
export const UI_NAME = /^(chats?|notificaciones|notifications|mensajes|messages|messenger|inicio|home|men[uú]|menu|marketplace|amigos|friends|grupos|groups|watch|video|v[ií]deos|reels|crear|create|buscar.*|search.*|configuraci[oó]n.*|settings.*|contactos|contacts|tu perfil|accesos directos|shortcuts|historias|stories|explorar|explore|para ti|for you|siguiendo|following)$/i
const GENERIC = /^(tiktok( - make your day)?|popular on instagram|instagram|facebook|youtube|telegram|iniciar sesi[oó]n|log ?in|inicia sesi[oó]n.*|p[aá]gina no (encontrada|disponible)|page not found|este contenido no est[aá] disponible.*|content (isn't|is not) available.*|sign up|reg[ií]strate)$/i
const looksLikeHeadline = (t: string) => GENERIC.test(t.trim()) || /#|…|\.\.\.|\?|!|^(entrevista|video|vídeo|así|como|cómo|mira|hoy|nuevo|nueva)\b/i.test(t) || t.split(/\s+/).length > 6
const cleanName = (title: string, handle: string) => {
  const t = title.replace(/\s*[•|·-]\s*(instagram|tiktok|facebook|youtube|telegram).*$/i, '').replace(/\s*\(@[\w.]+\)/, '').replace(/^Telegram:\s*(Contact|Contacta con)\s*/i, '').replace(/\s+on (Instagram|TikTok).*$/i, '').replace(/\s+en (Instagram|TikTok).*$/i, '').trim()
  return (t && t.length <= 60 && !looksLikeHeadline(t) ? t : '') || prettyHandle(handle)
}

/* ---------- Perfil público: nombre, foto, biografía, categoría y seguidores ---------- */
export interface PageMeta { ogTitle?: string; ogDesc?: string; ogImage?: string; h1?: string; avatar?: string; avatarData?: string; contacts?: string[] }
/** Categorías de perfil que muestran Instagram y Facebook. */
const CATEGORY = /^(organizaci[oó]n de eventos|planificador(a)? de (eventos|bodas)|wedding planner|blog personal|blog|personal blog|comunidad|entretenimiento|educaci[oó]n|arte|dise[nñ]ador(a)?|servicio de belleza|salud y belleza|belleza, cosm[eé]tica y cuidado personal|compras y ventas minoristas|ropa \(marca\)|marca|producto o servicio|negocio local|restaurante|reposter[ií]a|tienda|servicios|medios de comunicaci[oó]n|canal de video|creador de videos|video creator|podcast|tatuador(a)?|estilista|peluquero|barbero|nutricionista|m[eé]dico|abogado|profesor(a)?|maestr[oa]|ingenier[oa]|artista visual|bailarina|cantautor(a)?|dj|productor(a)?|pastor(a)?|iglesia|organizaci[oó]n sin [aá]nimo de lucro|ong|artista|figura p[uú]blica|personaje p[uú]blico|creador(a)? (digital|de contenido)|blogger|bloguero|m[uú]sico\/banda|m[uú]sico|cantante|actor|actriz|deportista|atleta|emprendedor(a)?|periodista|fot[oó]grafo|maquillador(a)?|modelo|chef|cocinero|comediante|bailar[ií]n|youtuber|gamer|influencer|escritor(a)?|educador(a)?|entrenador(a)? personal|salud\/belleza|comida y bebida|producto\/servicio|empresa local|tienda de ropa|sal[oó]n de belleza|public figure|artist|digital creator|personal blog|musician\/band|video creator|gamer|entrepreneur)$/i
/** Líneas del encabezado del perfil tras la línea de contadores: hasta la primera línea de la interfaz. */
function header(lines: string[], after: RegExp) {
  const i = lines.findIndex((l) => after.test(l.trim()) && l.length < 40)
  if (i < 0) return null
  const out: string[] = []
  for (const l of lines.slice(i + 1, i + 12)) {
    const t = l.trim()
    if (!t) continue
    if (STOP.test(t) || /^(seguir|follow|seguir tambi[eé]n|enviar mensaje|message|destacadas|highlights|publicaciones|posts|reels|etiquetadas|tagged|v[ií]deos|favoritos|me gusta|sugerencias|suggested for you|ver traducci[oó]n|see translation)$/i.test(t)) break
    if (/^(wa\.(me|link)|linktr\.ee|bit\.ly|t\.me)\//i.test(t) || /^[\w.]+\.(com|net|org|link|me|io|co)(\/\S*)?$/i.test(t)) continue // enlaces: van a Contacto
    out.push(t)
  }
  return out
}
/** Restos de la interfaz de las redes que no son del perfil. */
const NOISE = /(n[uú]mero de notificaciones no le[ií]das\s*\d*\+?|(enviar mensaje|editar perfil)(\s+(seguir|siguiendo))?(\s+buscar)?)/gi
const STOP = /^(enviar mensaje|seguir|siguiendo|buscar|publicaciones|informaci[oó]n|menciones|reels|fotos|v[ií]deos|amigos|destacados|detalles|presentaci[oó]n|intro|m[aá]s|me gusta|todo|comentarios|compartir|escribe algo.*|crear publicaci[oó]n)$/i
const FOLLOW = /\d[\d.,]*\s*(k|mil|m|mill(?:ones|ón)?)?\s*(seguidores|followers|suscriptores|subscribers|miembros|members|me gusta)/i
export const tidy = (t: string) => t.replace(NOISE, ' ').replace(/\s+/g, ' ').replace(/^[\s·•|,-]+|[\s·•|,-]+$/g, '').trim()
/** Mensajes de las redes cuando el perfil no existe o no está disponible. */
const UNAVAILABLE = /(esta p[aá]gina no est[aá] disponible|sorry, this page isn'?t available|la p[aá]gina no est[aá] disponible|no se puede encontrar esta cuenta|couldn'?t find this account|este contenido no est[aá] disponible|this content isn'?t available|p[aá]gina no encontrada|page not found|el usuario no existe|user not found|this account (is|has been) (banned|suspended|deleted)|cuenta (suspendida|eliminada|baneada)|este canal no existe|this channel (doesn'?t|does not) exist)/i
export function parseProfile(net: Net, page: { title: string; text: string; meta?: PageMeta }): { name: string; avatar: string; bio: string; category: string; followers: number | null; intro: string; links: string[]; unavailable: boolean } {
  const m = page.meta || {}
  const lines = String(page.text || '').split(/\n+/).map((l) => l.trim()).filter(Boolean)
  let name = '', bio = '', category = '', intro = ''
  const followers = followersIn([m.ogDesc, page.title, ...lines.slice(0, 60)].filter(Boolean).join(' \n '))
  if (net === 'facebook') {
    const i = lines.findIndex((l) => FOLLOW.test(l) && l.length < 90)
    // el primero que sea un nombre: título del perfil, la línea antes de los seguidores o el título de la página
    const okName = (t?: string) => { const v = String(t || '').replace(/\s*\|\s*Facebook.*$/i, '').trim(); return v && !UI_NAME.test(v) && !GENERIC.test(v) && !STOP.test(v) && !FOLLOW.test(v) ? v : '' }
    name = okName(m.h1) || okName(i > 0 ? lines[i - 1] : '') || okName(m.ogTitle) || ''
    if (i >= 0) {
      const out: string[] = []
      for (const l of lines.slice(i + 1, i + 12)) { if (STOP.test(l) || FOLLOW.test(l)) break; if (l.length > 1) out.push(l) }
      // la última línea con «·» suele ser la categoría («Creador digital · Universidad…», «Salón de belleza · €»)
      const ci = out.findIndex((l) => /·/.test(l) && l.length < 120)
      if (ci >= 0) { intro = out[ci]; category = out[ci].split('·')[0].trim(); out.splice(ci, 1) }
      bio = out.join(' ')
    }
    if (!bio && m.ogDesc) bio = m.ogDesc
  } else if (net === 'instagram') {
    name = (m.ogTitle || page.title).replace(/\s*\(@[\w.]+\).*$/, '').replace(/\s*[•|].*$/, '')
    const q = (m.ogDesc || '').match(/[«"“](.+)[»"”]\s*$/)
    bio = q ? q[1] : ''
    // encabezado del perfil abierto: «… seguidos» → nombre, categoría («Artista», «Figura pública»…) y biografía
    const h = header(lines, /^[\d.,]+\s*(k|mil|m|mill\.?)?\s*(seguidos|following)$|(seguidos|following)$/i)
    if (h) {
      const og = name.trim(), first = (h[0] || '').trim()
      // la primera línea es el nombre si coincide con el del título o si no hay título y no es una categoría
      const isName = !!first && !CATEGORY.test(first) && (n(first) === n(og) || (!og && PERSON_NAME.test(first)))
      if (isName) name = first
      const rest = isName || (first && n(first) === n(og)) ? h.slice(1) : h
      if (rest[0] && (CATEGORY.test(rest[0]) || (rest[0].length <= 40 && !/[.!?@#]|\p{Extended_Pictographic}/u.test(rest[0]) && rest.length > 1 && !PERSON_NAME.test(rest[0])))) { category = rest[0]; rest.shift() }
      if (rest.length) bio = rest.join(' ')
    }
  } else if (net === 'tiktok') {
    name = (m.ogTitle || page.title).replace(/\s*\(@[\w.]+\).*$/, '').replace(/\s*[|].*$/, '')
    bio = (m.ogDesc || '').replace(/^.*?(seguidores|followers)\.?\s*/i, '').replace(/^.*?(me gusta|likes)\.?\s*/i, '')
    // perfil abierto: la biografía va después de «… Me gusta»
    const h = header(lines, /(me gusta|likes)$/i)
    if (h?.length) bio = h.join(' ')
  } else {
    name = (m.ogTitle || page.title).replace(/^Telegram:\s*(Contact|Contacta con)\s*/i, '')
    bio = m.ogDesc || ''
  }
  // títulos genéricos de la red cuando el perfil no cargó («TikTok - Make Your Day», «Iniciar sesión»…)
  if (GENERIC.test(name.trim()) || UI_NAME.test(name.trim())) name = ''
  name = tidy(name).slice(0, 80)
  bio = tidy(bio).slice(0, 400)
  // enlaces escritos en el encabezado (wa.link/…, linktr.ee/…): van a Contacto
  const links = lines.slice(0, 60).filter((l) => /^(https?:\/\/)?(wa\.(me|link)|linktr\.ee|bit\.ly|t\.me)\/\S+$/i.test(l.trim())).map((l) => (/^https?:/.test(l) ? l.trim() : 'https://' + l.trim()))
  // perfil no disponible: el aviso de la red ocupa la página (sin seguidores ni encabezado de perfil)
  const unavailable = UNAVAILABLE.test([page.title, m.ogTitle, ...lines.slice(0, 25)].filter(Boolean).join(' \n ')) && followers == null
  return { name: name && !looksLikeHeadline(name) ? name : '', avatar: m.avatarData || m.avatar || m.ogImage || '', bio, category: tidy(category).slice(0, 60), followers, intro: tidy(intro).slice(0, 200), links, unavailable }
}
const tier = (f: number | null) => (f == null ? 'sin dato' : f < 1000 ? 'menos de 1 K' : f < 10_000 ? 'nano' : f < 100_000 ? 'micro' : f < 1_000_000 ? 'macro' : 'mega')
export const tierTxt = (f: number | null) => { const t = tier(f); return f == null ? 'seguidores sin dato' : `${fmtFollowers(f)} seguidores · ${t}` }
export const fmtFollowers = (f: number | null) => (f == null ? '—' : f >= 1e6 ? `${(f / 1e6).toFixed(1).replace('.0', '')} M` : f >= 1e3 ? `${(f / 1e3).toFixed(f >= 1e4 ? 0 : 1).replace('.0', '')} K` : String(f))

/* ---------- Puntuación ---------- */
const cap = (x: number) => Math.max(0, Math.min(100, Math.round(x)))
export function rescore(x: Influencer): Influencer {
  const text = n(x.evidence.map((e) => e.text).join(' ') + ' ' + x.name + ' ' + (x.bio || '') + ' ' + (x.category || ''))
  const topics = TOPICS.filter((t) => t.re.test(text))
  // el tema puntúa por las palabras del objetivo configurado (y, como apoyo, por los temas generales)
  const goal = goalMatches(text + ' ' + (x.dirs || []).join(' '))
  const base = topics.filter((t) => BASE_TOPICS.includes(t.k))
  const topic = cap(goal.length * 30 + base.length * 30 + topics.filter((t) => !BASE_TOPICS.includes(t.k)).reduce((a, t) => a + t.w, 0) * 0.4 + ((x.sim ?? 0) >= 0.8 ? 20 : 0))
  const q = x.quality
  const province = cap((x.provinces.length ? 70 : 0) + (x.diaspora ? 20 : 0) + (x.provinces.length > 1 ? 10 : 0) + (q && q.local >= 0.5 ? 15 : 0))
  const f = x.followers
  // la audiencia medida corrige la de los seguidores: interacción baja (seguidores comprados) o cuenta inactiva restan
  const audience = cap((f == null ? 30 : f < 1000 ? 20 : f < 10_000 ? 70 : f < 100_000 ? 100 : f < 1_000_000 ? 75 : 45)
    - (q?.flags.includes(LOW_ER) ? 40 : 0) - (q?.flags.includes(INACTIVE) ? 35 : 0) + (q?.er != null && q.er >= 30 ? 10 : 0))
  const relation = cap((x.brandMention ? 60 : 0) + (x.kind === 'embajador' ? 40 : 0) + (x.rivals.length ? 10 : 30))
  const risk = Math.min(60, x.risk.length * 30)
  const kindAdj = x.kind === 'negocio' ? -40 : x.kind === 'medio' ? -20 : x.kind === 'creador' ? 10 : x.kind === 'persona' || x.kind === 'embajador' ? 5 : 0
  const score = cap(0.35 * topic + 0.25 * province + 0.2 * audience + 0.2 * relation - risk + kindAdj)
  return { ...x, goal, topics: [...new Set([...base.map((t) => t.k), ...goal, ...topics.map((t) => t.k)])].slice(0, 7), parts: { topic, province, audience, relation, risk }, score }
}
/** Nombres o usuarios de negocios (no personas): tiendas, combos, envíos… */
const BIZ_NAME = /(combo|combos|shop|tienda|store|market|mercado|envio|envios|delivery|express|agencia|import|export|mipyme|ventas|outlet|boutique|oficial|official|restaurante|restaurant|cafe\b|cafeteria|paladar|\bbar\b|hotel|hostal|pizzeria|panaderia|dulceria|reposteria|farmacia|bodega|ferreteria|\bgym\b|spa\b|salon|barberia|peluqueria|taller|clinica|^reel\d*|^popular|\.com\b|com$|s\.a\.?$|srl|llc)/
/** Medios conocidos de Cuba y su diáspora, y palabras de medios en el nombre. */
const MEDIA_NAME = /(eltoque|el toque|cibercuba|cubanet|14ymedio|diariodecuba|martinoticias|adncuba|cubadebate|periodicocubano|directoriocubano|cubahora|granma|radio|tv\b|noticias|news|diario|periodico|revista|informativo)/
/** ¿Parece el nombre de una persona? (2 a 4 palabras con mayúscula inicial, sin palabras de negocio) */
/** Nombres de pila frecuentes (para reconocer a una persona en usuarios como «yanelisleyva2020» o «tuamiganaty»). */
const FIRST_NAMES = ['maria', 'mari', 'ana', 'yaneli', 'yanelis', 'yuli', 'yulie', 'yuliet', 'natali', 'nataly', 'naty', 'carlos', 'jose', 'luis', 'juan', 'yoan', 'yohan', 'yudith', 'yamila', 'dayana', 'daniel', 'dani', 'alejandro', 'ale', 'laura', 'claudia', 'lisandra', 'yaima', 'yoel', 'yordanis', 'yusleidy', 'leidy', 'arlety', 'yaniel', 'yasiel', 'yunior', 'yuniel', 'yanet', 'yanelys', 'dayami', 'yamilet', 'lianet', 'liset', 'mayelin', 'yailin', 'jorge', 'pedro', 'miguel', 'raul', 'roberto', 'rafael', 'yasmany', 'osmany', 'adrian', 'alexis', 'yadira', 'marta', 'rosa', 'carmen', 'isabel', 'patricia', 'yoandra', 'yenisel', 'yudel', 'harry', 'landy', 'frank', 'kevin', 'brian', 'chiki', 'cuqui', 'pepe', 'pepito', 'mama', 'abuela', 'tia', 'tio', 'joiker', 'joel', 'noel', 'nelson', 'ernesto', 'ariel', 'yuri', 'leo', 'leonel', 'manuel', 'manolo', 'lazaro', 'yaimara', 'yanisleidy', 'yanara']
const hasFirstName = (t: string) => { const h = n(t).replace(/[^a-z]/g, ' '); return FIRST_NAMES.some((f) => new RegExp(`(^|\\s|[^a-z])${f}`).test(h) || h.replace(/\s/g, '').startsWith(f) || h.replace(/\s/g, '').includes('amiga' + f) || h.replace(/\s/g, '').includes('amigo' + f)) }
const PERSON_NAME = /^\p{Lu}[\p{L}'’-]+(\s+(de|del|la|las|los|y|\p{Lu}[\p{L}'’-]+)){1,4}(\s*\(.*\))?$/u
const CAT_CREATOR = /(creador|creadora|blogger|bloguero|figura publica|personaje publico|artista|influencer|youtuber|gamer|comediante|chef|cocinero)/
const CAT_MEDIA = /(medio de comunicacion|noticias|periodico|revista|radio|television|sitio web de noticias|periodista)/
const CAT_BUSINESS = /(salon|tienda|restaurante|cafeteria|peluqueria|barberia|empresa|negocio|comercio|servicio|agencia|clinica|taller|producto|marca|ropa|belleza|estetica|inmobiliaria)/
function classify(x: Influencer): Influencer {
  const text = n(x.evidence.map((e) => e.text).join(' ') + ' ' + displayName(x) + ' ' + x.handle + ' ' + (x.bio || ''))
  const cat = n(x.category || '')
  // la categoría del perfil manda (Facebook la muestra: «Creador digital», «Salón de belleza»…)
  const shown = displayName(x)
  const who = n(shown + ' ' + x.handle)
  const person = PERSON_NAME.test(shown.trim()) && !BIZ_NAME.test(who) && !MEDIA_NAME.test(who)
  // primero la categoría del perfil; después el nombre (los negocios y medios se reconocen por su nombre); al final el texto
  const bioCreator = CREATOR.test(n(x.bio || ''))
  const kind: InfKind = x.kind === 'embajador' ? 'embajador' : x.manual ? (CREATOR.test(text) || (cat && CAT_CREATOR.test(cat)) ? 'creador' : 'persona')
    : (cat && CAT_CREATOR.test(cat)) || bioCreator ? 'creador' : cat && CAT_MEDIA.test(cat) ? 'medio' : cat && CAT_BUSINESS.test(cat) ? 'negocio'
    : MEDIA_NAME.test(who) ? 'medio' : BIZ_NAME.test(who) ? 'negocio'
    : CREATOR.test(text) ? 'creador' : person ? 'persona' : BUSINESS.test(text) ? 'negocio' : MEDIA.test(text) ? 'medio'
    // sin señales claras: persona si su nombre o usuario lleva un nombre de pila, o si es TikTok con nombre de persona; si no, una cuenta
    : hasFirstName(shown + ' ' + x.handle) ? (x.network === 'tiktok' ? 'creador' : 'persona') : 'cuenta'
  const risk = [...new Set([...x.risk.filter((r) => r.startsWith('la IA')), ...RISK.filter((r) => r.re.test(text)).map((r) => r.k)])]
  const provinces = [...new Set([...x.provinces, ...provincesIn(text)])] as Province[]
  const fixed = new Set(x.edited || [])
  return rescore({ ...x, kind, risk, provinces: fixed.has('provinces') ? x.provinces : PROVINCES.filter((p) => provinces.includes(p)), diaspora: fixed.has('diaspora') ? x.diaspora : x.diaspora || DIASPORA.test(text) })
}

/* ---------- Fase 1: candidatos ---------- */
/* ---------- Directorios de influencers (páginas públicas de Modash y Heepsy) ---------- */
const slug = (p: string) => p.toLowerCase().replace(/\s+/g, '-')
/** Páginas públicas de directorios con influencers de Cuba: generales, por tema (comida, familia) y por provincia. */
/** Listados temáticos de Modash que corresponden a las palabras del objetivo. */
const DIR_TOPICS: { slug: string; label: string; re: RegExp }[] = [
  { slug: 'food', label: 'comida', re: /(comida|aliment|cocina|receta|combo|gastronom|restaur|chef|food)/ },
  { slug: 'family', label: 'familia', re: /(familia|mama|madre|hijos|remesa|hogar|family)/ },
  { slug: 'beauty', label: 'belleza', re: /(belleza|maquillaje|cosmet|estetica|beauty)/ },
  { slug: 'skincare', label: 'cuidado de la piel', re: /(piel|skincare|crema)/ },
  { slug: 'fitness', label: 'fitness', re: /(fitness|gimnasio|entrena|deporte|salud)/ },
  { slug: 'fashion', label: 'moda', re: /(moda|ropa|fashion|vestir)/ },
]
export function directoryPages(provs: readonly Province[], o = objective()) {
  const M = 'https://www.modash.io/find-influencers/cuba'
  const kw = (o.keywords.length ? o.keywords : DEFAULT_GOAL).join(' ')
  return [
    ...DIR_TOPICS.filter((t) => t.re.test(kw)).map((t) => ({ url: `${M}/${t.slug}`, label: `Modash · ${t.label} en Cuba`, topic: t.label })),
    { url: `${M}/micro`, label: 'Modash · microinfluencers de Cuba' },
    { url: M, label: 'Modash · influencers de Cuba' },
    { url: 'https://www.heepsy.com/es/buscar-influencers/tiktok/cuba', label: 'Heepsy · TikTok en Cuba' },
    { url: 'https://www.heepsy.com/es/buscar-influencers/instagram/cuba', label: 'Heepsy · Instagram en Cuba' },
    ...provs.map((p) => ({ url: `${M}/${slug(p)}`, label: `Modash · ${p}`, province: p })),
  ] as { url: string; label: string; topic?: string; province?: Province }[]
}
/** Búsquedas para descubrir más páginas de esos directorios sobre Cuba (comida, familia, provincias). */
/** Búsqueda fija: personas que promueven la ayuda a las familias cubanas o el envío de comida y combos a Cuba. */
export const baseQueries = () => [
  { p: undefined, q: '(site:tiktok.com OR site:instagram.com OR site:facebook.com) ("combos a Cuba" OR "comida a Cuba" OR "mandar comida a Cuba" OR "ayuda a mi familia en Cuba" OR "enviar comida a Cuba")' },
]
export const directoryQueries = () => [
  { p: undefined, q: '(site:modash.io/find-influencers OR site:heepsy.com) cuba (food OR family OR comida OR familia OR santiago OR holguín OR granma OR guantánamo OR "las tunas")' },
]
const DIR_HOST = /(^|\.)(modash\.io|heepsy\.com)$/
/** Candidatos de las páginas de directorios: cada perfil enlazado, con la provincia y el tema del listado. */
export function candidatesFromDirectories(pages: { url: string; title: string; social?: string[] }[], meta: { url: string; label: string; topic?: string; province?: Province }[], opts: { rivals: string[]; brand: string }) {
  const hits: (SearchHit & { province?: Province })[] = []
  pages.forEach((pg) => {
    const m = meta.find((x) => x.url === pg.url) || { url: pg.url, label: pg.title || new URL(pg.url).hostname, province: provincesIn(pg.url + ' ' + pg.title)[0] }
    const host = (() => { try { return new URL(pg.url).hostname.replace(/^www\./, '') } catch { return '' } })()
    ;(pg.social || []).forEach((u) => {
      // las cuentas del propio directorio no son influencers
      if (/modash|heepsy|favikon|hypeauditor/i.test(u)) return
      hits.push({ query: 'directorio', pos: 0, url: u, title: '', snippet: `Aparece en ${m.label}${m.topic ? ` (${m.topic})` : ''} · ${host}`, province: m.province })
    })
  })
  return candidatesFromHits(hits, opts).map((x) => ({ ...x, dirs: [...new Set(x.evidence.map((e) => (e.text.match(/Aparece en (Modash|Heepsy)/) || [])[1]).filter(Boolean) as string[])], evidence: x.evidence.map((e) => ({ ...e, source: 'directorio' as const })) }))
}

/** Búsquedas de personas que hablan de la marca (reseñas, recomendaciones, colaboraciones) en cada red. */
export function brandQueries(brand: string) {
  const b = brand.trim()
  if (!b || b === 'la marca') return []
  return [
    { p: undefined, q: `"${b}" (site:tiktok.com OR site:instagram.com)` },
    { p: undefined, q: `"${b}" site:facebook.com (recomiendo OR "gracias a" OR combo OR llegó OR reseña)` },
  ]
}
/** Búsquedas por provincia: creadores por red, gentilicio (de la provincia y de la diáspora) y palabras de creador. */
export function influencerQueries(provs: readonly Province[], o = objective()) {
  // pocas consultas y agrupadas: muchas búsquedas seguidas hacen que Google pida verificar que no eres un robot
  const topic = `(${(o.keywords.length ? o.keywords : DEFAULT_GOAL).slice(0, 5).join(' OR ')})`
  return provs.flatMap((p) => {
    const [d1, d2] = DEMONYM[p]
    return [
      { p, q: `(site:instagram.com OR site:tiktok.com) "${p}" Cuba ${topic}` },
      { p, q: `site:facebook.com "${p}" Cuba ("creador de contenido" OR "creadora de contenido" OR "creador digital" OR vlog)` },
      { p, q: `("${d1}" OR "${d2}") (influencer OR tiktoker OR "creadora de contenido") ${topic}` },
      // pregunta abierta: va en el modo IA de Google (si está disponible); sus fuentes traen listas y perfiles
      ...(aiReady() ? [{ p, q: `¿Qué creadores de contenido o influencers de ${p}, Cuba, son conocidos en TikTok, Instagram o Facebook?` }] : []),
    ]
  })
}
/** Candidatos de los resultados de la búsqueda (perfiles de Instagram, TikTok, Facebook o Telegram). */
export function candidatesFromHits(hits: (SearchHit & { province?: Province })[], opts: { rivals: string[]; brand: string; now?: number }): Influencer[] {
  const out = new Map<string, Influencer>()
  const now = opts.now ?? Date.now()
  hits.forEach((h) => {
    const pr = profileOf(h.url, h.title)
    if (!pr) return
    const key = pr.network + ':' + pr.handle
    const text = `${h.title}. ${h.snippet}`
    const cur = out.get(key) || {
      id: 'i' + key.replace(/[^a-z0-9]/gi, '').slice(0, 40), name: pr.post ? prettyHandle(pr.handle) : cleanName(h.title, pr.handle), handle: pr.handle, network: pr.network, url: pr.url,
      provinces: [] as Province[], diaspora: false, followers: null, evidence: [] as Evidence[], topics: [], kind: 'persona' as InfKind, risk: [], rivals: [], brandMention: false,
      score: 0, parts: { topic: 0, province: 0, audience: 0, relation: 0, risk: 0 }, status: 'revisar' as InfStatus, foundAt: now, updatedAt: now,
    }
    if (h.province && !cur.provinces.includes(h.province)) cur.provinces.push(h.province)
    if (!cur.evidence.some((e) => e.text === text)) cur.evidence.push({ text: text.slice(0, 300), url: h.url, source: 'google' })
    cur.followers = followersIn(text) ?? cur.followers
    const t = n(text)
    cur.rivals = [...new Set([...cur.rivals, ...opts.rivals.filter((r) => r.length >= 4 && t.includes(n(r)))])]
    cur.brandMention ||= !!opts.brand && t.includes(n(opts.brand))
    out.set(key, cur)
  })
  return [...out.values()].map(classify)
}
/** Candidatos de los comentarios: clientes que ya recomiendan la marca y páginas que publican en los seguimientos. */
export async function candidatesFromComments(opts: { rivals: string[]; brand: string; days?: number }): Promise<Influencer[]> {
  const { tracks } = useTR.getState()
  if (!tracks.length) return []
  const from = new Date(Date.now() - (opts.days ?? 90) * 864e5).toISOString().slice(0, 10)
  const g = await gather(tracks.map((t) => t.id), { from, basis: 'comment' }).catch(() => null)
  if (!g) return []
  const bk = brandKeys()
  type C = { authorName: string; authorUrl?: string; text: string; reactions?: number; _postAuthor?: string; _postUrl?: string; isTeam?: boolean }
  const cs = g.comments as unknown as C[]
  const by = new Map<string, { name: string; url: string; n: number; reactions: number; fan: number; quotes: string[]; provs: Set<Province> }>()
  cs.forEach((c) => {
    if (!c.authorName || !c.authorUrl || !/facebook|instagram|tiktok/.test(c.authorUrl) || c.isTeam) return
    const t = n(c.text || ''), s = sentiment(c.text || '')
    const x = by.get(c.authorUrl) || { name: c.authorName, url: c.authorUrl, n: 0, reactions: 0, fan: 0, quotes: [], provs: new Set<Province>() }
    x.n++; x.reactions += c.reactions || 0
    if (s.label === 'positivo' && (brandIn(t, bk) || brandIn(n(c._postAuthor || ''), bk))) { x.fan++; if (x.quotes.length < 2) x.quotes.push((c.text || '').replace(/\s+/g, ' ').slice(0, 160)) }
    provincesIn(c.text || '').forEach((p) => x.provs.add(p))
    by.set(c.authorUrl, x)
  })
  const now = Date.now(), out: Influencer[] = []
  by.forEach((x) => {
    if (x.fan < 2 && !(x.fan >= 1 && x.reactions >= 15)) return
    const pr = profileOf(x.url, x.name)
    if (!pr) return
    out.push(classify({
      id: 'i' + (pr.network + pr.handle).replace(/[^a-z0-9]/gi, '').slice(0, 40), name: x.name, handle: pr.handle, network: pr.network, url: pr.url,
      provinces: [...x.provs], diaspora: false, followers: null,
      evidence: x.quotes.map((q) => ({ text: `Comentó: «${q}»`, url: x.url, source: 'comentarios' as const })),
      topics: [], kind: 'embajador', risk: [], rivals: [], brandMention: true, score: 0, parts: { topic: 0, province: 0, audience: 0, relation: 0, risk: 0 },
      status: 'revisar', foundAt: now, updatedAt: now, notes: `${x.n} comentarios, ${x.reactions} reacciones; ${x.fan} a favor de la marca.`,
    }))
  })
  return out
}
/**
 * Candidatos de la competencia: las cuentas que mencionan o etiquetan en sus publicaciones («@usuario», «gracias a
 * @usuario»). Ya colaboran con negocios de combos: son los más útiles para la marca.
 */
export function candidatesFromRivals(opts: { rivals: string[]; brand: string }, now = Date.now()): Influencer[] {
  const st = useCompetition.getState()
  const posts = (st.socialPosts?.posts || []).filter((p) => p.source === 'perfil' && !p.referent && (p.network === 'instagram' || p.network === 'tiktok' || p.network === 'facebook'))
  // (sus propias cuentas y las de la marca no)
  const own = new Set(st.competitors.flatMap((c) => (c.socials || []).map((x) => x.handle.toLowerCase())))
  const bk = brandKeys().map((k) => k.replace(/[^a-z0-9]/g, '')).filter((k) => k.length >= 4)
  const brandAcc = new Set((st.brand.socials || []).map((x) => x.handle.toLowerCase()))
  // publicaciones de la propia marca: quienes menciona o etiqueta ya colaboran con ella
  const isBrandPost = (p: (typeof posts)[number]) => (!!opts.brand && n(p.who) === n(opts.brand)) || brandAcc.has(String(p.account || '').toLowerCase()) || bk.some((k) => n(p.who).replace(/[^a-z0-9]/g, '').includes(k))
  const hits: (SearchHit & { province?: Province })[] = []
  const by = new Map<string, string[]>(), mine = new Set<string>()
  posts.forEach((p) => {
    const ms = p.mentions?.length ? p.mentions : mentionsIn(p.text)
    const brandPost = isBrandPost(p)
    // la provincia que nombra la publicación («… en Guantánamo»): la de la colaboración
    const prov = provincesIn(p.text || '')[0]
    ms.filter((h) => !own.has(h) && !brandAcc.has(h) && !bk.some((k) => h.replace(/[^a-z0-9]/g, '').includes(k))).forEach((h) => {
      const url = p.network === 'tiktok' ? `https://www.tiktok.com/@${h}` : p.network === 'instagram' ? `https://www.instagram.com/${h}/` : `https://www.facebook.com/${h}`
      hits.push({ query: brandPost ? 'marca' : 'competencia', pos: 0, url, title: `@${h}`, snippet: `${brandPost ? `Colabora con ${opts.brand}: lo menciona en su publicación` : `Mencionado por ${p.who}`} en ${NET_TXT[p.network]}: «${String(p.text || '').replace(/\s+/g, ' ').slice(0, 140)}»`, ...(prov ? { province: prov } : {}) })
      if (brandPost) mine.add(p.network + ':' + h)
      else by.set(p.network + ':' + h, [...new Set([...(by.get(p.network + ':' + h) || []), p.who])])
    })
  })
  return candidatesFromHits(hits, { ...opts, now }).map((x) => classify({ ...x, rivals: [...new Set([...x.rivals, ...(by.get(x.network + ':' + x.handle) || [])])].filter((r) => n(r) !== n(opts.brand)),
    ...(mine.has(x.network + ':' + x.handle) ? { brandMention: true } : {}),
    evidence: x.evidence.map((e) => ({ ...e, source: /(^|\. )Colabora con /.test(e.text) ? 'marca' as const : 'competencia' as const })) }))
}
/** Extensión que devuelve las cuentas de las páginas de búsqueda de las redes. */
export const PLACES_EXT_VERSION = '2.7.3'
/** Búsquedas de cuentas por lugar dentro de las redes: TikTok (provincia y gentilicio) y páginas de Facebook de creadores. */
export function placeSearchPages(provs: readonly Province[]) {
  return provs.flatMap((p) => [
    { url: `https://www.tiktok.com/search/user?q=${encodeURIComponent(p)}`, p, label: `TikTok · cuentas de ${p}` },
    { url: `https://www.tiktok.com/search/user?q=${encodeURIComponent(DEMONYM[p][0])}`, p, label: `TikTok · ${DEMONYM[p][0]}` },
    { url: `https://www.facebook.com/search/pages/?q=${encodeURIComponent(`${p} creador digital`)}`, p, label: `Facebook · creadores de ${p}` },
  ])
}
/** Candidatos de esas búsquedas: cada cuenta con el texto de su tarjeta (nombre, usuario y seguidores) y la provincia buscada. */
export function candidatesFromPlaces(pages: { url: string; profiles?: { url: string; label: string; ctx: string }[] }[], meta: { url: string; p: Province; label: string }[], opts: { rivals: string[]; brand: string }) {
  const hits: (SearchHit & { province?: Province })[] = []
  pages.forEach((pg) => {
    const m = meta.find((x) => x.url === pg.url) || meta.find((x) => pg.url.startsWith(x.url.split('?')[0]) && decodeURIComponent(pg.url).includes(decodeURIComponent(x.url.split('q=')[1] || '')))
    ;(pg.profiles || []).forEach((pr) => { if (profileOf(pr.url)) hits.push({ query: 'redes', pos: 0, url: pr.url, title: pr.label, snippet: `${pr.ctx} · encontrado en ${m?.label || 'la búsqueda de la red'}`, province: m?.p }) })
  })
  return candidatesFromHits(hits, opts).map((x) => classify({ ...x, evidence: x.evidence.map((e) => ({ ...e, source: 'redes' as const })) }))
}

/* ---------- Calidad de la audiencia ---------- */
const EAST_RE = /\b(cuba|cubano|cubana|cubanos|las tunas|tunero|granma|bayamo|manzanillo|holguin|holguinero|santiago de cuba|santiaguero|guantanamo|guantanamero|baracoa|oriente)\b/
/**
 * Mide la audiencia real de los mejores candidatos (hasta 12, una vez al mes): abre su cuadrícula y sus últimas
 * publicaciones. Interacción por cada 1000 seguidores (muy baja: posibles seguidores comprados), ritmo de publicación,
 * última publicación (inactivo si pasan 60 días) y cuántas hablan de Cuba o de las provincias.
 */
export async function readAudience(list: Influencer[], step: (s: string, p?: number) => void, send = publisherCommand, now = Date.now()): Promise<Influencer[]> {
  const todo = list.filter((x) => x.network !== 'telegram' && !x.gone && (x.followers ?? 0) >= MIN_FOLLOWERS && (!x.quality || now - x.quality.at > 30 * 864e5)).slice(0, 12)
  if (!todo.length) return list
  step(`Midiendo la audiencia real de ${todo.length} perfiles…`, 92)
  const prof = (x: Influencer) => ({ network: x.network as 'instagram' | 'tiktok' | 'facebook', url: x.url, handle: x.handle })
  const fr = await publisherCommandRetry('sites', { sites: todo.map((x, i) => { const urls = feedUrls(prof(x)); return { key: 'q' + i, urls, per: urls.length, render: 'force', wait: x.network === 'instagram' ? 6000 : 4500 } }), perSite: 2 }, 10 * 60_000, (m) => step(m), send).catch(() => null)
  if (!fr?.ok) return list
  type Pg = { url: string; title: string; text: string; meta?: { ogTitle?: string; ogDesc?: string }; stats?: PostStats; posts?: { url: string; label: string }[] }
  const feeds = new Map(((fr.sites as { key: string; pages: Pg[] }[]) || []).map((x) => [x.key, x.pages.flatMap((p) => p.posts || [])]))
  const picks = todo.flatMap((x, i) => pickFromFeed(feeds.get('q' + i) || [], prof(x).network, 4, x.handle).filter((l) => !l.spare).slice(0, 3).map((l) => ({ i, url: l.url, label: l.label })))
  const pr = picks.length ? await publisherCommandRetry('sites', { sites: picks.map((t, k) => ({ key: 'p' + k, urls: [t.url], per: 1, render: todo[t.i].network === 'tiktok' ? true : 'force', wait: 3500 })), perSite: 1 }, 10 * 60_000, (m) => step(m), send).catch(() => null) : null
  const pages = new Map(((pr?.ok ? (pr.sites as { key: string; pages: Pg[] }[]) : []) || []).map((x) => [x.key, x.pages[0]]))
  // competidores (nombre, otros nombres, usuarios en redes) y la marca: para saber a quién nombra cada influencer
  const flatK = (x: string) => n(x).replace(/^(la|el|los|las)\s+/, '').replace(/[^a-z0-9]/g, '')
  const whoNamed = [
    ...useCompetition.getState().competitors.filter((c) => c.status !== 'descartado' as never).map((c) => ({ who: c.name, brand: false, keys: [...new Set([c.name, ...(c.aliases || []), ...(c.socials || []).map((p) => p.handle)].map(flatK).filter((k) => k.length >= 4))] })),
    { who: getPrefs().report.client || brandKeys()[0] || 'la marca', brand: true, keys: brandKeys().map(flatK).filter((k) => k.length >= 4) },
  ].filter((w) => w.keys.length)
  const out = new Map<string, Influencer>()
  todo.forEach((x, i) => {
    const links = feedLinksOf(feeds.get('q' + i) || [], prof(x).network, x.handle)
    const read = picks.map((t, k) => ({ t, pg: pages.get('p' + k) })).filter((r) => r.t.i === i && r.pg)
    const posts = read.map((r) => ({ post: postFromPage({ name: x.name }, prof(x).network, r.t.url, r.pg!, r.t.label, now), text: `${r.pg!.stats?.desc || ''} ${r.pg!.meta?.ogDesc || ''} ${String(r.pg!.text || '').slice(0, 3000)}` }))
    if (!links.length && !posts.length) return
    const eng = posts.map((p) => engagementOf(p.post)).filter((e) => e > 0).sort((a, b) => a - b)
    const med = eng.length ? eng[eng.length >> 1] : null
    const er = med != null && x.followers ? Math.round((med / x.followers) * 10000) / 10 : null
    const cad = cadenceOf(links, now)
    const dates = [...posts.map((p) => p.post.postedAt).filter((d): d is number => !!d), ...links.map((l) => dateFromLink(l.url)).filter((d): d is number => d != null)]
    const last = dates.length ? Math.max(...dates) : null
    const recent = posts.map((p) => p.post.postedAt).filter((d): d is number => !!d && now - d < 30 * 864e5)
    const perWeek = cad ? Math.round((cad.d30 / 30) * 7 * 10) / 10 : recent.length >= 2 ? Math.round((recent.length / 30) * 7 * 10) / 10 : null
    const local = posts.length ? Math.round((posts.filter((p) => EAST_RE.test(n(p.text))).length / posts.length) * 100) / 100 : 0
    // a quién nombra en su texto (competidores o la marca) y en qué tono
    const about = read.flatMap((r) => {
      const cap = `${r.pg!.stats?.desc || ''} ${r.pg!.meta?.ogDesc || ''}`.replace(/\s+/g, ' ').trim()
      const t = n(cap), flatT = t.replace(/[^a-z0-9]/g, '')
      if (!cap) return []
      const tone = sentiment(cap).label as 'positivo' | 'negativo' | 'neutro'
      const at = r.pg!.stats?.time ? r.pg!.stats.time * 1000 : null
      const hits = whoNamed.filter((w) => w.keys.some((k) => (k.length >= 5 ? flatT.includes(k) : new RegExp(`\\b${k}\\b`).test(t)))).map((w) => ({ who: w.who, ...(w.brand ? { brand: true } : {}), tone, url: r.t.url, text: cap.slice(0, 200), at }))
      return hits
    })
    const flags = [
      ...(er != null && (x.followers ?? 0) >= 5000 && er < 3 ? [LOW_ER] : []),
      ...(last != null && now - last > 60 * 864e5 ? [INACTIVE] : []),
      ...(local >= 0.5 ? ['habla de Cuba o de las provincias'] : []),
    ]
    out.set(x.id, rescore({ ...x, quality: { at: now, posts: posts.length, er, perWeek, local, last, flags, ...(about.length ? { about: about.slice(0, 8) } : {}) } }))
  })
  return list.map((x) => out.get(x.id) || x)
}

const merge = (a: Influencer, b: Influencer): Influencer => classify(keepEdited(a, {
  ...a, provinces: [...new Set([...a.provinces, ...b.provinces])] as Province[], followers: b.followers ?? a.followers,
  evidence: [...a.evidence, ...b.evidence.filter((e) => !a.evidence.some((x) => x.text === e.text))].slice(0, 8),
  rivals: [...new Set([...a.rivals, ...b.rivals])], brandMention: a.brandMention || b.brandMention, diaspora: a.diaspora || b.diaspora,
  kind: a.kind === 'embajador' || b.kind === 'embajador' ? 'embajador' : 'persona', updatedAt: Date.now(),
  dirs: [...new Set([...(a.dirs || []), ...(b.dirs || [])])],
  quality: a.quality || b.quality, rescued: a.rescued || b.rescued,
  name: a.profileAt ? a.name : b.name || a.name, avatar: a.avatar || b.avatar, bio: a.bio || b.bio, category: a.category || b.category, profileAt: a.profileAt, contacts: a.contacts || b.contacts,
}))
/** Añade candidatos a la lista sin perder el estado, el código ni las notas de los que ya estaban. */
export function mergeCandidates(list: Influencer[], found: Influencer[]) {
  const out = [...list]
  found.forEach((f) => {
    // perfil ya unificado en la ficha de otra red: se actualiza dentro de esa ficha
    const j = out.findIndex((x) => x.alts?.some((a) => a.id === f.id))
    if (j >= 0) { out[j] = { ...out[j], alts: out[j].alts!.map((a) => (a.id === f.id ? merge(a, f) : a)) }; return }
    const i = out.findIndex((x) => x.id === f.id); if (i < 0) out.push(f); else out[i] = { ...merge(out[i], f), status: out[i].status, code: out[i].code, notes: out[i].notes || f.notes, postUrls: out[i].postUrls, trackId: out[i].trackId, aiTopic: out[i].aiTopic } })
  return out.sort((a, b) => b.score - a.score)
}

/* ---------- Fase 2: perfil público e IA ---------- */
/** Lectura del perfil actual: foto del perfil (no la de la cuenta conectada) y contactos solo de la biografía. */
const PROF_V = 6
/** Lee los perfiles con la extensión: biografía y seguidores (en Instagram, de la descripción de la página). */
async function readProfiles(list: Influencer[], step: (s: string, p?: number) => void, send = publisherCommand) {
  if (!list.length) return list
  step(`Leyendo ${list.length} perfiles públicos…`, 72)
  // Facebook e Instagram se abren en una pestaña; TikTok y Telegram se leen primero directamente (sus datos traen la foto)
  const sites = list.map((x) => ({ key: x.id, urls: [x.url], per: 1, render: x.network === 'facebook' || x.network === 'instagram' ? 'force' : true, wait: x.network === 'instagram' ? 5000 : 3000 }))
  const rs = await publisherCommandRetry('sites', { sites, perSite: 1, avatars: true }, 8 * 60_000, (m) => step(m), send)
  if (!rs.ok) return list
  const pages = new Map(((rs.sites as { key: string; pages: { url: string; title: string; text: string; meta?: PageMeta }[] }[]) || []).map((s) => [s.key, s.pages[0]]))
  return list.map((x) => {
    const p = pages.get(x.id)
    if (!p?.text && !p?.meta) return x
    const pr = parseProfile(x.network, p)
    if (pr.unavailable) return { ...x, gone: true, profileAt: Date.now(), profV: PROF_V }
    const about = [pr.category, pr.bio].filter(Boolean).join(' · ')
    const contacts = contactsFrom([pr.bio, pr.intro || pr.category].filter(Boolean).join(' · '), [...(p.meta?.contacts || []), ...pr.links], x)
    return classify(keepEdited(x, {
      ...x, profV: PROF_V, contacts, name: pr.name || x.name, avatar: pr.avatar || (x.profV === PROF_V ? x.avatar : undefined), bio: pr.bio || x.bio, category: pr.category || x.category, followers: pr.followers ?? x.followers,
      evidence: [...(about ? [{ text: about.slice(0, 300), url: x.url, source: 'perfil' as const }] : []), ...x.evidence.filter((e) => e.source !== 'perfil')].slice(0, 8), profileAt: Date.now(),
    }))
  })
}
const AI_TIPO = ['creador', 'medio', 'negocio', 'persona'] as const
const AI_TEMA = ['comida', 'familia', 'vida en cuba', 'diaspora', 'humor', 'noticias', 'politica', 'negocio', 'otro'] as const
/** La IA de la app clasifica cada perfil (tipo, tema y si es sensible). Solo se aceptan respuestas con valores válidos. */
async function aiClassify(list: Influencer[], step: (s: string, p?: number) => void) {
  if (!aiAuto() || !list.length) return list
  const out = [...list]
  for (let i = 0; i < out.length; i += 6) {
    const batch = out.slice(i, i + 6)
    step(`La IA clasifica los perfiles (${Math.min(i + 6, out.length)} de ${out.length})…`, 85 + (10 * i) / out.length)
    try {
      const txt = await generate('Clasificas perfiles públicos de redes sociales. Respondes solo JSON.',
        `Perfiles:\n${batch.map((x, j) => `${j + 1}. ${x.name} (${NET_TXT[x.network]}): ${x.evidence.map((e) => e.text).join(' ').replace(/\s+/g, ' ').slice(0, 260)}`).join('\n')}\n\nPara cada uno: tipo (${AI_TIPO.join('|')}), tema principal (${AI_TEMA.join('|')}) y si su contenido es político o polémico (true|false). Responde {"p":[{"n":1,"tipo":"…","tema":"…","sensible":false}]}`, { maxTokens: 220 })
      const j = parseJsonLoose<{ p?: { n?: number; tipo?: string; tema?: string; sensible?: boolean }[] }>(txt)
      ;(j?.p || []).forEach((r) => {
        const x = batch[(r.n || 0) - 1]
        if (!x) return
        const tipo = AI_TIPO.find((t) => t === n(String(r.tipo || ''))), tema = AI_TEMA.find((t) => t === n(String(r.tema || '')))
        if (!tipo || !tema) return
        const k = out.findIndex((y) => y.id === x.id)
        const risk = r.sensible === true || tema === 'politica' ? [...new Set([...x.risk, 'la IA lo marca como sensible'])] : x.risk
        out[k] = rescore({ ...x, kind: x.kind === 'embajador' ? 'embajador' : tipo, aiTopic: tema, risk, aiAt: Date.now() })
      })
    } catch { /* sin IA o respuesta inválida: se queda la clasificación por reglas */ }
  }
  return out
}

/* ---------- Búsqueda completa (fases 1 y 2) ---------- */
/**
 * Borra la caché de la búsqueda antes de buscar: los perfiles ya leídos y la clasificación de la IA se vuelven a hacer.
 * La lista se conserva entera (también los candidatos sin revisar de búsquedas anteriores, con su estado, código y notas).
 */
export function clearSearchCache() {
  setInf((st) => ({ lastSearch: null, list: st.list.map((x) => ({ ...x, profileAt: undefined, aiAt: undefined, aiTopic: undefined })) }))
}
export async function searchInfluencers(opts: { provinces: Province[]; brand: string; rivals: string[]; onStep?: (s: string, p?: number) => void; send?: typeof publisherCommand; fresh?: boolean }) {
  if (opts.fresh) clearSearchCache()
  const step = opts.onStep || ((s: string, p?: number) => setInf((st) => ({ busy: s, pct: p == null ? st.pct : Math.max(st.pct, Math.round(p)) })))
  const send = opts.send || publisherCommand
  step('Buscando a quienes ya recomiendan la marca en los comentarios…', 3)
  let found = await candidatesFromComments({ rivals: opts.rivals, brand: opts.brand })
  let blocked = false, error = ''
  const phases = { comments: found.length, google: 0, dirs: 0, rivals: 0, places: 0, read: 0, ai: 0, quality: 0 }
  let summary: SearchSummary = { results: 0, profiles: 0, added: 0, blocked: false, others: [] }
  const before = new Set(useInfluencers.getState().list.map((x) => x.id)), t0 = Date.now()
  // las cuentas de la propia marca no son influencers
  const bk0 = brandKeys(), ownAcc = (x: Influencer) => bk0.some((k) => k.length >= 4 && n(x.handle + ' ' + x.name).replace(/[^a-z0-9]/g, '').includes(k.replace(/[^a-z0-9]/g, '')))
  // las cuentas que menciona la competencia en sus publicaciones (ya colaboran con negocios de combos)
  step('Buscando las cuentas que menciona la competencia en sus publicaciones…', 5)
  const fromRivals = candidatesFromRivals({ rivals: opts.rivals, brand: opts.brand }).filter((x) => !ownAcc(x))
  phases.rivals = fromRivals.length
  // los candidatos de la búsqueda anterior que quedaron sin leer su perfil: se leen ahora
  const pendingPrev = (useInfluencers.getState().rejected || []).filter((x) => !x.profileAt).map(({ why: _w, ...x }) => x as Influencer)
  found = [...found, ...fromRivals, ...pendingPrev]
  if (useExtension.getState().publisher || opts.send) {
    // primero las de la marca (personas que ya hablan de ella) y después las de cada provincia
    const qs: { p?: Province; q: string }[] = [...brandQueries(opts.brand), ...baseQueries(), ...directoryQueries(), ...influencerQueries(opts.provinces)]
    step(`Buscando influencers en Internet (${qs.length} búsquedas)…`, 8)
    const off = onPublisherProgress((t) => { const m = t.match(/\((\d+) de (\d+)\)/); if (t) step(t, m ? 8 + (55 * (+m[1] - 1)) / +m[2] : undefined) })
    let r: Awaited<ReturnType<typeof publisherCommand>>
    // una página por consulta, de una en una y con pausas de 4–8 s (si Google pide verificación, se te avisa para resolverla y la búsqueda sigue en Google)
    try { r = await publisherCommandRetry('search', { queries: qs.map((x) => x.q), parallel: 1, pages: 1, max: 24, delay: [4000, 8000] }, 30 * 60_000, (m) => step(m), send) } finally { off() }
    blocked = !!r.blocked; error = r.ok ? '' : String(r.error || '')
    const hits = ((r.results as SearchHit[]) || []).map((h) => ({ ...h, province: qs.find((x) => x.q === h.query)?.p }))
    // las cuentas de la propia marca no son influencers
    const bk = brandKeys(), own = (x: Influencer) => bk.some((k) => k.length >= 4 && n(x.handle + ' ' + x.name).replace(/[^a-z0-9]/g, '').includes(k.replace(/[^a-z0-9]/g, '')))
    const fromGoogle = candidatesFromHits(hits, { rivals: opts.rivals, brand: opts.brand }).filter((x) => !own(x))
    phases.google = fromGoogle.length
    found = [...found, ...fromGoogle]
    const seen = new Set<string>()
    summary = { results: hits.length, profiles: fromGoogle.length, added: 0, blocked, others: hits.filter((h) => !profileOf(h.url, h.title) && !DIR_HOST.test((() => { try { return new URL(h.url).hostname.replace(/^www\./, '') } catch { return '' } })())).filter((h) => { const k = h.url.split('#')[0]; if (seen.has(k)) return false; seen.add(k); return true }).slice(0, 40).map((h) => ({ url: h.url, title: h.title, query: h.query })) }
    // directorios de influencers: las páginas fijas y las que Google encontró sobre Cuba
    const dirMeta = directoryPages(opts.provinces)
    const discovered = hits.map((h) => h.url.split('#')[0]).filter((u) => { try { const x = new URL(u); return DIR_HOST.test(x.hostname.replace(/^www\./, '')) && /cuba/i.test(x.pathname) } catch { return false } })
    const dirUrls = [...new Set([...dirMeta.map((d) => d.url), ...discovered])].slice(0, 14)
    step(`Leyendo ${dirUrls.length} listados de influencers (Modash, Heepsy)…`, 62)
    const dr = await publisherCommandRetry('sites', { sites: dirUrls.map((u, i) => ({ key: 'd' + i, urls: [u], per: 1 })), perSite: 1 }, 6 * 60_000, (m) => step(m), send)
    if (dr.ok) {
      const pages = ((dr.sites as { key: string; pages: { url: string; title: string; social?: string[] }[] }[]) || []).flatMap((x) => x.pages || [])
      const fromDirs = candidatesFromDirectories(pages, dirMeta, { rivals: opts.rivals, brand: opts.brand }).filter((x) => !own(x))
      found = [...found, ...fromDirs]
      summary.profiles += fromDirs.length
      phases.dirs = fromDirs.length
    }
    // búsqueda de cuentas por lugar dentro de TikTok y Facebook (con tu sesión; si la red pide verificación se te avisa)
    if (opts.send || versionAtLeast(useExtension.getState().publisher, PLACES_EXT_VERSION)) {
      const pm = placeSearchPages(opts.provinces)
      step(`Buscando cuentas de las provincias dentro de TikTok y Facebook (${pm.length} búsquedas)…`, 66)
      const sr = await publisherCommandRetry('sites', { sites: pm.map((x, i) => ({ key: 'pl' + i, urls: [x.url], per: 1, render: 'force', wait: 6000 })), perSite: 1 }, 10 * 60_000, (m) => step(m), send).catch(() => null)
      if (sr?.ok) {
        const pages = ((sr.sites as { key: string; pages: { url: string; profiles?: { url: string; label: string; ctx: string }[] }[] }[]) || []).map((x) => ({ ...(x.pages[0] || { url: '' }), url: pm[+x.key.slice(2)]?.url || x.pages[0]?.url || '' }))
        const fromPlaces = candidatesFromPlaces(pages, pm, { rivals: opts.rivals, brand: opts.brand }).filter((x) => !own(x))
        found = [...found, ...fromPlaces]
        summary.profiles += fromPlaces.length
        phases.places = fromPlaces.length
      }
    }
  } else error = 'La búsqueda en Internet necesita la extensión de Chrome; solo se usaron los comentarios.'
  // sin duplicados, de mayor a menor puntuación; los negocios (posible competencia) quedan al final
  let list = mergeCandidates(useInfluencers.getState().list, found)
  // fase 2: perfiles y clasificación de los mejores candidatos nuevos o sin leer
  // (primero los que menciona la competencia y los encontrados dentro de las redes; después por puntuación)
  const prio = (x: Influencer) => (withBrand(x) || x.evidence.some((e) => e.source === 'competencia') ? 0 : x.evidence.some((e) => e.source === 'redes') ? 1 : 2)
  const top = list.filter((x) => x.status !== 'descartado' && (isPerson(x) || x.kind === 'cuenta') && (!x.profileAt || x.profV !== PROF_V || Date.now() - x.profileAt > 30 * 864e5)).sort((a, b) => prio(a) - prio(b) || b.score - a.score).slice(0, 40)
  if (top.length && !blocked && (useExtension.getState().publisher || opts.send)) {
    const read = await readProfiles(top, step, send)
    phases.read = read.filter((x) => x.profileAt && x.profileAt >= t0).length
    list = list.map((x) => read.find((y) => y.id === x.id) || x)
  }
  const toAi = list.filter((x) => x.status !== 'descartado' && !x.aiAt).slice(0, 24)
  const ai = await aiClassify(toAi, step)
  phases.ai = ai.filter((x) => x.aiAt && x.aiAt >= t0).length
  list = list.map((x) => ai.find((y) => y.id === x.id) || x)
  step('Ordenando por relevancia…', 90)
  const boosted = await semanticBoost(list.filter((x) => x.status !== 'descartado').slice(0, 60), objective().text)
  list = list.map((x) => boosted.find((y) => y.id === x.id) || x).sort((a, b) => b.score - a.score)
  // calidad de la audiencia de los mejores que entran (o ya estaban)
  if (!blocked && (useExtension.getState().publisher || opts.send)) {
    const cand = list.filter((x) => x.status !== 'descartado' && (before.has(x.id) ? keepExisting(x) : keepPerson(x)))
    const q = await readAudience(cand, step, send)
    phases.quality = q.filter((x) => x.quality && x.quality.at >= t0).length
    list = list.map((x) => q.find((y) => y.id === x.id) || x).sort((a, b) => b.score - a.score)
  }
  // perfiles no disponibles: se quitan y se recuerdan para no volver a añadirlos
  const goneNow = list.filter((x) => x.gone).map((x) => x.id)
  if (goneNow.length) setInf((st) => ({ gone: [...new Set([...st.gone, ...goneNow])].slice(-500) }))
  summary.gone = goneNow.length
  // los nuevos: solo personas (los negocios y medios no entran); los que ya estaban se conservan
  trashInfluencers(list.filter((x) => before.has(x.id) && !keepExisting(x)), 'perfil no disponible')
  // los nuevos que no entran no se pierden: van a «Candidatos que no pasaron», con su motivo (se pueden rescatar)
  const rejectedNow = list.filter((x) => !before.has(x.id) && !keepPerson(x)).map((x) => ({ ...x, why: rejectReason(x) }))
  const rejectedBy: Record<string, number> = {}
  rejectedNow.forEach((x) => { rejectedBy[x.why] = (rejectedBy[x.why] || 0) + 1 })
  list = list.filter((x) => (before.has(x.id) ? keepExisting(x) : keepPerson(x)))
  summary.added = list.filter((x) => !before.has(x.id)).length
  summary.phases = phases
  summary.rejectedBy = rejectedBy
  const inList = new Set(list.map((x) => x.id))
  setInf((st) => ({ rejected: [...rejectedNow, ...(st.rejected || []).filter((x) => !rejectedNow.some((y) => y.id === x.id) && !inList.has(x.id))].sort((a, b) => b.score - a.score).slice(0, 300) }))
  // la búsqueda dura minutos: lo que el usuario cambió mientras tanto manda (lo editado, lo añadido y lo eliminado)
  const now = useInfluencers.getState().list, nowIds = new Set(now.map((x) => x.id))
  const merged = [
    ...list.filter((x) => !before.has(x.id) || nowIds.has(x.id)).map((x) => { const u = now.find((y) => y.id === x.id); return u && (u.updatedAt || 0) > t0 ? u : x }),
    ...now.filter((x) => !before.has(x.id) && !list.some((y) => y.id === x.id)),
  ].sort((a, b) => b.score - a.score)
  setInf({ list: merged, lastSearch: { at: Date.now(), key: opts.provinces.join('|'), summary }, busy: null, pct: 0 })
  // la foto, el nombre real y los contactos del perfil necesitan la extensión 2.3.8 o superior
  const ver = useExtension.getState().publisher
  if (!opts.send && ver && !versionAtLeast(ver, '2.4.2')) error = [error, `Para ver la foto, el nombre y los contactos de cada perfil y buscar sin que Google pida verificación, actualiza la extensión de Chrome a la versión 2.4.2 o superior (tienes la ${ver}; Ajustes › Extensión).`].filter(Boolean).join(' ')
  return { found: found.length, total: list.length, blocked, error, summary }
}
/** ¿Toca buscar de nuevo? (cada 14 días o si cambian las provincias). */
export const influencersStale = (provs: Province[]) => { const l = useInfluencers.getState().lastSearch; return !l || l.key !== provs.join('|') || Date.now() - l.at > 14 * 864e5 }

/* ---------- Fase 3: colaboración, código y medición ---------- */
/** Colaboración sugerida según la red, el tipo de perfil y si es de la diáspora. */
export function suggestCollab(x: Influencer, brand: string) {
  const p = x.provinces[0] || 'la provincia'
  if (x.kind === 'embajador') return `Testimonio con foto de su entrega en ${p} y un código para que sus amigos pidan con descuento.`
  if (x.kind === 'medio') return `Sorteo de un combo entre los seguidores de ${p} con la página, o publicación patrocinada con la cobertura y el plazo.`
  if (x.network === 'telegram') return `Mensaje patrocinado en el canal con la oferta de la semana y el código de ${brand}.`
  if (x.diaspora) return `Vídeo «Le envié un combo a mi familia en ${p}»: compra real con su código y la reacción al recibirlo.`
  return `Recibir y abrir un combo en ${p} (${x.network === 'tiktok' ? 'TikTok' : 'Reel'}): contenido, peso, plazo y precio, con su código.`
}
/** Código de la colaboración: prefijo de la marca + nombre del perfil («KAN24-YULI»). */
export function collabCode(brand: string, x: Pick<Influencer, 'handle' | 'name'>) {
  const b = brand.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  const pre = (b.replace(/\d/g, '').slice(0, 3) + (b.match(/\d+/)?.[0] || '')).slice(0, 5) || 'MARCA'
  const h = (x.handle || x.name).normalize('NFD').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'COLAB'
  return `${pre}-${h}`
}
/** Añade las publicaciones de la colaboración a un seguimiento propio y lo pone en marcha. */
export async function measureCollab(x: Influencer, urls: string[]) {
  const clean = [...new Set(urls.map((u) => u.trim()).filter((u) => /^https?:\/\//.test(u)))]
  if (!clean.length) return null
  await addPosts(clean, `Colaboración · ${x.name}`)
  const posts = useTR.getState().posts.filter((p) => clean.some((u) => p.url === u || p.url.startsWith(u.split('?')[0])))
  const prev = x.trackId ? useTR.getState().tracks.find((t) => t.id === x.trackId) : undefined
  const t = await saveTracking({ id: prev?.id, name: `Colaboración · ${x.name}`, postIds: [...new Set([...(prev?.postIds || []), ...posts.map((p) => p.id)])], fbLimit: 1500 })
  updateInfluencer(x.id, { postUrls: [...new Set([...(x.postUrls || []), ...clean])], trackId: t.id, status: x.status === 'revisar' || x.status === 'contactado' ? 'colaborando' : x.status })
  void runTracking(t.id)
  return t.id
}
export interface CollabResult { comments: number; pos: number; neg: number; codeUses: number; brandMentions: number }
/** Resultado de una colaboración: comentarios de sus publicaciones, opinión, usos del código y menciones de la marca. */
export async function collabResult(x: Influencer, brand: string): Promise<CollabResult | null> {
  if (!x.trackId) return null
  const g = await gather([x.trackId]).catch(() => null)
  if (!g) return null
  const code = n(x.code || '')
  let pos = 0, neg = 0, codeUses = 0, brandMentions = 0
  ;(g.comments as unknown as { text?: string }[]).forEach((c) => {
    const t = c.text || '', s = sentiment(t).label
    if (s === 'positivo') pos++; else if (s === 'negativo') neg++
    if (code && n(t).includes(code)) codeUses++
    if (brand && n(t).includes(n(brand))) brandMentions++
  })
  return { comments: g.comments.length, pos, neg, codeUses, brandMentions }
}

/* ---------- Relevancia por significado (IA local, opcional) ---------- */
/** Sube la puntuación de tema a los perfiles cuyo texto se parece, por significado, al objetivo de la marca. */
export async function semanticBoost(list: Influencer[], objective: string) {
  if (!aiAuto() || !list.length) return list
  try {
    const [q] = await embed([objective], 'query')
    const vs = await embed(list.map((x) => [x.category, x.bio, ...x.evidence.map((e) => e.text)].filter(Boolean).join(' ').slice(0, 500) || x.name), 'passage')
    // por encima de 0,78 de parecido, se suma a la puntuación (hasta 15 puntos)
    return list.map((x, i) => { const sim = simOf(q, vs[i]); const y = rescore({ ...x, sim }); return sim > 0.78 ? { ...y, score: Math.min(100, y.score + Math.min(15, Math.round((sim - 0.78) * 100))) } : y })
  } catch { return list }
}

/* ---------- Nombre para mostrar y exportación ---------- */
/** Nombre legible: el del perfil o, si lo que hay es un titular de Google, el usuario. */
export const displayName = (x: Pick<Influencer, 'name' | 'handle'>) => (x.name && !looksLikeHeadline(x.name) && !CATEGORY.test(x.name.trim()) ? x.name : prettyHandle(x.handle))

const csvCell = (v: unknown) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t }
/** Contactos del perfil (o, si aún no se leyó, los que aparecen en lo encontrado). */
const ownContacts = (x: Influencer) => (x.contacts?.length ? x.contacts : contactsFrom([x.bio || '', ...x.evidence.map((e) => e.text)].join(' '), [], x)).filter((c) => c.type in CONTACT_TXT)
/** Contactos de la ficha y de sus otras redes (sin los enlaces a los perfiles que ya están unificados en ella). */
export const contactsOf = (x: Influencer) => {
  const group = profilesOf(x), out: Contact[] = []
  group.flatMap(ownContacts).forEach((c) => {
    if (group.some((g) => g.network === c.type && hkey(g.handle) === hkey(c.value))) return
    if (!out.some((d) => d.type === c.type && d.value.toLowerCase() === c.value.toLowerCase())) out.push(c)
  })
  return out.slice(0, 10)
}

/* ---------- Un influencer en varias redes ---------- */
const hkey = (h: string) => String(h || '').toLowerCase().replace(/^@/, '').replace(/[^a-z0-9]/g, '')
/** La ficha y sus perfiles en otras redes. */
export const profilesOf = (x: Influencer): Influencer[] => [x, ...(x.alts || []).filter((a) => a.network in NET_TXT)]
export const networksOf = (x: Influencer): Net[] => [...new Set(profilesOf(x).map((y) => y.network))]
/** Seguidores sumando todas sus redes (sin dato = null). */
export const totalFollowers = (x: Influencer) => { const f = profilesOf(x).map((y) => y.followers).filter((v): v is number => v != null); return f.length ? f.reduce((a, b) => a + b, 0) : null }
const pairKey = (a: string, b: string) => [a, b].sort().join('|')
const GENERIC_NAME = /^(cuba|cubano|cubana|cubanos|la familia|mi familia|holguin|santiago|oriente)$/
/** Motivo por el que dos perfiles parecen la misma persona (vacío = no lo parecen). */
export function sameInfluencerReason(a: Influencer, b: Influencer): string {
  if (a.id === b.id || a.network === b.network) return ''
  const links = (x: Influencer, y: Influencer) => ownContacts(x).some((c) => c.type === y.network && hkey(c.value) === hkey(y.handle))
  if (links(a, b)) return `su perfil de ${NET_TXT[a.network]} enlaza a @${b.handle}`
  if (links(b, a)) return `su perfil de ${NET_TXT[b.network]} enlaza a @${a.handle}`
  const ha = hkey(a.handle), hb = hkey(b.handle)
  if (ha.length >= 5 && ha === hb) return 'mismo nombre de usuario'
  const na = n(displayName(a)).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim(), nb = n(displayName(b)).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim()
  if (na && na === nb && na.split(' ').length >= 2 && na.length >= 8 && !GENERIC_NAME.test(na)) return 'mismo nombre'
  return ''
}
/** Parejas de fichas que parecen del mismo influencer en distintas redes (para unificarlas). */
export function sameInfluencerSuggestions(list: Influencer[], notSame = useInfluencers.getState().notSame) {
  const skip = new Set(notSame), out: { a: Influencer; b: Influencer; why: string }[] = []
  const act = list.filter((x) => x.status !== 'descartado')
  for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
    const a = act[i], b = act[j]
    if (skip.has(pairKey(a.id, b.id)) || networksOf(a).some((k) => networksOf(b).includes(k))) continue
    let why = ''
    for (const x of profilesOf(a)) { for (const y of profilesOf(b)) { why = sameInfluencerReason(x, y); if (why) break } if (why) break }
    if (why) out.push((totalFollowers(b) ?? 0) > (totalFollowers(a) ?? 0) ? { a: b, b: a, why } : { a, b, why })
  }
  return out.slice(0, 12)
}
const STATUS_RANK: Record<InfStatus, number> = { colaborando: 3, contactado: 2, revisar: 1, descartado: 0 }
/** Unifica fichas del mismo influencer: la principal conserva su red y las demás pasan a «otras redes». */
export function unifyInfluencers(mainId: string, otherIds: string[]) {
  const list = useInfluencers.getState().list, main = list.find((x) => x.id === mainId)
  const others = otherIds.filter((id) => id !== mainId).map((id) => list.find((x) => x.id === id)).filter((x): x is Influencer => !!x)
  if (!main || !others.length) return null
  const flat = others.flatMap(profilesOf).map((y) => ({ ...y, alts: undefined }))
  const all = [main, ...others]
  const best = all.reduce((a, b) => (STATUS_RANK[b.status] > STATUS_RANK[a.status] ? b : a))
  const next = classify(keepEdited(main, {
    ...main, alts: [...(main.alts || []), ...flat],
    provinces: PROVINCES.filter((p) => all.some((x) => x.provinces.includes(p))), diaspora: all.some((x) => x.diaspora), brandMention: all.some((x) => x.brandMention),
    kind: all.some((x) => x.kind === 'embajador') ? 'embajador' : main.kind, manual: all.some((x) => x.manual),
    rivals: [...new Set(all.flatMap((x) => x.rivals))], dirs: [...new Set(all.flatMap((x) => x.dirs || []))],
    evidence: [...main.evidence, ...others.flatMap((x) => x.evidence).filter((e) => !main.evidence.some((m) => m.text === e.text))].slice(0, 10),
    status: best.status, code: main.code || others.find((x) => x.code)?.code, trackId: main.trackId || others.find((x) => x.trackId)?.trackId,
    postUrls: [...new Set(all.flatMap((x) => x.postUrls || []))], notes: [...new Set(all.map((x) => x.notes).filter((t) => t && t !== 'Añadido a mano.'))].join('\n') || main.notes,
    avatar: main.avatar || others.find((x) => x.avatar)?.avatar, bio: main.bio || others.find((x) => x.bio)?.bio, category: main.category || others.find((x) => x.category)?.category,
    updatedAt: Date.now(),
  }))
  setInf((s) => ({ list: s.list.filter((x) => !otherIds.includes(x.id)).map((x) => (x.id === mainId ? next : x)).sort((a, b) => b.score - a.score) }))
  return next
}
/** Separa un perfil de la ficha unificada: vuelve a la lista como ficha propia y no se vuelve a sugerir unirlos. */
export function splitInfluencer(mainId: string, altId: string) {
  const main = useInfluencers.getState().list.find((x) => x.id === mainId), alt = main?.alts?.find((a) => a.id === altId)
  if (!main || !alt) return null
  const rest = { ...main, alts: main.alts!.filter((a) => a.id !== altId), updatedAt: Date.now() }
  const back = classify({ ...alt, alts: undefined, updatedAt: Date.now() })
  setInf((s) => ({ list: [...s.list.map((x) => (x.id === mainId ? rest : x)), back].sort((a, b) => b.score - a.score), notSame: [...new Set([...s.notSame, pairKey(mainId, altId)])] }))
  return back
}
/** «No son la misma persona»: la pareja no se vuelve a sugerir. */
export const dismissSame = (a: string, b: string) => setInf((s) => ({ notSame: [...new Set([...s.notSame, pairKey(a, b)])] }))
export const contactTxt = (x: Influencer) => contactsOf(x).map((c) => `${CONTACT_TXT[c.type]} ${c.value}`).join(' · ')
/** Tipo con su categoría y perfil en una línea, como en la ficha de la app. */
/** Tipo para mostrar: «Persona» no se pone (todos lo son); sí «Creador de contenido» o «Cliente embajador». */
const kindLabel = (x: Influencer) => (x.kind === 'persona' ? '' : KIND_TXT[x.kind])
export const profileLine = (x: Influencer) => [kindLabel(x), tierTxt(x.followers), x.provinces.join(', ') || 'provincia sin confirmar', x.diaspora ? 'diáspora' : '', x.topics.length ? `temas: ${x.topics.join(', ')}` : '', withBrand(x) ? `colabora con la marca` : '', x.evidence.some((e) => e.source === 'competencia') ? `lo menciona la competencia${x.rivals.length ? ` (${x.rivals.slice(0, 3).join(', ')})` : ''}` : ''].filter(Boolean).join(' · ')
/** Audiencia medida en sus últimas publicaciones (interacción, ritmo, si habla de Cuba) y sus avisos. */
export const qualityTxt = (x: Pick<Influencer, 'quality'>) => {
  const q = x.quality
  if (!q) return ''
  return [q.er != null ? `${String(q.er).replace('.', ',')} interacciones por cada 1000 seguidores` : '', q.perWeek != null ? `${String(q.perWeek).replace('.', ',')} publicaciones por semana` : '',
    q.posts ? `habla de Cuba o de las provincias en ${Math.round(q.local * q.posts)} de ${q.posts}` : ''].filter(Boolean).join(' · ')
}
/** Descripción del perfil: categoría y biografía («Artista · Mamá•Esposa•Actriz…»). */
export const descriptionOf = (x: Influencer) => [x.category, x.bio].filter(Boolean).join(' · ')
/** Filas de la lista para Excel: lo mismo que muestra la ficha. */
export function influencerRows(list: Influencer[], brand: string) {
  const head = ['Nombre', 'Red', 'Usuario', 'Enlace', 'Puntos', 'Perfil', 'Descripción', 'Contacto', 'Colaboración sugerida', 'Estado', 'Código']
  const rows = list.map((x) => [displayName(x), profilesOf(x).map((y) => NET_TXT[y.network]).join(', '), profilesOf(x).map((y) => '@' + y.handle).join(' · '), profilesOf(x).map((y) => y.url).join(' '), x.score, profileLine(x), descriptionOf(x), contactTxt(x) || `Mensaje por ${NET_TXT[x.network]}`, suggestCollab(x, brand), STATUS_TXT[x.status], x.code || ''])
  return { head, rows }
}
/** Ficha de un influencer en HTML (Word, PDF e informe de competencia): la misma información que en la app. */
export function influencerCardHtml(x: Influencer, brand: string, cite?: ReturnType<typeof refRegistry>) {
  const c = contactsOf(x)
  // llamadas a las fuentes: su perfil (y sus otras redes) y dónde se encontró (Google, directorios, comentarios)
  const src = cite ? cite.citeAll([...profilesOf(x).map((y) => ({ url: y.url, title: `Perfil de ${displayName(y)} en ${NET_TXT[y.network]}` })),
    ...x.evidence.filter((e) => e.url && !profilesOf(x).some((y) => y.url === e.url)).map((e) => ({ url: e.url, title: e.source === 'directorio' ? `Directorio de influencers: ${displayName(x)}` : e.source === 'comentarios' ? `Publicación donde comenta ${displayName(x)}` : `Resultado de búsqueda sobre ${displayName(x)}` }))].slice(0, 5)) : ''
  return `<p><b>${esc(displayName(x))}</b>${src} · ${esc(NET_TXT[x.network])} · <a href="${esc(x.url)}">@${esc(x.handle)}</a> ${badge(`${x.score} pts`, x.score >= 70 ? 'good' : x.score >= 40 ? 'info' : 'warn')}<br>`
    + `${esc(profileLine(x))}<br>`
    + (x.alts?.length ? `<b>Otras redes:</b> ${x.alts.map((y) => `${esc(NET_TXT[y.network])} <a href="${esc(y.url)}">@${esc(y.handle)}</a>${y.followers != null ? ` (${esc(fmtFollowers(y.followers))})` : ''}`).join(' · ')}<br>` : '')
    + (descriptionOf(x) ? `<i>${esc(descriptionOf(x))}</i><br>` : '')
    + `<b>Contacto:</b> ${c.length ? c.map((k) => `${esc(CONTACT_TXT[k.type])} <a href="${esc(k.url)}">${esc(k.value)}</a>`).join(' · ') : `mensaje por ${esc(NET_TXT[x.network])}`}<br>`
    + `<b>Colaboración sugerida:</b> ${esc(suggestCollab(x, brand))}<br>`
    + `<b>Estado:</b> ${esc(STATUS_TXT[x.status])}${x.code ? ` · código <b>${esc(x.code)}</b>` : ''}</p>`
}
/** Exporta la lista (la que se ve con los filtros): Excel (CSV), Word, PDF o JSON. */
export function exportInfluencers(kind: 'csv' | 'word' | 'pdf' | 'json', list: Influencer[], brand: string, label = '') {
  const day = new Date().toISOString().slice(0, 10)
  const file = `influencers-${brand.replace(/[^\w]+/g, '-').toLowerCase()}${label ? '-' + label.replace(/[^\wáéíóúñ]+/gi, '-').toLowerCase() : ''}-${day}`
  const { head, rows } = influencerRows(list, brand)
  if (kind === 'csv') return download(file + '.csv', '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n'), 'text/csv')
  if (kind === 'json') return download(file + '.json', JSON.stringify({ app: 'social-networks-manager', type: 'influencers', brand, exportedAt: new Date().toISOString(), count: list.length, influencers: list }, null, 2), 'application/json')
  // Word y PDF: una ficha por influencer, agrupadas por provincia (como en la app)
  const title = `Influencers por provincia - ${brand}${label ? ' - ' + label : ''}`
  const byProv = new Map<string, Influencer[]>()
  list.forEach((x) => (x.provinces.length ? x.provinces : ['Sin provincia']).forEach((p) => byProv.set(p, [...(byProv.get(p) || []), x])))
  const refs = refRegistry()
  const reach = list.reduce((a, x) => a + (x.followers || 0), 0)
  const body = [cover(title, [`${list.length} perfiles · ${byProv.size} provincia${byProv.size === 1 ? '' : 's'}`, `Generado el ${new Date().toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}`]),
    kpiRow([
      { v: String(list.length), l: 'perfiles' },
      ...(reach ? [{ v: fmtFollowers(reach), l: 'seguidores en total' }] : []),
      { v: String(list.filter((x) => x.score >= 70).length), l: 'con 70 puntos o más', tone: 'good' as const },
      ...(list.some((x) => x.status === 'colaborando' || x.status === 'contactado') ? [{ v: String(list.filter((x) => x.status === 'colaborando').length), l: `colaborando · ${list.filter((x) => x.status === 'contactado').length} contactados` }] : []),
      ...(list.some((x) => x.rivals.length) ? [{ v: String(list.filter((x) => x.rivals.length).length), l: 'vinculados a la competencia', tone: 'bad' as const }] : []),
    ]),
    `<p class="muted">Puntuación de 0 a 100 por tema, provincia, audiencia, relación con la marca y riesgo.</p>`,
    ...[...byProv].map(([p, xs]) => `<h2>${esc(p)}</h2>` + xs.map((x) => influencerCardHtml(x, brand, refs)).join(''))]
  // al final, las fuentes de Internet de cada perfil (las llamadas [n] del texto remiten a ellas)
  body.push(refs.section('Referencias', Date.now()))
  const html = rep(body.join('\n'))
  if (kind === 'word') downloadWord(file, title, html)
  else printPdf(title, html)
}

/** Vuelve a clasificar la lista guardada con las reglas actuales (personas, medios y negocios). */
export function reclassifyAll() {
  const list = useInfluencers.getState().list
  // un nombre que en realidad es la categoría («Organización de eventos») pasa a la categoría
  const fixName = (x: Influencer) => (x.edited?.includes('name') ? {} : x.name && UI_NAME.test(x.name.trim()) ? { name: prettyHandle(x.handle) } : x.name && CATEGORY.test(x.name.trim()) ? { name: prettyHandle(x.handle), category: x.category || x.name.trim() } : {})
  // (reclasifica, pero no quita a nadie de la lista: antes los que dejaban de cumplir las reglas desaparecían)
  trashInfluencers(list.filter((x) => !keepExisting(x)), 'perfil no disponible')
  const next = list.map((x) => classify({ ...x, ...fixName(x), kind: x.kind === 'embajador' ? 'embajador' : 'persona', ...(x.profV !== PROF_V && x.network !== 'facebook' ? { avatar: undefined } : {}) })).filter(keepExisting).sort((a, b) => b.score - a.score)
  if (next.length !== list.length || next.some((x, i) => x.kind !== list[i]?.kind || x.score !== list[i]?.score)) setInf({ list: next })
}

/**
 * Añade un perfil a mano por su enlace (Instagram, TikTok, Facebook o Telegram): se lee su perfil público con
 * la extensión (nombre, foto, seguidores y contactos) y se puntúa como los encontrados en la búsqueda.
 */
export async function addInfluencerByUrl(url: string, opts: { provinces: Province[]; brand: string; rivals: string[]; send?: typeof publisherCommand }) {
  const pr = profileOf(url.trim())
  if (!pr) throw new Error('El enlace no es de un perfil de Instagram, TikTok, Facebook o Telegram.')
  const id = 'i' + (pr.network + ':' + pr.handle).replace(/[^a-z0-9]/gi, '').slice(0, 40)
  const now = Date.now()
  const owner = useInfluencers.getState().list.find((y) => y.alts?.some((a) => a.id === id))
  if (owner) throw new Error(`Ese perfil ya está en la ficha de «${displayName(owner)}» (otras redes).`)
  let x: Influencer = useInfluencers.getState().list.find((y) => y.id === id) || classify({
    id, name: prettyHandle(pr.handle), handle: pr.handle, network: pr.network, url: pr.url, provinces: opts.provinces.length === 1 ? [...opts.provinces] : [], diaspora: false, followers: null,
    evidence: [], topics: [], kind: 'persona', risk: [], rivals: [], brandMention: false, score: 0, parts: { topic: 0, province: 0, audience: 0, relation: 0, risk: 0 },
    status: 'revisar', foundAt: now, updatedAt: now, notes: 'Añadido a mano.', manual: true,
  })
  x = { ...x, manual: true }
  if (useExtension.getState().publisher || opts.send) {
    const [read] = await readProfiles([x], () => {}, opts.send || publisherCommand)
    if (read.gone) throw new Error('La página de ese perfil no está disponible (cuenta inexistente, borrada o suspendida).')
    x = read
  }
  // añadido a mano: si estaba entre los no disponibles, deja de estarlo
  setInf((st) => ({ gone: st.gone.filter((g) => g !== id) }))
  setInf((st) => ({ list: [x, ...st.list.filter((y) => y.id !== id)].sort((a, b) => b.score - a.score) }))
  return x
}

/* ---------- Actualizar el perfil de un influencer ---------- */
export type InfEdit = Partial<Pick<Influencer, InfField | 'notes'>>
/**
 * Corrige a mano los datos del perfil. Lo cambiado queda marcado como corregido: las búsquedas y las nuevas lecturas del
 * perfil ya no lo sobrescriben. La puntuación y el tipo se recalculan con los datos nuevos.
 */
export function editInfluencer(id: string, patch: InfEdit) {
  const x = useInfluencers.getState().list.find((y) => y.id === id)
  if (!x) return null
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const changed = (Object.keys(patch) as (keyof InfEdit)[]).filter((k) => k !== 'notes' && !same(patch[k], x[k])) as InfField[]
  const next = classify({ ...x, ...patch, provinces: patch.provinces ? PROVINCES.filter((p) => patch.provinces!.includes(p)) : x.provinces, edited: [...new Set([...(x.edited || []), ...changed])], updatedAt: Date.now() })
  setInf((s) => ({ list: s.list.map((y) => (y.id === id ? next : y)).sort((a, b) => b.score - a.score) }))
  return next
}
/** Vuelve a leer el perfil público con la extensión (nombre, foto, descripción, seguidores y contactos). Con `reset`, se descartan las correcciones. */
export async function refreshInfluencer(id: string, o: { reset?: boolean; send?: typeof publisherCommand } = {}) {
  const x0 = useInfluencers.getState().list.find((y) => y.id === id)
  if (!x0) throw new Error('El influencer ya no está en la lista.')
  if (!useExtension.getState().publisher && !o.send) throw new Error('Para leer el perfil hace falta la extensión de Chrome conectada.')
  const x = o.reset ? { ...x0, edited: [] } : x0
  const [read, ...alts] = await readProfiles([x, ...(x.alts || [])], () => {}, o.send || publisherCommand)
  if (read.gone) throw new Error('La página de ese perfil no está disponible (cuenta inexistente, borrada o suspendida).')
  if (read === x) throw new Error('No se pudo leer el perfil. Comprueba la conexión y que la sesión de la red esté abierta.')
  const next = { ...read, ...(x.alts?.length ? { alts: alts.filter((a) => !a.gone) } : {}), updatedAt: Date.now() }
  setInf((s) => ({ list: s.list.map((y) => (y.id === id ? next : y)).sort((a, b) => b.score - a.score) }))
  return next
}

/* ---------- Importar la lista (JSON exportado, Excel/CSV o lista de enlaces) ---------- */
/** Celdas de una línea CSV (separador «;» o «,», con comillas). */
function csvCells(line: string, sep: string) {
  const out: string[] = []; let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c }
    else if (c === '"') q = true
    else if (c === sep) { out.push(cur); cur = '' }
    else cur += c
  }
  out.push(cur)
  return out.map((x) => x.trim())
}
const statusFrom = (t: string): InfStatus | undefined => (Object.entries(STATUS_TXT).find(([, v]) => n(t).startsWith(n(v)))?.[0] as InfStatus | undefined)
/** Ficha mínima a partir de un enlace (y lo que se sepa: nombre, estado, código, notas…). */
function fromLink(url: string, extra: Partial<Influencer> = {}): Influencer | null {
  const pr = profileOf(url.trim())
  if (!pr) return null
  const now = Date.now()
  return classify({
    id: 'i' + (pr.network + ':' + pr.handle).replace(/[^a-z0-9]/gi, '').slice(0, 40), name: prettyHandle(pr.handle), handle: pr.handle, network: pr.network, url: pr.url,
    provinces: [], diaspora: false, followers: null, evidence: [], topics: [], kind: 'persona', risk: [], rivals: [], brandMention: false, score: 0,
    parts: { topic: 0, province: 0, audience: 0, relation: 0, risk: 0 }, status: 'revisar', foundAt: now, updatedAt: now, ...extra, manual: true,
  })
}
/** Lee un texto o archivo de influencers: JSON de la app, Excel/CSV (con columna de enlace) o una lista de enlaces. */
export function parseInfluencersImport(text: string): { list: Influencer[]; invalid: number; format: 'json' | 'csv' | 'lista' | '' } {
  const t = String(text || '').replace(/^﻿/, '').trim()
  if (!t) return { list: [], invalid: 0, format: '' }
  // JSON: el exportado por la app ({ type: 'influencers', influencers: […] }) o una lista
  if (/^[[{]/.test(t)) {
    try {
      const j = JSON.parse(t) as { influencers?: unknown[] } | unknown[]
      const arr = (Array.isArray(j) ? j : j.influencers || []) as Partial<Influencer>[]
      let invalid = 0
      const list = arr.map((x) => {
        if (!x || typeof x !== 'object' || !x.url) { invalid++; return null }
        const base = fromLink(String(x.url))
        if (!base) { invalid++; return null }
        // se conservan los datos exportados (estado, código, notas, contactos, foto…)
        return classify({ ...base, ...x, id: base.id, handle: base.handle, network: base.network, url: base.url, manual: true, provinces: (x.provinces || []).filter((p) => PROVINCES.includes(p as Province)) as Province[], evidence: x.evidence || [], risk: x.risk || [], rivals: x.rivals || [], topics: x.topics || [] })
      }).filter((x): x is Influencer => !!x)
      return { list, invalid, format: 'json' }
    } catch { return { list: [], invalid: 1, format: 'json' } }
  }
  const lines = t.split(/\r?\n/).filter((l) => l.trim())
  const sep = (lines[0].match(/;/g) || []).length >= (lines[0].match(/,/g) || []).length ? ';' : ','
  const head = csvCells(lines[0], sep).map((h) => n(h))
  const col = (...names: string[]) => head.findIndex((h) => names.some((x) => h === x || h.startsWith(x)))
  const iUrl = col('enlace', 'url', 'link', 'perfil url')
  // CSV con cabecera (el que exporta la app u otro con columna de enlace)
  if (iUrl >= 0 && lines.length > 1) {
    const iName = col('nombre', 'name'), iStatus = col('estado', 'status'), iCode = col('codigo', 'code'), iNotes = col('notas', 'notes'), iProf = col('perfil'), iDesc = col('descripcion', 'biografia', 'bio'), iContact = col('contacto'), iProv = col('provincia', 'provincias')
    let invalid = 0
    const list = lines.slice(1).map((l) => {
      const c = csvCells(l, sep)
      const extra: Partial<Influencer> = {}
      if (iName >= 0 && c[iName]) extra.name = c[iName]
      if (iStatus >= 0 && statusFrom(c[iStatus] || '')) extra.status = statusFrom(c[iStatus])
      if (iCode >= 0 && c[iCode]) extra.code = c[iCode]
      if (iNotes >= 0 && c[iNotes]) extra.notes = c[iNotes]
      if (iDesc >= 0 && c[iDesc]) extra.bio = c[iDesc]
      const provText = [iProv >= 0 ? c[iProv] : '', iProf >= 0 ? c[iProf] : ''].join(' ')
      extra.provinces = provincesIn(provText)
      const f = followersIn((iProf >= 0 ? c[iProf] : '').replace(/(\d)\s*([KM])\b/i, '$1$2') + ' ')
      if (f) extra.followers = f
      const x = fromLink(c[iUrl] || '', extra)
      if (!x) { invalid++; return null }
      if (iContact >= 0 && c[iContact]) x.contacts = contactsFrom(c[iContact], [], x)
      return x
    }).filter((x): x is Influencer => !!x)
    return { list, invalid, format: 'csv' }
  }
  // lista: «Nombre | enlace» o solo el enlace, uno por línea
  let invalid = 0
  const list = lines.map((l) => {
    const [a, b] = l.split('|').map((x) => x.trim())
    const url = b || a, name = b ? a : ''
    const x = fromLink((url.match(/https?:\/\/\S+/) || [url])[0], name ? { name } : {})
    if (!x) invalid++
    return x
  }).filter((x): x is Influencer => !!x)
  return { list, invalid, format: 'lista' }
}
/** Importa: añade los nuevos y actualiza los existentes con lo importado (sin duplicar). */
export function applyInfluencersImport(text: string) {
  const { list } = parseInfluencersImport(text)
  const cur = useInfluencers.getState().list
  let added = 0, updated = 0
  const next = [...cur]
  list.forEach((x) => {
    const i = next.findIndex((y) => y.id === x.id)
    if (i < 0) { next.push(x); added++ }
    else {
      const y = next[i]
      next[i] = classify({ ...y, ...Object.fromEntries(Object.entries(x).filter(([k, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length) && !['id', 'foundAt', 'score', 'parts', 'kind'].includes(k))), provinces: [...new Set([...y.provinces, ...x.provinces])] as Province[], manual: true, updatedAt: Date.now() })
      updated++
    }
  })
  const ids = new Set(list.map((x) => x.id))
  setInf((st) => ({ list: next.sort((a, b) => b.score - a.score), gone: st.gone.filter((g) => !ids.has(g)) }))
  return { added, updated }
}
