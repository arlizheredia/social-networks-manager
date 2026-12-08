// @vitest-environment jsdom
/**
 * Opiniones (reseñas) de la página de Facebook: la lectura en la página (con un HTML como el de la pestaña Opiniones),
 * su paso a comentarios marcados como reseña y su peso en el índice de recomendación.
 */
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { finalize } from '@/features/comments/normalize'
import { canonUrl } from '@/features/comments/text'
import { goalReplies, recommendIndex } from '@/features/comments/recommend'
import { isReviewsUrl, reviewId, reviewsToParsed, versionAtLeast, type RawReview } from '@/features/comments/reviews'

// jsdom no calcula innerText: texto con saltos de línea en los bloques (como el navegador)
const BLOCK = /^(DIV|P|H1|H2|H3|H4|LI|ARTICLE|SECTION|UL|BR)$/
function txt(n: Node): string {
  if (n.nodeType === 3) return n.textContent || ''
  if (n.nodeType !== 1) return ''
  const e = n as Element
  if (e.tagName === 'BR') return '\n'
  const inner = [...e.childNodes].map(txt).join('')
  return BLOCK.test(e.tagName) ? `\n${inner}\n` : inner
}
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, get() { return txt(this).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim() } })
  window.scrollTo = () => {}
})

const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a: string, b: string) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
const page = new Function(`${grab('function fbReviewsStep', 'async function readReviews')}\nreturn { fbReviewsStep, fbReviewsRead }`)() as {
  fbReviewsStep: () => { n: number; login: boolean; none: boolean }
  fbReviewsRead: () => { pageName: string; reviews: RawReview[]; sample: string[] }
}

const review = (who: string, url: string, verb: string, date: string, text: string, extra = '') => `
<div role="article">
  <h2><strong><a href="${url}">${who}</a></strong> ${verb} <a href="https://www.facebook.com/kanasta24">Kanasta24</a>.</h2>
  <div><a href="https://www.facebook.com/${encodeURIComponent(who)}/posts/pfbid0${who.length}abcdef" aria-label="${date}">${date}</a> · <span>Público</span></div>
  <div data-ad-preview="message"><div>${text}</div></div>
  <div><span>Todas las reacciones:</span><span>12</span></div><div><span>2 comentarios</span></div>
  <div role="button">Me gusta</div><div role="button">Comentar</div>
  ${extra}
</div>`

describe('Opiniones de Facebook · lectura en la página', () => {
  it('lee quién, si recomienda o no, la fecha, el texto, reacciones y la respuesta de la página', () => {
    document.body.innerHTML = `<div role="main">
      ${review('Ana López', 'https://www.facebook.com/ana.lopez.77?__cft__=x', 'recomienda', '12 de marzo de 2025', 'Excelente servicio, mi mamá recibió todo en Guantánamo en 3 días.',
        '<div role="article" aria-label="Comentario de Kanasta24 hace 1 año"><div><a href="https://www.facebook.com/kanasta24">Kanasta24</a></div><div>¡Gracias, Ana! ❤️</div><div role="button">Me gusta</div></div>')}
      ${review('Pedro Pérez', 'https://www.facebook.com/profile.php?id=1000123&__tn__=R', 'no recomienda', '5 sem', 'El pedido demoró 15 días y nadie respondía.')}
      <div role="article"><div>Kanasta24 actualizó su foto de portada.</div></div>
    </div>`
    expect(page.fbReviewsStep()).toMatchObject({ n: 2, login: false })
    const r = page.fbReviewsRead()
    expect(r.pageName).toBe('Kanasta24')
    expect(r.reviews).toHaveLength(2)
    expect(r.reviews[0]).toMatchObject({ author: 'Ana López', authorUrl: 'https://www.facebook.com/ana.lopez.77', recommends: true, dateText: '12 de marzo de 2025', reactions: 12, comments: 2 })
    expect(r.reviews[0].text).toMatch(/^Excelente servicio, mi mamá recibió todo en Guantánamo/)
    expect(r.reviews[0].replies).toEqual([{ author: 'Kanasta24', text: '¡Gracias, Ana! ❤️' }])
    expect(r.reviews[1]).toMatchObject({ author: 'Pedro Pérez', authorUrl: 'https://www.facebook.com/profile.php?id=1000123', recommends: false, dateText: '5 sem' })
    expect(r.reviews[1].permalink).toMatch(/\/posts\/pfbid0/)
  })
  it('en inglés y sin texto: solo la recomendación', () => {
    document.body.innerHTML = `<div role="article"><h3><a href="https://www.facebook.com/john">John Smith</a> recommends <a href="/kanasta24">Kanasta24</a>.</h3><div><a href="https://www.facebook.com/john/posts/123456789" aria-label="March 3, 2025">March 3, 2025</a></div><div role="button">Like</div></div>`
    const r = page.fbReviewsRead()
    expect(r.reviews).toEqual([expect.objectContaining({ author: 'John Smith', recommends: true, text: '' })])
  })
  it('sin sesión: se pide iniciarla; sin reseñas: se dice y se da una muestra para el diagnóstico', () => {
    document.body.innerHTML = '<form action="/login/"><input name="pass"></form>'
    expect(page.fbReviewsStep().login).toBe(true)
    document.body.innerHTML = '<div role="article"><div>Kanasta24 no tiene opiniones todavía.</div></div>'
    expect(page.fbReviewsStep()).toMatchObject({ n: 0, none: true })
    expect(page.fbReviewsRead().sample[0]).toMatch(/no tiene opiniones/)
  })
})

