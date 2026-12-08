/**
 * Opiniones (reseñas) de una página de Facebook: la pestaña Opiniones se sigue como una publicación más
 * (Comentarios › Seguimiento) y cada reseña entra como un comentario marcado como reseña, con si recomienda o no la
 * página. Así cuentan en el índice de recomendación, el resumen y el informe, y las respuestas de la página cuentan como
 * respuesta de la marca.
 */
import { parseFbDate } from './text'
import type { Parsed, RawComment } from './types'

/** ¿Es la pestaña Opiniones de una página de Facebook? (facebook.com/pagina/reviews o profile.php?id=…&sk=reviews) */
export const isReviewsUrl = (u: string) => /facebook\.com\/.+(\/reviews\/?(\?.*)?$|[?&]sk=reviews\b)/i.test(String(u || ''))

/** Versión de la extensión que lee las opiniones. */
export const REVIEWS_VERSION = '2.7.11'

export interface RawReview { author: string; authorUrl?: string; recommends: boolean | null; text: string; dateText?: string; permalink?: string; reactions?: number; comments?: number; replies?: { author: string; text: string }[] }

const hash = (s: string) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) }
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** Id estable de una reseña: su enlace (story_fbid o /posts/…) o, si no lo hay, su autor y texto. */
export function reviewId(r: Pick<RawReview, 'author' | 'text' | 'permalink'>) {
  const p = String(r.permalink || '')
  const m = p.match(/story_fbid=([\w-]+)/) || p.match(/\/(?:posts|permalink|reviews?)\/([\w-]{6,})/) || p.match(/[?&]fbid=([\w-]+)/)
  return 'rv-' + (m ? m[1] : hash(fold(r.author) + '|' + fold(r.text).slice(0, 300)))
}

/** Reseñas leídas por la extensión → comentarios (con las respuestas visibles como respuestas). */
export function reviewsToParsed(r: { pageName?: string; reviews: RawReview[] }, url: string, base = new Date().toISOString()): Parsed {
  const page = String(r.pageName || '').trim()
  const comments: RawComment[] = []
  const seen = new Set<string>()
  r.reviews.forEach((x, i) => {
    const id = reviewId(x)
    if (seen.has(id)) return
    seen.add(id)
    comments.push({
      id, parentId: '', authorName: x.author, authorUrl: x.authorUrl || undefined, text: x.text || '', dateText: x.dateText || '', createdAt: parseFbDate(x.dateText, base), dateApprox: true,
      reactions: x.reactions || 0, repliesCount: x.comments || 0, permalink: x.permalink || undefined, review: { recommends: x.recommends }, badges: ['Reseña'], source: 'reseñas', platform: 'facebook', order: i,
    })
    ;(x.replies || []).forEach((y, k) => comments.push({ id: `${id}-r${k}-${hash(fold(y.author) + fold(y.text).slice(0, 120))}`, parentId: id, authorName: y.author, text: y.text, dateText: '', createdAt: null, reactions: 0, source: 'reseñas', platform: 'facebook', badges: page && fold(y.author) === fold(page) ? ['Autor de la publicación'] : [] }))
  })
  return { meta: { url, title: page ? `Opiniones de ${page}` : 'Opiniones de la página', postAuthor: page, platform: 'facebook', extractedAt: base, source: 'Opiniones de Facebook' }, comments }
}

/** ¿La versión `v` es la `min` o posterior? */
export function versionAtLeast(v: string | null | undefined, min: string) {
  if (!v) return false
  const a = v.split('.').map(Number), b = min.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0)
  return true
}
