/**
 * Plan de lectura por competidor y diagnóstico de su ficha.
 *
 * Plan: en cada actualización no se lee todo de todos (eso tarda y se corta). Cada tipo de lectura tiene su frecuencia
 * y se elige primero a quien le faltan datos que esa lectura puede dar y después a quien hace más tiempo que no se lee.
 * Hay además un tiempo máximo por actualización: las lecturas opcionales se dejan para la siguiente si se acaba.
 *
 * Diagnóstico: qué se intentó en la última actualización con cada competidor y qué salió (leído, vacío, bloqueado, no
 * existe…), y qué datos le faltan todavía. Se muestra en su ficha con el botón «Completar ahora».
 */
import { create } from 'zustand'
import type { Competitor } from './store'

/**
 * Modo pruebas (Ajustes › General): cada búsqueda en Internet lee todo de todos, sin frecuencias ni tiempo máximo.
 * Es de este equipo (se guarda en el navegador), para quien prueba cambios una y otra vez.
 */
const PLAN_OFF = 'snm.plan.off'
export const usePlanOff = create<{ off: boolean }>(() => ({ off: (() => { try { return localStorage.getItem(PLAN_OFF) === '1' } catch { return false } })() }))
export function setPlanOff(off: boolean) {
  try { if (off) localStorage.setItem(PLAN_OFF, '1'); else localStorage.removeItem(PLAN_OFF) } catch { /* sin almacenamiento */ }
  usePlanOff.setState({ off })
}
const planOff = () => usePlanOff.getState().off

/** Lecturas que se planifican por competidor. */
export type ReadKind = 'site' | 'deep' | 'siteSearch' | 'social' | 'ads' | 'telegram' | 'faq' | 'reviews'
/** Pasos del diagnóstico. */
export type DiagKey = 'site' | 'catalog' | 'combos' | 'faq' | 'deep' | 'siteSearch' | 'socialSite' | 'socialGoogle' | 'feeds' | 'posts' | 'ads' | 'telegram' | 'sitemap' | 'detail' | 'reviews'
export type DiagStatus = 'ok' | 'vacio' | 'error' | 'bloqueado' | 'noexiste' | 'omitido'
export interface DiagStep { key: DiagKey; status: DiagStatus; note: string; at: number }

export const DIAG_LABEL: Record<DiagKey, string> = {
  site: 'Su sitio', catalog: 'Catálogo de la tienda', combos: 'Página de combos', faq: 'Preguntas frecuentes y pagos',
  deep: 'Búsqueda por su nombre', siteSearch: 'Búsqueda dentro de su sitio', socialSite: 'Redes en su sitio',
  socialGoogle: 'Redes en Google', feeds: 'Sus cuentas', posts: 'Publicaciones', ads: 'Anuncios (Meta)', telegram: 'Canal de Telegram', sitemap: 'Mapa del sitio', detail: 'Página de cada combo', reviews: 'Opiniones en Facebook',
}
export const STATUS_LABEL: Record<DiagStatus, string> = { ok: 'Leído', vacio: 'Sin datos', error: 'Error', bloqueado: 'Bloqueado', noexiste: 'No existe', omitido: 'Pendiente' }

const DAY = 864e5
/** Frecuencia de cada lectura: con datos que faltan (se reintenta antes) y con la ficha completa. */
export const CADENCE: Record<ReadKind, { gap: number; full: number }> = {
  site: { gap: 2 * DAY, full: 7 * DAY },
  deep: { gap: 7 * DAY, full: 30 * DAY },
  siteSearch: { gap: 30 * DAY, full: Infinity },
  social: { gap: 3 * DAY, full: 3 * DAY },
  // anuncios: cambian a menudo, pero no hace falta leerlos en cada actualización; Telegram, una vez por semana
  ads: { gap: 4 * DAY, full: 4 * DAY },
  telegram: { gap: 7 * DAY, full: 7 * DAY },
  // preguntas frecuentes: cambian poco; sin encontrarlas aún, se buscan cada semana
  faq: { gap: 7 * DAY, full: 30 * DAY },
  // opiniones de su página de Facebook: una vez por semana
  reviews: { gap: 7 * DAY, full: 7 * DAY },
}

export type GapKey = 'url' | 'combos' | 'payments' | 'provinces' | 'deliveryHours' | 'prices' | 'facebook' | 'instagram' | 'tiktok' | 'posts'
export const GAP_LABEL: Record<GapKey, string> = {
  url: 'Sitio web', combos: 'Combos', payments: 'Formas de pago', provinces: 'Provincias', deliveryHours: 'Plazo de entrega',
  prices: 'Precios', facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok', posts: 'Publicaciones',
}
/** Qué lectura puede dar cada dato. */
const GAPS_OF: Record<ReadKind, GapKey[]> = {
  site: ['combos', 'payments', 'provinces', 'deliveryHours', 'prices'],
  deep: ['url', 'prices', 'payments', 'combos'],
  siteSearch: ['combos', 'payments'],
  social: ['facebook', 'instagram', 'tiktok', 'posts'],
  ads: [],
  telegram: [],
  faq: [],
  reviews: [],
}

