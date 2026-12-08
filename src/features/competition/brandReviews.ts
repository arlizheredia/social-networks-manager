/**
 * Opiniones (reseñas) de la página de Facebook de la marca, leídas solas: son la mejor fuente del índice de
 * recomendación, así que se intenta no quedarse nunca sin leerlas.
 *
 * - La página sale de la ficha de la marca (su Facebook) o, si no, de una pestaña Opiniones añadida en Seguimiento.
 * - Se guardan en su propio seguimiento («Opiniones de …»), creado solo la primera vez: cuentan en Comentarios (índice,
 *   resumen e informe) y en el informe de la competencia.
 * - Cuándo: en cada actualización del análisis de la competencia (antes del informe) y, además, en segundo plano en
 *   cuanto se puede: al abrir la app, cada pocos minutos si la última lectura tiene más de un día, y al volver la
 *   conexión. Tras un fallo se reintenta pronto si fue por la conexión o la extensión, y cada pocas horas si no.
 * - Si no se puede (sin sesión de Facebook, sin extensión, sin conexión…), se avisa con el motivo y el informe lo dice.
 */
import { useEffect } from 'react'
import { create } from 'zustand'
import { toast } from '@/components/ui'
import { useExtension } from '@/features/extension/bridge'
import { canonUrl } from '@/features/comments/text'
import { ensurePost, refreshSessions, runTracking, saveTracking, useTR } from '@/features/comments/tracking'
import { isReviewsUrl, REVIEWS_VERSION, versionAtLeast } from '@/features/comments/reviews'
import { recommendIndex, type RecCount, type RecIndex } from '@/features/comments/recommend'
import { getPrefs } from '@/features/comments/prefs'
import { useCompetition } from './store'

/** Pestaña Opiniones de una página de Facebook (null si el enlace no es de una página). */
export function reviewsUrlOf(u: string | undefined | null): string | null {
  try {
    const x = new URL(/^https?:/i.test(String(u || '')) ? String(u) : 'https://' + String(u || ''))
    if (!/(^|\.)facebook\.com$/i.test(x.hostname)) return null
    if (x.pathname === '/profile.php') { const id = x.searchParams.get('id'); return id ? `https://www.facebook.com/profile.php?id=${id}&sk=reviews` : null }
    const seg = x.pathname.split('/').filter(Boolean)
    if (!seg.length || /^(groups|events|watch|share|reel|reels|photo|photos|story\.php|permalink\.php|hashtag|marketplace|search|login)$/i.test(seg[0])) return null
    // /pages/Nombre/123456 o /people/Nombre/123456: la página es su número
    if (/^(pages|people)$/i.test(seg[0])) return seg[2] && /^\d+$/.test(seg[2]) ? `https://www.facebook.com/profile.php?id=${seg[2]}&sk=reviews` : null
    return `https://www.facebook.com/${seg[0]}/reviews`
  } catch { return null }
}

const brandName = () => { const p = getPrefs().report; return p.client?.trim() || p.terms.split(',')[0]?.trim() || 'la marca' }

/** Pestaña Opiniones de la marca: de su Facebook en la ficha, o la que se añadió a mano en Seguimiento. */
export function brandReviewsUrl(): string | null {
  const fb = (useCompetition.getState().brand.socials || []).filter((s) => s.network === 'facebook' && s.confirmed !== false && !s.suspect)
  for (const s of fb) { const u = reviewsUrlOf(s.url); if (u) return u }
  const st = useBrandReviews.getState()
  if (st.url) return st.url
  const manual = useTR.getState().posts.find((p) => !p.hidden && isReviewsUrl(p.url))
  return manual ? manual.url : null
}

export interface BrandReviewsState {
  /** Última lectura completa y cuántas reseñas hay guardadas. */
  okAt: number; n: number
  /** Último intento y, si falló, el motivo (y si fue por la conexión o la extensión: se reintenta antes). */
  tryAt: number; error: string; soft: boolean
  running: boolean
  url: string | null; trackId: string | null
}
const KEY = 'snm.brandReviews'
const load = (): BrandReviewsState => {
  const d: BrandReviewsState = { okAt: 0, n: 0, tryAt: 0, error: '', soft: false, running: false, url: null, trackId: null }
  try { return { ...d, ...JSON.parse(localStorage.getItem(KEY) || '{}'), running: false } } catch { return d }
}
export const useBrandReviews = create<BrandReviewsState>(load)
const setSt = (p: Partial<BrandReviewsState>) => {
  useBrandReviews.setState(p)
  try { const { running: _r, ...keep } = useBrandReviews.getState(); localStorage.setItem(KEY, JSON.stringify(keep)) } catch { /* sin almacenamiento */ }
}

