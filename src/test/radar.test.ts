/** Araña de la competencia: aspectos de 0 a 100 respecto al mejor del grupo. */
import { describe, expect, it } from 'vitest'
import { radarData } from '@/features/competition/radar'
import { radarReading } from '@/features/competition/charts'
import type { CompModel, CompRow } from '@/features/competition/analyze'

const row = (name: string, kind: CompRow['kind'], x: Partial<CompRow>): CompRow => ({ name, kind, threat: null, provinces: 0, payments: [], zelle: false, hours: 0, minPrice: null, rating: null, publicPrices: false, ...x })
const model = (comparison: CompRow[], extra: Partial<CompModel> = {}) => ({ provinces: ['Holguín', 'Granma', 'Las Tunas', 'Santiago de Cuba', 'Guantánamo'], comparison, ...extra }) as unknown as CompModel

describe('Gráfico de araña', () => {
  const m = model([
    row('Kanasta24', 'marca', { provinces: 5, payments: ['Zelle', 'Tarjeta'], hours: 48, minPrice: { value: 30, currency: 'USD', product: 'Combo' }, combosRead: 10 }),
    row('Rival A', 'competidor', { threat: 9, provinces: 3, payments: ['Zelle', 'Tarjeta', 'PayPal', 'Contra entrega'], hours: 24, minPrice: { value: 20, currency: 'USD', product: 'Combo' }, combosRead: 20 }),
    row('Rival B', 'competidor', { threat: 5, provinces: 5, payments: ['Zelle'], hours: 72, minPrice: { value: 40, currency: 'USD', product: 'Combo' } }),
    row('Rival C', 'competidor', { threat: 3, provinces: 1, payments: ['Tarjeta'], hours: 96 }),
    row('Rival D', 'competidor', { threat: 1, provinces: 1, hours: 24 }),
    row('Por ver', 'por confirmar', { threat: 10, provinces: 5, hours: 12 }),
  ])
  it('la marca y sus 3 competidores confirmados de más amenaza; sin los «por confirmar»', () => {
    const d = radarData(m)!
    expect(d.series.map((s) => s.name)).toEqual(['Kanasta24', 'Rival A', 'Rival B', 'Rival C'])
    expect(d.axes.map((a) => a.key)).toEqual(['precio', 'rapidez', 'cobertura', 'pagos', 'oferta'])
  })
  it('100 es el mejor del grupo; sin dato queda vacío', () => {
    const d = radarData(m)!, at = (name: string, key: string) => d.series.find((s) => s.name === name)!.values[d.axes.findIndex((a) => a.key === key)]
    expect(at('Rival A', 'precio')).toBe(100)       // el más barato
    expect(at('Kanasta24', 'precio')).toBe(67)      // 20 / 30
    expect(at('Rival A', 'rapidez')).toBe(100)
    expect(at('Kanasta24', 'rapidez')).toBe(50)     // 24 / 48
    expect(at('Kanasta24', 'cobertura')).toBe(100)  // 5 de 5
    expect(at('Rival C', 'precio')).toBeNull()
    expect(d.series[3].raw[0]).toBe('sin dato')
  })
  it('dónde gana y dónde pierde la marca', () => {
    const r = radarReading(radarData(m)!)
    expect(r.wins).toContain('cobertura')
    expect(r.loses.map((l) => l.axis)).toEqual(expect.arrayContaining(['precio', 'rapidez', 'formas de pago', 'oferta']))
    expect(r.loses.find((l) => l.axis === 'precio')!.who).toBe('Rival A')
  })
  it('hacen falta la marca, un competidor y al menos 3 aspectos con datos', () => {
    expect(radarData(model([row('K', 'marca', { provinces: 2 })]))).toBeNull()
    expect(radarData(model([row('K', 'marca', { provinces: 2 }), row('A', 'competidor', { provinces: 1 })]))).toBeNull()
  })
})
