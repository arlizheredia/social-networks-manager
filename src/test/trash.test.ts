import { describe, expect, it } from 'vitest'

describe('Papelera: nada se borra', () => {
  it('competidores eliminados, descartados o borrados todos van a la papelera y se restauran', async () => {
    const { useCompetition, newCompetitor, removeCompetitor, deleteCompetitor, clearCompetitors, restoreCompetitor } = await import('@/features/competition/store')
    const a = newCompetitor('Cubakilos', { status: 'confirmado' }), b = newCompetitor('Otra', { status: 'confirmado' }), c = newCompetitor('Tercera', { status: 'pendiente' })
    useCompetition.setState({ competitors: [a, b, c], ignored: [], confirmed: [], trash: [] })
    removeCompetitor(a.id); deleteCompetitor(b.id)
    expect(useCompetition.getState().trash!.map((t) => t.item.name).sort()).toEqual(['Cubakilos', 'Otra'])
    restoreCompetitor(b.id)
    expect(useCompetition.getState().competitors.map((x) => x.name).sort()).toEqual(['Otra', 'Tercera'])
    expect(useCompetition.getState().ignored).toEqual([])   // restaurar lo descartado deja de descartarlo
    clearCompetitors()
    expect(useCompetition.getState().trash!.length).toBe(3)
  })
  it('influencers eliminados van a la papelera', async () => {
    const { useInfluencers, removeInfluencer, restoreInfluencer } = await import('@/features/competition/influencers')
    useInfluencers.setState({ list: [{ id: 'i1', name: 'Yuli' }] as never, trash: [] })
    removeInfluencer('i1')
    expect(useInfluencers.getState().list).toEqual([])
    restoreInfluencer('i1')
    expect(useInfluencers.getState().list.map((x) => x.id)).toEqual(['i1'])
  })
})
