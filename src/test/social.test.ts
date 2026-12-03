import { describe, expect, it } from 'vitest'
import { buildSocialStudy, countOf, dynamicsOf, metricsIn, postsFromHits, profileLink, profilesFrom, reachOf } from '@/features/competition/social'
import { newCompetitor } from '@/features/competition/store'

describe('Redes sociales · alcance visible y dinámicas', () => {
  it('lee el alcance de los resultados de búsqueda', () => {
    expect(countOf('1,2 mil')).toBe(1200)
    expect(countOf('12.3K')).toBe(12300)
    expect(countOf('1.234')).toBe(1234)
    expect(metricsIn('Kanasta24 · 1,2 mil reacciones · 345 comentarios · 12 veces compartido')).toEqual({ reactions: 1200, comments: 345, shares: 12, views: null })
    expect(metricsIn('12.3K likes, 456 comments. TikTok video from Combos Cuba')).toMatchObject({ reactions: 12300, comments: 456 })
    expect(metricsIn('Combos a Cuba · 25K views')).toMatchObject({ views: 25000 })
    expect(reachOf({ reactions: 100, comments: 10, shares: 2, views: null })).toBe(126)
  })
  it('clasifica la dinámica de cada publicación', () => {
    expect(dynamicsOf('🎁 SORTEO: comenta y etiqueta a tu mamá en Cuba para ganar un combo')).toEqual(expect.arrayContaining(['sorteo', 'familia']))
    expect(dynamicsOf('Oferta Black Friday: 20% de descuento en el combo cárnico')).toContain('oferta')
    expect(dynamicsOf('Mira el combo', 'https://www.facebook.com/kanasta24/reel/123')).toContain('video')
  })
  it('publicaciones del sector a partir de resultados (no perfiles ni temas ajenos)', () => {
    const hits = [
      { url: 'https://www.facebook.com/fagalesmarket/posts/123', title: 'Fagales Market - SORTEO de un combo', snippet: 'Sorteo de un combo para tu familia en Cuba · 2,3 mil reacciones · 1,1 mil comentarios' },
      { url: 'https://www.tiktok.com/@combosholguin/video/999', title: 'Combos Holguín (@combosholguin) | TikTok', snippet: '45K views. Así entregamos el combo en Holguín' },
      { url: 'https://www.facebook.com/fagalesmarket', title: 'Fagales Market', snippet: 'Página de combos' },
      { url: 'https://www.instagram.com/p/abc/', title: 'Receta de flan', snippet: '300 likes' },
    ]
    const ps = postsFromHits(hits, [newCompetitor('Fagales Market')])
    expect(ps.map((p) => [p.who, p.network, p.reach])).toEqual([['Fagales Market', 'facebook', 2300 + 2 * 1100], ['Combos Holguín', 'tiktok', 45000]])
    expect(ps[0].dynamics).toContain('sorteo')
  })
  it('perfiles sociales desde los enlaces del sitio', () => {
    expect(profileLink('https://www.facebook.com/fagalesmarket/')).toMatchObject({ network: 'facebook', handle: 'fagalesmarket' })
    expect(profileLink('https://www.facebook.com/fagalesmarket/posts/1')).toBeNull()
    expect(profileLink('https://www.facebook.com/sharer/sharer.php')).toBeNull()
    expect(profilesFrom(['https://www.instagram.com/fagales/', 'https://www.tiktok.com/@fagales', 'https://www.instagram.com/otra/']).map((p) => p.network)).toEqual(['instagram', 'tiktok'])
  })
})

