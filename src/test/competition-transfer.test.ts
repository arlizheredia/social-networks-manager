import { describe, expect, it, vi } from 'vitest'

const mem = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({ createStore: () => 's', get: async (k: string) => structuredClone(mem.get(k)), set: async (k: string, v: unknown) => { mem.set(k, structuredClone(v)) }, del: async (k: string) => { mem.delete(k) }, keys: async () => [...mem.keys()], entries: async () => [...mem.entries()], clear: async () => mem.clear(), getMany: async () => [], setMany: async () => {} }))
vi.mock('@/lib/idbStore', async (orig) => ({ ...(await orig<object>()), createStore: () => 's' }))

describe('Exportar e importar los datos de Competencia', () => {
  it('lo exportado se recupera; importar solo añade lo que falta y no sustituye nada', async () => {
    const { useCompetition, newCompetitor, saveCompReport, useCompHistory } = await import('@/features/competition/store')
    const { useInfluencers } = await import('@/features/competition/influencers')
    const { collectCompetition, importCompetition } = await import('@/features/competition/transfer')
    const a = newCompetitor('Cubakilos', { status: 'confirmado' }), b = newCompetitor('Pa Mi Gente', { status: 'confirmado' })
    useCompetition.setState({ competitors: [a, b], analyses: [{ id: 'H', provinces: ['Holguín'], createdAt: 1, since: '2026-11-01' }], ignored: ['Ruido'], confirmed: [] })
    useInfluencers.setState({ list: [{ id: 'i1', name: 'Yuli' }] as never, gone: [], notSame: [] })
    await saveCompReport({ id: 'r1', analysisId: 'H', createdAt: 5, from: '2026-11-01', to: '2026-11-20', provinces: ['Holguín'], brand: 'K', author: '', headline: 'h', model: { brand: 'K' } })
    const data = JSON.parse(JSON.stringify(await collectCompetition()))
    expect(data.reports).toHaveLength(1)
    // se pierden cosas y una ficha cambia después de exportar
    useCompetition.setState({ competitors: [{ ...a, model: 'cambiado después' }], analyses: [], ignored: [] })
    useInfluencers.setState({ list: [] })
    mem.clear(); useCompHistory.setState({ list: [], loaded: false })
    const n = await importCompetition(data)
    expect(n).toMatchObject({ competidores: 1, informes: 1, influencers: 1, analisis: 1 })
    const cs = useCompetition.getState().competitors
    expect(cs.map((c) => c.name).sort()).toEqual(['Cubakilos', 'Pa Mi Gente'])
    expect(cs.find((c) => c.id === a.id)!.model).toBe('cambiado después')   // lo actual no se pisa
    expect(useCompetition.getState().ignored).toEqual(['Ruido'])
    expect(useInfluencers.getState().list.map((x) => x.id)).toEqual(['i1'])
    // importar otra vez no duplica nada
    expect(await importCompetition(data)).toMatchObject({ competidores: 0, informes: 0, influencers: 0, analisis: 0 })
  })
})
