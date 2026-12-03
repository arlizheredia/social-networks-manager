import { describe, expect, it, vi } from 'vitest'

const mem = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({ createStore: () => 'm', get: async (k: string) => structuredClone(mem.get(k)), set: async (k: string, v: unknown) => { mem.set(k, structuredClone(v)) }, del: async (k: string) => { mem.delete(k) }, delMany: async (ks: string[]) => { ks.forEach((k) => mem.delete(k)) }, keys: async () => [...mem.keys()], entries: async () => [...mem.entries()], clear: async () => mem.clear(), getMany: async (ks: string[]) => ks.map((k) => mem.get(k)), setMany: async () => {} }))

describe('Historial de informes de la competencia en memoria', () => {
  it('solo el último informe de cada análisis lleva su modelo en memoria; los demás se leen al abrirlos', async () => {
    const { saveCompReport, useCompHistory, loadCompHistory, fullReport, fullReports } = await import('@/features/competition/store')
    const r = (id: string, aid: string, at: number) => ({ id, analysisId: aid, createdAt: at, from: '2026-11-01', to: '2026-11-07', provinces: ['Holguín' as const], brand: 'K', author: '', headline: id, model: { brand: 'K', big: 'x'.repeat(1000), id } })
    await saveCompReport(r('a1', 'A', 1)); await saveCompReport(r('a2', 'A', 2)); await saveCompReport(r('b1', 'B', 3))
    const withModel = () => useCompHistory.getState().list.filter((x) => x.model != null).map((x) => x.id).sort()
    expect(withModel()).toEqual(['a2', 'b1'])
    // al cargar de nuevo (p. ej. al abrir la app), igual
    useCompHistory.setState({ list: [], loaded: false }); await loadCompHistory()
    expect(withModel()).toEqual(['a2', 'b1'])
    const old = useCompHistory.getState().list.find((x) => x.id === 'a1')!
    expect(old.headline).toBe('a1')
    expect(((await fullReport(old)).model as { id: string }).id).toBe('a1')
    expect((await fullReports(useCompHistory.getState().list)).every((x) => x.model != null)).toBe(true)
  })
})
