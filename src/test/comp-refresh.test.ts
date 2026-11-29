import { describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => ({ createStore: () => 's', get: async () => undefined, set: async () => {}, del: async () => {}, entries: async () => [], clear: async () => {}, keys: async () => [], getMany: async () => [], setMany: async () => {} }))
// el informe se construye con las fichas que recibe: así se ve qué competidores entran
vi.mock('@/features/competition/analyze', async (orig) => ({
  ...(await orig<object>()),
  tracksInRange: () => [],
  buildCompetitionModel: async (o: { competitors: { name: string; status: string }[]; from: string; to: string; webInfo?: unknown }) => ({
    brand: 'K', author: 'A', generatedAt: Date.now(), from: o.from, to: o.to, webInfo: o.webInfo,
    ranking: o.competitors.filter((c) => c.status !== 'pendiente').map((c) => c.name),
  }),
  headlineOf: (m: { ranking: string[] }) => `rivales: ${m.ranking.join(', ')}`,
}))
const { useCompetition, useCompHistory, useCompRun, confirmCompetitor, runsOf } = await import('@/features/competition/store')
const { refreshReports } = await import('@/features/competition/runAnalysis')

describe('Confirmar un competidor rehace el informe del análisis', () => {
  it('el último informe incluye al confirmado, conserva su periodo y lo encontrado en Internet, y no cuenta como otra actualización', async () => {
    const a = { id: 'Holguín', provinces: ['Holguín'] as never, createdAt: 1, since: '2026-11-01' }
    const comp = (id: string, name: string, status: string) => ({ id, name, status, aliases: [], provinces: [], payments: [] }) as never
    useCompetition.setState({ analyses: [a], competitors: [comp('c1', 'Rival Uno', 'confirmado'), comp('c2', 'La Family Shop', 'pendiente')] })
    const oldModel = { brand: 'K', ranking: ['Rival Uno'], webInfo: { found: 3 } }
    const prev = { id: 'r1', analysisId: 'Holguín', createdAt: 100, from: '2026-11-01', to: '2026-11-20', provinces: ['Holguín'], brand: 'K', author: 'A', headline: 'viejo', model: oldModel }
    const older = { ...prev, id: 'r0', createdAt: 50, model: { ranking: [] } }
    useCompHistory.setState({ list: [prev, older] as never, loaded: true })
    useCompRun.setState({ model: oldModel, step: null })

    confirmCompetitor('c2')
    await refreshReports()

    const rs = runsOf(useCompHistory.getState().list, a)
    expect(rs.map((r) => r.id)).toEqual(['r1', 'r0'])                           // sustituye al último; no añade otro
    const r1 = rs[0] as unknown as { createdAt: number; from: string; to: string; headline: string; model: { ranking: string[]; webInfo: unknown } }
    expect(r1.createdAt).toBe(100)
    expect([r1.from, r1.to]).toEqual(['2026-11-01', '2026-11-20'])
    expect(r1.model.ranking).toEqual(['Rival Uno', 'La Family Shop'])
    expect(r1.model.webInfo).toEqual({ found: 3 })
    expect(r1.headline).toContain('La Family Shop')
    expect(useCompRun.getState().model).toBe(r1.model)                           // el informe abierto pasa al nuevo
    expect(useCompRun.getState().step).toBeNull()
  })

  it('si hay otra actualización en curso, espera a que termine', async () => {
    useCompRun.setState({ step: 'Buscando…' })
    const before = useCompHistory.getState().list
    await refreshReports()
    expect(useCompHistory.getState().list).toBe(before)
    useCompRun.setState({ step: null })
  })
})
