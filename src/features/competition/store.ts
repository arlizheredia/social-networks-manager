/** Fichas de competidores, perfil de la marca e historial de informes de competencia. */
import type { RivalReviews } from './rivalReviews'
import type { DiagStep, ReadKind } from './plan'
import { lazyStorage, syncAcrossTabs } from '@/lib/lazyStorage'
import type { SiteAudit } from './siteAudit'
import type { SocialNet, SocialPost, SocialProfile } from './social'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { del, get, keys, set } from 'idb-keyval'
import { createStore } from '@/lib/idbStore'
import { PROVINCES, type Province } from './data'
import type { Combo } from './combos'

export interface PriceRef { product: string; price: number; currency: string; note: string }
export interface Competitor {
  id: string
  name: string
  /** Otros nombres con que lo mencionan (p. ej. «Fagales», «Fagales Market»). */
  aliases: string[]
  provinces: Province[]
  payments: string[]
  /** Plazo de entrega habitual, en horas (0 = sin dato). */
  deliveryHours: number
  coverage: string
  prices: PriceRef[]
  /** Reputación: calificación (p. ej. 4.3) y comentario. */
  rating: number | null
  reputation: string
  /** Propuesta de valor y notas («primero se entrega, luego se paga», factura, evidencia fotográfica…). */
  model: string
  url: string
  /** Direcciones de referencia que indica el usuario (sitio, página de Facebook, catálogo, reseñas). */
  refUrls?: string[]
  /** Páginas de combos de su sitio: las que indica el usuario (primero) y las que se encuentran solas en su sitio. */
  catalogUrls?: string[]
  verifiedAt: number | null
  source: 'manual' | 'detectado' | 'web'
  /** Encontrados en Internet: quedan por confirmar hasta que el usuario los acepta. */
  status?: 'pendiente' | 'confirmado'
  /** De qué búsqueda salió y qué se leyó en su sitio. */
  web?: { query: string; snippet: string; evidence?: Record<string, string> }
  /** Campos corregidos por el usuario: la detección automática ya no los cambia. */
  manual?: string[]
  detectedAt?: number | null
  lastSeen?: number | null
  /** De dónde salió la ficha nueva: el análisis de comentarios la crea como posible competidor por confirmar. */
  origin?: 'comentarios'
  /** Comentario de ejemplo en que se le menciona. */
  evidence?: string
  /** Comentarios en que aparece (acumulado de los informes). */
  mentions?: number
  /** Se detectó como autor de una publicación seguida (página de la competencia). */
  page?: boolean
  /** Combos de comida que publica (nombre, precio, peso, contenido, marcas). */
  combos?: Combo[]
  /** Publicidad activa en Facebook e Instagram (Biblioteca de anuncios de Meta). */
  ads?: AdsInfo | null
  /** Señales de diseño y venta de la portada de su sitio (comparativa con la marca). */
  site?: SiteAudit | null
  /** Canal público de Telegram (catálogo, precios y ofertas). */
  telegram?: TelegramInfo | null
  /** Su logo: la foto de perfil de su página de Facebook, Instagram o TikTok (en pequeño) o, si no, el icono de su sitio. */
  logo?: string
  /** De dónde salió el logo: su red social (se prefiere) o su sitio. */
  logoFrom?: 'red' | 'sitio'
  /** Sus perfiles en redes sociales (enlazados desde su sitio o su ficha), con seguidores si se leyeron. */
  socials?: SocialProfile[]
  /** Cuentas descartadas (privadas o casi sin seguidores: no son las del negocio): no se vuelven a asociar. */
  socialsRejected?: string[]
  /** Cuándo se probaron en su sitio las direcciones habituales de la página de combos (una vez al mes). */
  combosProbedAt?: number
  /** Páginas de su sitio con preguntas frecuentes o formas de pago (pagos, monedas, envíos): se leen siempre. */
  infoUrls?: string[]
  /** Sus preguntas frecuentes (leídas de su sitio): preguntas, respuestas, tema y lo que sale de ellas. */
  faq?: import('./faq').FaqInfo
  /** Cuándo se hizo cada lectura del plan (sitio, búsqueda por su nombre, búsqueda dentro de su sitio, redes). */
  reads?: Partial<Record<ReadKind, number>>
  /** Opiniones (reseñas) de su página de Facebook: índice de recomendación y de qué se quejan sus clientes. */
  reviewsFb?: RivalReviews
  /** Huella de las páginas leídas de su sitio en la última lectura y cuántas lecturas seguidas salió igual (sin cambios). */
  siteSig?: string
  siteSame?: number
  /** Su sitio visto por el comprador de fuera (diáspora). */
  dia?: import('./diaspora').DiaSignals
  /** Mapa del sitio: cuándo se leyó y sus páginas de combos (para leer su catálogo completo). */
  sitemapAt?: number
  comboUrls?: string[]
  /** Lo leído de la página de cada combo (contenido y peso que el listado no trae), por dirección. */
  comboPages?: Record<string, import('./comboDetail').ComboPageMemo>
  /** Historial de precios de sus combos (subidas, bajadas, nuevos y retirados). */
  comboLog?: import('./comboDetail').ComboLog[]
  /** Qué se intentó en las últimas actualizaciones y qué salió (se muestra en su ficha). */
  diag?: DiagStep[]
  /** Cuándo se buscaron sus redes en su sitio (iconos y enlaces de la portada). */
  socialSiteAt?: number
  /** Cuándo se intentaron leer sus redes por última vez (para repartir los turnos entre competidores). */
  socialTriedAt?: number
}
export interface AdsInfo { at: number; url: string; active: number; since: string; samples: string[]; prices: PriceRef[] }
export interface TelegramInfo { at: number; url: string; title: string; samples: string[]; prices: PriceRef[]; combos: number }
export interface BrandProfile {
  /** Cobertura por provincia («8 municipios», «cabecera provincial»…); vacío = sin presencia. */
  coverage: Partial<Record<Province, string>>
  payments: string[]
  deliveryHours: number
  publicPrices: boolean
  reviews: string
  /** Sitio online de la marca (configuración inicial): de aquí se detecta la ficha. */
  /** Páginas del catálogo de la marca (p. ej. la de combos): se leen siempre al actualizar. */
  catalogUrls?: string[]
  urls?: string[]
  /** Sus cuentas en Facebook, Instagram y TikTok (enlazadas desde su sitio o indicadas por el usuario): se leen como las de la competencia. */
  socials?: import('./social').SocialProfile[]
  /** Su sitio visto por el comprador de fuera (diáspora). */
  dia?: import('./diaspora').DiaSignals
  /** Su catálogo completo: mapa del sitio y lo leído de la página de cada combo (como con la competencia). */
  sitemapAt?: number
  comboUrls?: string[]
  comboPages?: Record<string, import('./comboDetail').ComboPageMemo>
  /** Resumen de la propuesta de la marca (IA, a partir del sitio). */
  summary?: string
  analyzedAt?: number | null
  pages?: { url: string; title: string; chars?: number }[]
  /** Frase del sitio de la que salió cada dato detectado. */
  evidence?: Record<string, string>
  /** Campos corregidos a mano: la detección no los cambia. */
  manual?: string[]
  /** Huella de lo leído (para no rehacer el resumen de la IA si no cambió). */
  sig?: string
  /** Precios de combos publicados en su sitio. */
  prices?: PriceRef[]
  /** Sus preguntas frecuentes (leídas de su sitio, sin indicar la página). */
  faq?: import('./faq').FaqInfo
  /** Cuándo se buscó su página de preguntas frecuentes (direcciones habituales) sin encontrarla. */
  faqTriedAt?: number
  /** Logo de la marca: el icono de su sitio (apple-touch-icon o favicon). */
  logo?: string
  /** Combos de comida de su sitio. */
  combos?: Combo[]
  /** Señales de diseño y venta de la portada de su sitio (comparativa con la competencia). */
  site?: SiteAudit | null
}