describe('Opiniones de Facebook · en el índice de recomendación', () => {
  const reviews: RawReview[] = [
    { author: 'Ana López', recommends: true, text: 'Excelente servicio', dateText: '12 de marzo de 2025', permalink: 'https://www.facebook.com/ana/posts/pfbid0AAA111', replies: [{ author: 'Kanasta24', text: '¡Gracias, Ana!' }] },
    { author: 'Luis', recommends: true, text: '' },
    { author: 'Marta', recommends: true, text: 'Buen servicio pero esta vez llegó todo roto y tarde, pésimo' },
    { author: 'Pedro', recommends: false, text: 'Demoró 15 días' },
    { author: 'Pedro', recommends: false, text: 'Demoró 15 días' }, // repetida al bajar: una sola vez
  ]
  it('enlaces de la pestaña Opiniones y ids estables', () => {
    expect(isReviewsUrl('https://www.facebook.com/kanasta24/reviews')).toBe(true)
    expect(isReviewsUrl('https://www.facebook.com/profile.php?id=123&sk=reviews')).toBe(true)
    expect(isReviewsUrl('https://www.facebook.com/kanasta24/posts/123')).toBe(false)
    expect(canonUrl('https://web.facebook.com/profile.php?id=123&sk=reviews&ref=x')).toBe('https://www.facebook.com/profile.php?id=123&sk=reviews')
    expect(reviewId(reviews[0])).toBe('rv-pfbid0AAA111')
    expect(reviewId({ author: 'Luis', text: '' })).toBe(reviewId({ author: ' luis ', text: '' }))
    expect(versionAtLeast('2.7.10', '2.7.10') && versionAtLeast('2.8.0', '2.7.10') && !versionAtLeast('2.7.9', '2.7.10')).toBe(true)
  })
  it('recomienda = promotor (pasivo si su texto es negativo), no recomienda = detractor; la respuesta de la página cuenta', () => {
    const p = reviewsToParsed({ pageName: 'Kanasta24', reviews }, 'https://www.facebook.com/kanasta24/reviews', '2026-12-08T12:00:00Z')
    expect(p.meta).toMatchObject({ title: 'Opiniones de Kanasta24', postAuthor: 'Kanasta24' })
    expect(p.comments).toHaveLength(5) // 4 reseñas + la respuesta de la página
    const list = finalize(p.comments, p.meta)
    list.forEach((c) => { if (c.badges.includes('Autor de la publicación')) c.isTeam = true; if (c.id === 'rv-pfbid0AAA111') c.teamAnswered = true })
    expect(list.find((c) => c.authorName === 'Luis')?.sentiment).toBe('positivo')
    const r = recommendIndex(list)
    expect(r).toMatchObject({ n: 4, pro: 2, pas: 1, det: 1, index: 25 })
    expect(r.bySource).toMatchObject({ reviews: { n: 4 }, comments: null })
    expect(r.toThank.map((c) => c.authorName)).toEqual(['Luis'])
    expect(r.toRecover.map((c) => c.authorName)).toEqual(['Pedro'])
  })
  it('a quien ya recomendó se le agradece, sin pedirle que recomiende', () => {
    const [c] = finalize(reviewsToParsed({ pageName: 'Kanasta24', reviews: [reviews[1]] }, 'u').comments, { platform: 'facebook' })
    const t = goalReplies(c, 'recomendar', 'Kanasta24')
    expect(t[0]).toMatch(/gracias por tu recomendación, Luis/)
    expect(t.join(' ')).not.toMatch(/recomendando|deja tu recomendación/)
  })
})
