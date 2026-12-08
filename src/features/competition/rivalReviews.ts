/**
 * Opiniones (reseñas) de la página de Facebook de cada competidor confirmado: una vez por semana, en la actualización
 * del análisis, la extensión lee su pestaña Opiniones (como la de la marca) y en su ficha queda el resumen: cuántas
 * reseñas, cuántas lo recomiendan y cuántas no, su índice de recomendación, de qué se quejan y alguna cita. El informe
 * compara el índice de la marca con el de cada competidor y señala las quejas de sus clientes como oportunidad.
 *
 * No se crean seguimientos (serían muchos): solo se guarda el resumen. Si la sesión de Facebook está cerrada se deja
 * para la próxima; si falla la conexión o la extensión, no se marca como leída y se intenta en la siguiente.
 */
import { publisherCommand, type PublisherResult } from '@/features/extension/bridge'
import { finalize } from '@/features/comments/normalize'
import { recommendIndex, type RecIndex } from '@/features/comments/recommend'
import { reviewsToParsed, type RawReview } from '@/features/comments/reviews'
import { reviewsUrlOf } from './brandReviews'
import { isDue, markRead, withDiag } from './plan'
import type { Competitor } from './store'

export interface RivalReviews {
  at: number; url: string
  n: number; pro: number; pas: number; det: number; index: number | null
  level: RecIndex['level']
  /** Lo que más mencionan quienes lo recomiendan y quienes no (aspectos del servicio). */
  whyPro: RecIndex['whyPro']; whyDet: RecIndex['whyDet']
  /** Reseñas negativas recientes (para ver de qué se quejan) y alguna positiva. */
  quotes: { pro: { author: string; text: string; date?: string }[]; det: { author: string; text: string; date?: string }[] }
  /** Reseñas de los últimos 90 días y su índice (lo reciente pesa más que lo de hace años). */
  recent: { n: number; index: number | null }
}

/** Fila del informe: un competidor con sus opiniones. */
export interface RivalRecRow { name: string; url: string; at: number; n: number; pro: number; det: number; index: number | null; recent: RivalReviews['recent']; whyDet: RivalReviews['whyDet']; complaint?: { author: string; text: string; date?: string } }
/** Competidores confirmados con opiniones leídas, del mejor índice al peor. */
export const rivalRecOf = (cs: Competitor[]): RivalRecRow[] => cs.filter((c) => c.status !== 'pendiente' && c.reviewsFb?.n).map((c) => {
  const r = c.reviewsFb!
  return { name: c.name, url: r.url, at: r.at, n: r.n, pro: r.pro, det: r.det, index: r.index, recent: r.recent, whyDet: r.whyDet, ...(r.quotes.det[0] ? { complaint: r.quotes.det[0] } : {}) }
}).sort((a, b) => (b.index ?? -999) - (a.index ?? -999))

/** Pestaña Opiniones del Facebook del competidor (de sus cuentas confirmadas o sin dudas). */
export function rivalReviewsUrl(c: Competitor): string | null {
  for (const s of (c.socials || []).filter((x) => x.network === 'facebook' && x.confirmed !== false && !x.suspect)) { const u = reviewsUrlOf(s.url); if (u) return u }
  return null
}

/** Resumen de las reseñas leídas. */
export function summarizeReviews(r: { pageName?: string; reviews: RawReview[] }, url: string, now = Date.now()): RivalReviews {
  const p = reviewsToParsed(r, url, new Date(now).toISOString())
  const list = finalize(p.comments, p.meta)
  const page = (p.meta.postAuthor || '').toLowerCase()
  list.forEach((c) => { if (page && c.authorName.toLowerCase() === page) c.isTeam = true })
  const ri = recommendIndex(list)
  const recentList = list.filter((c) => !c.parentId && c.createdTs && now - c.createdTs < 90 * 864e5)
  const rr = recommendIndex(recentList)
  const q = (g: 'promotor' | 'detractor', k: number) => list.filter((c) => ri.groups.get(c.id) === g && c.text.trim().length > 15)
    .sort((a, b) => (b.createdTs || 0) - (a.createdTs || 0)).slice(0, k).map((c) => ({ author: c.authorName, text: c.text.slice(0, 280), ...(c.dateText ? { date: c.dateText } : {}) }))
  return { at: now, url, n: ri.n, pro: ri.pro, pas: ri.pas, det: ri.det, index: ri.index, level: ri.level, whyPro: ri.whyPro, whyDet: ri.whyDet, quotes: { pro: q('promotor', 1), det: q('detractor', 3) }, recent: { n: rr.n, index: rr.index } }
}

/**
 * Lee las opiniones de los competidores a los que les toca (confirmados, con su Facebook), de uno en uno. `save`
 * guarda cada ficha en cuanto se lee (lo leído no se pierde si se detiene). Devuelve cuántos se leyeron y si se paró por
 * la sesión o la conexión.
 */
export async function readRivalReviews(comps: Competitor[], o: { budgetMs?: number; onStep?: (s: string, pct?: number) => void; save: (c: Competitor) => void; stopped?: () => boolean; send?: typeof publisherCommand }) {
  const send = o.send || publisherCommand
  const t0 = Date.now(), budget = o.budgetMs ?? 15 * 60_000
  const todo = comps.filter((c) => c.status !== 'pendiente' && rivalReviewsUrl(c) && isDue(c, 'reviews'))
    .sort((a, b) => (a.reads?.reviews || 0) - (b.reads?.reviews || 0) || (b.mentions || 0) - (a.mentions || 0))
  let read = 0, halt = ''
  for (const [i, c] of todo.entries()) {
    if (o.stopped?.() || Date.now() - t0 > budget) break
    const url = rivalReviewsUrl(c)!
    o.onStep?.(`Opiniones en Facebook de ${c.name} (${i + 1} de ${todo.length})…`, (i / todo.length) * 100)
    const r: PublisherResult = await send('reviews', { url, max: 400 }, 8 * 60_000)
    if (r.step === 'stopped') break
    if (!r.ok) {
      // sin sesión: ninguna se podrá leer; sin conexión o sin extensión: se deja para la próxima (sin marcarla leída)
      if (r.step === 'login') { halt = String(r.error || 'Inicia sesión en Facebook.'); break }
      if (r.step === 'net' || r.step === 'ext') { halt = String(r.error || 'Sin conexión.'); break }
      o.save(withDiag(markRead(c, ['reviews']), [{ key: 'reviews', status: 'error', note: String(r.error || 'No se pudieron leer') }]))
      continue
    }
    const reviews = (r.reviews as RawReview[]) || []
    if (!reviews.length) {
      o.save(withDiag(markRead(c, ['reviews']), [{ key: 'reviews', status: r.none ? 'noexiste' : 'vacio', note: r.none ? 'Su página no tiene opiniones visibles' : 'No se encontraron reseñas' }]))
      continue
    }
    const sum = summarizeReviews({ pageName: String(r.pageName || ''), reviews }, url)
    o.save(withDiag({ ...markRead(c, ['reviews']), reviewsFb: sum }, [{ key: 'reviews', status: 'ok', note: `${sum.n} reseñas · índice ${sum.index == null ? '—' : (sum.index > 0 ? '+' : '') + sum.index}` }]))
    read++
  }
  return { read, pending: todo.length - read, halt }
}