describe('Redes sociales · estudio de la competencia', () => {
  it('ordena las dinámicas por alcance y estudia contenidos, ofertas y comunidad', () => {
    const fag = newCompetitor('Fagales Market', { status: 'confirmado', socials: [{ network: 'facebook', url: 'https://www.facebook.com/fagalesmarket', handle: 'fagalesmarket', followers: 52000 }], ads: { at: 1, url: 'https://www.facebook.com/ads/library/?q=fagales', active: 3, since: '', samples: [], prices: [] },
      combos: [{ name: 'Combo Cárnico', price: 60, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: '' }] })
    const posts = postsFromHits([
      { url: 'https://www.facebook.com/fagalesmarket/posts/1', title: 'Fagales Market', snippet: 'SORTEO de un combo para tu familia en Cuba · 2 mil reacciones · 900 comentarios' },
      { url: 'https://www.facebook.com/fagalesmarket/posts/2', title: 'Fagales Market', snippet: 'Oferta: 10% de descuento en combos a Cuba · 300 reacciones · 20 comentarios' },
    ], [fag])
    const comments = [
      { id: '1', authorName: 'Ana', text: '¿Llegan a Moa?', sentiment: 'neutral', _postAuthor: 'Fagales Market' },
      { id: '2', authorName: 'Luis', text: 'Excelente servicio', sentiment: 'positivo', _postAuthor: 'Fagales Market' },
      { id: '3', authorName: 'Rosa', text: 'Muy caro', sentiment: 'negativo', _postAuthor: 'Fagales Market' },
    ] as never
    const S = buildSocialStudy({ brand: 'Kanasta24', posts, comps: [fag], comments })!
    expect(S.dynamics[0].key).toBe('sorteo')
    expect(S.byCompetitor[0]).toMatchObject({ name: 'Fagales Market', community: { followers: 52000, comments: 3, pos: 1, neg: 1, replies: 0, questions: 1 }, offers: { combos: 1, ads: 3 } })
    expect(S.takeaways.join(' ')).toMatch(/sorteos y concursos/)
    expect(S.recs[0]).toMatch(/^Probar sorteos y concursos/)
    expect(S.recs.join(' ')).toMatch(/Responder cada comentario/)
  })
})

