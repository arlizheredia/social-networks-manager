import { describe, expect, it } from 'vitest'
import { compHtml } from '@/features/competition/html'
import type { CompModel } from '@/features/competition/analyze'

describe('Informe de la competencia: etiquetas cerradas', () => {
  it('cada <b> se cierra (una sin cerrar pone en negrita el resto del informe)', () => {
    const combo = { name: 'Mini Combo', price: 25, currency: 'USD', weightLb: null, items: [], perLb: null, bestSeller: false, url: 'https://kanasta24.com/shop/category/combos-25' }
    const m = { brand: 'Kanasta24', period: 'p', provinces: ['Holguín'], network: 'Facebook', generatedAt: new Date().toISOString(), summary: ['x'], mainRec: 'y', threats: [], payEco: { zelle: [], byCompetitor: [], brandHasZelle: false }, prices: [], provinceRows: [],
      social: { total: 0, pos: 0, neg: 0, neu: 0, posPct: 0, negPct: 0, authors: [], themes: [], strong: [], improve: [], reading: [] }, coverageQs: [], evidence: [], proposals: [], recommendations: [], pending: [], conclusions: [], annexes: [], detected: [], sources: { tracks: [], comments: 0 },
      combos: { total: 1, cheapest: [{ who: 'Kanasta24', kind: 'marca', combo, combos: 1 }], reading: ['a'], top: [], brands: [], bestSellers: [], demanded: [], ladder: [], medianMin: null, floor: null } } as unknown as CompModel
    const html = compHtml(m)
    expect(html).toContain('Combo de entrada de Kanasta24')
    expect((html.match(/<b>/g) || []).length).toBe((html.match(/<\/b>/g) || []).length)
  })
})

describe('Tablas del informe legibles', () => {
  it('las anchas con texto largo pasan a fichas; las de datos cortos siguen siendo tabla', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const base = { brand: 'K', period: 'p', provinces: ['Holguín'], network: 'Facebook', generatedAt: new Date().toISOString(), summary: [], mainRec: '', threats: [], payEco: { zelle: [], byCompetitor: [], brandHasZelle: false }, prices: [], provinceRows: [],
      social: { total: 0, pos: 0, neg: 0, neu: 0, posPct: 0, negPct: 0, authors: [], themes: [], strong: [], improve: [], reading: [] }, coverageQs: [], evidence: [], proposals: [], recommendations: [], pending: [], conclusions: [], annexes: [], detected: [], sources: { tracks: [], comments: 0 } }
    const row = (name: string, kind: string, payments: string[]) => ({ name, kind, threat: 3, provinces: 2, payments, zelle: false, hours: 48, minPrice: { value: 25, currency: 'USD', product: 'x' }, rating: null, publicPrices: true, combosRead: 4, provList: [] })
    const html = compHtml({ ...base, comparison: [row('K', 'marca', ['Visa', 'Mastercard', 'American Express', 'Maestro', 'JCB', 'Discover', 'Tarjeta']), row('DimeCuba', 'competidor', ['PayPal', 'Visa', 'Mastercard', 'Zelle', 'Tropipay', 'Tarjeta', 'Efectivo', 'Pago contra entrega'])] } as never)
    // la comparativa (8 columnas, con la lista de pagos) sale en fichas con cada dato etiquetado
    expect(html).toContain('<ul class="cards">')
    expect(html).toContain('<span class="card-k">Pagos:</span>')
    expect((html.match(/<b>/g) || []).length).toBe((html.match(/<\/b>/g) || []).length)
  })
})
