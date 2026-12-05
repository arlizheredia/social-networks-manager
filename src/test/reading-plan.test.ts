import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { structuredCombos, type StoreProduct } from '@/features/competition/combos'
import { budget, gapsOf, isDue, markRead, planFor, setPlanOff, withDiag } from '@/features/competition/plan'
import { profilesFrom, siteProfiles } from '@/features/competition/social'
import { commitCompetitors, newCompetitor, useCompetition, type Competitor } from '@/features/competition/store'
import { combosOf, resultPages, siteDiag, siteQueries } from '@/features/competition/websearch'

/* ldProducts de la extensión, cargada tal cual del archivo (con su ayudante ent) */
const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (start: string, end: string) => { const i = src.indexOf(start); return src.slice(i, src.indexOf(end, i)) }
const ldProducts = new Function(`${grab('const ent =', 'function b64')}\n${grab('function ldProducts', 'async function storeProducts')}\nreturn ldProducts`)() as (h: string, u: string) => StoreProduct[]

const comp = (x: Partial<Competitor> = {}) => newCompetitor(x.name || 'Tienda Uno', { status: 'confirmado', url: 'https://tiendauno.com', ...x }) as Competitor
const DAY = 864e5

describe('Datos estructurados de las tiendas', () => {
  it('la extensión lee los productos del JSON-LD (Product, @graph, AggregateOffer)', () => {
    const html = `<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product","name":"Combo Cárnico 10 lb","description":"Pollo 5 lb, Cerdo 5 lb","offers":{"@type":"Offer","price":"54.99","priceCurrency":"USD"}},{"@type":"Organization","name":"X"}]}</script>
      <script type="application/ld+json">[{"@type":"Product","name":"Combo Básico","offers":{"@type":"AggregateOffer","lowPrice":30,"priceCurrency":"usd"}}]</script>`
    const ps = ldProducts(html, 'https://t.com/combos/')
    expect(ps.map((p) => [p.name, p.price, p.currency])).toEqual([['Combo Cárnico 10 lb', 54.99, 'USD'], ['Combo Básico', 30, 'USD']])
  })
  it('convierte los productos en combos con contenido, peso y precio por libra; descarta lo que no es combo', () => {
    const cs = structuredCombos([
      { name: 'Combo Cárnico', price: 60, currency: 'USD', url: 'https://t.com/p/1', desc: 'Contiene:\nPollo 5 lb\nCerdo 5 lb\nArroz 5 lb' },
      { name: 'Aceite Ybarra 1 L', price: 6, currency: 'USD', url: 'https://t.com/p/2' },
      { name: 'Amanecer Feliz', price: 40, currency: 'USD', url: 'https://t.com/p/3', cats: ['Combos de comida'] },
      { name: 'Combo de aseo', price: 25, currency: 'USD', url: 'https://t.com/p/4' },
    ])
    expect(cs.map((c) => c.name)).toEqual(['Combo Cárnico', 'Amanecer Feliz', 'Combo de aseo'])
    expect(cs[0]).toMatchObject({ price: 60, weightLb: 15, perLb: 4 })
    expect(cs[0].items.map((i) => i.product)).toEqual(['Pollo', 'Cerdo', 'Arroz'])
    expect(cs[2].food).toBe(false)
  })
  it('los combos del catálogo mandan sobre los leídos en el texto (mismo nombre, otro precio)', () => {
    const pages = resultPages({ key: 'x', pages: [{ url: 'https://t.com/combos/', title: 'Combos', text: 'Combo Cárnico\n$65.00\nAñadir' }], store: 'woocommerce', products: [{ name: 'Combo Cárnico', price: 60, currency: 'USD', url: 'https://t.com/p/1' }] })
    const cs = combosOf(pages)
    expect(cs.filter((c) => /cárnico/i.test(c.name)).map((c) => c.price)).toEqual([60])
  })
})