describe('Redes sociales · cuentas de cada competidor y sus publicaciones con más actividad', async () => {
  const { accountMatches, feedUrl, pickActive, postFromPage, profileFromPost, dateIn } = await import('@/features/competition/social')
  it('asocia cuentas solo si llevan el nombre del competidor', () => {
    const fag = newCompetitor('Fagales Market', { url: 'https://fagalesmarket.com' })
    expect(profileFromPost('https://www.tiktok.com/@fagalesmarket/video/123')).toMatchObject({ network: 'tiktok', handle: 'fagalesmarket' })
    expect(accountMatches(fag, 'fagalesmarket')).toBe(true)
    expect(accountMatches(fag, 'fagales_market_oficial')).toBe(true)
    expect(accountMatches(fag, 'combosholguin', 'Combos Holguín')).toBe(false)
    expect(accountMatches(newCompetitor('Dímelo Cubano'), 'dimelocubano')).toBe(true)
  })
  it('abre la sección de reels o vídeos y elige las de más actividad', () => {
    expect(feedUrl({ network: 'instagram', url: 'https://www.instagram.com/fagales/', handle: 'fagales' })).toBe('https://www.instagram.com/fagales/reels/')
    expect(feedUrl({ network: 'tiktok', url: 'https://www.tiktok.com/@fagales', handle: 'fagales' })).toBe('https://www.tiktok.com/@fagales')
    const grid = [{ url: 'u1', label: '1.2K' }, { url: 'u2', label: '45.6K' }, { url: 'u3', label: '300' }, { url: 'u4', label: '12K' }]
    expect(pickActive(grid, 2).map((x) => x.url)).toEqual(['u2', 'u4'])
    // sin números en la cuadrícula: las más recientes
    expect(pickActive([{ url: 'a', label: '' }, { url: 'b', label: '' }, { url: 'c', label: '' }, { url: 'd', label: '' }], 3).map((x) => x.url)).toEqual(['a', 'b', 'c'])
  })
  it('lee la actividad, el texto y la fecha de cada publicación', () => {
    const fag = newCompetitor('Fagales Market')
    const tt = postFromPage(fag, 'tiktok', 'https://www.tiktok.com/@fagalesmarket/video/1', { title: 'TikTok', text: '', meta: { ogDesc: '12.3K Likes, 456 Comments. TikTok video from Fagales Market (@fagalesmarket): "SORTEO 🎁 comenta y gana un combo para tu familia en Cuba". sonido original' } }, '98.1K')
    expect(tt).toMatchObject({ who: 'Fagales Market', reactions: 12300, comments: 456, views: 98100, reach: 98100, source: 'perfil' })
    expect(tt.text).toBe('SORTEO 🎁 comenta y gana un combo para tu familia en Cuba')
    expect(tt.dynamics).toEqual(expect.arrayContaining(['sorteo', 'familia', 'video']))
    const ig = postFromPage(fag, 'instagram', 'https://www.instagram.com/reel/abc/', { title: '', text: '', meta: { ogDesc: '1,234 likes, 56 comments - fagalesmarket on November 28, 2026: "Black Friday: 20% de descuento en combos".' } })
    expect(ig).toMatchObject({ reactions: 1234, comments: 56 })
    expect(new Date(ig.postedAt!).toISOString().slice(0, 10)).toBe('2026-11-28')
    expect(ig.dynamics).toContain('oferta')
    expect(dateIn('publicado el 3 de diciembre de 2026')).toBe(Date.UTC(2026, 11, 3))
  })
  it('el estudio muestra por competidor sus publicaciones con más actividad y la dinámica que más le funciona', () => {
    const fag = newCompetitor('Fagales Market', { status: 'confirmado' })
    const p = (url: string, desc: string, views: string) => postFromPage(fag, 'tiktok', url, { title: '', text: '', meta: { ogDesc: desc } }, views)
    const posts = [p('https://www.tiktok.com/@f/video/1', '1K Likes, 10 Comments. TikTok video from F (@f): "SORTEO de un combo"', '90K'), p('https://www.tiktok.com/@f/video/2', '200 Likes, 5 Comments. TikTok video from F (@f): "Oferta 10% de descuento"', '8K')]
    const S = buildSocialStudy({ brand: 'Kanasta24', posts, comps: [fag], comments: [] })!
    const c = S.byCompetitor[0]
    expect(c.content.top.map((x) => x.url)).toEqual(['https://www.tiktok.com/@f/video/1', 'https://www.tiktok.com/@f/video/2'])
    expect(c.content.bestDynamic?.label).toBe('Sorteos y concursos')
    expect(c.reading).toMatch(/Lo que más actividad le da: sorteos y concursos/)
    expect(S.sources.accounts).toBe(2)
  })
})

describe('Redes sociales · datos de la página de la publicación', async () => {
  const { postFromPage } = await import('@/features/competition/social')
  it('usa me gusta, comentarios, compartidos, reproducciones, texto y fecha de los datos de la página', () => {
    const p = postFromPage(newCompetitor('Fagales Market'), 'tiktok', 'https://www.tiktok.com/@f/video/1', { title: 'TikTok', text: '', stats: { likes: 5047, comments: 1461, shares: 360, views: 316800, desc: 'SORTEO de un combo para tu mamá en Cuba', time: 1796079718 } })
    expect(p).toMatchObject({ reactions: 5047, comments: 1461, shares: 360, views: 316800, reach: 316800, text: 'SORTEO de un combo para tu mamá en Cuba' })
    expect(p.postedAt).toBe(1796079718000)
    expect(p.dynamics).toEqual(expect.arrayContaining(['sorteo', 'familia', 'video']))
  })
})

