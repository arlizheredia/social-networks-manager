import { describe, expect, it } from 'vitest'
import { priceRange } from '@/features/competition/html'

describe('2.2 Precios detectados: mínimo y máximo por competidor', () => {
  it('agrupa por competidor y moneda', () => {
    const p = (competitor: string, product: string, price: string) => ({ competitor, product, price, note: '' })
    const r = priceRange([p('Elyerro', 'Azúcar', '2.5 USD'), p('Elyerro', 'Helado 4L', '12 USD'), p('Elyerro', 'Pasta', '1.2 USD'), p('Elyerro', 'Pan', '300 CUP'), p('Otro', 'Combo', '40 USD')])
    expect(r).toHaveLength(3)
    const e = r.find((x) => x.competitor === 'Elyerro' && x.min.price.endsWith('USD'))!
    expect([e.n, e.min.product, e.max.product]).toEqual([3, 'Pasta', 'Helado 4L'])
  })
})
