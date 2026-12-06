/**
 * Modo IA de Google (pestaña «Modo IA») o búsqueda normal: lo decide la aplicación.
 *
 * - Las preguntas abiertas («¿Qué tiendas online envían combos a Holguín…?») van en modo IA: su respuesta cita fuentes
 *   (enlaces reales) que se abren y se leen como siempre; el texto de la respuesta es solo contexto, nunca un dato.
 * - Las búsquedas con operadores (site:, comillas, OR), las de perfiles en redes y las que necesitan posiciones van en
 *   modo normal.
 * - La extensión comprueba si el modo IA responde: si no está disponible (país, idioma, cuenta), no termina o no cita
 *   fuentes, esa misma consulta se hace en modo normal; con 3 fallos seguidos lo deja de usar unas horas.
 * - Se anota qué aporta cada modo (consultas, fuentes, sitios distintos, pasos a normal) para comparar su rendimiento.
 */
import { create } from 'zustand'
import { publisherCommand, setSearchHook, useExtension, type PublisherResult } from '@/features/extension/bridge'
import { versionAtLeast } from './siteAudit'
import { useCompetition } from './store'
import { topicOf } from './faqParse'

/** Extensión que sabe leer el modo IA. */
export const AI_EXT_VERSION = '2.7.5'
const KEY = 'snm.google.ai', STATS = 'snm.google.stats'
export interface ModeStats { queries: number; hits: number; domains: number }
export interface GoogleStats { since: number; ai: ModeStats; normal: ModeStats; fallbacks: Record<string, number>; newSites: { ai: number; normal: number } }
export interface AiStatus { state: 'ok' | 'off' | 'cache'; reason: string; offUntil: number; at: number }
const empty = (): GoogleStats => ({ since: Date.now(), ai: { queries: 0, hits: 0, domains: 0 }, normal: { queries: 0, hits: 0, domains: 0 }, fallbacks: {}, newSites: { ai: 0, normal: 0 } })
const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d } catch { return d } }
export const useGoogleAi = create<{ on: boolean; status: AiStatus | null; stats: GoogleStats }>(() => ({
  on: (() => { try { return localStorage.getItem(KEY) !== 'off' } catch { return true } })(),
  status: null, stats: load(STATS, empty()),
}))
/** Ajustes: «Modo IA de Google: automático» (por defecto) o «solo búsqueda normal». */
export function setGoogleAi(on: boolean) {
  try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off') } catch { /* sin almacenamiento */ }
  useGoogleAi.setState({ on })
}
const saveStats = (stats: GoogleStats) => { try { localStorage.setItem(STATS, JSON.stringify(stats)) } catch { /* sin almacenamiento */ } useGoogleAi.setState({ stats }) }
export const resetGoogleStats = () => saveStats(empty())
/** ¿Se puede pedir el modo IA? (activado y con una extensión que lo sabe leer) */
export const aiReady = () => useGoogleAi.getState().on && versionAtLeast(useExtension.getState().publisher, AI_EXT_VERSION)
/** Una pregunta abierta (empieza por «¿» y no lleva operadores): va en modo IA. */
export const isQuestion = (q: string) => /^\s*¿/.test(q) && !/\b(site|inurl|intitle):|"/.test(q)
/** Las consultas de una búsqueda tal como van a la extensión: las preguntas, en modo IA (si se puede); el resto, normal. */
export const toJobQueries = (qs: unknown[]) => qs.map((q) => (typeof q === 'string' && isQuestion(q) && aiReady() ? { q, mode: 'ai' as const } : q))