/**
 * Análisis de la competencia: uno por conjunto de provincias (no se repite). Se actualiza cuando se quiere: cada
 * ejecución analiza los comentarios desde `since` hasta ese día con las fichas al día, y queda como un informe más
 * del análisis (para ver su evolución).
 */
export interface Analysis { id: string; provinces: Province[]; createdAt: number; /** inicio del periodo de comentarios (AAAA-MM-DD) */ since: string; /** cada cuánto se actualiza solo (por defecto, semanal) */ every?: Every }
export type Every = 'week' | '2weeks' | 'month'
export const EVERY_DAYS: Record<Every, number> = { week: 7, '2weeks': 14, month: 30 }
export const EVERY_TXT: Record<Every, string> = { week: 'Semanal', '2weeks': 'Cada 2 semanas', month: 'Mensual' }
/** Próxima actualización automática de un análisis (desde la última, o desde que se creó). */
export function nextRunAt(a: Analysis, reports: SavedCompReport[]) {
  const last = runsOf(reports, a)[0]?.createdAt || a.createdAt
  return last + EVERY_DAYS[a.every || 'week'] * 864e5
}
export const setAnalysisEvery = (id: string, every: Every) => setComp((s) => ({ analyses: s.analyses.map((a) => (a.id === id ? { ...a, every } : a)) }))
/** Clave del conjunto de provincias (orden fijo): dos análisis no pueden tener la misma. */
export const provKey = (ps: readonly string[]) => PROVINCES.filter((p) => ps.includes(p)).join('|')
export const analysisName = (ps: readonly string[]) => (ps.length === PROVINCES.length ? 'Todo el oriente' : PROVINCES.filter((p) => ps.includes(p)).join(', '))