describe('Redes sociales · cuentas encontradas en Google', async () => {
  const { accountMatches, profileLink } = await import('@/features/competition/social')
  it('la página de Facebook de Cuballama (@CuballamaNoticias), también con subdominio de idioma', () => {
    for (const u of ['https://www.facebook.com/CuballamaNoticias/', 'https://es-la.facebook.com/CuballamaNoticias/?locale=es_LA', 'https://m.facebook.com/CuballamaNoticias']) {
      const acc = profileLink(u)!
      expect(acc).toMatchObject({ network: 'facebook', handle: 'CuballamaNoticias', url: 'https://www.facebook.com/CuballamaNoticias' })
      expect(accountMatches(newCompetitor('Cuballama'), acc.handle, 'CubaLlama (@CuballamaNoticias)')).toBe(true)
    }
  })
})

describe('Redes sociales · páginas de Facebook en el sitio del competidor', async () => {
  const { profileLink, profilesFrom } = await import('@/features/competition/social')
  it('reconoce la página aunque no tenga nombre de usuario', () => {
    expect(profileLink('https://www.facebook.com/profile.php?id=100089123456789')).toMatchObject({ network: 'facebook', handle: '100089123456789', url: 'https://www.facebook.com/profile.php?id=100089123456789' })
    expect(profileLink('https://www.facebook.com/people/Cuba-Kilos/100064512345678/')).toMatchObject({ network: 'facebook', handle: 'Cuba Kilos' })
    expect(profileLink('https://fb.com/cuballama')).toMatchObject({ network: 'facebook', handle: 'cuballama' })
    expect(profileLink('https://www.facebook.com/sharer/sharer.php?u=x')).toBeNull()
    expect(profileLink('https://www.facebook.com/policies')).toBeNull()
    expect(profilesFrom(['https://www.instagram.com/cuballama_oficial/', 'https://www.facebook.com/CuballamaNoticias/?ref=footer']).map((p) => p.network)).toEqual(['instagram', 'facebook'])
  })
})

describe('Redes sociales · reels de Facebook e Instagram', async () => {
  const { postFromPage, postNetwork, pickActive } = await import('@/features/competition/social')
  it('un reel de Facebook: reproducciones, reacciones y comentarios', () => {
    // como se lee la página de un reel de Cuballama (sin sesión)
    const p = postFromPage(newCompetitor('Cuballama'), 'facebook', 'https://www.facebook.com/reel/1468496951310407/', {
      title: 'Facebook', text: 'Receta de Pastel Tres Leches 🍰 … | Cuballama | Public | 363 | 6 | 11',
      meta: { ogTitle: '15K views · 363 reactions | Receta de Pastel Tres Leches 🍰 para que celebres estás fechas', ogDesc: 'Receta de Pastel Tres Leches 🍰 para que celebres estás fechas con algo rico' },
      stats: { likes: 363, comments: 6, shares: null, views: null, desc: 'Receta de Pastel Tres Leches 🍰 para que celebres estás fechas con algo rico y diferente', time: 1796133630 } }, '15K')
    expect(p).toMatchObject({ views: 15000, reactions: 363, comments: 6, reach: 15000 })
    expect(p.text).toMatch(/^Receta de Pastel Tres Leches/)
  })
  it('los enlaces de reels de Instagram con el usuario delante', () => {
    expect(postNetwork('https://www.instagram.com/cuballama_oficial/reel/DeX8JcJgPL-/')).toBe('instagram')
    expect(postNetwork('https://www.instagram.com/reel/DeX8JcJgPL-/')).toBe('instagram')
    expect(postNetwork('https://www.instagram.com/cuballama_oficial/')).toBeNull()
  })
  it('elige en la cuadrícula de reels de Facebook los de más reproducciones', () => {
    const grid = [{ url: 'https://www.facebook.com/reel/1/', label: '1.9K' }, { url: 'https://www.facebook.com/reel/2/', label: '823' }, { url: 'https://www.facebook.com/reel/3/', label: '15K' }, { url: 'https://www.facebook.com/reel/4/', label: '4.5K' }]
    expect(pickActive(grid, 3).map((x) => x.label)).toEqual(['15K', '4.5K', '1.9K'])
  })
})
