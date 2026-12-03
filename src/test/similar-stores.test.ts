import { describe, expect, it } from 'vitest'
import { candidatesFrom, pickQueries, similarQueries } from '@/features/competition/websearch'

describe('Búsqueda de tiendas online parecidas a la marca', () => {
  const combos = [{ name: 'Combo cárnico', price: 60, currency: 'USD', weightLb: 10, perLb: 6, bestSeller: false, url: '', items: [{ product: 'Pollo', qty: 5, unit: 'lb' }, { product: 'Arroz', qty: 5, unit: 'lb' }] }]
  const q = similarQueries('Kanasta24', { combos: combos as never, coverage: { Holguín: '8 municipios', 'Santiago de Cuba': 'ciudad' } }, ['Las Tunas', 'Granma', 'Holguín', 'Santiago de Cuba', 'Guantánamo'])
  it('busca por lo que vende, dónde entrega y «tiendas como la marca»', () => {
    expect(q).toContain('tiendas online como Kanasta24 combos Cuba')
    expect(q).toContain('tienda online combos de comida a domicilio Holguín Cuba')
    expect(q).toContain('tienda online combos de comida a domicilio Santiago de Cuba Cuba')
    expect(q.some((x) => /comprar pollo online/.test(x))).toBe(true)
    expect(q.length).toBeGreaterThan(8)
  })
  it('cada actualización hace pocas búsquedas nuevas y repite (desde lo guardado) las de la última semana', () => {
    const now = Date.now()
    const first = pickQueries(q, {}, 5, now)
    expect(first.queries).toHaveLength(5)
    const done = Object.fromEntries(first.queries.map((x) => [x, now]))
    const second = pickQueries(q, done, 5, now)
    expect(second.queries.length).toBe(Math.min(q.length, 10))
    expect(second.queries).toEqual(expect.arrayContaining(first.queries))
    // pasada una semana, las primeras vuelven a la cola
    expect(pickQueries(q, Object.fromEntries(q.map((x) => [x, now - 8 * 864e5])), 5, now).pending).toBe(q.length - 5)
  })
  it('ordena primero las tiendas más parecidas a la marca', () => {
    const h = (query: string, url: string, title: string, snippet: string, pos = 0) => ({ query, pos, url, title, snippet })
    const c = candidatesFrom([
      h('a', 'https://otra.com/', 'Otra tienda', 'Ropa y zapatos', 0),
      h('a', 'https://parecida.com/', 'Parecida', 'Combos de pollo y arroz a domicilio en Cuba', 3),
      h('b', 'https://parecida.com/combos', 'Parecida', 'Combo cárnico', 1),
    ], { brandDomains: [], brandKeys: ['kanasta24'], ignored: [], terms: ['combo', 'domicilio', 'cuba', 'pollo', 'arroz'] })
    expect(c.map((x) => x.domain)).toEqual(['parecida.com', 'otra.com'])
  })
})
