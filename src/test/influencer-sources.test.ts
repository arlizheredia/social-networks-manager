/**
 * Influencers: candidatos que no pasan (con su motivo, rescatables), el tema ya no es obligatorio, cuentas que menciona
 * la competencia, búsqueda de cuentas por lugar dentro de las redes y calidad real de la audiencia.
 */
import { describe, expect, it, vi } from 'vitest'
import { candidatesFromHits, candidatesFromPlaces, candidatesFromRivals, INACTIVE, LOW_ER, placeSearchPages, readAudience, rejectReason, rescueInfluencer, searchInfluencers, useInfluencers, type Influencer } from '@/features/competition/influencers'
import { mentionsIn } from '@/features/competition/social'
import { newCompetitor, useCompetition, type Competitor } from '@/features/competition/store'

const hit = (url: string, title: string, snippet: string, province?: 'Holguín') => ({ query: 'q', pos: 0, url, title, snippet, province })
const DAY = 864e5

describe('Quién entra y por qué no', () => {
  it('un creador local de humor entra aunque no hable de combos ni de comida', () => {
    const [x] = candidatesFromHits([hit('https://www.tiktok.com/@yuli.holguin', 'Yuli Pérez (@yuli.holguin)', 'Humor y vida en Holguín, Cuba. 25K seguidores', 'Holguín')], { rivals: [], brand: 'K' })
    expect(x.goal).toEqual([])
    expect(rejectReason(x)).toBe('')
  })
  it('los que no entran llevan su motivo', () => {
    const base = candidatesFromHits([hit('https://www.tiktok.com/@yuli.holguin', 'Yuli Pérez (@yuli.holguin)', 'Humor en Holguín', 'Holguín')], { rivals: [], brand: 'K' })[0]
    expect(rejectReason({ ...base, followers: 400 })).toBe('menos de 1000 seguidores')
    expect(rejectReason({ ...base, followers: null })).toBe('perfil aún sin leer')
    expect(rejectReason({ ...base, followers: 5000, provinces: [] })).toBe('sin provincia del oriente')
    expect(rejectReason({ ...base, followers: 5000, kind: 'negocio' })).toBe('es un negocio')
    expect(rejectReason({ ...base, followers: 5000, risk: ['política'] })).toBe('riesgo: política')
    // mencionado por la competencia: no necesita provincia
    expect(rejectReason({ ...base, followers: 5000, provinces: [], evidence: [{ text: 'x', url: '', source: 'competencia' }] })).toBe('')
  })
  it('un candidato rescatado pasa a la lista y ya no se quita', () => {
    const x = { ...candidatesFromHits([hit('https://www.instagram.com/pepe/', 'Pepe (@pepe)', 'Hola')], { rivals: [], brand: 'K' })[0], why: 'sin provincia del oriente' }
    useInfluencers.setState({ list: [], rejected: [x] })
    rescueInfluencer(x.id)
    const s = useInfluencers.getState()
    expect(s.rejected).toEqual([])
    expect(s.list[0]).toMatchObject({ id: x.id, rescued: true })
    expect(rejectReason(s.list[0])).toBe('')
  })
  it('la búsqueda guarda los que no pasaron, el motivo y los candidatos por fuente', async () => {
    const send = vi.fn(async (cmd: string, job: { queries?: string[]; sites?: { key: string; urls: string[] }[] }) => {
      if (cmd === 'search') return { ok: true, results: [
        { query: job.queries![0], pos: 0, url: 'https://www.instagram.com/mariaholguin/', title: 'María (@mariaholguin)', snippet: 'Holguín' },
        { query: job.queries![0], pos: 1, url: 'https://www.instagram.com/tiendacombos/', title: 'Tienda Combos (@tiendacombos)', snippet: 'Combos a Cuba' },
      ] }
      if (cmd === 'sites') return { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: 'Perfil', text: /mariaholguin/.test(s.urls[0]) ? '500 seguidores. Holguín' : '9K seguidores. Tienda de combos' }] })) }
      return { ok: false }
    })
    useInfluencers.setState({ list: [], lastSearch: null, rejected: [], gone: [] })
    useCompetition.setState({ socialPosts: null })
    await searchInfluencers({ provinces: ['Holguín'], brand: 'Kanasta24', rivals: [], send: send as never, onStep: () => {} })
    const s = useInfluencers.getState()
    expect(s.list).toEqual([])
    expect(s.rejected!.map((x) => [x.handle, x.why]).sort()).toEqual([['mariaholguin', 'menos de 1000 seguidores'], ['tiendacombos', 'es un negocio']])
    expect(s.lastSearch?.summary?.rejectedBy).toEqual({ 'menos de 1000 seguidores': 1, 'es un negocio': 1 })
    expect(s.lastSearch?.summary?.phases).toMatchObject({ google: 2 })
  })
})

