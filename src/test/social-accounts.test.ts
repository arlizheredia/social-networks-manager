import { describe, expect, it, vi } from 'vitest'

/* La extensión simulada: Google encuentra las cuentas; los perfiles dicen sus seguidores. */
const searched: string[][] = [], sitesRead: string[] = []
vi.mock('@/features/extension/bridge', async (orig) => {
  const a = await orig<typeof import('@/features/extension/bridge')>()
  a.useExtension.setState({ publisher: '9.9.9' })
  const send = async (cmd: string, job: { queries?: string[]; sites?: { key: string; urls: string[] }[] }) => {
    if (cmd === 'search') {
      searched.push(job.queries || [])
      return { ok: true, results: (job.queries || []).flatMap((q) => {
        const name = q.replace(/ (facebook|instagram|tiktok)$/, ''), h = name.toLowerCase().replace(/\s+/g, '')
        if (q.endsWith('tiktok')) return name === 'Cuballama'
          // primero una cuenta privada con su nombre; después la oficial
          ? [{ query: q, pos: 0, url: 'https://www.tiktok.com/@cuballama', title: 'cuballama (@cuballama) | TikTok', snippet: '' }, { query: q, pos: 1, url: 'https://www.tiktok.com/@cuballama_oficial', title: 'CubaLlama (@cuballama_oficial) | TikTok', snippet: '21.8K followers' }]
          : [{ query: q, pos: 0, url: `https://www.tiktok.com/@${h}`, title: `${name} (@${h}) | TikTok`, snippet: '' }]
        return []
      }) }
    }
    // portada del sitio: DimeCuba enlaza su TikTok (y el de quien hizo el sitio); los demás no tienen iconos de redes
    if (cmd === 'sites' && job.sites?.[0]?.key.startsWith('s')) { sitesRead.push(...(job.sites || []).map((s) => s.urls[0])); return { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: '', text: 'Inicio', links: [], social: s.urls[0].includes('dimecuba') ? ['https://www.tiktok.com/@agenciaweb', 'https://www.tiktok.com/@dimecuba?lang=es'] : [] }] })) } }
    if (cmd === 'sites') return { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: '', text: /@cuballama$/.test(s.urls[0]) ? 'This account is private' : '21.8K Followers', links: [], posts: [] }] })) }
    return { ok: true }
  }
  return { ...a, publisherCommand: send, publisherCommandRetry: (cmd: string, job: never) => send(cmd, job) }
})

describe('Cuentas de la competencia en redes', () => {
  it('busca TikTok aunque haya muchos competidores y, si la primera cuenta es de otra persona, usa la siguiente', async () => {
    const { researchSocial } = await import('@/features/competition/websearch')
    const { newCompetitor } = await import('@/features/competition/store')
    const names = ['Cuballama', 'DimeCuba', 'Dimelo Cubano', 'Elyerromenu', 'Cubakilos', 'Esencialpack', 'Fagales Market', 'Katapulk']
    // ya tienen Facebook e Instagram (de su sitio): solo les falta TikTok
    const comps = names.map((n) => { const h = n.toLowerCase().replace(/\s+/g, ''); return newCompetitor(n, { status: 'confirmado', socials: [{ network: 'facebook', url: `https://www.facebook.com/${h}`, handle: h, followers: null }, { network: 'instagram', url: `https://www.instagram.com/${h}/`, handle: h, followers: null }], url: `https://${h}.com/` }) })
    const r = await researchSocial({ competitors: comps })
    const tt = (n: string) => r.competitors.find((c) => c.name === n)!.socials!.filter((p) => p.network === 'tiktok').map((p) => p.handle)
    expect(tt('Cuballama')).toEqual(['cuballama_oficial'])
    expect(r.competitors.find((c) => c.name === 'Cuballama')!.socialsRejected).toEqual(['https://www.tiktok.com/@cuballama'])
    for (const n of names.slice(1)) expect(tt(n)).toHaveLength(1)
    // las redes se buscan primero en su sitio: el TikTok de DimeCuba sale de ahí (el suyo, no el de la agencia) y no se busca en Google
    expect(sitesRead).toContain('https://dimecuba.com/')
    expect(tt('DimeCuba')).toEqual(['dimecuba'])
    expect(searched[0]).toHaveLength(7)
    expect(searched[0]).not.toContain('DimeCuba tiktok')
    expect(r.competitors.every((c) => c.socialSiteAt)).toBe(true)
  })
})

describe('Turnos entre competidores', () => {
  it('con muchos competidores, cada actualización lee primero a los que no se han leído', async () => {
    const { researchSocial } = await import('@/features/competition/websearch')
    const { newCompetitor } = await import('@/features/competition/store')
    const comps = Array.from({ length: 20 }, (_, i) => newCompetitor(`Tienda Numero ${i}`, { status: 'confirmado', socials: [{ network: 'facebook', url: `https://www.facebook.com/tienda${i}`, handle: `tienda${i}`, followers: null }] }))
    const r1 = await researchSocial({ competitors: comps })
    const tried1 = r1.competitors.filter((c) => c.socialTriedAt).map((c) => c.name)
    expect(tried1).toHaveLength(15)
    const r2 = await researchSocial({ competitors: r1.competitors })
    // los 5 que faltaban entran en la segunda
    const now2 = Math.max(...r2.competitors.map((c) => c.socialTriedAt || 0))
    const tried2 = r2.competitors.filter((c) => c.socialTriedAt === now2).map((c) => c.name)
    expect(comps.map((c) => c.name).filter((n) => !tried1.includes(n)).every((n) => tried2.includes(n))).toBe(true)
  })
})
