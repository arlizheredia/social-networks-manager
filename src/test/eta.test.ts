import { describe, expect, it, beforeEach, vi } from 'vitest'

vi.mock('idb-keyval', () => ({ createStore: () => 'm', get: async () => undefined, set: async () => {}, del: async () => {}, entries: async () => [], clear: async () => {}, keys: async () => [], getMany: async () => [], setMany: async () => {} }))
import { fmtClock, fmtDur, remaining, rememberDuration, typicalDuration } from '@/lib/eta'
import { difusionTime } from '@/features/publisher/run'

describe('Tiempo de los procesos', () => {
  beforeEach(() => localStorage.clear())
  it('formatos', () => {
    expect(fmtDur(42_000)).toBe('42 s')
    expect(fmtDur(3 * 60_000)).toBe('3 min')
    expect(fmtDur(72 * 60_000)).toBe('1 h 12 min')
    expect(fmtClock(125_000)).toBe('2:05')
  })
  it('lo que queda: por el ritmo cuando ya avanzó y por lo que suele tardar al principio', () => {
    const now = 1_000_000_000
    expect(remaining(now - 60_000, 50, null, now)).toBe(60_000) // 1 min para el 50 % → 1 min más
    expect(remaining(now - 5_000, 1, 300_000, now)).toBe(295_000) // al principio: lo que suele tardar
    expect(remaining(now - 5_000, 1, null, now)).toBeNull()
  })
  it('recuerda lo que tarda cada unidad y lo promedia', () => {
    rememberDuration('seguimiento', 60_000, 2)
    expect(typicalDuration('seguimiento', 4)).toBe(120_000)
    rememberDuration('seguimiento', 50_000, 1)
    expect(typicalDuration('seguimiento')).toBe(38_000)
  })
  it('difusión: grupos pendientes × lo que tarda cada grupo en esta publicación', () => {
    const t0 = Date.now() - 4 * 60_000
    const e = { items: [{ status: 'done', at: t0 + 60_000 }, { status: 'done', at: t0 + 120_000 }, { status: 'pending', at: null }, { status: 'pending', at: null }, { status: 'pending', at: null }] }
    expect(difusionTime({ startedAt: t0 }, e as never, 60)).toMatchObject({ per: 60_000, pending: 3, left: 180_000, done: 2 })
    // sin ninguno hecho: la estimación con el ritmo de seguridad (un grupo: ~1 min)
    expect(difusionTime({ startedAt: Date.now() }, { items: [{ status: 'pending', at: null }] } as never, 60).left).toBe(60_000)
  })
})
