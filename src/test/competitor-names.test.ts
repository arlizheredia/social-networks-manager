import { describe, expect, it } from 'vitest'
import { cleanName, fullCompetitor, newCompetitor } from '@/features/competition/store'

describe('Nombres de competidores sin emojis', () => {
  it('quita emojis, banderas y símbolos decorativos', () => {
    expect(cleanName('Envíos a Cuba ✅🇨🇺')).toBe('Envíos a Cuba')
    expect(cleanName('✔️ Supermarket23 ⭐️ | ')).toBe('Supermarket23')
    expect(cleanName('Kanasta24')).toBe('Kanasta24')
    expect(newCompetitor('🛒 La Bodega del Chago ✅', { aliases: ['Bodega del Chago 🔥', 'La Bodega del Chago'] })).toMatchObject({ name: 'La Bodega del Chago', aliases: ['Bodega del Chago'] })
  })
  it('las fichas guardadas se limpian al cargarlas', () => {
    expect(fullCompetitor({ id: 'x', name: 'Fagales Market ✅' }).name).toBe('Fagales Market')
  })
})
