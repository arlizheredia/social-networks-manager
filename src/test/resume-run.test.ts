/**
 * Recargar la página (F5) a mitad de una actualización: lo leído se guarda tras cada fase (sin pisar lo que el usuario
 * cambió mientras tanto) y la actualización queda anotada para reanudarse al volver.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { markRunning, readRunning, RESUME_MS } from '@/features/competition/running'
import { commitBrand, commitCompetitors, newCompetitor, useCompetition } from '@/features/competition/store'

describe('Actualización anotada mientras dura', () => {
  afterEach(() => markRunning(null))
  it('se anota al empezar y se borra al terminar; caduca a las 12 horas', () => {
    expect(readRunning()).toBeNull()
    markRunning({ kind: 'analysis', id: 'a1', at: 1000 })
    expect(readRunning(2000)).toMatchObject({ kind: 'analysis', id: 'a1' })
    expect(readRunning(1000 + RESUME_MS + 1)).toBeNull()
    expect(readRunning()).toBeNull() // la caducada se borra
    markRunning({ kind: 'research', at: Date.now() })
    markRunning(null)
    expect(readRunning()).toBeNull()
  })
})

describe('Lo leído se guarda por fases', () => {
  it('cada fase frente a lo último guardado: los cambios del usuario entre fases se conservan', () => {
    const c0 = newCompetitor('Fagales Market', { status: 'confirmado' })
    const b0 = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
    useCompetition.setState({ competitors: [c0], brand: b0, ignored: [], confirmed: [] })
    // fase 1: se leyó su sitio (se guarda: si se recarga ahora, no se pierde)
    const c1 = { ...c0, payments: ['Zelle'], reads: { site: 5 } }, b1 = { ...b0, payments: ['Visa'] }
    commitCompetitors([c1], [c0]); commitBrand(b1, b0)
    expect(useCompetition.getState().competitors[0]).toMatchObject({ payments: ['Zelle'], reads: { site: 5 } })
    // el usuario corrige a mano mientras sigue la búsqueda
    useCompetition.setState((s) => ({ competitors: s.competitors.map((c) => ({ ...c, deliveryHours: 24, manual: ['deliveryHours'] })), brand: { ...s.brand, reviews: 'Trustpilot' } }))
    // fase 2 (frente a lo guardado en la fase 1)
    const c2 = { ...c1, deliveryHours: 72, combos: [], reads: { site: 5, faq: 6 } }, b2 = { ...b1, deliveryHours: 48 }
    commitCompetitors([c2], [c1]); commitBrand(b2, b1)
    expect(useCompetition.getState().competitors[0]).toMatchObject({ payments: ['Zelle'], deliveryHours: 24, reads: { faq: 6 } })
    expect(useCompetition.getState().brand).toMatchObject({ payments: ['Visa'], deliveryHours: 48, reviews: 'Trustpilot' })
  })
})