const dom = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
/** Anota cómo fue una búsqueda: consultas, fuentes y sitios distintos por modo, y los pasos a la búsqueda normal. */
export function recordSearch(r: PublisherResult) {
  const res = ((r.results as { query: string; url: string; mode?: string }[]) || [])
  const ai = r.ai as { state?: string; reason?: string; offUntil?: number; used?: number; fallbacks?: { q: string; reason: string }[] } | undefined
  if (ai && ai.state !== 'cache') useGoogleAi.setState({ status: { state: ai.state === 'off' ? 'off' : 'ok', reason: ai.reason || '', offUntil: ai.offUntil || 0, at: Date.now() } })
  recordAsked(r.questions as Record<string, string[]> | undefined)
  if (!res.length && !ai?.fallbacks?.length) return
  const s = structuredClone(useGoogleAi.getState().stats)
  ;(['ai', 'normal'] as const).forEach((m) => {
    const l = res.filter((x) => (x.mode || 'normal') === m)
    s[m].queries += new Set(l.map((x) => x.query)).size
    s[m].hits += l.length
    s[m].domains += new Set(l.map((x) => dom(x.url))).size
  })
  ;(ai?.fallbacks || []).forEach((f) => { s.fallbacks[f.reason] = (s.fallbacks[f.reason] || 0) + 1 })
  saveStats(s)
}
/**
 * «Más preguntas» de Google en las búsquedas del sector (lo que la gente pregunta): las de un tema de compra o envío
 * (cobertura, plazos, pagos…) se guardan para proponer las preguntas frecuentes del sitio de la marca.
 */
export function recordAsked(qs: Record<string, string[]> | undefined) {
  const list = Object.values(qs || {}).flat().map((q) => String(q || '').trim()).filter((q) => q.length > 8 && topicOf(q) !== 'otros')
  if (!list.length) return
  const now = Date.now()
  useCompetition.setState((s) => {
    const old = s.askedQuestions || []
    const add = [...new Set(list)].filter((q) => !old.some((x) => x.q.toLowerCase() === q.toLowerCase())).map((q) => ({ q, source: 'google' as const, at: now }))
    return add.length ? { askedQuestions: [...old, ...add].slice(-120) } : {}
  })
}
/** Sitios nuevos (candidatos a competidor) que aportó cada modo en una búsqueda. */
export function recordNewSites(byMode: { ai: number; normal: number }) {
  if (!byMode.ai && !byMode.normal) return
  const s = structuredClone(useGoogleAi.getState().stats)
  s.newSites.ai += byMode.ai; s.newSites.normal += byMode.normal
  saveStats(s)
}
/** Estado del modo IA según la extensión (disponible, en pausa y por qué). */
export async function refreshAiStatus() {
  if (!versionAtLeast(useExtension.getState().publisher, AI_EXT_VERSION)) return null
  const r = await publisherCommand('aistatus', {}, 10_000).catch(() => null)
  if (!r?.ok) return null
  const st: AiStatus = { state: r.state === 'off' ? 'off' : 'ok', reason: String(r.reason || ''), offUntil: Number(r.offUntil || 0), at: Date.now() }
  useGoogleAi.setState({ status: st })
  return st
}
export const REASON_TXT: Record<string, string> = { unavailable: 'no está disponible para tu cuenta, país o idioma', timeout: 'no terminó de responder a tiempo', nosources: 'respondió sin citar fuentes', error: 'no se pudo leer la respuesta' }
/**
 * Guarda una respuesta real del modo IA (página y lo leído) para mejorar el lector cuando Google cambie la página.
 * Devuelve el contenido a descargar o null si no se pudo.
 */
export async function aiSample(q = '¿Qué tiendas online envían combos de comida a Holguín, Cuba?') {
  if (!versionAtLeast(useExtension.getState().publisher, AI_EXT_VERSION)) return null
  const r = await publisherCommand('search', { queries: [{ q, mode: 'ai' }], cacheDays: 0, debug: true, max: 1 }, 3 * 60_000)
  return r.ok || r.sample ? { at: new Date().toISOString(), query: q, ai: r.ai, results: r.results, answer: (r.answers as Record<string, string> | undefined)?.[q] || '', sample: r.sample } : null
}

// todas las búsquedas pasan por aquí (las preguntas van en modo IA si se puede; se anota cómo fue cada una)
setSearchHook({
  prepare: (job) => (Array.isArray(job.queries) ? { ...job, queries: toJobQueries(job.queries), ai: useGoogleAi.getState().on } : job),
  done: recordSearch,
})
