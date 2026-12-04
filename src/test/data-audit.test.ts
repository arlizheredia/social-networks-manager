import { describe, expect, it } from 'vitest'

describe('Auditoría de datos: ningún proceso borra lo del usuario', () => {
  it('competidores: si un proceso no devuelve una ficha, se conserva (salvo que se haya unido a otra)', async () => {
    const { useCompetition, newCompetitor, commitCompetitors } = await import('@/features/competition/store')
    const a = newCompetitor('Cubakilos', { status: 'confirmado' }), b = newCompetitor('Pa Mi Gente', { status: 'confirmado' }), c = newCompetitor('La Bodega', { status: 'pendiente' })
    useCompetition.setState({ competitors: [a, b, c], ignored: [], confirmed: [] })
    // el proceso devuelve solo a Cubakilos, con «La Bodega» unida como otro nombre
    commitCompetitors([{ ...a, aliases: ['La Bodega'] }], [a, b, c])
    expect(useCompetition.getState().competitors.map((x) => x.name).sort()).toEqual(['Cubakilos', 'Pa Mi Gente'])
  })
  it('influencers: reclasificar no quita a ninguno de la lista', async () => {
    const { useInfluencers, reclassifyAll } = await import('@/features/competition/influencers')
    const x = (id: string, extra = {}) => ({ id, name: 'Tienda X', handle: id, network: 'instagram', url: 'https://instagram.com/' + id, provinces: [], diaspora: false, followers: 50, evidence: [], topics: [], kind: 'persona', risk: [], rivals: [], brandMention: false, score: 5, parts: { topic: 0, province: 0, audience: 0, relation: 0, risk: 0 }, status: 'revisar', foundAt: 1, updatedAt: 1, ...extra })
    // perfiles que ya no cumplen las reglas (pocos seguidores, parecen negocios) siguen en la lista
    useInfluencers.setState({ list: [x('a'), x('b', { status: 'contactado' })] as never, gone: [] })
    reclassifyAll()
    expect(useInfluencers.getState().list.map((i) => i.id).sort()).toEqual(['a', 'b'])
  })
  it('restaurar una copia no sustituye los ajustes ni las respuestas guardadas', async () => {
    const { setPub, getPub } = await import('@/features/publisher/store')
    const { getPrefs, setPrefs } = await import('@/features/comments/prefs')
    const { mergeBackup } = await import('@/features/settings/backup')
    setPub({ groups: [{ id: 'g', name: 'G', nameFixed: false, url: 'https://www.facebook.com/groups/g/', tags: [], notes: '', active: true, approval: false, lastShared: null, created: 1 }], settings: { ...getPub().settings, pause: 60 } })
    setPrefs({ replies: [{ id: 'r1', title: 'Mía', text: 'Hola', tags: [] }] as never })
    await mergeBackup({ app: 'social-networks-manager', publisher: { groups: [], history: [], templates: [], settings: { ...getPub().settings, pause: 5 } }, comments: { prefs: { team: [], replies: [{ id: 'r2', title: 'De la copia', text: 'Adiós', tags: [] }] } } })
    expect(getPub().settings.pause).toBe(60)
    expect(getPrefs().replies.map((r) => r.id)).toEqual(['r1', 'r2'])
  })
})
