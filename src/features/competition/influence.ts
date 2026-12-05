/**
 * Influencers en el análisis de la competencia:
 * 1. Colaboraciones de cada competidor sacadas de sus propias publicaciones (las cuentas que menciona o etiqueta),
 *    estén o no en tu lista: cuántos creadores, su audiencia y si esas publicaciones le rinden más que las habituales.
 * 2. Esa actividad suma en la amenaza del competidor.
 * 3. Lo que dicen los influencers de la competencia y de la marca (en las publicaciones leídas al medir su audiencia).
 * 4. Mapa por provincia: creadores de la marca y de cada competidor; dónde nadie trabaja con creadores locales.
 * 5. Influencers libres (no colaboran con nadie, buena audiencia, en tus provincias) y los que ya trabajan con la competencia.
 * 6. Avisos: un influencer con el que colaboras o que tienes contactado aparece con un competidor.
 */
import { normL } from '@/features/comments/text'
import { INACTIVE, LOW_ER, type Influencer, type InfStatus } from './influencers'
import { engagementOf, mentionsIn, type SocialNet, type SocialPost } from './social'
import type { Competitor } from './store'

const DAY = 864e5
export interface RivalCreator { handle: string; network: SocialNet; url: string; name: string; followers: number | null; provinces: string[]; posts: number; last: number | null; inList: boolean; status?: InfStatus; postUrl: string }
export interface InfluenceInfo {
  /** desde cuándo cuentan las colaboraciones «recientes» (90 días) */
  since: number
  byCompetitor: { who: string; pending?: boolean; creators: RivalCreator[]; posts30: number; audience: number; ratio: number | null }[]
  provinces: { province: string; brand: number; rivals: { who: string; n: number }[]; free: number }[]
  free: { name: string; url: string; network: string; followers: number | null; provinces: string[]; score: number; why: string }[]
  risky: { name: string; url: string; network: string; competitors: string[]; status: InfStatus }[]
  talk: { influencer: string; url: string; about: string; brand: boolean; tone: 'positivo' | 'negativo' | 'neutro'; text: string; at: number | null }[]
  alerts: { influencer: string; status: InfStatus; competitor: string; url: string; how: string }[]
  /** puntos de amenaza por competidor (y el motivo) */
  threat: Record<string, { points: number; bullet: string }>
}
const urlOf = (net: SocialNet, h: string) => (net === 'tiktok' ? `https://www.tiktok.com/@${h}` : net === 'instagram' ? `https://www.instagram.com/${h}/` : `https://www.facebook.com/${h}`)
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const flat = (x: string) => normL(x).replace(/[^a-z0-9._]/g, '')

