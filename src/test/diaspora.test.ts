/**
 * El sitio de la marca visto por la diáspora, con datos reales (tu sitio y los de la competencia capturados):
 * señales, mejoras priorizadas, mapa de la diáspora, Google, Google Analytics y seguimiento de las mejoras.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { upcomingEvents } from '@/features/competition/calendar'
import { buildDiaspora, diaSignals, diasporaMap, diasporaQueries, DIA_ITEMS, parseGaCsv, serpRows, trackSiteTasks } from '@/features/competition/diaspora'
import type { SiteAudit } from '@/features/competition/siteAudit'
import type { Competitor } from '@/features/competition/store'
import { combosOf, resultPages } from '@/features/competition/websearch'

type Site = { id: string; name: string; url: string; store: string | null; products: never[]; pages: { url: string; title: string; text: string; ld: never[] }[]; audit: SiteAudit | null }
const sites = JSON.parse(gunzipSync(readFileSync('src/test/fixtures/competencia/sites.json.gz')).toString()).sites as Site[]
const exp = JSON.parse(gunzipSync(readFileSync('src/test/fixtures/competencia/export.json.gz')).toString()).competition as { brand: { payments: string[]; deliveryHours: number }; competitors: Competitor[] }
const now = Date.UTC(2026, 11, 5)
const sig = (s: Site, pays: string[]) => { const ps = resultPages({ key: s.id, pages: s.pages.map((p) => ({ ...p, products: p.ld?.length ? p.ld : undefined })), store: s.store || undefined, products: s.products }); return diaSignals(ps, s.audit, pays, combosOf(ps).length, now) }
const brandSite = sites.find((s) => s.id === 'brand')!
const B = sig(brandSite, exp.brand.payments)
const comps = exp.competitors.filter((c) => c.status === 'confirmado').map((c) => { const s = sites.find((x) => x.id === c.id); return s ? { ...c, dia: sig(s, c.payments) } : c })

describe('Señales del sitio para el comprador de fuera', () => {
  it('kanasta24.com: catálogo con precios sin iniciar sesión, euros, versión en inglés; sin Zelle ni Bizum ni reseñas', () => {
    expect(B.loginWall).toBe(false)
    expect(B.prices).toBe(true)
    expect(B.currencies).toContain('EUR')
    expect(B.english).toBe(true)
    const miss = DIA_ITEMS.filter((x) => !x.has(B)).map((x) => x.id)
    expect(miss).toEqual(expect.arrayContaining(['zelle', 'bizum', 'resenas', 'redes']))
  })
  it('un catálogo que manda a «entrar» y no muestra combos con precio sí es una barrera', () => {
    const s = diaSignals([{ url: 'https://t.com/', title: 'Tienda', text: 'Bienvenido' }, { url: 'https://t.com/web/login?redirect=/shop/category/combos', title: 'Entrar', text: 'Correo Contraseña' }], null, [], 0)
    expect(s.loginWall).toBe(true)
  })
  it('La Family Shop le habla al comprador de España (euros y Bizum)', () => {
    const lf = comps.find((c) => c.name === 'La Family Shop')!.dia!
    expect(lf.currencies).toContain('EUR')
    expect(lf.pays.some((p) => /bizum/i.test(p))).toBe(true)
  })
})

describe('Mapa de la diáspora y Google', () => {
  it('España y EE. UU., por la moneda y los pagos de la competencia', () => {
    const m = diasporaMap({ comps, texts: ['Desde Miami le mando a mi mamá en Holguín', 'Saludos desde Madrid'], influencers: [] })
    expect(m.map((x) => x.country).slice(0, 2).sort()).toEqual(['EE. UU.', 'España'])
    expect(m.find((x) => x.country === 'España')!.sources.competencia).toBeGreaterThanOrEqual(4)
  })
  it('Google Analytics pesa más que todo lo demás', () => {
    const m = diasporaMap({ comps, texts: [], influencers: [], analytics: [{ country: 'México', users: 900, sessions: 1000, conversions: 10, revenue: 0 }, { country: 'Cuba', users: 5, sessions: 5, conversions: 0, revenue: 0 }] })
    expect(m[0].country).toBe('México')
  })
  it('búsquedas por país y provincia, y la posición de cada sitio', () => {
    const qs = diasporaQueries(['España', 'EE. UU.'], ['Holguín'])
    expect(qs.map((x) => x.q)).toContain('enviar comida a Cuba desde España')
    const rows = serpRows(qs.slice(0, 1), [{ query: qs[0].q, pos: 0, url: 'https://lafamilyshop.com/x' }, { query: qs[0].q, pos: 1, url: 'https://www.kanasta24.com/' }], 'https://kanasta24.com', comps)
    expect(rows[0]).toMatchObject({ brand: 2, rivals: [{ name: 'La Family Shop', pos: 1 }] })
  })
})

describe('Mejoras priorizadas y textos', () => {
  const D = buildDiaspora({ brand: 'Kanasta24', brandUrl: 'https://kanasta24.com', brandDia: B, brandPays: exp.brand.payments, deliveryHours: exp.brand.deliveryHours, provs: ['Holguín', 'Granma'], comps, texts: [], influencers: [], events: upcomingEvents(now, 60, 120, 'Kanasta24'), now })
  it('lista ordenada con el ejemplo de quien lo hace y lo que solo se ve al pagar marcado para comprobar', () => {
    expect(D.checklist.length).toBeGreaterThan(5)
    expect(D.checklist[0].priority).toBeGreaterThanOrEqual(D.checklist[D.checklist.length - 1].priority)
    const z = D.checklist.find((x) => x.id === 'zelle')!
    expect(z.examples.length).toBeGreaterThan(0)
    expect(D.checklist.find((x) => x.id === 'seguimiento')?.verify).toBe(true)
    // con Nochebuena cerca, la fecha en la portada entra en la lista
    expect(D.checklist.some((x) => x.id === 'temporada')).toBe(true)
  })
  it('puntuación por aspecto frente a la mediana y textos para el sitio con la fecha y los pagos', () => {
    expect(D.areas.map((a) => a.area)).toContain('Pago y moneda')
    expect(D.texts.h1).toMatch(/desde Estados Unidos y España|desde España y Estados Unidos/)
    expect(D.texts.banner).toMatch(/Nochebuena/)
    expect(D.texts.faq[0].a).toMatch(/Aún sin Bizum/)
  })
})

describe('Google Analytics y seguimiento de las mejoras', () => {
  it('lee el CSV de Google Analytics 4 en español y en inglés', () => {
    const es = parseGaCsv('# ----------------------------------------\n# Fecha de inicio: 20261101\n# Fecha de finalización: 20261130\n\nPaís,Usuarios activos,Sesiones,Eventos clave,Ingresos totales\nEstados Unidos,"1.234",1.500,30,"1.200,50"\nEspaña,400,520,9,300\nCuba,50,60,0,0\nTotal,1684,2080,39,1500\n')!
    expect(es).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })
    expect(es.rows.map((r) => [r.country, r.sessions, r.conversions])).toEqual([['EE. UU.', 1500, 30], ['España', 520, 9], ['Cuba', 60, 0]])
    expect(es.rows[0].revenue).toBe(1200.5)
    const en = parseGaCsv('# Start date: 20261001\n# End date: 20261031\nCountry,Users,Sessions,Key events\nUnited States,"1,100","1,300",20\nSpain,300,350,4\n')!
    expect(en.rows.map((r) => [r.country, r.sessions])).toEqual([['EE. UU.', 1300], ['España', 350]])
    expect(parseGaCsv('a,b\n1,2')).toBeNull()
  })
  it('las mejoras pendientes se marcan solas como hechas cuando el sitio las cumple', () => {
    let t = trackSiteTasks([], [{ id: 'zelle', label: 'Zelle', area: 'Pago y moneda', action: 'x' }, { id: 'resenas', label: 'Reseñas', area: 'Confianza a distancia', action: 'y' }], [], now)
    expect(t.map((x) => x.status)).toEqual(['pendiente', 'pendiente'])
    t = trackSiteTasks(t, [{ id: 'resenas', label: 'Reseñas', area: 'Confianza a distancia', action: 'y' }], ['zelle'], now + 864e5)
    expect(t.find((x) => x.id === 'zelle')).toMatchObject({ status: 'hecha', auto: true, doneAt: now + 864e5 })
    expect(t.find((x) => x.id === 'resenas')!.status).toBe('pendiente')
  })
  it('el informe compara las visitas por país con la importación anterior', () => {
    const a1 = { at: 1, rows: [{ country: 'España', users: 0, sessions: 100, conversions: 1, revenue: 0 }] }
    const a2 = { at: 2, rows: [{ country: 'España', users: 0, sessions: 150, conversions: 3, revenue: 0 }] }
    const D = buildDiaspora({ brand: 'K', brandUrl: '', brandDia: B, brandPays: [], deliveryHours: 0, provs: [], comps: [], texts: [], influencers: [], events: [], analytics: [a1, a2], now })
    expect(D.analytics!.byCountry[0]).toMatchObject({ country: 'España', share: 100, conv: 2, change: 50 })
  })
})
