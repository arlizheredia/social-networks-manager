// @vitest-environment jsdom
/**
 * Lectura automática de las opiniones de la página de Facebook de la marca: de qué página, cuándo toca (y tras un
 * fallo), y el apartado del informe de la competencia.
 */
import { describe, expect, it } from 'vitest'
import { brandReviewsUrl, reviewsDue, reviewsUrlOf, useBrandReviews } from '@/features/competition/brandReviews'
import { brandRecBody } from '@/features/competition/html'
import { useCompetition } from '@/features/competition/store'

describe('Opiniones de la marca · lectura automática', () => {
  it('la pestaña Opiniones de cualquier enlace de la página', () => {
    expect(reviewsUrlOf('https://www.facebook.com/kanasta24')).toBe('https://www.facebook.com/kanasta24/reviews')
    expect(reviewsUrlOf('https://m.facebook.com/kanasta24/?ref=bookmarks')).toBe('https://www.facebook.com/kanasta24/reviews')
    expect(reviewsUrlOf('facebook.com/kanasta24/reviews')).toBe('https://www.facebook.com/kanasta24/reviews')
    expect(reviewsUrlOf('https://www.facebook.com/profile.php?id=10006&sk=about')).toBe('https://www.facebook.com/profile.php?id=10006&sk=reviews')
    expect(reviewsUrlOf('https://www.facebook.com/pages/Kanasta24/123456789')).toBe('https://www.facebook.com/profile.php?id=123456789&sk=reviews')
    expect(reviewsUrlOf('https://www.facebook.com/groups/123')).toBeNull()
    expect(reviewsUrlOf('https://www.instagram.com/kanasta24')).toBeNull()
  })
  it('sale del Facebook de la ficha de la marca (no del que está por confirmar con dudas)', () => {
    useCompetition.setState((s) => ({ brand: { ...s.brand, socials: [{ network: 'facebook', url: 'https://www.facebook.com/otra', handle: 'otra', followers: null, confirmed: false, suspect: 'nombre distinto' }, { network: 'facebook', url: 'https://www.facebook.com/kanasta24', handle: 'kanasta24', followers: 1000 }] } }))
    expect(brandReviewsUrl()).toBe('https://www.facebook.com/kanasta24/reviews')
  })
  it('cuándo toca: más de un día sin leerla; tras un fallo, pronto si fue la conexión y cada 3 h si no', () => {
    const now = Date.now(), h = 3600_000
    useBrandReviews.setState({ okAt: now - 2 * h, tryAt: now - 2 * h, error: '', soft: false, running: false })
    expect(reviewsDue(now)).toBe(false)
    useBrandReviews.setState({ okAt: now - 30 * h, tryAt: now - 30 * h, error: '' })
    expect(reviewsDue(now)).toBe(true)
    useBrandReviews.setState({ tryAt: now - 20 * 60_000, error: 'Sin conexión a Internet.', soft: true })
    expect(reviewsDue(now)).toBe(true)
    useBrandReviews.setState({ tryAt: now - 1 * h, error: 'Inicia sesión en Facebook…', soft: false })
    expect(reviewsDue(now)).toBe(false)
    useBrandReviews.setState({ tryAt: now - 4 * h })
    expect(reviewsDue(now)).toBe(true)
    useBrandReviews.setState({ running: true })
    expect(reviewsDue(now)).toBe(false)
    useBrandReviews.setState({ running: false })
  })
  it('apartado del informe de la competencia: índice, evolución, citas, qué hacer y si falló la última lectura', () => {
    const html = brandRecBody({ brand: 'Kanasta24', brandRec: {
      n: 10, pro: 7, pas: 1, det: 2, index: 50, readAt: Date.parse('2026-12-08T12:00:00Z'), url: 'https://www.facebook.com/kanasta24/reviews', level: { label: 'Excelente', tone: 'good' },
      trend: [{ key: '2026-11', label: 'nov 2026', n: 4, pro: 2, pas: 1, det: 1, index: 25 }, { key: '2026-12', label: 'dic 2026', n: 6, pro: 5, pas: 0, det: 1, index: 67 }],
      toThank: 3, toRecover: 1, whyPro: [{ key: 'entrega', name: 'entregas', n: 4 }], whyDet: [{ key: 'entrega', name: 'entregas', n: 2 }],
      quotes: { pro: [{ author: 'Ana', text: 'Llegó todo perfecto a Guantánamo' }], det: [{ author: 'Pedro', text: 'Demoró 15 días' }] }, error: 'Inicia sesión en Facebook en este navegador.',
    } })
    expect(html).toMatch(/<b>\+50<\/b>.*Excelente/)
    expect(html).toMatch(/De 10 reseñas en la <a href="https:\/\/www.facebook.com\/kanasta24\/reviews">/)
    expect(html).toMatch(/dic 2026.*\+67/)
    expect(html).toMatch(/Llegó todo perfecto a Guantánamo/)
    expect(html).toMatch(/responder y resolver por privado 1 reseña negativa sin respuesta y agradecer 3 recomendaciones sin respuesta/)
    expect(html).toMatch(/La última lectura no se pudo completar \(Inicia sesión en Facebook/)
    expect(brandRecBody({ brand: 'K', brandRec: { n: 0, pro: 0, pas: 0, det: 0, index: null, readAt: 0, url: 'https://www.facebook.com/k/reviews', level: null, trend: [], toThank: 0, toRecover: 0, whyPro: [], whyDet: [], quotes: { pro: [], det: [] }, error: 'Sin conexión a Internet.' } }))
      .toMatch(/No se pudieron leer las opiniones de la .*Sin conexión a Internet/)
    expect(brandRecBody({ brand: 'K', brandRec: null })).toBe('')
  })
})
