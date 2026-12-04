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
  it('en Facebook e Instagram se leen los reels y el muro; se eligen publicaciones y reels', () => {
    expect(feedUrls({ network: 'facebook', url: 'https://www.facebook.com/kanasta24', handle: 'kanasta24' })).toEqual(['https://www.facebook.com/kanasta24/reels/', 'https://www.facebook.com/kanasta24'])
    expect(feedUrls({ network: 'tiktok', url: 'https://www.tiktok.com/@k', handle: 'k' })).toEqual(['https://www.tiktok.com/@k'])
    const links = [
      { url: 'https://www.facebook.com/k/reel/1', label: '1,2 mil' }, { url: 'https://www.facebook.com/k/reel/2', label: '15 mil' }, { url: 'https://www.facebook.com/k/reel/3', label: '300' },
      { url: 'https://www.facebook.com/photo/?fbid=10', label: '' }, { url: 'https://www.facebook.com/k/posts/pfbid1', label: '' }, { url: 'https://www.facebook.com/k/posts/pfbid2', label: '' }, { url: 'https://www.facebook.com/k/posts/pfbid3', label: '' },
    ]
    const p = pickFromFeed(links, 'facebook', 6)
    expect(p.filter((x) => formatOf(x.url) === 'reel').map((x) => x.url)).toEqual(['https://www.facebook.com/k/reel/2', 'https://www.facebook.com/k/reel/1', 'https://www.facebook.com/k/reel/3'])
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
    expect(k.offers.social).toMatchObject({ n: 2, of: 4 })
    expect(k.offers.social!.types).toEqual(expect.arrayContaining(['precio', 'envío gratis', 'sorteo']))
    expect(k.offers.social!.prices).toContain('45 USD')
    expect(k.community.avgComments).toBe(42)
    expect(k.community.per1k).toBeGreaterThan(10)
    // las dinámicas se ordenan por interacción (no por reproducciones)
    expect(S.dynamics[0].label).toMatch(/Sorteos/)
  })
})