/** Datos que le faltan a la ficha (lo corregido a mano cuenta como completo). `posts`: publicaciones leídas suyas. */
export function gapsOf(c: Competitor, posts?: number): GapKey[] {
  const man = new Set(c.manual || [])
  const out: GapKey[] = []
  if (!/^https?:/.test(c.url || '')) out.push('url')
  if (!man.has('combos') && !(c.combos || []).length) out.push('combos')
  if (!man.has('payments') && !c.payments.length) out.push('payments')
  if (!man.has('provinces') && !c.provinces.length) out.push('provinces')
  if (!man.has('deliveryHours') && !c.deliveryHours) out.push('deliveryHours')
  if (!man.has('prices') && !c.prices.length && !(c.combos || []).length) out.push('prices')
  ;(['facebook', 'instagram', 'tiktok'] as const).forEach((n) => { if (!(c.socials || []).some((p) => p.network === n)) out.push(n) })
  if (posts === 0) out.push('posts')
  return out
}

/** Cuándo se hizo una lectura (las fichas anteriores al plan guardan la fecha de los anuncios y de Telegram en su dato). */
export const lastRead = (c: Competitor, kind: ReadKind) => c.reads?.[kind] || (kind === 'ads' ? c.ads?.at : kind === 'telegram' ? c.telegram?.at : 0) || 0
/** ¿Toca esta lectura? (según cuándo se hizo y si le faltan datos que puede dar) */
export function isDue(c: Competitor, kind: ReadKind, now = Date.now()) {
  if (planOff()) return true
  const gaps = gapsOf(c).filter((g) => GAPS_OF[kind].includes(g))
  let every = gaps.length || (kind === 'faq' && !c.faq?.items.length) ? CADENCE[kind].gap : CADENCE[kind].full
  // su sitio no cambió en la última lectura: se espera el doble (releerlo igual no da datos nuevos)
  if (kind === 'site' && (c.siteSame || 0) >= 1) every *= 2
  return now - lastRead(c, kind) >= every
}

/**
 * Competidores que se leen en esta actualización para un tipo de lectura: solo aquellos a los que les toca; primero
 * los que tienen más datos por completar (que esa lectura puede dar), después los que hace más tiempo que no se leen;
 * confirmados antes que los por confirmar.
 */
export function planFor(list: Competitor[], kind: ReadKind, max: number, now = Date.now()) {
  const need = (c: Competitor) => gapsOf(c).filter((g) => GAPS_OF[kind].includes(g)).length
  return list.filter((c) => isDue(c, kind, now))
    .map((c) => ({ c, n: need(c), last: lastRead(c, kind) }))
    .sort((a, b) => Number(a.c.status === 'pendiente') - Number(b.c.status === 'pendiente') || b.n - a.n || a.last - b.last || (b.c.mentions || 0) - (a.c.mentions || 0))
    .slice(0, max).map((x) => x.c)
}

/**
 * Versión de la lectura de los sitios (combos, pagos, plazos…): si cambia, la huella de las páginas cambia y todo se
 * procesa de nuevo aunque el sitio sea el mismo. Súbela cuando cambie lo que se saca de las páginas.
 */
export const EXTRACT_V = 3
/** Huella de lo leído de un sitio (direcciones, textos y catálogo): igual = el sitio no cambió desde la última lectura. */
export function pagesSig(ps: { url: string; title?: string; text: string; products?: unknown[]; ld?: unknown[] }[]) {
  const str = EXTRACT_V + '|' + ps.map((p) => `${p.url.split('#')[0]}\n${p.title || ''}\n${p.text}\n${JSON.stringify(p.products || [])}${JSON.stringify(p.ld || [])}`).sort().join('\u0001')
  // FNV-1a de 32 bits, dos pasadas (con semillas distintas) para que coincidir por azar sea prácticamente imposible
  const fnv = (seed: number) => { let h = seed >>> 0; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 } return h.toString(16).padStart(8, '0') }
  return fnv(2166136261) + fnv(0x9747b28c) + ':' + str.length
}

/** Anota en la ficha que se hizo una lectura. */
export const markRead = (c: Competitor, kinds: ReadKind[], now = Date.now()): Competitor => ({ ...c, reads: { ...(c.reads || {}), ...Object.fromEntries(kinds.map((k) => [k, now])) } })

/** Añade pasos al diagnóstico de la ficha (el último de cada tipo sustituye al anterior). */
export function withDiag(c: Competitor, steps: Omit<DiagStep, 'at'>[], now = Date.now()): Competitor {
  if (!steps.length) return c
  const keys = new Set(steps.map((s) => s.key))
  return { ...c, diag: [...(c.diag || []).filter((d) => !keys.has(d.key)), ...steps.map((s) => ({ ...s, note: s.note.slice(0, 160), at: now }))].slice(-12) }
}

/** Tiempo máximo de una actualización: las lecturas opcionales se omiten si se acaba. */
export function budget(ms: number, now = Date.now()) {
  const end = now + ms
  return { left: () => end - Date.now(), over: (reserve = 0) => !planOff() && Date.now() + reserve > end }
}