export function buildInfluence(I: {
  comps: (Pick<Competitor, 'name' | 'aliases' | 'socials' | 'status'>)[]; posts: SocialPost[]; infs: Influencer[]; rejected?: Influencer[]
  provinces: readonly string[]; brandKeys: string[]; now?: number
}): InfluenceInfo {
  const now = I.now ?? Date.now(), since = now - 90 * DAY
  const own = new Set(I.comps.flatMap((c) => (c.socials || []).map((p) => flat(p.handle))))
  const bk = I.brandKeys.map((k) => k.replace(/[^a-z0-9]/g, '')).filter((k) => k.length >= 4)
  const find = (net: string, h: string) => [...I.infs, ...(I.rejected || [])].find((x) => flat(x.handle) === h && (x.network === net || x.alts?.some((a) => a.network === net && flat(a.handle) === h)))
    || [...I.infs, ...(I.rejected || [])].find((x) => x.alts?.some((a) => flat(a.handle) === h))
  const inList = new Set(I.infs.map((x) => x.id))
  /* 1. colaboraciones de cada competidor */
  const byCompetitor = I.comps.map((c) => {
    const mine = I.posts.filter((p) => p.source === 'perfil' && !p.referent && p.who === c.name)
    const mentionsOf = (p: SocialPost) => (p.mentions?.length ? p.mentions : mentionsIn(p.text)).map(flat).filter((h) => h.length >= 3 && !own.has(h) && !bk.some((k) => h.replace(/[^a-z0-9]/g, '').includes(k)))
    const collab = mine.filter((p) => mentionsOf(p).length)
    const creators = new Map<string, RivalCreator>()
    collab.forEach((p) => mentionsOf(p).forEach((h) => {
      const k = p.network + ':' + h, x = find(p.network, h), at = p.postedAt ?? p.at
      const cur = creators.get(k) || { handle: h, network: p.network, url: x?.url || urlOf(p.network, h), name: x?.name || '@' + h, followers: x?.followers ?? null, provinces: x?.provinces || [], posts: 0, last: null, inList: !!x && inList.has(x.id), ...(x && inList.has(x.id) ? { status: x.status } : {}), postUrl: p.url }
      cur.posts++
      if (!cur.last || at > cur.last) { cur.last = at; cur.postUrl = p.url }
      creators.set(k, cur)
    }))
    const list = [...creators.values()].sort((a, b) => (b.last || 0) - (a.last || 0))
    const recent = list.filter((x) => (x.last || 0) >= since)
    const ce = collab.map(engagementOf).filter((e) => e > 0), oe = mine.filter((p) => !collab.includes(p)).map(engagementOf).filter((e) => e > 0)
    const mc = median(ce), mo = median(oe)
    return { who: c.name, ...(c.status === 'pendiente' ? { pending: true } : {}), creators: list, posts30: collab.filter((p) => (p.postedAt ?? p.at) >= now - 30 * DAY).length,
      audience: recent.reduce((a, x) => a + (x.followers || 0), 0), ratio: ce.length >= 2 && oe.length >= 3 && mc && mo ? Math.round((mc / mo) * 10) / 10 : null }
  }).filter((x) => x.creators.length)
  /* 2. amenaza: creadores con colaboraciones recientes, con audiencia en tus provincias y si les rinden */
  const threat: InfluenceInfo['threat'] = {}
  byCompetitor.forEach((b) => {
    const recent = b.creators.filter((x) => (x.last || 0) >= since)
    if (!recent.length) return
    const local = recent.filter((x) => x.provinces.some((p) => I.provinces.includes(p))).length
    const points = Math.min(6, Math.min(4, Math.ceil(recent.length * 1.5)) + (local ? 1 : 0) + (b.ratio != null && b.ratio >= 1.5 ? 1 : 0))
    const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} M` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(n))
    threat[b.who] = { points, bullet: `Trabaja con ${recent.length} creador${recent.length === 1 ? '' : 'es'} (últimos 90 días: ${recent.slice(0, 3).map((x) => '@' + x.handle).join(', ')}${recent.length > 3 ? '…' : ''})${b.audience ? `, unos ${fmt(b.audience)} seguidores en total` : ''}${local ? `, ${local} con audiencia en tus provincias` : ''}${b.ratio != null ? `; sus colaboraciones rinden ×${String(b.ratio).replace('.', ',')} lo habitual` : ''}.` }
  })
  /* 5. los que ya trabajan con la competencia y los libres */
  const withRival = new Map<string, string[]>()
  I.infs.forEach((x) => {
    const hs = [x, ...(x.alts || [])].map((y) => flat(y.handle))
    const by = [...new Set([...byCompetitor.filter((b) => b.creators.some((c) => hs.includes(c.handle))).map((b) => b.who), ...(x.rivals || [])])]
    if (by.length) withRival.set(x.id, by)
  })
  const risky = I.infs.filter((x) => withRival.has(x.id) && x.status !== 'descartado').map((x) => ({ name: x.name, url: x.url, network: x.network, competitors: withRival.get(x.id)!, status: x.status }))
  const isFree = (x: Influencer) => x.status !== 'descartado' && x.status !== 'colaborando' && !withRival.has(x.id) && x.provinces.some((p) => I.provinces.includes(p)) && !x.quality?.flags.some((f) => f === LOW_ER || f === INACTIVE)
  const free = I.infs.filter(isFree).sort((a, b) => b.score - a.score).slice(0, 3).map((x) => ({ name: x.name, url: x.url, network: x.network, followers: x.followers, provinces: x.provinces.filter((p) => I.provinces.includes(p)), score: x.score,
    why: [x.quality?.er != null ? `${String(x.quality.er).replace('.', ',')} interacciones por cada 1000 seguidores` : '', x.quality && x.quality.local >= 0.5 ? 'habla de Cuba o de las provincias' : '', x.brandMention ? 'ya habla de la marca' : ''].filter(Boolean).join(' · ') }))
  /* 4. mapa por provincia */
  const provinces = I.provinces.map((p) => ({
    province: p,
    brand: I.infs.filter((x) => x.status === 'colaborando' && x.provinces.includes(p as never)).length,
    rivals: byCompetitor.map((b) => ({ who: b.who, n: b.creators.filter((x) => (x.last || 0) >= since && x.provinces.includes(p)).length })).filter((x) => x.n),
    free: I.infs.filter((x) => isFree(x) && x.provinces.includes(p as never)).length,
  }))
  /* 3. lo que dicen los influencers */
  const talk = I.infs.flatMap((x) => (x.quality?.about || []).map((a) => ({ influencer: x.name, url: a.url, about: a.who, brand: !!a.brand, tone: a.tone, text: a.text, at: a.at }))).slice(0, 20)
  /* 6. avisos: colaboras o contactaste con él y aparece con un competidor */
  const alerts: InfluenceInfo['alerts'] = []
  I.infs.filter((x) => x.status === 'colaborando' || x.status === 'contactado').forEach((x) => {
    const hs = [x, ...(x.alts || [])].map((y) => flat(y.handle))
    byCompetitor.forEach((b) => { const c = b.creators.find((y) => hs.includes(y.handle) && (y.last || 0) >= since); if (c) alerts.push({ influencer: x.name, status: x.status, competitor: b.who, url: c.postUrl, how: `${b.who} lo menciona en una publicación` }) })
    ;(x.quality?.about || []).filter((a) => !a.brand && (a.at ?? now) >= since).forEach((a) => { if (!alerts.some((y) => y.influencer === x.name && y.competitor === a.who)) alerts.push({ influencer: x.name, status: x.status, competitor: a.who, url: a.url, how: `nombra a ${a.who} en una publicación` }) })
  })
  return { since, byCompetitor, provinces, free, risky, talk, alerts, threat }
}