interface CompState { /** Preguntas de Google («Más preguntas») sobre las búsquedas del sector: lo que la gente pregunta. */ askedQuestions?: import('./faq').AskedQuestion[]; /** Diáspora: mejoras del sitio y su seguimiento, visibilidad en Google e informes de Google Analytics importados. */ siteTasks?: import('./diaspora').SiteTask[]; diaSerp?: { at: number; rows: import('./diaspora').SerpRow[] } | null; diaAi?: { at: number; rows: import('./diaspora').AiRow[] } | null; analytics?: import('./diaspora').GaImport[]; /** Propuestas de contenido de los informes y su seguimiento (publicada, descartada; enlace a la publicación). */ proposals?: import('./contentPlan').ProposalRec[]; /** Competidores que el usuario confirmó (nombres, otros nombres y sitio): si se borran y vuelven a detectarse, aparecen ya confirmados. */ confirmed: string[]; /** Publicaciones del sector con su alcance (búsqueda de dinámicas en redes sociales). */ socialPosts?: { at: number; posts: SocialPost[]; v?: number; error?: string } | null; /** Buscar en la Biblioteca de anuncios y en Telegram al actualizar. */ adLibrary: boolean; telegram: boolean; analyses: Analysis[]; competitors: Competitor[]; brand: BrandProfile; provinces: Province[]; /** Buscar competidores nuevos en Internet al generar. */ webSearch: boolean; /** Última búsqueda en Internet completa (para no repetirla en el mismo día). */ lastWeb?: { at: number; key: string } | null; /** Detectados que el usuario descartó (no se vuelven a crear). */ ignored: string[]; /** Búsquedas de tiendas parecidas ya hechas (y cuándo): cada actualización hace unas pocas nuevas. */ webQueries?: Record<string, number>; /** Papelera: fichas eliminadas, descartadas o limpiadas solas (no se pierden: se pueden restaurar en Ajustes › Datos). */ trash?: { item: Competitor; at: number; why: string }[]; /** Referentes del sector: negocios parecidos que solo están en redes (para el estudio de dinámicas; no son competidores con ficha). */ socialRefs?: { network: SocialNet; url: string; handle: string; name: string; at: number }[] }
export const useCompetition = create<CompState>()(persist(() => ({
  analyses: [] as Analysis[],
  competitors: [] as Competitor[],
  brand: { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' } as BrandProfile,
  // por defecto, todo el oriente
  provinces: [...PROVINCES] as Province[],
  ignored: [] as string[],
  confirmed: [] as string[],
  webSearch: true as boolean,
  // Biblioteca de anuncios de Meta: desactivada por defecto (se activa en Opciones de las actualizaciones)
  adLibrary: true as boolean,
  // canales de Telegram: desactivados por defecto (se activan en Opciones de las actualizaciones)
  telegram: false as boolean,
}), {
  name: 'snm.competition', version: 11, storage: lazyStorage(),
  migrate: (p0, v) => {
    const p = { analyses: [], ignored: [], webSearch: true, adLibrary: true, telegram: false, ...(p0 as object) } as unknown as CompState
    // los canales de Telegram pasan a estar desactivados por defecto (también en las copias guardadas antes)
    if (v < 8) p.telegram = false
    // y la Biblioteca de anuncios, también (una sola vez: después se respeta lo que elija el usuario)
    if (v < 9) p.adLibrary = false
    // la Biblioteca de anuncios vuelve a estar activada por defecto (ofertas pagadas de la competencia; una sola vez)
    if (v < 10) p.adLibrary = true
    // la búsqueda en canales de Telegram se quitó de las opciones: queda desactivada para todos
    if (v < 11) p.telegram = false
    // la periodicidad por defecto pasa a semanal: los análisis creados con el valor anterior (cada 2 semanas) se actualizan
    if (v < 7) p.analyses = (p.analyses || []).map((a) => (!a.every || a.every === '2weeks' ? { ...a, every: 'week' as const } : a))
    // antes el valor inicial era solo Santiago y Guantánamo: pasa a todo el oriente
    if (v < 3 && p.provinces?.length === 2 && p.provinces.includes('Santiago de Cuba') && p.provinces.includes('Guantánamo')) p.provinces = [...PROVINCES]
    return p
  },
  // fichas incompletas (de versiones anteriores o importadas) se completan al cargar: no rompen la app
  merge: (saved, cur) => {
    const p = { ...cur, ...(saved as Partial<CompState>) }
    p.confirmed = Array.isArray(p.confirmed) ? p.confirmed : []
    // los ya confirmados se recuerdan (también los de antes de guardar esta lista)
    p.confirmed = [...new Set([...p.confirmed, ...(Array.isArray(p.competitors) ? p.competitors : []).filter((c) => c?.status === 'confirmado').flatMap(confirmKeys)])]
    p.competitors = applyConfirmed((Array.isArray(p.competitors) ? p.competitors : []).filter((c) => c && c.id && c.name).map(fullCompetitor), p.confirmed)
    return p
  },
}))
export const setComp = useCompetition.setState
syncAcrossTabs('snm.competition', useCompetition)

/** Nombre sin emojis ni símbolos decorativos («Envíos a Cuba ✅🇨🇺» → «Envíos a Cuba»). */
export function cleanName(name: string) {
  return String(name || '')
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\uFE0E\uFE0F\u200D\u20E3\u2600-\u27BF\u2B00-\u2BFF]/gu, ' ')
    .replace(/\s+/g, ' ').replace(/^[\s·•|,:;.\-–—]+|[\s·•|,:;\-–—]+$/g, '').trim()
}
export function newCompetitor(name: string, extra: Partial<Competitor> = {}): Competitor {
  const c: Competitor = {
    id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.trim(), aliases: [], provinces: [], payments: [], deliveryHours: 0,
    coverage: '', prices: [], rating: null, reputation: '', model: '', url: '', verifiedAt: null, source: 'manual', ...extra,
  }
  return { ...c, name: cleanName(c.name) || c.name.trim(), aliases: cleanAliases(c.aliases, c.name) }
}
const cleanAliases = (aliases: string[], name: string) => { const n = cleanName(name).toLowerCase(); return [...new Set(aliases.map(cleanName).filter((a) => a && a.toLowerCase() !== n))] }
/** Ficha con todos sus campos (las guardadas por versiones anteriores o incompletas no rompen el informe). */
export function fullCompetitor(c: Partial<Competitor> & { id: string; name: string }): Competitor {
  const d = newCompetitor(String(c.name || ''), { id: c.id })
  return { ...d, ...c, name: cleanName(String(c.name || '')) || String(c.name || '').trim(), aliases: Array.isArray(c.aliases) ? cleanAliases(c.aliases, String(c.name || '')) : [], provinces: Array.isArray(c.provinces) ? c.provinces : [], payments: Array.isArray(c.payments) ? c.payments : [], prices: Array.isArray(c.prices) ? c.prices : [] } as Competitor
}
export function upsertCompetitor(c0: Competitor) {
  const c = { ...c0, name: cleanName(c0.name) || c0.name.trim(), aliases: cleanAliases(c0.aliases || [], c0.name) }
  setComp((s) => ({ competitors: s.competitors.some((x) => x.id === c.id) ? s.competitors.map((x) => (x.id === c.id ? c : x)) : [...s.competitors, c] }))
}
/** El usuario confirma una cuenta encontrada en Google: es la del competidor. */
export function confirmSocial(id: string, url: string) {
  setComp((s) => ({ competitors: s.competitors.map((c) => (c.id === id ? { ...c, socials: (c.socials || []).map((p) => (p.url === url ? (({ suspect: _s, ...x }) => ({ ...x, confirmed: true }))(p) : p)) } : c)) }))
}
/** El usuario descarta una cuenta: no es la del competidor; no se vuelve a asociar y sus publicaciones dejan de contar. */
export function rejectSocial(id: string, url: string) {
  setComp((s) => ({ competitors: s.competitors.map((c) => (c.id === id ? { ...c, socials: (c.socials || []).filter((p) => p.url !== url), socialsRejected: [...new Set([...(c.socialsRejected || []), url])].slice(-30) } : c)) }))
}
/** Elimina una ficha (si se vuelve a encontrar en una búsqueda, se crea de nuevo). */
/** Lleva fichas a la papelera (no se borran: se pueden restaurar). */
const toTrash = (s: CompState, items: Competitor[], why: string) => [...items.map((item) => ({ item, at: Date.now(), why })), ...(s.trash || []).filter((t) => !items.some((x) => x.id === t.item.id))].slice(0, 2000)
export const trashCompetitors = (items: Competitor[], why: string) => { if (items.length) setComp((s) => ({ trash: toTrash(s, items, why) })) }
/** Restaura una ficha de la papelera (y deja de estar descartada). */
export const restoreCompetitor = (id: string) => setComp((s) => {
  const t = (s.trash || []).find((x) => x.item.id === id)
  if (!t) return {}
  const names = new Set([t.item.name, ...t.item.aliases].map((n) => n.toLowerCase()))
  return { competitors: [...s.competitors.filter((x) => x.id !== id), t.item], trash: (s.trash || []).filter((x) => x.item.id !== id), ignored: s.ignored.filter((n) => !names.has(n.toLowerCase())) }
})
export const removeCompetitor = (id: string) => setComp((s) => { const c = s.competitors.find((x) => x.id === id); return { competitors: s.competitors.filter((x) => x.id !== id), ...(c ? { trash: toTrash(s, [c], 'eliminada') } : {}) } })
/** Descarta una ficha: no se vuelve a crear aunque se detecte otra vez. */
export const deleteCompetitor = (id: string) => setComp((s) => { const c = s.competitors.find((x) => x.id === id); return { competitors: s.competitors.filter((x) => x.id !== id), ...(c ? { trash: toTrash(s, [c], 'descartada: no es un competidor') } : {}), ignored: c ? [...new Set([...s.ignored, c.name, ...c.aliases])] : s.ignored,
  // descartarlo («no es un competidor») olvida también que se confirmó
  confirmed: c ? s.confirmed.filter((k) => !confirmKeys(c).includes(k)) : s.confirmed } })

