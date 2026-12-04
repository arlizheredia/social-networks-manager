import { describe, expect, it } from 'vitest'
import { withCurrentStatus } from '@/features/competition/reportStatus'
import { newCompetitor, useCompetition } from '@/features/competition/store'
import type { CompModel } from '@/features/competition/analyze'

describe('Informe guardado con el estado actual de los competidores', () => {
  it('los confirmados después de generarlo salen confirmados (sin volver a analizar)', () => {
    useCompetition.setState({ competitors: [newCompetitor('Cubakilos', { status: 'confirmado', url: 'https://cubakilos.com' }), newCompetitor('Otro', { status: 'pendiente' })] })
    const m = {
      summary: ['La presión la concentran Cubakilos (acepta Zelle) [por confirmar] y Otro [por confirmar].'],
      threats: [{ name: 'Cubakilos', pending: true }, { name: 'Otro', pending: true }],
      comparison: [{ name: 'Cubakilos', kind: 'por confirmar' }, { name: 'Otro', kind: 'por confirmar' }],
      combos: { cheapest: [{ who: 'Cubakilos', kind: 'por confirmar' }], ladder: [{ who: 'Cubakilos', kind: 'por confirmar' }] },
      webPending: [{ name: 'Cubakilos' }, { name: 'Otro' }],
      socialStudy: { byCompetitor: [{ name: 'Cubakilos', pending: true }] },
      fieldDigital: { rows: [{ name: 'Cubakilos (sin confirmar)' }, { name: 'Otro (sin confirmar)' }] },
    } as unknown as CompModel
    const x = withCurrentStatus(m)
    expect(x.threats.map((t) => t.pending)).toEqual([false, true])
    expect(x.comparison!.map((r) => r.kind)).toEqual(['competidor', 'por confirmar'])
    expect(x.combos!.cheapest[0].kind).toBe('competidor')
    expect(x.webPending!.map((w) => w.name)).toEqual(['Otro'])
    expect(x.socialStudy!.byCompetitor[0].pending).toBe(false)
    expect(x.fieldDigital!.rows.map((r) => r.name)).toEqual(['Cubakilos', 'Otro (sin confirmar)'])
    expect(x.summary[0]).toBe('La presión la concentran Cubakilos (acepta Zelle) y Otro [por confirmar].')
    // el informe guardado no cambia
    expect(m.threats[0].pending).toBe(true)
  })
})
