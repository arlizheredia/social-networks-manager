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