/** Borra todas las fichas de competidores y los descartados; la próxima búsqueda en Internet empieza de cero. */
export const clearCompetitors = () => setComp((s) => ({ competitors: [], ignored: [], lastWeb: null, trash: toTrash(s, s.competitors, 'borrado de todos los competidores') }))
/**
 * Guarda la lista que produjo un proceso largo (actualizar un análisis, buscar en Internet) sin pisar lo que el usuario
 * hizo mientras tanto: los confirmados siguen confirmados, lo corregido a mano se conserva, lo eliminado o descartado no
 * vuelve y las fichas creadas entretanto se mantienen. `base` es la lista con la que empezó el proceso.
 */
/**
 * Guarda la ficha de la marca que produjo una búsqueda larga sin pisar lo que el usuario cambió mientras tanto
 * (sitio, páginas que se leen siempre, cobertura, pagos…): esos datos se quedan como los dejó el usuario.
 */
export function commitBrand(next: BrandProfile, base: BrandProfile) {
  setComp((s) => {
    const cur = s.brand as unknown as Record<string, unknown>, b0 = base as unknown as Record<string, unknown>
    const out = { ...next } as unknown as Record<string, unknown>
    new Set([...Object.keys(cur), ...Object.keys(b0)]).forEach((k) => { if (JSON.stringify(cur[k]) !== JSON.stringify(b0[k])) out[k] = cur[k] })
    out.manual = [...new Set([...(next.manual || []), ...(s.brand.manual || [])])]
    return { brand: out as unknown as BrandProfile }
  })
}
export function commitCompetitors(list: Competitor[], base: Competitor[]) {
  setComp((s) => {
    const baseIds = new Set(base.map((c) => c.id)), cur = new Map(s.competitors.map((c) => [c.id, c]))
    const ign = new Set(s.ignored.map((x) => cleanName(x).toLowerCase()))
    const out = list
      .filter((c) => !(baseIds.has(c.id) && !cur.has(c.id))) // eliminada durante el proceso
      .filter((c) => !(c.status !== 'confirmado' && !cur.get(c.id) && ign.has(cleanName(c.name).toLowerCase()))) // descartada
      .map((c) => {
        const u = cur.get(c.id)
        if (!u) return c
        const man = u.manual || []
        // cuentas que el usuario confirmó o descartó mientras se buscaba
        const rej = [...new Set([...(c.socialsRejected || []), ...(u.socialsRejected || [])])].slice(-30)
        const okd = new Set((u.socials || []).filter((p) => p.confirmed !== false).map((p) => p.url))
        const socials = c.socials && (c.socials.filter((p) => !rej.includes(p.url)).map((p) => (p.confirmed === false && okd.has(p.url) ? { ...p, confirmed: true } : p)))
        return { ...c, ...(socials ? { socials } : {}), ...(rej.length ? { socialsRejected: rej } : {}), ...Object.fromEntries(man.map((k) => [k, (u as unknown as Record<string, unknown>)[k]])), manual: man, status: u.status === 'confirmado' || c.status === 'confirmado' ? 'confirmado' as const : c.status, verifiedAt: u.verifiedAt ?? c.verifiedAt }
      })
    s.competitors.forEach((c) => { if (!baseIds.has(c.id) && !out.some((x) => x.id === c.id)) out.push(c) }) // creada durante el proceso
    // un competidor que había y no viene en el resultado (y no se unió a otro, cuyo nombre pasa a ser uno de sus
    // nombres) se conserva: un proceso nunca borra fichas, solo el usuario
    const low = (x: string) => cleanName(x).toLowerCase()
    s.competitors.forEach((c) => {
      if (!baseIds.has(c.id) || out.some((x) => x.id === c.id)) return
      const merged = out.some((x) => low(x.name) === low(c.name) || x.aliases.some((a) => low(a) === low(c.name)))
      if (!merged) out.push(c)
    })
    // los que el usuario ya confirmó alguna vez llegan confirmados
    return { competitors: applyConfirmed(out, s.confirmed || []) }
  })
}
export const confirmCompetitor = (id: string) => setComp((s) => { const c = s.competitors.find((x) => x.id === id); return { competitors: s.competitors.map((x) => (x.id === id ? { ...x, status: 'confirmado' as const } : x)), confirmed: c ? [...new Set([...s.confirmed, ...confirmKeys(c)])] : s.confirmed } })

