import { describe, expect, it, vi } from 'vitest'

// la búsqueda en Internet simulada: encuentra su sitio, provincias, pagos y su Facebook
vi.mock('@/features/competition/websearch', () => ({
  researchCompetitor: async (c: { name: string }) => ({ competitor: { ...c, url: 'https://cubakilos.com', provinces: ['Holguín'], payments: ['Zelle'], deliveryHours: 48, socials: [{ network: 'facebook', url: 'https://www.facebook.com/cubakilos', handle: 'cubakilos', followers: null }] }, hits: 3, pages: 2, error: '' }),
}))

describe('Añadir un competidor', () => {
  it('crea la ficha confirmada y la completa sola; no duplica uno que ya existe; deja de estar descartado', async () => {
    const { useExtension } = await import('@/features/extension/bridge')
    useExtension.setState({ publisher: '9.9.9' })
    const { useCompetition, newCompetitor } = await import('@/features/competition/store')
    const { addCompetitor, useFilling } = await import('@/features/competition/addCompetitor')
    useCompetition.setState({ competitors: [newCompetitor('Fagales Market', { status: 'confirmado', url: 'https://fagalesmarket.com' })], ignored: ['Cubakilos'], confirmed: [] })
    const r = addCompetitor('Cubakilos', 'cubakilos.com')!
    expect(r.existed).toBe(false)
    expect(useCompetition.getState().ignored).toEqual([])
    const c0 = useCompetition.getState().competitors.find((c) => c.name === 'Cubakilos')!
    expect(c0).toMatchObject({ status: 'confirmado', source: 'manual', url: 'https://cubakilos.com' })
    await vi.waitFor(() => expect(useFilling.getState()[c0.id]).toBeUndefined())
    const c1 = useCompetition.getState().competitors.find((c) => c.id === c0.id)!
    expect(c1).toMatchObject({ provinces: ['Holguín'], payments: ['Zelle'], deliveryHours: 48 })
    expect(c1.socials?.[0].handle).toBe('cubakilos')
    // ya existe (por su sitio, aunque se escriba distinto): no se duplica
    expect(addCompetitor('', 'https://www.fagalesmarket.com/')!.existed).toBe(true)
    expect(useCompetition.getState().competitors).toHaveLength(2)
    // con su página de Facebook: la red queda en su ficha
    const fb = addCompetitor('Dime Cuba', 'facebook.com/dimecuba')!
    expect(fb.competitor.socials?.[0]).toMatchObject({ network: 'facebook', handle: 'dimecuba' })
  })
})
