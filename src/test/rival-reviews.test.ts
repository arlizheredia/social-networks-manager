// @vitest-environment jsdom
/**
 * Opiniones de Facebook de los competidores: de qué página, cuándo toca (semanal), qué se guarda en su ficha, qué pasa
 * sin sesión o sin conexión, y la comparación con la marca en el informe.
 */
import { describe, expect, it } from 'vitest'
import { readRivalReviews, rivalRecOf, rivalReviewsUrl, summarizeReviews } from '@/features/competition/rivalReviews'
import { brandRecBody } from '@/features/competition/html'
import type { Competitor } from '@/features/competition/store'
import type { PublisherResult } from '@/features/extension/bridge'

const comp = (id: string, fb: string | null, extra: Partial<Competitor> = {}) => ({ id, name: id.toUpperCase(), aliases: [], provinces: [], payments: [], prices: [], status: 'confirmado', mentions: 0,
  socials: fb ? [{ network: 'facebook', url: fb, handle: id, followers: 100 }] : [], ...extra }) as unknown as Competitor
const day = (n: number) => new Date(Date.now() - n * 864e5).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })
const REV = [
  { author: 'Ana', recommends: true, text: 'Excelente, llegó todo', dateText: day(3) },
  { author: 'Luis', recommends: true, text: '' , dateText: day(200) },
  { author: 'Pedro', recommends: false, text: 'El pedido demoró 20 días en llegar, pésimo', dateText: day(10) },
  { author: 'Eva', recommends: false, text: 'Muy caros los combos', dateText: day(400) },
]

describe('Opiniones de Facebook de la competencia', () => {
  it('su pestaña Opiniones sale de su Facebook confirmado', () => {
    expect(rivalReviewsUrl(comp('a', 'https://www.facebook.com/tiendaA'))).toBe('https://www.facebook.com/tiendaA/reviews')
    expect(rivalReviewsUrl(comp('b', null))).toBeNull()
    expect(rivalReviewsUrl(comp('c', null, { socials: [{ network: 'facebook', url: 'https://www.facebook.com/x', handle: 'x', followers: 1, confirmed: false, suspect: 'otro nombre' }] } as Partial<Competitor>))).toBeNull()
  })
  it('resumen: índice, reciente (90 días), de qué se quejan y citas', () => {
    const r = summarizeReviews({ pageName: 'Tienda A', reviews: REV }, 'https://www.facebook.com/tiendaA/reviews')
    expect(r).toMatchObject({ n: 4, pro: 2, det: 2, index: 0, recent: { n: 2, index: 0 } })
    expect(r.whyDet.map((x) => x.key)).toEqual(expect.arrayContaining(['entrega', 'precio']))
    expect(r.quotes.det[0].text).toMatch(/demoró 20 días/)
  })
  it('lee a los que les toca, guarda cada ficha al leerla y no repite en la semana', async () => {
    const saved: Competitor[] = [], asked: string[] = []
    const send = async (_cmd: string, job: unknown): Promise<PublisherResult> => { asked.push((job as { url: string }).url); return { ok: true, pageName: 'X', reviews: REV } }
    const cs = [comp('a', 'https://www.facebook.com/tiendaA'), comp('b', 'https://www.facebook.com/tiendaB', { reads: { reviews: Date.now() - 864e5 } }), comp('p', 'https://www.facebook.com/tiendaP', { status: 'pendiente' } as Partial<Competitor>), comp('n', null)]
    const r = await readRivalReviews(cs, { send, save: (c) => saved.push(c) })
    expect(asked).toEqual(['https://www.facebook.com/tiendaA/reviews'])
    expect(r).toMatchObject({ read: 1, halt: '' })
    expect(saved[0].reviewsFb).toMatchObject({ n: 4, index: 0 })
    expect(saved[0].reads?.reviews).toBeGreaterThan(Date.now() - 5000)
  })
  it('sin sesión de Facebook o sin conexión: para y no las marca leídas (se intentan en la próxima)', async () => {
    for (const step of ['login', 'net']) {
      const saved: Competitor[] = []
      const send = async (): Promise<PublisherResult> => ({ ok: false, step, error: step === 'login' ? 'Inicia sesión en Facebook.' : 'Sin conexión a Internet.' })
      const r = await readRivalReviews([comp('a', 'https://www.facebook.com/a'), comp('b', 'https://www.facebook.com/b')], { send, save: (c) => saved.push(c) })
      expect(r.read).toBe(0); expect(r.halt).toBeTruthy(); expect(saved).toEqual([])
    }
  })
  it('página sin opiniones: se anota en su diagnóstico y no se vuelve a intentar en la semana', async () => {
    const saved: Competitor[] = []
    await readRivalReviews([comp('a', 'https://www.facebook.com/a')], { send: async () => ({ ok: true, reviews: [], none: true }), save: (c) => saved.push(c) })
    expect(saved[0].reviewsFb).toBeUndefined()
    expect(saved[0].reads?.reviews).toBeTruthy()
    expect(JSON.stringify(saved[0])).toMatch(/no tiene opiniones visibles/)
  })
  it('informe: la marca frente a cada competidor y las quejas de sus clientes como oportunidad', () => {
    const a = comp('a', 'https://www.facebook.com/a', { reviewsFb: summarizeReviews({ pageName: 'A', reviews: REV }, 'https://www.facebook.com/a/reviews') } as Partial<Competitor>)
    const b = comp('b', 'https://www.facebook.com/b', { reviewsFb: summarizeReviews({ pageName: 'B', reviews: REV.slice(0, 2) }, 'https://www.facebook.com/b/reviews') } as Partial<Competitor>)
    const rows = rivalRecOf([a, b, comp('c', null)])
    expect(rows.map((r) => [r.name, r.index])).toEqual([['B', 100], ['A', 0]])
    const html = brandRecBody({ brand: 'Kanasta24', rivalRec: rows, brandRec: { n: 10, pro: 7, pas: 1, det: 2, index: 50, readAt: Date.now(), url: 'https://www.facebook.com/kanasta24/reviews', level: { label: 'Excelente', tone: 'good' }, trend: [], toThank: 0, toRecover: 0, whyPro: [], whyDet: [], quotes: { pro: [], det: [] } } })
    expect(html).toMatch(/Frente a la competencia/)
    expect(html).toMatch(/<tr class="hl"><td><b>Kanasta24<\/b>/)
    expect(html).toMatch(/índice de <b>\+50<\/b> frente a <b>\+50<\/b> de media/)
    expect(html).toMatch(/Oportunidad:.*<b>A<\/b>: sus clientes se quejan sobre todo de/)
    expect(html).toMatch(/demoró 20 días/)
  })
})
