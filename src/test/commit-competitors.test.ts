import { describe, expect, it } from 'vitest'
import { commitCompetitors, newCompetitor, setComp, useCompetition } from '@/features/competition/store'

describe('Lo que hace el usuario mientras se actualiza el análisis se respeta', () => {
  it('confirmados, corregidos, eliminados, descartados y creados entretanto', () => {
    const a = newCompetitor('Fagales Market', { id: 'a', source: 'web', status: 'pendiente' })
    const b = newCompetitor('La Bodega del Chago', { id: 'b', source: 'detectado' })
    const c = newCompetitor('Combos Habana', { id: 'c', source: 'web', status: 'pendiente' })
    const d = newCompetitor('Envíos Oriente', { id: 'd', source: 'web', status: 'pendiente' })
    const base = [a, b, c, d]
    setComp({ competitors: base, ignored: [] })
    // mientras se actualiza: confirma A, corrige el nombre de B, elimina C, descarta D y crea E
    setComp((s) => ({ competitors: s.competitors.map((x) => (x.id === 'a' ? { ...x, status: 'confirmado' as const } : x.id === 'b' ? { ...x, name: 'Bodega del Chago', manual: ['name'] } : x)).filter((x) => x.id !== 'c' && x.id !== 'd'), ignored: ['Envíos Oriente'] }))
    setComp((s) => ({ competitors: [...s.competitors, newCompetitor('Mercazón', { id: 'e' })] }))
    // el proceso termina con la lista de partida actualizada (sin saber nada de lo anterior)
    const result = base.map((x) => ({ ...x, mentions: 5 }))
    commitCompetitors([...result, newCompetitor('Nuevo Web', { id: 'f', status: 'pendiente' })], base)
    const st = useCompetition.getState().competitors
    expect(st.find((x) => x.id === 'a')).toMatchObject({ status: 'confirmado', mentions: 5 })
    expect(st.find((x) => x.id === 'b')).toMatchObject({ name: 'Bodega del Chago', mentions: 5 })
    expect(st.map((x) => x.id).sort()).toEqual(['a', 'b', 'e', 'f'])
  })
})

describe('La ficha de la marca no pierde lo que el usuario cambia durante una búsqueda', async () => {
  const { commitBrand } = await import('@/features/competition/store')
  it('sitio, páginas y cobertura cambiados entretanto se conservan', () => {
    const base = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '', urls: [], catalogUrls: ['https://www.kanasta24.com/preguntas-frecuentes'] }
    setComp({ brand: base })
    // mientras se busca: el usuario pone el sitio y la cobertura de Holguín
    setComp((s) => ({ brand: { ...s.brand, urls: ['https://www.kanasta24.com'], coverage: { Holguín: '14 municipios' }, manual: ['coverage'] } }))
    // la búsqueda termina con lo que encontró a partir de la ficha de partida
    commitBrand({ ...base, payments: ['Visa', 'Maestro'], deliveryHours: 72, coverage: { Granma: 'Mencionada en el sitio' } }, base)
    const b = useCompetition.getState().brand
    expect(b.urls).toEqual(['https://www.kanasta24.com'])
    expect(b.coverage).toEqual({ Holguín: '14 municipios' })
    expect(b.catalogUrls).toEqual(['https://www.kanasta24.com/preguntas-frecuentes'])
    expect(b).toMatchObject({ payments: ['Visa', 'Maestro'], deliveryHours: 72, manual: ['coverage'] })
  })
})

describe('Las confirmaciones se recuerdan', () => {
  it('un competidor confirmado, borrado y detectado de nuevo (con otro nombre o por su sitio) llega confirmado; descartarlo lo olvida', async () => {
    const { confirmCompetitor, removeCompetitor, deleteCompetitor, clearCompetitors } = await import('@/features/competition/store')
    setComp({ competitors: [newCompetitor('Cubakilos', { id: 'k', status: 'pendiente', url: 'https://cubakilos.com/' })], confirmed: [], ignored: [] })
    confirmCompetitor('k')
    removeCompetitor('k')
    clearCompetitors()
    // la búsqueda lo vuelve a encontrar (por confirmar), escrito distinto y con su sitio
    commitCompetitors([newCompetitor('Cuba Kilos', { id: 'k2', status: 'pendiente', url: 'https://www.cubakilos.com' })], [])
    expect(useCompetition.getState().competitors.find((c) => c.id === 'k2')?.status).toBe('confirmado')
    // descartarlo («no es un competidor») olvida la confirmación
    deleteCompetitor('k2')
    setComp({ ignored: [] })
    commitCompetitors([newCompetitor('Cubakilos', { id: 'k3', status: 'pendiente', url: 'https://cubakilos.com/' })], [])
    expect(useCompetition.getState().competitors.find((c) => c.id === 'k3')?.status).toBe('pendiente')
  })
})