/* ---------- Confirmaciones que se recuerdan ---------- */
/** Claves de un competidor: su nombre, sus otros nombres y su sitio, reducidos a letras y números (sin artículo ni «.com»). */
export function confirmKeys(c: Pick<Competitor, 'name' | 'aliases' | 'url'>) {
  const host = (() => { try { return /^https?:/.test(c.url || '') ? new URL(c.url).hostname.replace(/^www\./, '') : '' } catch { return '' } })()
  const social = /(^|\.)(facebook|fb|instagram|tiktok|t)\.(com|me)$/.test(host)
  return [...new Set([c.name, ...(c.aliases || []), social ? '' : host.replace(/\.[a-z]{2,6}(\.[a-z]{2})?$/, '')]
    .map((n) => String(n || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^(la|el|los|las)\s+/, '').replace(/[^a-z0-9ñ]/g, ''))
    .filter((k) => k.length >= 4))]
}
/** Los «por confirmar» que el usuario ya confirmó alguna vez pasan a confirmados. */
export function applyConfirmed(list: Competitor[], confirmed: string[]) {
  if (!confirmed.length) return list
  const set = new Set(confirmed)
  return list.map((c) => (c.status === 'pendiente' && confirmKeys(c).some((k) => set.has(k)) ? { ...c, status: 'confirmado' as const } : c))
}

