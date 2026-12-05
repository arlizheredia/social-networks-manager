/**
 * Lectura de las publicaciones de la competencia: solo las de su cuenta (autor), cuentas dudosas, selección
 * (recientes + más activas + reserva), ritmo de publicación por la cuadrícula y publicaciones antiguas o fijadas.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { cadenceOf, dateFromLink, feedLinksOf, isOldPost, ownerMatches, ownerOf, pickFromFeed, suspectAccount, type SocialProfile } from '@/features/competition/social'
import type { Competitor } from '@/features/competition/store'

const exp = JSON.parse(gunzipSync(readFileSync('src/test/fixtures/competencia/export.json.gz')).toString()).competition as { competitors: Competitor[] }
const comp = { name: 'Esencial Pack', aliases: [], url: 'https://esencialpack.com' }
const fb = { handle: 'esencialpack', url: 'https://www.facebook.com/esencialpack' }
const DAY = 864e5

describe('Solo las publicaciones de su cuenta', () => {
  it('en la cuadrícula, fuera las de otras cuentas y las abiertas desde notificaciones', () => {
    const links = [
      { url: 'https://www.facebook.com/esencialpack/posts/pfbid1', label: '' },
      { url: 'https://www.facebook.com/otra.persona/posts/pfbid2', label: '' },
      { url: 'https://www.facebook.com/danieska/posts/pfbid3?notif_id=1&notif_t=close_friend', label: '' },
      { url: 'https://www.facebook.com/reel/?s=tab', label: '' },
      { url: 'https://www.facebook.com/reel/1221320744171309/?s=fb_shorts_profile', label: '' },
      { url: 'https://www.instagram.com/esencialpack/p/DgaYLXlifOD/', label: '' },
    ]
    expect(feedLinksOf(links, 'facebook', 'esencialpack').map((l) => l.url)).toEqual(['https://www.facebook.com/esencialpack/posts/pfbid1', 'https://www.facebook.com/reel/1221320744171309/?s=fb_shorts_profile'])
    expect(feedLinksOf([{ url: 'https://www.instagram.com/otra/p/DgaYLXlifOD/', label: '' }, { url: 'https://www.instagram.com/p/DgOEO8QFTvF/', label: '' }], 'instagram', 'esencialpack')).toHaveLength(1)
  })
  it('al abrirla: su autor (datos de la página, Instagram o TikTok) tiene que ser la cuenta', () => {
    expect(ownerMatches(comp, fb, ownerOf('https://www.facebook.com/reel/1', { stats: { owner: { name: 'Esencial Pack' } } }))).toBe(true)
    expect(ownerMatches(comp, fb, ownerOf('https://www.facebook.com/reel/1', { stats: { owner: { name: 'Amazon Web Services' } } }))).toBe(false)
    expect(ownerMatches(comp, fb, ownerOf('https://www.facebook.com/reel/1', { stats: { owner: { id: '100064' } } }))).toBe(false)
    expect(ownerMatches(comp, { handle: 'esencialpack', url: 'https://instagram.com/esencialpack' }, ownerOf('https://www.instagram.com/p/x/', { meta: { ogDesc: '12 likes, 3 comments - esencialpack el December 1, 2026: "Combo"' } }))).toBe(true)
    expect(ownerMatches(comp, { handle: 'esencialpack', url: '' }, ownerOf('https://www.tiktok.com/@otro/video/7', {}))).toBe(false)
    // sin datos del autor: no se sabe (se conserva)
    expect(ownerMatches(comp, fb, ownerOf('https://www.facebook.com/reel/1', { title: 'Reel' }))).toBeNull()
  })
})

describe('Cuentas dudosas', () => {
  it('la cuenta de TikTok de La Jabalina (2,2 M frente a 31 000 en Facebook) es dudosa', () => {
    const j = exp.competitors.find((c) => c.name === 'La Jabalina')!
    const tt = j.socials!.find((p) => p.network === 'tiktok')!
    expect(suspectAccount(tt, { followers: tt.followers }, '', j.socials!.filter((p) => p !== tt))).toMatch(/más seguidores/)
    const f = j.socials!.find((p) => p.network === 'facebook')!
    expect(suspectAccount(f, { followers: f.followers }, '', j.socials!.filter((p) => p !== f))).toBe('')
  })
  it('descripción ajena al negocio o perfil personal', () => {
    const p: Pick<SocialProfile, 'network' | 'followers'> = { network: 'facebook', followers: 702 }
    expect(suspectAccount(p, { bio: 'Amo a mi familia, a Dios y a mis hijos. Madrid' }, '', [])).toMatch(/descripción/)
    expect(suspectAccount(p, { bio: 'Combos de comida a domicilio en toda Cuba' }, '', [])).toBe('')
    expect(suspectAccount(p, {}, 'Rosabel Sicilia\n702 amigos · 12 en común', [])).toMatch(/personal/)
  })
})

describe('Qué publicaciones se leen', () => {
  it('las más recientes y las de más actividad; las que no tratan del negocio al final; y otras de reserva', () => {
    const links = Array.from({ length: 10 }, (_, i) => ({ url: `https://www.tiktok.com/@k/video/${7000000000000000000n + BigInt(i)}`, label: i === 0 ? 'Mira este truco de maquillaje para la fiesta de esta noche con amigas 1,2K' : `${[300, 200, 15000, 100, 9000, 50, 40, 30, 20, 10][i]}` }))
    const p = pickFromFeed(links, 'tiktok', 4, 'k')
    const chosen = p.filter((x) => !x.spare).map((x) => x.url.slice(-1))
    expect(chosen.slice(0, 2)).toEqual(['1', '2']) // recientes (la 0 no trata del negocio: va al final)
    expect(chosen.slice(2)).toEqual(['3', '4']) // las de más reproducciones de las demás (9 000 y 100), no la que no trata del negocio
    expect(p.filter((x) => x.spare).length).toBeGreaterThan(0)
  })
})

describe('Ritmo de publicación y publicaciones antiguas', () => {
  it('fecha de publicación en el enlace (Instagram y TikTok)', () => {
    expect(new Date(dateFromLink('https://www.instagram.com/cubakilos_oficial/p/DgOEO8QFTvF/')!).toISOString().slice(0, 10)).toBe('2026-11-26')
    const ts = Math.floor(Date.UTC(2026, 10, 30) / 1000)
    expect(dateFromLink(`https://www.tiktok.com/@k/video/${(BigInt(ts) << 32n) + 12345n}`)).toBe(ts * 1000)
    expect(dateFromLink('https://www.facebook.com/k/posts/pfbid1')).toBeNull()
  })
  it('cuenta las de los últimos 7 y 30 días; si toda la cuadrícula es de este mes, es como mínimo', () => {
    const now = Date.UTC(2026, 11, 5)
    const tt = (d: number) => ({ url: `https://www.tiktok.com/@k/video/${(BigInt(Math.floor((now - d * DAY) / 1000)) << 32n) + 1n}` })
    expect(cadenceOf([tt(1), tt(3), tt(10), tt(20), tt(40)], now)).toEqual({ at: now, d7: 2, d30: 4 })
    expect(cadenceOf([tt(1), tt(2), tt(5)], now)).toEqual({ at: now, d7: 3, d30: 3, capped: true })
  })
  it('una publicación fijada o de hace más de 60 días no es reciente', () => {
    const at = Date.UTC(2026, 11, 4)
    expect(isOldPost({ at, postedAt: at - 963 * DAY })).toBe(true)
    expect(isOldPost({ at, postedAt: at - 3 * DAY })).toBe(false)
    expect(isOldPost({ at, postedAt: null })).toBe(false)
  })
})
