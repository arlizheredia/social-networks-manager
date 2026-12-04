import { describe, expect, it } from 'vitest'
import { inHistory } from '@/features/comments/tracking'

const T = (x: object) => ({ id: 't', name: 'S', date: '2026-12-01', createdAt: '', postIds: ['p1'], items: { p1: { status: 'done', count: 5, saved: 5 } }, fbOrder: 'all', fbLimit: 0, status: 'done', ...x }) as never

describe('Los seguimientos realizados no desaparecen del Historial', () => {
  it('siguen al actualizarse o si la última vuelta quedó a medias (conservan sus comentarios)', () => {
    expect(inHistory(T({}))).toBe(true)
    // se está actualizando (vuelta nueva): sus publicaciones vuelven a «pendiente», pero ya se completó antes
    expect(inHistory(T({ status: 'running', finishedAt: '2026-12-01T10:00:00Z', items: { p1: { status: 'pending', count: 0 } } }))).toBe(true)
    // en pausa tras recargar o por un error, con comentarios guardados
    expect(inHistory(T({ status: 'paused', items: { p1: { status: 'error', count: 0, saved: 12 } } }))).toBe(true)
    // un borrador sin extraer, no
    expect(inHistory(T({ status: 'draft', items: { p1: { status: 'pending', count: 0 } } }))).toBe(false)
    // en curso por primera vez y sin nada guardado, todavía no
    expect(inHistory(T({ status: 'running', items: { p1: { status: 'running', count: 0 } } }))).toBe(false)
  })
})