/* ---------- Estado de los procesos en curso ----------
 * Fuera de los componentes: cambiar de pestaña o de sección no pierde el progreso ni el informe generado. */
export interface CompRun {
  from: string | null; to: string | null; skip: string[]
  /** Paso actual al generar el informe (null = parado). */
  step: string | null
  /** Cuándo empezó la actualización en curso (para el tiempo transcurrido y el restante). */
  startedAt?: number
  /** Porcentaje del informe (0–100). */
  pct: number
  /** La generación en curso incluye la búsqueda en Internet (para la lista de pasos). */
  web: boolean
  /** Último informe generado en esta sesión (se muestra hasta pulsar «Nuevo informe»). */
  model: unknown | null
  /** Paso actual de «Buscar en Internet ahora» (null = parado). */
  research: string | null
  researchPct: number
  tab: 'new' | 'comps' | 'infl'
  /** Análisis que se está actualizando. */
  active: string | null
  /** La ventana flotante de la actualización está en segundo plano. */
  bg: boolean
  /** Última actualización terminada (se ofrece abrir su informe desde la ventana). */
  done: { id: string; at: number; model: unknown; /** Lo que tardó. */ ms?: number } | null
}
export const useCompRun = create<CompRun>(() => ({ from: null, to: null, skip: [], step: null, pct: 0, web: false, model: null, research: null, researchPct: 0, tab: 'new', active: null, bg: false, done: null }))
export const setRun = useCompRun.setState

