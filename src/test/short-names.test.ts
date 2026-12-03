import { describe, expect, it } from 'vitest'
import { mentionsShort, shortNames } from '@/features/competition/discover'
import { guessDomains } from '@/features/competition/websearch'

describe('Competidor llamado por su nombre corto', () => {
  const comps = [{ id: 'c1', name: 'La Bodega del Chago', aliases: [] }, { id: 'c2', name: 'Fagales Market', aliases: [] }]
  it('«la bodega» es La Bodega del Chago en una conversación de compras', () => {
    const sh = shortNames(comps)
    expect([...sh]).toEqual([['la bodega', 'c1']])
    expect(mentionsShort('Yo le compro todo a la bodega, me envían el combo en 12 horas', 'la bodega')).toBe(true)
    expect(mentionsShort('La bodega cobra el envío más barato', 'la bodega')).toBe(true)
  })
  it('no cuenta la bodega de la libreta ni frases sin compras', () => {
    expect(mentionsShort('Hoy no llegó el arroz de la bodega, la cuota está atrasada', 'la bodega')).toBe(false)
    expect(mentionsShort('Fui a la bodega a ver a mi tía', 'la bodega')).toBe(false)
  })
  it('si dos competidores empiezan igual, no se usa el nombre corto', () => {
    expect([...shortNames([...comps, { id: 'c3', name: 'La Bodega de Pepe', aliases: [] }])]).toEqual([])
  })
  it('dominios probables a partir del nombre', () => {
    expect(guessDomains({ name: 'La Bodega del Chago', aliases: [] })).toEqual(expect.arrayContaining(['https://labodegadelchago.com/', 'https://bodegadelchago.com/']))
  })
})

describe('Frases de los comentarios que no son competidores', () => {
  it('«EL COMBO PA CUANDO» no es un negocio', async () => {
    const { isBusinessName, findCandidates } = await import('@/features/competition/discover')
    const { finalize } = await import('@/features/comments/normalize')
    expect(isBusinessName('EL COMBO PA CUANDO')).toBe(false)
    expect(isBusinessName('La tienda que me dijiste')).toBe(false)
    expect(isBusinessName('Combos Fagales')).toBe(true)
    expect(isBusinessName('La Bodega del Chago')).toBe(true)
    const cs = await findCandidates(finalize([{ id: '1', authorName: 'Ana', text: 'EL COMBO PA CUANDO, ya pagué hace una semana', platform: 'facebook' }] as never, { platform: 'facebook' }) as never, { ai: false })
    expect(cs.map((c) => c.name)).toEqual([])
  })
})

describe('Un competidor que ya existe no se vuelve a pedir confirmar', () => {
  it('reconoce al mismo negocio escrito distinto o por su sitio', async () => {
    const { sameBusiness, dedupePending } = await import('@/features/competition/discover')
    const { newCompetitor } = await import('@/features/competition/store')
    expect(sameBusiness('La Bodega del Chago', 'labodegadelchago.com')).toBe(true)
    expect(sameBusiness('Cuba Kilos', 'Cubakilos')).toBe(true)
    expect(sameBusiness('Dímelo Cubano', 'https://dimelocubano.com/')).toBe(true)
    expect(sameBusiness('Fagales Market', 'Mercazón')).toBe(false)
    expect(sameBusiness('Combo', 'Combos Habana')).toBe(false)
    const list = [newCompetitor('La Bodega del Chago', { id: 'a', source: 'detectado' }), newCompetitor('Labodegadelchago', { id: 'b', source: 'web', status: 'pendiente', url: 'https://labodegadelchago.com' }), newCompetitor('Mercazón', { id: 'c', source: 'web', status: 'pendiente', url: 'https://mercazon.com' })]
    const out = dedupePending(list)
    expect(out.map((c) => c.id)).toEqual(['a', 'c'])
    expect(out[0].url).toBe('https://labodegadelchago.com')
  })
})

describe('Los competidores no se pierden de un análisis a otro', () => {
  it('se conservan los que tienen datos aunque su nombre no parezca de negocio, y no se unen negocios distintos', async () => {
    const { pruneNonBusiness, sameBusiness } = await import('@/features/competition/discover')
    const { newCompetitor } = await import('@/features/competition/store')
    const l = [newCompetitor('Dímelo Cubano', { source: 'detectado', mentions: 4 }), newCompetitor('Pedro Gómez', { source: 'detectado', mentions: 1 }), newCompetitor('Mi Ahorro', { source: 'detectado', prices: [{ product: 'Combo', price: 40, currency: 'USD', note: '' }] })]
    expect(pruneNonBusiness(l).map((c) => c.name)).toEqual(['Dímelo Cubano', 'Mi Ahorro'])
    expect(sameBusiness('Supermarket', 'Supermarket23')).toBe(false)
    expect(sameBusiness('Cubakilos', 'Cubakilos Store')).toBe(true)
  })
})

describe('Fichas con enlace de Facebook no se confunden entre sí', () => {
  it('cada página de Facebook es un negocio distinto; las páginas genéricas no identifican a nadie', async () => {
    const { sameBusiness, dedupePending } = await import('@/features/competition/discover')
    const { newCompetitor } = await import('@/features/competition/store')
    expect(sameBusiness('https://www.facebook.com/TigreBurger', 'https://www.facebook.com/ads/library/?q=x')).toBe(false)
    expect(sameBusiness('https://www.facebook.com/FamiliaCuballama', 'https://www.facebook.com/CubatelOficial')).toBe(false)
    expect(sameBusiness('Tigre Burger', 'https://www.facebook.com/TigreBurger')).toBe(true)
    expect(sameBusiness('Directorio Cubano', 'https://directoriocubano.info/combos')).toBe(true)
    const list = [newCompetitor('Cuballama', { id: 'a', status: 'confirmado', url: 'https://www.facebook.com/FamiliaCuballama' }),
      newCompetitor('Tigre Burger', { id: 'b', status: 'pendiente', url: 'https://www.facebook.com/TigreBurger' }),
      newCompetitor('Combos Ya', { id: 'c', status: 'pendiente', url: 'https://www.facebook.com/ads/library/?q=combos' })]
    expect(dedupePending(list).map((c) => c.id)).toEqual(['a', 'b', 'c'])
  })
})
