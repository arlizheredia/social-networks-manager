import { describe, expect, it } from 'vitest'
import { upcomingEvents } from '@/features/competition/calendar'
import { buildSocialStudy, dynamicsOf, feedUrls, formatOf, pickFromFeed, type SocialPost } from '@/features/competition/social'
import { newCompetitor } from '@/features/competition/store'

describe('Fechas y eventos próximos', () => {
  it('a principios de diciembre: San Lázaro, Nochebuena y Navidad, Fin de año y Reyes, con el último día para pedir', () => {
    const ev = upcomingEvents(new Date(2026, 11, 3, 10).getTime(), 60, 48)
    expect(ev.map((e) => e.key)).toEqual(['sanlazaro', 'nochebuena', 'finano', 'reyes'])
    const nb = ev.find((e) => e.key === 'nochebuena')!
    expect(nb.daysLeft).toBe(21)
    expect(new Date(nb.orderBy!).getDate()).toBe(21) // 48 h de entrega + 1 día de margen
    expect(nb.ideas.join(' ')).toMatch(/Combo Nochebuena/)
    expect(nb.ideas[0]).toMatch(/pide antes del/)
    expect(ev.find((e) => e.key === 'sanlazaro')!.orderBy).toBeNull() // no es una fecha de regalo
  })
  it('en abril: el Día de las Madres (segundo domingo de mayo)', () => {
    const ev = upcomingEvents(new Date(2027, 3, 20).getTime(), 30)
    const madres = ev.find((e) => e.key === 'madres')!
    expect(new Date(madres.date).getDate()).toBe(9)
    expect(new Date(madres.date).getDay()).toBe(0)
  })
})

describe('Lectura de las cuentas: publicaciones además de reels', () => {
  it('en Facebook e Instagram se leen los reels y el muro; se eligen las publicaciones y reels más recientes', () => {
    expect(feedUrls({ network: 'facebook', url: 'https://www.facebook.com/kanasta24', handle: 'kanasta24' })).toEqual(['https://www.facebook.com/kanasta24/reels/', 'https://www.facebook.com/kanasta24'])
    expect(feedUrls({ network: 'tiktok', url: 'https://www.tiktok.com/@k', handle: 'k' })).toEqual(['https://www.tiktok.com/@k'])
    const links = [
      { url: 'https://www.facebook.com/k/reel/1', label: '1,2 mil' }, { url: 'https://www.facebook.com/k/reel/2', label: '15 mil' }, { url: 'https://www.facebook.com/k/reel/3', label: '300' },
      { url: 'https://www.facebook.com/photo/?fbid=10', label: '' }, { url: 'https://www.facebook.com/k/posts/pfbid1', label: '' }, { url: 'https://www.facebook.com/k/posts/pfbid2', label: '' }, { url: 'https://www.facebook.com/k/posts/pfbid3', label: '' },
    ]
    const p = pickFromFeed(links, 'facebook', 6)
    // lo más reciente (en el orden de la página), no lo más visto
    expect(p.filter((x) => formatOf(x.url) === 'reel').map((x) => x.url)).toEqual(['https://www.facebook.com/k/reel/1', 'https://www.facebook.com/k/reel/2', 'https://www.facebook.com/k/reel/3'])
    expect(p.filter((x) => formatOf(x.url) === 'publicacion')).toHaveLength(3)
  })
})

describe('Estudio de la competencia en redes', () => {
  it('contenidos (frecuencia y formatos), ofertas publicadas en redes y comunidad (por cada 1 000 seguidores)', () => {
    const day = 864e5, now = Date.now()
    const c = newCompetitor('Cubakilos', { status: 'confirmado', socials: [{ network: 'facebook', url: 'https://www.facebook.com/cubakilos', handle: 'cubakilos', followers: 10000 }] })
    const P = (url: string, text: string, r: number, cm: number, ago: number): SocialPost => ({ url, network: 'facebook', who: 'Cubakilos', text, dynamics: dynamicsOf(text, url), reactions: r, comments: cm, shares: 0, views: null, reach: r + 2 * cm, source: 'perfil', at: now, postedAt: now - ago * day })
    const posts = [
      P('https://www.facebook.com/cubakilos/posts/1', 'Combo Navidad a solo $45 USD, envío gratis a Holguín', 200, 40, 1),
      P('https://www.facebook.com/cubakilos/posts/2', 'Sorteo de un combo: comenta y etiqueta', 300, 120, 5),
      P('https://www.facebook.com/cubakilos/reel/3', 'Así llega un combo', 80, 5, 9),
      P('https://www.facebook.com/cubakilos/posts/4', 'Horario de atención', 20, 1, 13),
    ]
    const S = buildSocialStudy({ brand: 'Kanasta24', posts, comps: [c], comments: [] })!
    const k = S.byCompetitor[0]
    expect(k.content.perWeek).toBeGreaterThan(1.5)
    expect(k.content.formats?.map((f) => [f.key, f.n])).toEqual([['publicacion', 3], ['reel', 1]])
    expect(k.content.bestFormat).toMatch(/Publicaciones/)
    expect(k.offers.social).toMatchObject({ n: 2, of: 3 }) // «Horario de atención» no es del enfoque de la marca
    expect(k.offers.social!.types).toEqual(expect.arrayContaining(['precio', 'envío gratis', 'sorteo']))
    expect(k.offers.social!.prices).toContain('45 USD')
    expect(k.community.avgComments).toBe(42)
    expect(k.community.per1k).toBeGreaterThan(10)
    // las dinámicas se ordenan por interacción (no por reproducciones)
    expect(S.dynamics[0].label).toMatch(/Sorteos/)
  })
})

