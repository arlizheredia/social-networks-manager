/**
 * Influencers en el análisis de la competencia: colaboraciones de cada competidor (sus publicaciones), amenaza,
 * mapa por provincia, libres, lo que dicen y avisos.
 */
import { describe, expect, it, vi } from 'vitest'
import { buildInfluence } from '@/features/competition/influence'
import { candidatesFromHits, readAudience, type Influencer } from '@/features/competition/influencers'
import type { SocialPost } from '@/features/competition/social'
import { newCompetitor, useCompetition, type Competitor } from '@/features/competition/store'

const now = Date.UTC(2026, 11, 5), DAY = 864e5
const comp = (name: string, handle: string) => newCompetitor(name, { status: 'confirmado', socials: [{ network: 'instagram', url: `https://www.instagram.com/${handle}/`, handle, followers: 9000 }] }) as Competitor
const post = (who: string, text: string, days: number, likes: number, k: number): SocialPost => ({ url: `https://www.instagram.com/p/${who}${k}/`, network: 'instagram', who, text, dynamics: [], reactions: likes, comments: 0, shares: null, views: null, reach: likes, source: 'perfil', at: now - days * DAY, postedAt: now - days * DAY })
const inf = (handle: string, x: Partial<Influencer> = {}) => ({ ...candidatesFromHits([{ query: 'q', pos: 0, url: `https://www.instagram.com/${handle}/`, title: `${handle} (@${handle})`, snippet: 'Holguín', province: 'Holguín' as const }], { rivals: [], brand: 'K' })[0], followers: 20000, ...x }) as Influencer

const comps = [comp('Cubakilos', 'cubakilos_oficial'), comp('Esencial Pack', 'esencialpack')]
const posts = [
  post('Cubakilos', 'Combo navideño con @yuli.holguin 🎄', 5, 300, 1), post('Cubakilos', 'Reseña de @pepe_cuba y @yuli.holguin', 40, 260, 2),
  post('Cubakilos', 'Oferta de la semana', 3, 100, 3), post('Cubakilos', 'Nuevo combo', 10, 120, 4), post('Cubakilos', 'Envíos a Holguín', 20, 140, 5),
  post('Esencial Pack', 'Gracias @cubakilos_oficial', 2, 50, 6), // la cuenta de otro competidor no es un creador
]
const infs = [
  inf('yuli.holguin', { status: 'colaborando', score: 80 }),
  inf('maria.tunas', { provinces: ['Las Tunas'], score: 70, quality: { at: now, posts: 3, er: 25, perWeek: 2, local: 1, last: now, flags: [], about: [{ who: 'Cubakilos', tone: 'positivo', url: 'https://x/1', text: 'Mi combo de Cubakilos llegó', at: now - DAY }] } }),
  inf('compra.likes', { provinces: ['Las Tunas'], score: 90, quality: { at: now, posts: 3, er: 0.5, perWeek: 2, local: 0, last: now, flags: ['interacción muy baja para sus seguidores (posibles seguidores comprados)'] } }),
]
const F = buildInfluence({ comps, posts, infs, provinces: ['Las Tunas', 'Holguín', 'Guantánamo'], brandKeys: ['kanasta24'], now })

describe('Colaboraciones de la competencia', () => {
  it('cuentas que menciona cada competidor, publicaciones del mes, audiencia y rendimiento', () => {
    expect(F.byCompetitor.map((b) => b.who)).toEqual(['Cubakilos'])
    const b = F.byCompetitor[0]
    expect(b.creators.map((x) => [x.handle, x.posts])).toEqual([['yuli.holguin', 2], ['pepe_cuba', 1]])
    expect(b.posts30).toBe(1)
    expect(b.audience).toBe(20000) // solo los de los últimos 90 días con seguidores conocidos
    expect(b.ratio).toBe(2.3) // 280 frente a 120 de mediana
  })
  it('suma en su amenaza, con el motivo', () => {
    expect(F.threat.Cubakilos.points).toBeGreaterThanOrEqual(4)
    expect(F.threat.Cubakilos.bullet).toMatch(/Trabaja con 2 creadores.*@yuli.holguin.*×2,3 lo habitual/)
    expect(F.threat['Esencial Pack']).toBeUndefined()
  })
})

describe('Mapa, libres, lo que dicen y avisos', () => {
  it('creadores por provincia y disponibles', () => {
    expect(F.provinces.find((p) => p.province === 'Holguín')).toMatchObject({ brand: 1, rivals: [{ who: 'Cubakilos', n: 1 }] })
    expect(F.provinces.find((p) => p.province === 'Las Tunas')).toMatchObject({ brand: 0, rivals: [], free: 1 })
  })
  it('libres: sin competencia, en tus provincias y sin audiencia dudosa; los que trabajan con la competencia, aparte', () => {
    expect(F.free.map((x) => x.name)).toEqual(['maria.tunas'])
    expect(F.risky.map((x) => [x.name, x.competitors])).toEqual([['yuli.holguin', ['Cubakilos']]])
  })
  it('lo que dicen los influencers de la competencia', () => {
    expect(F.talk).toEqual([expect.objectContaining({ influencer: 'maria.tunas', about: 'Cubakilos', tone: 'positivo', brand: false })])
  })
  it('aviso: un influencer que colabora con la marca aparece con un competidor', () => {
    expect(F.alerts).toEqual([expect.objectContaining({ influencer: 'yuli.holguin', status: 'colaborando', competitor: 'Cubakilos' })])
  })
})

describe('Al medir la audiencia se anota a quién nombra', () => {
  it('nombra a un competidor en su texto: quién y en qué tono', async () => {
    useCompetition.setState({ competitors: comps })
    const vid = `https://www.instagram.com/yanet/p/DgaYLXlifOD/`
    const send = vi.fn(async (_c: string, job: { sites: { key: string; urls: string[] }[] }) => ({ ok: true, sites: job.sites.map((s) => s.key.startsWith('q')
      ? { key: s.key, pages: [{ url: s.urls[0], title: '', text: '', posts: [{ url: vid, label: '' }] }] }
      : { key: s.key, pages: [{ url: s.urls[0], title: '', text: '', stats: { likes: 500, comments: 10, desc: 'Gracias a Cubakilos, el combo llegó perfecto a mi familia. ¡Excelente!', time: Math.floor((now - DAY) / 1000) } }] }) }))
    const [x] = await readAudience([{ ...inf('yanet'), followers: 20000 }], () => {}, send as never, now)
    expect(x.quality!.about).toEqual([expect.objectContaining({ who: 'Cubakilos', tone: 'positivo', url: vid })])
  })
})
