/**
 * Catálogo completo de combos con datos reales (tools/capture-fixtures.mjs): mapa del sitio, página de cada combo,
 * provincia de cada combo, precio por libra en su moneda, historial de precios y combos de sus redes.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { applyDetails, comboChanges, comboFromPage, detailTargets, fromSitemap, logCombos, readComboPage, rememberPages, socialCombos, urlKey } from '@/features/competition/comboDetail'
import { MAX_COMBOS, provOfCombo, type Combo, type StoreProduct } from '@/features/competition/combos'
import { combosOf, resultPages } from '@/features/competition/websearch'

type Page = { url: string; title: string; text: string; ld: StoreProduct[] }
type Site = { id: string; name: string; url: string; store: string | null; products: StoreProduct[]; pages: Page[]; sitemaps: { url: string; text: string }[]; detail: Page[] }
const sites = (JSON.parse(gunzipSync(readFileSync('src/test/fixtures/competencia/sites.json.gz')).toString()).sites) as Site[]
const site = (n: string) => sites.find((s) => s.name === n)!
const combos = (s: Site) => combosOf(resultPages({ key: s.id, pages: s.pages.map((p) => ({ ...p, products: p.ld?.length ? p.ld : undefined })), store: s.store || undefined, products: s.products }))
const smap = (s: Site) => fromSitemap(s.sitemaps.map((x) => x.text).join('\n'), s.url)
const DAY = 864e5
const combo = (name: string, price: number, url = 'https://t.com/p/' + name.replace(/\W+/g, '-')): Combo => ({ name, price, currency: 'USD', weightLb: 10, items: [{ product: 'Pollo', qty: 10, unit: 'lb', brand: '' }, { product: 'Arroz', qty: 5, unit: 'lb', brand: '' }], perLb: price / 10, bestSeller: false, url })

describe('Mapa del sitio', () => {
  it('da las páginas de combos de las tiendas (productos y categorías) de su mismo sitio', () => {
    const r = smap(site('RAPID Multiservice'))
    expect(r.products.length).toBeGreaterThanOrEqual(20)
    expect(r.products.every((u) => /rapidmultiservice\.com/.test(u) && /combo|jaba|cesta|canasta|modulo/i.test(u))).toBe(true)
    expect(r.catalog.some((u) => /categoria-producto\/.*combos/.test(u))).toBe(true)
    expect(smap(site('La Family Shop')).products.some((u) => /\/producto\/combo-/.test(u))).toBe(true)
    // sin artículos del blog ni imágenes
    for (const s of sites) expect(smap(s).products.some((u) => /\/(blog|noticias?)\/|\.(jpe?g|png|webp)$/i.test(u)), s.name).toBe(false)
  })
  it('un índice de mapas lleva a los de productos y categorías', () => {
    const r = fromSitemap('https://t.com/post-sitemap.xml\nhttps://t.com/product-sitemap.xml\nhttps://t.com/product_cat-sitemap.xml\nhttps://otro.com/product-sitemap.xml', 'https://www.t.com/')
    expect(r.children).toEqual(['https://t.com/product-sitemap.xml', 'https://t.com/product_cat-sitemap.xml'])
  })
})

describe('Página de cada combo', () => {
  it('lee el combo de su propia página con su contenido y peso', () => {
    const d = site('RAPID Multiservice').detail.find((p) => /eym-11-combo-1-las-tunas/.test(p.url))!
    const c = comboFromPage(d)!
    expect(c).toMatchObject({ name: 'EYM Combo # 1 Las Tunas', price: 98.16, currency: 'USD', weightLb: 18 })
    expect(c.items.length).toBeGreaterThanOrEqual(5)
  })
  it('completa los combos del listado que no traen contenido (Esencial Pack) y les da precio por libra en euros', () => {
    const s = site('Esencial Pack')
    const list = combos(s)
    const rel = list.find((c) => c.name === 'Combo Relámpago')!
    expect(rel.weightLb).toBe(0)
    const memo = rememberPages({}, s.detail.map((p) => ({ url: p.url, ...readComboPage(p) })))
    const done = applyDetails(list, memo).find((c) => c.name === 'Combo Relámpago')!
    expect(done.weightLb).toBeGreaterThanOrEqual(10)
    expect(done.items.length).toBeGreaterThanOrEqual(4)
    expect(done.price).toBe(rel.price) // el precio del listado manda
    expect(done.perLb).toBeCloseTo(done.price / done.weightLb, 1)
    expect(done.currency).toBe('EUR')
  })
  it('una página con varios combos (listado por provincia) da todos', () => {
    const p = { url: 'https://t.com/combos-holguin', title: 'Combos para Holguín', text: 'Combo Básico\n$45.00\nPollo 5 lb, Arroz 5 lb\nCombo Familiar\n$89.99\nPollo 10 lb, Arroz 10 lb, Aceite 1 L', ld: [] }
    const r = readComboPage(p)
    expect((r.more || []).length).toBeGreaterThanOrEqual(2)
  })
  it('qué páginas leer: primero las de sus combos sin contenido, después las del mapa; no se repiten en 30 días', () => {
    const now = Date.UTC(2026, 11, 4)
    const bare = { ...combo('Combo A', 50, 'https://t.com/producto/combo-a/'), items: [] }
    const c = { url: 'https://t.com', combos: [bare, combo('Combo B', 60, 'https://t.com/producto/combo-b/')], comboUrls: ['https://t.com/combos-holguin', 'https://t.com/producto/combo-c/', 'https://t.com/producto/combo-b/'] }
    expect(detailTargets(c, 10, now)).toEqual(['https://t.com/producto/combo-a/', 'https://t.com/producto/combo-c/', 'https://t.com/combos-holguin'])
    const memo = rememberPages({}, [{ url: 'https://t.com/producto/combo-c/', c: combo('Combo C', 40) }], now - 5 * DAY)
    expect(detailTargets({ ...c, comboPages: memo }, 10, now)).not.toContain('https://t.com/producto/combo-c/')
    expect(detailTargets({ ...c, comboPages: memo }, 10, now + 40 * DAY)).toContain('https://t.com/producto/combo-c/')
  })
  it('añade los combos que solo están en su página (no en el listado)', () => {
    const memo = rememberPages({}, [{ url: 'https://t.com/producto/combo-c/', c: combo('Combo C', 40, 'https://t.com/producto/combo-c/') }])
    expect(applyDetails([combo('Combo A', 50)], memo).map((c) => c.name)).toEqual(['Combo A', 'Combo C'])
    expect(urlKey('https://www.t.com/producto/combo-c/?srsltid=x#a')).toBe('t.com/producto/combo-c')
  })
})

describe('Todo el catálogo y la provincia de cada combo', () => {
  it('se guardan más de 40 combos por competidor', () => {
    expect(MAX_COMBOS).toBeGreaterThan(40)
    expect(combos(site('La Jabalina')).length).toBeGreaterThan(40)
  })
  it('la provincia del nombre: los de La Habana o el occidente quedan fuera de la comparativa del oriente', () => {
    expect(provOfCombo('COMBO – La Jaba To Cuadrao (La Habana)')).toBe('La Habana')
    expect(provOfCombo('EYM Combo Familiar Granma')).toBe('Granma')
    expect(provOfCombo('COMBO – La Jabita de fiesta (Occidente – Centro)')).toBe('Occidente')
    expect(provOfCombo('Combo Familión')).toBeUndefined()
    expect(provOfCombo('Combo', 'https://rapidmultiservice.com/producto/eym-11-combo-1-las-tunas/')).toBe('Las Tunas')
    const jb = combos(site('La Jabalina'))
    expect(jb.filter((c) => c.prov === 'La Habana').every((c) => c.area === 'fuera')).toBe(true)
    const rp = combos(site('RAPID Multiservice'))
    expect(rp.filter((c) => c.prov === 'Las Tunas' || c.prov === 'Granma' || c.prov === 'Guantánamo').length).toBeGreaterThanOrEqual(5)
    expect(rp.filter((c) => c.prov === 'Las Tunas').some((c) => c.area === 'fuera')).toBe(false)
  })
  it('precio por libra también en euros', () => {
    const fs = combos(site('La Family Shop')).filter((c) => c.weightLb >= 3 && c.currency === 'EUR')
    expect(fs.length).toBeGreaterThan(0)
    expect(fs.every((c) => c.perLb != null)).toBe(true)
  })
  it('los combos de relojes y teclados no son de comida', () => {
    expect(site('Express Solutions Cuba').detail.map(comboFromPage).filter((c) => c && c.food !== false)).toEqual([])
  })
})

describe('Historial de precios', () => {
  const t0 = Date.UTC(2026, 10, 1)
  it('anota subidas, bajadas, nuevos y retirados (retirado si falta en dos lecturas)', () => {
    let log = logCombos([], [combo('Combo A', 50), combo('Combo B', 60), combo('Combo C', 70)], t0)
    log = logCombos(log, [combo('Combo A', 55), combo('Combo B', 58)], t0 + 10 * DAY)
    expect(log.find((e) => e.name === 'Combo C')!.gone).toBeUndefined() // una lectura sin él: aún no
    log = logCombos(log, [combo('Combo A', 55), combo('Combo B', 58), combo('Combo D', 40)], t0 + 20 * DAY)
    const ch = comboChanges(log, t0 + 5 * DAY)
    expect(ch.map((x) => [x.kind, x.name, x.from, x.to])).toEqual([['sube', 'Combo A', 50, 55], ['baja', 'Combo B', 60, 58], ['nuevo', 'Combo D', undefined, 40], ['retirado', 'Combo C', 70, undefined]])
  })
  it('la primera lectura no cuenta todo como nuevo y una lectura vacía no retira nada', () => {
    const log = logCombos([], [combo('Combo A', 50)], t0)
    expect(comboChanges(log, t0 - DAY)).toEqual([])
    expect(logCombos(log, [], t0 + 5 * DAY)).toEqual(log)
  })
  it('vuelve a aparecer: deja de estar retirado', () => {
    let log = logCombos([], [combo('Combo A', 50), combo('Combo B', 60)], t0)
    log = logCombos(log, [combo('Combo A', 50)], t0 + DAY)
    log = logCombos(log, [combo('Combo A', 50)], t0 + 2 * DAY)
    expect(log.find((e) => e.name === 'Combo B')!.gone).toBe(t0 + 2 * DAY)
    log = logCombos(log, [combo('Combo A', 50), combo('Combo B', 60)], t0 + 3 * DAY)
    expect(log.find((e) => e.name === 'Combo B')!.gone).toBeUndefined()
  })
})

describe('Sitio bloqueado: combos de sus redes', () => {
  it('toma los combos con precio de sus propias publicaciones', () => {
    const posts = [
      { url: 'https://facebook.com/x/posts/1', who: 'DimeCuba', source: 'perfil', text: '🔥 Combo Familiar $89.99\nPollo 10 lb, Arroz 5 lb, Aceite 1 L' },
      { url: 'https://facebook.com/x/posts/2', who: 'Otro', source: 'perfil', text: 'Combo Barato $20\nPollo 5 lb, Arroz 5 lb' },
    ]
    const cs = socialCombos(posts, 'DimeCuba')
    expect(cs.map((c) => [c.name, c.price, c.src])).toEqual([['Combo Familiar', 89.99, 'redes']])
  })
})