describe('Referencias del enfoque de la marca', () => {
  it('cuentan las de combos, comida, ayuda familiar y envíos; no las de recargas, viajes o trámites', async () => {
    const { isOnTopic } = await import('@/features/competition/social')
    for (const t of ['Combo cárnico con envío a Holguín', 'Ayuda a tu familia en Cuba con un combo de alimentos', 'Oferta 10% de descuento', 'Pollo, arroz y aceite a domicilio en Santiago'])
      expect(isOnTopic(t), t).toBe(true)
    for (const t of ['Recarga doble: saldo y datos móviles', 'Vuelos y pasajes a La Habana', 'Trámites de pasaporte y visa', 'Envío de dinero con la mejor tasa de cambio', '', 'Feliz lunes'])
      expect(isOnTopic(t), t).toBe(false)
  })
})

describe('Cada publicación una sola vez', () => {
  it('la misma publicación con otra dirección tiene la misma clave', async () => {
    const { postKey, uniquePosts } = await import('@/features/competition/social')
    expect(postKey('https://www.facebook.com/reel/123456?s=x')).toBe(postKey('https://www.facebook.com/cubakilos/reel/123456/'))
    expect(postKey('https://www.facebook.com/cubakilos/videos/987/')).toBe(postKey('https://www.facebook.com/watch/?v=987'))
    expect(postKey('https://www.facebook.com/photo/?fbid=555&set=a.1')).toBe(postKey('https://www.facebook.com/photo.php?fbid=555'))
    expect(postKey('https://www.instagram.com/p/Cx1/')).toBe(postKey('https://www.instagram.com/cubakilos/p/Cx1/?igsh=1'))
    expect(postKey('https://www.tiktok.com/@a/video/42?lang=es')).toBe('tt:42')
    expect(postKey('https://www.facebook.com/reel/1')).not.toBe(postKey('https://www.facebook.com/reel/2'))
    expect(uniquePosts([{ url: 'https://www.facebook.com/reel/1' }, { url: 'https://www.facebook.com/x/reel/1/' }, { url: 'https://www.facebook.com/reel/2' }])).toHaveLength(2)
    // al elegir qué abrir de una cuenta, el reel que sale en el muro y en los reels cuenta una vez
    const p = pickFromFeed([{ url: 'https://www.facebook.com/k/reel/9', label: '5 mil' }, { url: 'https://www.facebook.com/reel/9', label: '' }, { url: 'https://www.facebook.com/k/posts/pfbid1', label: '' }], 'facebook', 6)
    expect(p).toHaveLength(2)
  })
})

describe('Publicaciones con más impacto: relativo a cada cuenta y de los últimos 30 días', () => {
  it('compara con la media de su cuenta, marca las destacadas, explica por qué funcionaron y deja fuera lo antiguo', async () => {
    const day = 864e5, now = Date.now()
    const c = newCompetitor('Cubakilos', { status: 'confirmado', socials: [{ network: 'facebook', url: 'https://www.facebook.com/cubakilos', handle: 'cubakilos', followers: 20000 }] })
    const P = (n: number, text: string, r: number, cm: number, ago: number): SocialPost => ({ url: `https://www.facebook.com/cubakilos/posts/${n}`, network: 'facebook', who: 'Cubakilos', text, dynamics: dynamicsOf(text), reactions: r, comments: cm, shares: 0, views: null, reach: r + 2 * cm, source: 'perfil', at: now, postedAt: now - ago * day })
    const posts = [
      P(1, 'SORTEO de un combo para tu mamá: comenta y etiqueta a tu familia en Cuba', 900, 300, 3),   // la que destaca
      P(2, 'Combo cárnico a 45 USD con envío a Holguín', 100, 10, 6),
      P(3, 'Combo de aseo con entrega a domicilio', 80, 5, 10),
      P(4, 'Combo navideño de hace dos meses, el más visto', 5000, 900, 60),                        // fuera de la ventana
    ]
    const S = buildSocialStudy({ brand: 'Kanasta24', posts, comps: [c], comments: [] })!
    const k = S.byCompetitor[0].content
    expect(k.highlights!.map((h) => h.url.split('/').pop())).toEqual(['1', '2', '3'])
    const h = k.highlights![0]
    expect(h.ratio).toBeGreaterThanOrEqual(1.8) // mediana de la cuenta 810: la viral antigua no dispara la referencia
    expect(h.per1k).toBe(75)  // (900 + 2 × 300) / 20 000 × 1 000
    expect(h.why).toEqual(expect.arrayContaining(['sorteo', 'pide comentar o etiquetar']))
    expect(k.lesson).toMatch(/^Le funciona: /)
    const { compHtml } = await import('@/features/competition/html')
    const html = compHtml({ brand: 'Kanasta24', period: 'p', provinces: ['Holguín'], network: 'Facebook', generatedAt: new Date().toISOString(), summary: [], mainRec: '', threats: [], payEco: { zelle: [], byCompetitor: [], brandHasZelle: false }, prices: [], provinceRows: [],
      social: { total: 0, pos: 0, neg: 0, neu: 0, posPct: 0, negPct: 0, authors: [], themes: [], strong: [], improve: [], reading: [] }, coverageQs: [], evidence: [], proposals: [], recommendations: [], pending: [], conclusions: [], annexes: [], detected: [], sources: { tracks: [], comments: 0 }, socialStudy: S } as never)
    expect(html).toContain('Publicaciones y reels con más impacto por competidor</b> (últimos 30 días)')
    // una ficha por publicación (no una tabla de columnas estrechas)
    expect(html).toContain('<ul class="posts">')
    expect(html).toMatch(/×\d+(,\d)? lo habitual<\/b>/)
    expect(html).toContain('<b>Por qué funcionó:</b>')
    expect(html).toContain('Destacada')
    expect(html).not.toContain('Lo más reciente de cada competidor')
  })
})

