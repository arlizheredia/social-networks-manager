import { describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => ({ createStore: () => 's', get: async () => undefined, set: async () => {}, del: async () => {}, entries: async () => [], clear: async () => {}, keys: async () => [], getMany: async () => [], setMany: async () => {} }))
let builds = 0
vi.mock('@/features/competition/analyze', async (orig) => ({
  ...(await orig<object>()),
  tracksInRange: () => [],
  buildCompetitionModel: async (o: { competitors: { name: string; status: string }[]; quick?: boolean }) => { builds++; return { brand: 'K', author: 'A', generatedAt: 'nuevo', quick: o.quick, ranking: o.competitors.filter((c) => c.status !== 'pendiente').map((c) => c.name) } },
  headlineOf: (m: { ranking: string[] }) => `rivales: ${m.ranking.join(', ')}`,
}))
const { useCompetition, useCompHistory } = await import('@/features/competition/store')
const { recreateReport } = await import('@/features/competition/runAnalysis')

describe('Recrear un informe al abrirlo', () => {
  it('con las fichas actuales y sin Internet; solo si cambió algo; conserva la fecha del informe', async () => {
    const comp = (id: string, name: string, status: string) => ({ id, name, status, aliases: [], provinces: [], payments: [], prices: [] }) as never
    // «Viejo Rival» se eliminó; «Nuevo» se confirmó después del informe
    useCompetition.setState({ competitors: [comp('c1', 'Rival Uno', 'confirmado'), comp('c2', 'Nuevo', 'confirmado')], ignored: [] })
    const r = { id: 'r1', analysisId: 'H', createdAt: 1, from: '2026-11-01', to: '2026-11-20', provinces: ['Holguín'], brand: 'K', author: 'A', headline: 'viejo', model: { brand: 'K', generatedAt: '2026-11-20T10:00:00Z', ranking: ['Rival Uno', 'Viejo Rival'] } }
    useCompHistory.setState({ list: [r] as never, loaded: true })
    const n = await recreateReport(r as never)
    const m = n.model as { ranking: string[]; quick: boolean; generatedAt: string }
    expect(m.ranking).toEqual(['Rival Uno', 'Nuevo'])
    expect(m.quick).toBe(true)
    expect(m.generatedAt).toBe('2026-11-20T10:00:00Z')
    expect(useCompHistory.getState().list[0].headline).toBe('rivales: Rival Uno, Nuevo')
    // abrirlo de nuevo sin cambios: no se rehace
    expect(await recreateReport(useCompHistory.getState().list[0])).toBe(useCompHistory.getState().list[0])
    expect(builds).toBe(1)
    // con «Recrear» se rehace aunque no haya cambios
    await recreateReport(useCompHistory.getState().list[0], true)
    expect(builds).toBe(2)
  })
})

describe('Recrear un informe: protección de los datos', () => {
  it('no recrea (ni guarda encima) si las fichas no se pudieron leer o están vacías', async () => {
    useCompetition.setState({ competitors: [] })
    const r = { id: 'r9', analysisId: 'H', createdAt: 1, from: '2026-11-01', to: '2026-11-20', provinces: ['Holguín'], brand: 'K', author: 'A', headline: 'bueno', model: { ranking: ['Rival Uno'] } }
    const n0 = builds
    expect(await recreateReport(r as never, true)).toBe(r)
    expect(builds).toBe(n0)
  })
})