describe('Cuentas que menciona la competencia', () => {
  it('@usuario en sus publicaciones (sin correos, sin sus propias cuentas ni la marca)', () => {
    expect(mentionsIn('Gracias a @yuli.holguin y @Pepe_Cuba por el video! Escríbenos a ventas@gmail.com · @cubakilos_oficial', 'cubakilos_oficial')).toEqual(['yuli.holguin', 'pepe_cuba'])
    const comp = newCompetitor('Cubakilos', { status: 'confirmado', socials: [{ network: 'instagram', url: 'https://www.instagram.com/cubakilos_oficial/', handle: 'cubakilos_oficial', followers: 9578 }] }) as Competitor
    useCompetition.setState({ competitors: [comp], socialPosts: { at: 1, v: 6, posts: [
      { url: 'https://www.instagram.com/p/A1/', network: 'instagram', who: 'Cubakilos', text: 'Combo navideño con @yuli.holguin 🎄 @cubakilos_oficial', dynamics: [], reactions: 10, comments: 1, shares: null, views: null, reach: 12, source: 'perfil', at: 1, mentions: ['yuli.holguin', 'cubakilos_oficial'] },
      { url: 'https://www.tiktok.com/@cubakilos/video/1', network: 'tiktok', who: 'Cubakilos', text: 'Reseña de @pepe_cuba', dynamics: [], reactions: 1, comments: 0, shares: null, views: 100, reach: 100, source: 'perfil', at: 1 },
    ] } })
    const cs = candidatesFromRivals({ rivals: ['Cubakilos'], brand: 'Kanasta24' })
    expect(cs.map((x) => [x.network, x.handle]).sort()).toEqual([['instagram', 'yuli.holguin'], ['tiktok', 'pepe_cuba']])
    expect(cs[0].rivals).toContain('Cubakilos')
    expect(cs.every((x) => x.evidence.every((e) => e.source === 'competencia'))).toBe(true)
  })
})

describe('Búsqueda de cuentas por lugar dentro de las redes', () => {
  it('TikTok por provincia y gentilicio, y páginas de creadores de Facebook', () => {
    const pm = placeSearchPages(['Holguín'])
    expect(pm.map((x) => x.url)).toEqual(['https://www.tiktok.com/search/user?q=Holgu%C3%ADn', 'https://www.tiktok.com/search/user?q=holguinero', 'https://www.facebook.com/search/pages/?q=Holgu%C3%ADn%20creador%20digital'])
  })
  it('cada tarjeta da la cuenta, sus seguidores y la provincia buscada', () => {
    const pm = placeSearchPages(['Holguín'])
    const cs = candidatesFromPlaces([{ url: pm[0].url, profiles: [{ url: 'https://www.tiktok.com/@yanet.hlg', label: 'Yanet Holguín', ctx: 'Yanet Holguín yanet.hlg 25.3K Followers · Vida en Holguín' }] }], pm, { rivals: [], brand: 'K' })
    expect(cs[0]).toMatchObject({ network: 'tiktok', handle: 'yanet.hlg', followers: 25300, provinces: ['Holguín'] })
    expect(cs[0].evidence[0].source).toBe('redes')
  })
})

describe('Calidad real de la audiencia', () => {
  const now = Date.UTC(2026, 11, 5)
  const inf = (followers: number) => ({ ...candidatesFromHits([hit('https://www.tiktok.com/@yanet.hlg', 'Yanet (@yanet.hlg)', 'Holguín', 'Holguín')], { rivals: [], brand: 'K' })[0], followers }) as Influencer
  const vid = (d: number, k: number) => `https://www.tiktok.com/@yanet.hlg/video/${(BigInt(Math.floor((now - d * DAY) / 1000)) << 32n) + BigInt(k)}`
  const mock = (likes: number, days: number[]) => vi.fn(async (_cmd: string, job: { sites: { key: string; urls: string[] }[] }) => ({ ok: true, sites: job.sites.map((s) => s.key.startsWith('q')
    ? { key: s.key, pages: [{ url: s.urls[0], title: '', text: '', posts: days.map((d, k) => ({ url: vid(d, k), label: '' })) }] }
    : { key: s.key, pages: [{ url: s.urls[0], title: '', text: 'Combo para mi familia en Holguín', stats: { likes, comments: 5, desc: 'Llegó el combo a Holguín', time: Math.floor((now - 2 * DAY) / 1000) } }] }) }))
  it('interacción por cada 1000 seguidores, ritmo y si habla de Cuba', async () => {
    const [x] = await readAudience([inf(20000)], () => {}, mock(400, [1, 3, 8, 15, 25, 40]) as never, now)
    expect(x.quality).toMatchObject({ posts: 3, perWeek: 1.2, local: 1 })
    expect(x.quality!.er).toBeCloseTo(20.5, 1)
    expect(x.quality!.flags).not.toContain(LOW_ER)
    expect(x.parts.province).toBe(85) // provincia (70) + habla de Cuba o de las provincias (15)
  })
  it('muchos seguidores y casi sin interacción: posibles seguidores comprados; sin publicar en 60 días: inactivo', async () => {
    const [a] = await readAudience([inf(200000)], () => {}, mock(50, [1, 2, 3]) as never, now)
    expect(a.quality!.flags).toContain(LOW_ER)
    expect(a.parts.audience).toBe(75 - 40) // 100 000–1 M seguidores (75) menos la interacción baja
    const m2 = vi.fn(async (_c: string, job: { sites: { key: string; urls: string[] }[] }) => ({ ok: true, sites: job.sites.map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: '', text: '', posts: [90, 100, 120].map((d, k) => ({ url: vid(d, k), label: '' })) }] })) }))
    const [b] = await readAudience([inf(20000)], () => {}, m2 as never, now)
    expect(b.quality!.flags).toContain(INACTIVE)
  })
})