describe('Publicaciones leídas sin texto', () => {
  it('cuentan en contenidos e impacto (no se sabe su tema); las de otros temas no', () => {
    const now = Date.now()
    const c = newCompetitor('Cuballama', { status: 'confirmado', socials: [{ network: 'facebook', url: 'https://www.facebook.com/cuballama', handle: 'cuballama', followers: 640000 }] })
    const P = (n: number, text: string, r: number): SocialPost => ({ url: `https://www.facebook.com/cuballama/posts/${n}`, network: 'facebook', who: 'Cuballama', text, dynamics: dynamicsOf(text), reactions: r, comments: 2, shares: 0, views: null, reach: r + 4, source: 'perfil', at: now, postedAt: now - n * 864e5 })
    const S = buildSocialStudy({ brand: 'Kanasta24', posts: [P(1, '', 300), P(2, '', 40), P(3, 'Recarga doble con saldo y datos', 900), P(4, 'Combo de pollo con envío a Holguín', 60)], comps: [c], comments: [] })!
    const k = S.byCompetitor[0].content
    expect(k.read).toEqual({ all: 4, onTopic: 1, noText: 2 })
    // la de recargas (aunque sea la de más interacción) no sale; las sin texto sí
    expect(k.highlights!.map((h) => h.url.split('/').pop())).toEqual(['1', '4', '2'])
  })
})

describe('Páginas de Facebook con dirección «/p/Nombre-número/» y sin usuario', () => {
  it('se reconocen (Pa Mi Gente) y sus reels se abren con «&sk=reels_tab»', async () => {
    const { profileLink, accountMatches } = await import('@/features/competition/social')
    const p = profileLink('https://www.facebook.com/p/Pa-Mi-Gente-Envios-a-Cuba-100089123456789/')!
    expect(p).toMatchObject({ network: 'facebook', handle: 'Pa Mi Gente Envios a Cuba', url: 'https://www.facebook.com/p/Pa-Mi-Gente-Envios-a-Cuba-100089123456789/' })
    expect(accountMatches({ name: 'Pa Mi Gente', aliases: [], url: '' }, p.handle)).toBe(true)
    expect(feedUrls(p as never)).toEqual(['https://www.facebook.com/profile.php?id=100089123456789&sk=reels_tab', 'https://www.facebook.com/profile.php?id=100089123456789'])
    expect(feedUrls({ network: 'facebook', url: 'https://www.facebook.com/profile.php?id=61550000000', handle: '61550000000' })[0]).toBe('https://www.facebook.com/profile.php?id=61550000000&sk=reels_tab')
  })
})

describe('Publicaciones de compra y venta de artículos', () => {
  it('cuentan como del enfoque de la marca (salvo que sean de recargas, viajes o dinero)', async () => {
    const { isOnTopic } = await import('@/features/competition/social')
    for (const t of ['Ya disponible: ollas arroceras y ventiladores a la venta', 'Compra tus artículos de aseo y ropa online', 'Vendemos al por mayor: consulta el catálogo', 'Nuevos perfumes disponibles en la tienda'])
      expect(isOnTopic(t), t).toBe(true)
    for (const t of ['Venta de recargas con saldo doble', 'Compra tu pasaje a La Habana'])
      expect(isOnTopic(t), t).toBe(false)
  })
})