/* ---------- Historial de informes ---------- */
export interface SavedCompReport {
  id: string
  /** Análisis al que pertenece (clave de sus provincias). */
  analysisId?: string
  createdAt: number
  from: string
  to: string
  provinces: Province[]
  brand: string
  author: string
  /** Resumen para la lista del historial. */
  headline: string
  /**
   * Modelo completo (datos planos) para volver a verlo y para los consolidados. En memoria solo lo lleva el último
   * informe de cada análisis (null en los demás: se leen al abrirlos con `fullReport`/`fullReports`).
   */
  model: unknown
  /** Con qué datos se recreó por última vez (fichas, redes y versión del informe): si no cambian, no se rehace. */
  sig?: string
}
let store_: ReturnType<typeof createStore> | null = null
const st = () => (store_ ||= createStore('snm-comp', 'reports'))
export const useCompHistory = create<{ list: SavedCompReport[]; loaded: boolean }>(() => ({ list: [], loaded: false }))
export async function loadCompHistory(attempt = 1): Promise<void> {
  try {
    // de uno en uno: en memoria solo se queda el modelo del último informe de cada análisis (no todos a la vez)
    const ks = await keys(st())
    const all: SavedCompReport[] = [], newest = new Map<string, number>()
    for (const k of ks) {
      // un informe que no se pueda leer no impide leer los demás (antes la lista entera quedaba vacía)
      let r: SavedCompReport | undefined
      try { r = await get<SavedCompReport>(k, st()) } catch (e) { console.error('[Social Networks Manager] No se pudo leer el informe', k, e); continue }
      if (!r || typeof r !== 'object' || !r.id) continue
      const g = groupOf(r), i = newest.get(g)
      if (i == null || r.createdAt > all[i].createdAt) { if (i != null) all[i] = { ...all[i], model: null }; newest.set(g, all.length); all.push(r) }
      else all.push({ ...r, model: null })
    }
    syncAnalyses(all)
    useCompHistory.setState({ list: slim(all.sort((a, b) => b.createdAt - a.createdAt)), loaded: true })
  } catch (e) {
    console.error('[Social Networks Manager] No se pudieron leer los informes de la competencia:', e)
    // se reintenta (p. ej. la base estaba cerrándose); sin perder lo que ya hubiera en memoria
    if (attempt < 3) { await new Promise((r) => setTimeout(r, 1500 * attempt)); return loadCompHistory(attempt + 1) }
    useCompHistory.setState({ loaded: true })
    void import('@/components/ui/Toast').then((m) => m.toast('No se pudieron leer los informes de la competencia (siguen guardados). Recarga la página para intentarlo de nuevo.', 'warning')).catch(() => {})
  }
}
/**
 * Memoria: cada informe guarda su modelo completo (cientos de KB). En memoria solo se queda el del último informe de
 * cada análisis (el que se abre y se rehace); los demás se leen de IndexedDB cuando se abren o se comparan.
 */