/** Seguimiento de las opiniones (lo crea la primera vez). */
async function ensureTracking(url: string) {
  const p = await ensurePost(url, `Opiniones de ${brandName()}`)
  if (!p) return null
  const tracks = useTR.getState().tracks
  const prev = tracks.find((t) => t.id === useBrandReviews.getState().trackId) || tracks.find((t) => t.postIds.includes(p.id))
  const t = prev && prev.postIds.includes(p.id) ? prev : await saveTracking({ id: prev?.id, name: prev?.name || `Opiniones de ${brandName()}`, postIds: [...new Set([...(prev?.postIds || []), p.id])], fbLimit: 1500 })
  setSt({ url, trackId: t.id })
  return { t, p }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export interface ReadResult { ok: boolean; n?: number; error?: string; pending?: boolean }
let inflight: Promise<ReadResult> | null = null

/** Lee las opiniones de la marca (una sola lectura a la vez). `maxWaitMs`: si tarda más, sigue en segundo plano. */
export function readBrandReviews(o: { maxWaitMs?: number } = {}): Promise<ReadResult> {
  if (!inflight) inflight = run(o).finally(() => { inflight = null })
  return inflight
}

async function run({ maxWaitMs = 15 * 60_000 }: { maxWaitMs?: number }): Promise<ReadResult> {
  const fail = (error: string, soft = false): ReadResult => { setSt({ tryAt: Date.now(), error, soft, running: false }); return { ok: false, error } }
  const url = brandReviewsUrl()
  if (!url) return fail(`Falta la página de Facebook de ${brandName()}: añádela en Competencia › Marca (redes sociales) o pega su pestaña Opiniones en Comentarios › Seguimiento.`)
  const ext = useExtension.getState()
  if (!ext.publisher || !ext.extractor) return fail('La extensión de Chrome no está instalada o no responde.', true)
  if (!versionAtLeast(ext.publisher, REVIEWS_VERSION)) return fail(`Para leer las opiniones, actualiza la extensión de Chrome a la versión ${REVIEWS_VERSION} o superior (Ajustes › Extensión).`, true)
  if (!navigator.onLine) return fail('Sin conexión a Internet.', true)
  if (!useTR.getState().loaded) return fail('Los seguimientos aún no se han cargado.', true)
  await refreshSessions().catch(() => {})
  const ses = useTR.getState().sessions
  if (ses.known && !ses.facebook) return fail('Inicia sesión en Facebook en este navegador para leer las opiniones de la página.')
  const x = await ensureTracking(url)
  if (!x) return fail('El enlace de la página de Facebook no es válido.')
  const { t, p } = x
  setSt({ running: true, tryAt: Date.now() })
  const already = useTR.getState().runs.includes(t.id)
  const done = already ? waitEnd(t.id) : runTracking(t.id, { bg: true })
  const finish = (): ReadResult => {
    const tr = useTR.getState().tracks.find((y) => y.id === t.id), it = tr?.items[p.id]
    if (it?.status === 'done') { setSt({ okAt: Date.now(), n: it.count || 0, error: '', soft: false, running: false }); return { ok: true, n: it.count || 0 } }
    const err = it?.error || tr?.halt?.error || (useTR.getState().sessions.facebook ? 'La lectura no terminó.' : 'Inicia sesión en Facebook en este navegador.')
    return fail(err, /conexi|extensi|no respond|tiempo|timeout/i.test(err))
  }
  const ended = await Promise.race([done.then(() => true), sleep(maxWaitMs).then(() => false)])
  if (!ended) {
    // sigue en segundo plano: al terminar se anota (y el próximo informe ya la tiene)
    void done.then(finish)
    return { ok: false, pending: true, error: 'La lectura de las opiniones sigue en segundo plano.' }
  }
  return finish()
}
async function waitEnd(tid: string) { while (useTR.getState().runs.includes(tid)) await sleep(2000) }

/** ¿Toca intentarlo en segundo plano? (más de un día sin leerla; tras un fallo, 15 min si fue la conexión o la extensión, 3 h si no) */
export function reviewsDue(now = Date.now()) {
  const s = useBrandReviews.getState()
  if (s.running || inflight) return false
  if (now - s.okAt < 24 * 3600_000) return false
  return !s.error || now - s.tryAt > (s.soft ? 15 * 60_000 : 3 * 3600_000)
}

/** Lectura en segundo plano siempre que se pueda (montado una vez en la app). */
export function useBrandReviewsScheduler(busy: () => boolean) {
  useEffect(() => {
    let alive = true
    const tick = () => {
      if (!alive || busy() || !navigator.onLine || !brandReviewsUrl() || !reviewsDue()) return
      const ext = useExtension.getState()
      if (!ext.publisher || !ext.extractor || !useTR.getState().loaded) return
      void readBrandReviews().then((r) => {
        if (r.ok) toast(`Opiniones de la página de Facebook leídas: ${r.n} reseña${r.n === 1 ? '' : 's'} guardada${r.n === 1 ? '' : 's'}`, 'reviews')
        else if (!r.pending && !useBrandReviews.getState().soft) toast(`No se pudieron leer las opiniones de la página: ${r.error}`, 'reviews')
      })
    }
    const first = setTimeout(tick, 45_000)
    const every = setInterval(tick, 10 * 60_000)
    const online = () => setTimeout(tick, 15_000)
    window.addEventListener('online', online)
    return () => { alive = false; clearTimeout(first); clearInterval(every); window.removeEventListener('online', online) }
  }, [busy])
}

/** Índice de recomendación de las opiniones guardadas, para el informe de la competencia. */
export interface BrandRec extends RecCount {
  readAt: number; url: string
  level: RecIndex['level']; trend: RecIndex['trend']
  toThank: number; toRecover: number
  whyPro: RecIndex['whyPro']; whyDet: RecIndex['whyDet']
  quotes: { pro: { author: string; text: string }[]; det: { author: string; text: string }[] }
  /** Si la última lectura falló: el motivo (el índice es el de la lectura anterior, o no hay). */
  error?: string
}
export async function brandRecSummary(): Promise<BrandRec | null> {
  const st = useBrandReviews.getState()
  const url = brandReviewsUrl()
  const t = useTR.getState().tracks.find((x) => x.id === st.trackId)
  if (!url) return null
  const empty: BrandRec = { n: 0, pro: 0, pas: 0, det: 0, index: null, readAt: st.okAt, url, level: null, trend: [], toThank: 0, toRecover: 0, whyPro: [], whyDet: [], quotes: { pro: [], det: [] }, ...(st.error ? { error: st.error } : {}) }
  if (!t) return st.error ? empty : null
  const [{ gather }, { finalize }, { computeTeam }] = await Promise.all([import('@/features/comments/report'), import('@/features/comments/normalize'), import('@/features/comments/analysis')])
  const g = await gather([t.id]).catch(() => null)
  if (!g?.comments.length) return st.error ? empty : null
  const list = finalize(g.comments.map((c, i) => ({ ...c, id: c.id || 'o' + i })), { platform: 'facebook' })
  computeTeam(list, '')
  const r = recommendIndex(list.filter((c) => !!c.review || !!c.parentId))
  const q = (g2: 'promotor' | 'detractor') => list.filter((c) => r.groups.get(c.id) === g2 && c.text.trim().length > 20).sort((a, b) => (b.createdTs || 0) - (a.createdTs || 0)).slice(0, 2).map((c) => ({ author: c.authorName, text: c.text.slice(0, 280) }))
  return { n: r.n, pro: r.pro, pas: r.pas, det: r.det, index: r.index, readAt: st.okAt, url: canonUrl(url), level: r.level, trend: r.trend, toThank: r.toThank.length, toRecover: r.toRecover.length, whyPro: r.whyPro, whyDet: r.whyDet, quotes: { pro: q('promotor'), det: q('detractor') }, ...(st.error ? { error: st.error } : {}) }
}