describe('Plan de lectura por competidor', () => {
  const now = Date.UTC(2026, 11, 4)
  it('datos que faltan (lo corregido a mano no cuenta)', () => {
    const c = comp({ payments: [], combos: [], manual: ['payments'] })
    expect(gapsOf(c)).toContain('combos')
    expect(gapsOf(c)).not.toContain('payments')
    expect(gapsOf(c, 0)).toContain('posts')
  })
  it('con datos que faltan se relee antes; con la ficha completa, según su frecuencia', () => {
    const missing = markRead(comp({ combos: [] }), ['site'], now - 3 * DAY)
    expect(isDue(missing, 'site', now)).toBe(true)
    const full = markRead(comp({ payments: ['Zelle'], provinces: ['Holguín'], deliveryHours: 48, prices: [{ product: 'x', price: 1, currency: 'USD', note: '' }], combos: [{ name: 'Combo', price: 30, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: '' }] }), ['site'], now - 3 * DAY)
    expect(isDue(full, 'site', now)).toBe(false)
    expect(isDue(full, 'site', now + 5 * DAY)).toBe(true)
  })
  it('elige primero a quien le faltan más datos y después al que hace más que no se lee', () => {
    const a = markRead(comp({ name: 'A', payments: ['Zelle'], provinces: ['Holguín'], deliveryHours: 24 }), ['site'], now - 10 * DAY)
    const b = markRead(comp({ name: 'B' }), ['site'], now - 3 * DAY)
    const c = comp({ name: 'C', status: 'pendiente' })
    expect(planFor([a, b, c], 'site', 2, now).map((x) => x.name)).toEqual(['B', 'A'])
  })
  it('el diagnóstico guarda el último paso de cada tipo', () => {
    let c = withDiag(comp(), [{ key: 'site', status: 'error', note: 'x' }], 1)
    c = withDiag(c, [{ key: 'site', status: 'ok', note: 'y' }, { key: 'combos', status: 'vacio', note: 'z' }], 2)
    expect(c.diag!.map((d) => [d.key, d.status])).toEqual([['site', 'ok'], ['combos', 'vacio']])
  })
  it('modo pruebas: todo toca y sin tiempo máximo', () => {
    const full = markRead(comp({ payments: ['Zelle'], provinces: ['Holguín'], deliveryHours: 48 }), ['site', 'deep', 'siteSearch'], now)
    setPlanOff(true)
    try {
      expect(isDue(full, 'site', now)).toBe(true)
      expect(isDue(full, 'siteSearch', now)).toBe(true)
      expect(budget(0, Date.now() - 1000).over(5000)).toBe(false)
    } finally { setPlanOff(false) }
    expect(isDue(full, 'site', now)).toBe(false)
    expect(localStorage.getItem('snm.plan.off')).toBeNull()
  })
  it('tiempo máximo de la actualización', () => {
    const b = budget(1000, Date.now())
    expect(b.over()).toBe(false)
    expect(b.over(5000)).toBe(true)
  })
  it('diagnóstico de la lectura del sitio', () => {
    const c = comp()
    expect(siteDiag(c, undefined, true)[0]).toMatchObject({ key: 'site', status: 'error' })
    const d = siteDiag(c, { key: 'k', pages: [{ url: 'https://tiendauno.com/', title: 'Inicio', text: 'Bienvenidos' }], store: 'shopify', products: [{ name: 'Combo Pollo 10 lb', price: 40, currency: 'USD', url: '' }] }, true)
    expect(d.map((x) => [x.key, x.status])).toEqual([['site', 'ok'], ['catalog', 'ok'], ['combos', 'ok'], ['faq', 'vacio']])
  })
})

describe('Búsquedas dentro de su sitio', () => {
  it('solo para lo que falta y con su dominio', () => {
    expect(siteQueries(comp({ url: 'https://www.tiendauno.com/', combos: [], payments: [] })).map((x) => x.q)).toEqual(['site:tiendauno.com combos', 'site:tiendauno.com preguntas frecuentes OR formas de pago OR envíos'])
    expect(siteQueries(comp({ payments: ['Zelle'], combos: [{ name: 'Combo', price: 1, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: '' }] }))).toEqual([])
    expect(siteQueries(comp({ url: 'https://facebook.com/tienda' }))).toEqual([])
  })
})

describe('Cuentas en redes por confirmar', () => {
  it('la enlazada desde su sitio queda confirmada y sustituye a la de Google sin confirmar', () => {
    const c = comp({ name: 'Tienda Uno', socials: [{ network: 'instagram', url: 'https://www.instagram.com/otra_tienda/', handle: 'otra_tienda', followers: null, source: 'google', confirmed: false }] })
    const out = siteProfiles(c, ['https://www.instagram.com/tiendauno/'])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ handle: 'tiendauno', source: 'sitio', confirmed: true })
  })
  it('la indicada por el usuario queda confirmada', () => {
    expect(profilesFrom(['https://www.tiktok.com/@tiendauno'])[0]).toMatchObject({ source: 'usuario', confirmed: true })
  })
  it('lo que el usuario confirma o descarta mientras se busca se conserva', () => {
    const g = { network: 'facebook' as const, url: 'https://www.facebook.com/tiendauno', handle: 'tiendauno', followers: null, source: 'google' as const, confirmed: false }
    const g2 = { ...g, network: 'instagram' as const, url: 'https://www.instagram.com/tiendauno/' }
    const base = [comp({ id: 'c1', socials: [g, g2] })]
    useCompetition.setState({ competitors: [comp({ id: 'c1', socials: [{ ...g, confirmed: true }], socialsRejected: [g2.url] })] })
    commitCompetitors([comp({ id: 'c1', socials: [g, g2] })], base)
    const c = useCompetition.getState().competitors.find((x) => x.id === 'c1')!
    expect(c.socials!.map((p) => [p.network, p.confirmed])).toEqual([['facebook', true]])
    expect(c.socialsRejected).toEqual([g2.url])
  })
})