const groupOf = (r: SavedCompReport) => r.analysisId || provKey(r.provinces)
function slim(list: SavedCompReport[]) {
  const seen = new Set<string>()
  return list.map((r) => { const g = groupOf(r); if (seen.has(g)) return r.model == null ? r : { ...r, model: null }; seen.add(g); return r })
}
/** El informe con su modelo completo (de memoria o, si no está, de IndexedDB). */
export async function fullReport(r: SavedCompReport): Promise<SavedCompReport> {
  if (r.model != null) return r
  try { return (await get<SavedCompReport>(r.id, st())) || r } catch { return r }
}
export const fullReports = (rs: SavedCompReport[]) => Promise.all(rs.map(fullReport))
/** Todos los informes completos (copia de seguridad). */
export async function allCompReports() { await loadCompHistory(); return fullReports(useCompHistory.getState().list) }
export async function saveCompReport(r: SavedCompReport) {
  await set(r.id, r, st())
  useCompHistory.setState((s) => ({ list: slim([r, ...s.list.filter((x) => x.id !== r.id)].sort((a, b) => b.createdAt - a.createdAt)) }))
}
export async function deleteCompReports(ids: string[]) {
  await Promise.all(ids.map((id) => del(id, st())))
  useCompHistory.setState((s) => ({ list: s.list.filter((x) => !ids.includes(x.id)) }))
}

/** Informes de un análisis (de más reciente a más antiguo). */
export const runsOf = (list: SavedCompReport[], a: Pick<Analysis, 'id'>) => list.filter((r) => (r.analysisId || provKey(r.provinces)) === a.id)
/**
 * Los informes anteriores se agrupan en análisis por su conjunto de provincias (uno por conjunto). Así los informes
 * repetidos de las mismas provincias pasan a ser actualizaciones de un único análisis.
 */
export function syncAnalyses(reports: SavedCompReport[]) {
  const cur = useCompetition.getState().analyses
  const add: Analysis[] = []
  reports.slice().sort((a, b) => a.createdAt - b.createdAt).forEach((r) => {
    const id = r.analysisId || provKey(r.provinces)
    if (!id || cur.some((x) => x.id === id) || add.some((x) => x.id === id)) return
    add.push({ id, provinces: PROVINCES.filter((p) => r.provinces.includes(p)), createdAt: r.createdAt, since: r.from })
  })
  if (add.length) setComp((s) => ({ analyses: [...s.analyses, ...add] }))
}
/** Crea un análisis nuevo; si ya existe uno con esas provincias, devuelve ese (no se duplica). */
export function createAnalysis(provinces: Province[], since: string, every: Every = 'week'): { analysis: Analysis; existed: boolean } {
  const id = provKey(provinces)
  const ex = useCompetition.getState().analyses.find((a) => a.id === id)
  if (ex) return { analysis: ex, existed: true }
  const analysis: Analysis = { id, provinces: PROVINCES.filter((p) => provinces.includes(p)), createdAt: Date.now(), since, every }
  setComp((s) => ({ analyses: [...s.analyses, analysis] }))
  return { analysis, existed: false }
}
/** Elimina un análisis y sus informes. */
export async function deleteAnalysis(a: Analysis) {
  const ids = runsOf(useCompHistory.getState().list, a).map((r) => r.id)
  await deleteCompReports(ids)
  setComp((s) => ({ analyses: s.analyses.filter((x) => x.id !== a.id) }))
}

/** Fotos de red social que llevan varios competidores a la vez: es la de la cuenta conectada en el navegador, no su logo. */
export function sharedLogos(cs: Pick<Competitor, 'logo' | 'logoFrom'>[]): Set<string> {
  const n = new Map<string, number>()
  cs.forEach((c) => { if (c.logo && c.logoFrom === 'red') n.set(c.logo, (n.get(c.logo) || 0) + 1) })
  return new Set([...n].filter(([, k]) => k > 1).map(([l]) => l))
}
