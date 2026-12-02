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
