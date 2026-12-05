/**
 * Plan de contenidos: contexto del mes en Cuba, ventajas reales (y lo que corregir), qué funciona, mejor momento,
 * publicaciones listas con los datos de la marca y seguimiento de las propuestas.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { CombosInfo, CompRow } from '@/features/competition/analyze'
import { upcomingEvents } from '@/features/competition/calendar'
import { validCombo } from '@/features/competition/combos'
import { advantagesOf, bestTimes, brandBaseline, havana, monthContext, proposalResults, readyPosts, trackProposals, whatWorks } from '@/features/competition/contentPlan'
import type { SocialPost } from '@/features/competition/social'
import type { BrandProfile, Competitor } from '@/features/competition/store'

const exp = JSON.parse(gunzipSync(readFileSync('src/test/fixtures/competencia/export.json.gz')).toString()).competition as { brand: BrandProfile; competitors: Competitor[] }
const now = Date.UTC(2026, 11, 5, 15), DAY = 864e5
const provs = ['Las Tunas', 'Granma', 'Holguín', 'Santiago de Cuba', 'Guantánamo'] as const
const row = (c: Competitor): CompRow => ({ name: c.name, kind: 'competidor', threat: 0, provinces: c.provinces.filter((p) => (provs as readonly string[]).includes(p)).length, payments: c.payments, zelle: c.payments.includes('Zelle'), hours: c.deliveryHours || 0, minPrice: null, rating: null, publicPrices: true })
const rows = exp.competitors.filter((c) => c.status === 'confirmado').map(row)
const brandCombo = (exp.brand.combos || []).filter(validCombo).sort((a, b) => a.price - b.price)[0]
const combosInfo = { cheapest: [{ who: 'Kanasta24', kind: 'marca', combos: 1, combo: brandCombo }], medianMin: 45 } as unknown as CombosInfo
const isB = (w: string) => w === 'Kanasta24'
const post = (who: string, dyn: SocialPost['dynamics'], likes: number, k: number, at = now - 3 * DAY, text = 'Combo navideño'): SocialPost => ({ url: `https://www.instagram.com/p/${who}${k}/`, network: 'instagram', who, text, dynamics: dyn, reactions: likes, comments: 0, shares: null, views: null, reach: likes, source: 'perfil', at: now, postedAt: at, account: who })

describe('Contexto del mes en Cuba', () => {
  it('diciembre: San Lázaro, Nochebuena con cerdo asado y Fin de año; y lo que hay que cuidar', () => {
    const m = monthContext(now)
    expect(m.name).toBe('diciembre')
    expect(m.themes.join(' ')).toMatch(/Nochebuena/)
    expect(m.products.join(' ')).toMatch(/cerdo/)
    expect(m.cautions.join(' ')).toMatch(/último día para pedir/)
    expect(monthContext(Date.UTC(2026, 6, 10)).themes.join(' ')).toMatch(/apagones/)
  })
})

describe('Mensaje con ventajas reales', () => {
  const r = advantagesOf('Kanasta24', exp.brand, rows, combosInfo, provs)
  it('no destaca el plazo de 5 días (más lento que la competencia): va a «a corregir»', () => {
    expect(r.message).not.toMatch(/5 días/)
    expect(r.fixes.map((f) => f.issue).join(' ')).toMatch(/plazo de entrega \(5 días\)/)
  })
  it('las tarjetas no son una ventaja; Zelle, si la competencia lo tiene y la marca no, a corregir', () => {
    expect(r.message).not.toMatch(/Visa|American Express/)
    expect(r.fixes.some((f) => /Zelle/.test(f.issue))).toBe(rows.filter((x) => x.zelle).length / rows.length >= 0.3)
  })
  it('el combo de entrada más barato que la mediana sí se destaca', () => {
    expect(r.advantages.map((a) => a.claim).join(' ')).toMatch(/combos desde/)
    expect(r.message).toMatch(/^Kanasta24: .*combos desde/)
  })
})

describe('Qué funciona, la marca en redes y el mejor momento', () => {
  // dos cuentas: en cada una, las publicaciones de información útil rinden el doble que las demás
  const sector = ['A', 'B'].flatMap((w, j) => [
    post(w, ['informativo'], 200, 1 + j * 10), post(w, ['informativo'], 220, 2 + j * 10), post(w, ['oferta'], 100, 3 + j * 10), post(w, ['oferta'], 90, 4 + j * 10), post(w, ['familia'], 110, 5 + j * 10),
  ])
  const brand = [post('Kanasta24', ['oferta'], 10, 90), post('Kanasta24', ['oferta'], 12, 91), post('Kanasta24', ['informativo'], 30, 92)]
  it('ordena las dinámicas por rendimiento frente a lo habitual de cada cuenta, con ejemplo y lo que hace la marca', () => {
    const w = whatWorks([...sector, ...brand], isB, 3, now)
    expect(w.dynamics.map((d) => d.key)).toEqual(['informativo', 'oferta'])
    expect(w.dynamics[0].lift).toBeGreaterThan(1.5)
    expect(w.dynamics[0].example?.who).toBeTruthy()
    expect(w.dynamics[0]).toMatchObject({ brandPosts: 1 })
  })
  it('punto de partida de la marca: su ritmo frente al de la competencia', () => {
    const b = brandBaseline([...sector, ...brand], isB, 1, 4)!
    expect(b.posts).toBe(3)
    expect(b.notes.join(' ')).toMatch(/Publicas unas 1 veces por semana; la competencia, 4/)
  })
  it('mejor día y franja en hora de Cuba', () => {
    expect(havana(Date.UTC(2026, 11, 8, 1))).toEqual({ day: 'lunes', hour: 20 }) // martes 01:00 UTC = lunes 20:00 en La Habana
    const at = (d: number, h: number) => Date.UTC(2026, 10, d, h + 5) // hora de Cuba (UTC−5)
    const ps = [
      ...[1, 8, 15].map((d, k) => post('A', [], 300, 100 + k, at(d + 1, 20))), // lunes por la noche: el triple
      ...[3, 10, 17, 24].map((d, k) => post('A', [], 100, 110 + k, at(d, 9))),
    ].map((p) => ({ ...p, postedAt: p.postedAt! + 1000 }))
    const t = bestTimes(ps)
    expect(t[0]).toMatchObject({ network: 'Instagram', day: 'lunes', slot: 'noche (18–24 h)' })
  })
})

describe('Publicaciones listas y seguimiento', () => {
  const events = upcomingEvents(now, 60, exp.brand.deliveryHours, 'Kanasta24')
  const ready = readyPosts({ brand: 'Kanasta24', bp: exp.brand, provs, events, month: monthContext(now), works: [], times: [], advantages: [], ambassadors: [], unanswered: ['Moa'], now })
  it('la primera es la campaña de la fecha próxima, con un combo real de la marca y el último día para pedir', () => {
    expect(ready[0].title).toMatch(/Nochebuena|San Lázaro|Fin de año/)
    expect(ready[0].text).toMatch(/Pide antes del/)
    expect(ready[0].text).not.toMatch(/\[/)
  })
  it('los combos de la marca con su contenido y precio, sin huecos', () => {
    const c = ready.find((r) => r.title === 'Nuestros combos con precio')!
    expect(c.text).toMatch(/USD/)
    expect(c.text).not.toMatch(/\[/)
    expect(ready.some((r) => /^Diciembre en Cuba/.test(r.title))).toBe(true)
  })
  it('detecta la propuesta publicada en las redes de la marca y mide su resultado', () => {
    let recs = trackProposals([], ready, [], isB, now)
    expect(recs.every((x) => x.status === 'pendiente')).toBe(true)
    const camp = ready[0]
    const published = { ...post('Kanasta24', ['fecha'], 60, 99, now + DAY), text: camp.text.replace(/«|»/g, '') }
    const others = [post('Kanasta24', ['oferta'], 20, 97), post('Kanasta24', ['oferta'], 30, 98)]
    recs = trackProposals(recs, ready, [published, ...others], isB, now + 2 * DAY)
    const r = recs.find((x) => x.id === camp.id)!
    expect(r).toMatchObject({ status: 'publicada', auto: true, url: published.url })
    const res = proposalResults(recs, [published, ...others], isB)
    expect(res[0].lift).toBe(2) // 60 frente a 30 de mediana
  })
})

describe('La campaña y el calendario van con el momento', () => {
  it('la campaña es la fecha de regalo (Nochebuena), no una fecha religiosa (San Lázaro)', async () => {
    const { campaignOf, monthTheme } = await import('@/features/competition/strategy')
    const ev = upcomingEvents(now, 60, 120, 'K')
    expect(ev[0].key).toBe('sanlazaro')
    expect(campaignOf(ev, now)?.key).toBe('nochebuena')
    expect(monthTheme(monthContext(now), campaignOf(ev, now))).toMatch(/Fin de año/)
  })
  it('el calendario pone cada red en su mejor día y avisa de la franja', async () => {
    const { buildRegionalContent } = await import('@/features/competition/strategy')
    const g = buildRegionalContent({ brand: 'K', provs: ['Holguín'], bp: exp.brand, comps: [], threats: [], comparison: [], combos: null, provinceRows: [], coverageQs: [], social: { total: 0, posPct: 0, negPct: 0, improve: [] },
      fieldDigital: { rows: [], opportunities: [] }, times: [{ network: 'TikTok', day: 'martes', slot: 'noche (18–24 h)', dayLift: 1.5, slotLift: 1.4, n: 9 }], month: monthContext(now), events: upcomingEvents(now, 60, 120, 'K'), now })
    const tue = g.calendar.find((c) => c.day === 'Martes')!
    expect(tue.network).toMatch(/TikTok/)
    expect(tue.content).toMatch(/mejor franja: noche/)
    expect(g.calendar.some((c) => /Nochebuena/.test(c.content))).toBe(true)
    expect(g.calendar.some((c) => /San Lázaro/.test(c.content))).toBe(false)
  })
})
