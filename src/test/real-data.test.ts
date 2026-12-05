/**
 * Pruebas con datos reales de la sección Competencia (exportación del 5/12/2026 y páginas de los sitios de los
 * competidores capturadas con tools/capture-fixtures.mjs). Cubren los fallos que se vieron en esos datos: nombres de
 * combos que eran frases o líneas de la página, combos de artículos del blog, precios sueltos, formas de pago leídas
 * del selector de moneda, plazos de entrega de las recargas y publicaciones que no eran del competidor.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { profileFromSite } from '@/features/competition/brandsite'
import { badComboName, cleanProductName, validCombo, type Combo, type StoreProduct } from '@/features/competition/combos'
import { isProductName, paymentsIn } from '@/features/competition/data'
import { isDue, markRead, pagesSig, planFor, lastRead } from '@/features/competition/plan'
import { ownPosts, type SocialPost } from '@/features/competition/social'
import { newCompetitor, type Competitor } from '@/features/competition/store'
import { combosOf, resultPages } from '@/features/competition/websearch'

const gz = (f: string) => JSON.parse(gunzipSync(readFileSync(`src/test/fixtures/competencia/${f}`)).toString())
const exp = gz('export.json.gz').competition as { competitors: Competitor[]; socialPosts: { posts: SocialPost[] } }
type Site = { id: string; name: string; url: string; store: string | null; products: StoreProduct[]; pages: { url: string; title: string; text: string; ld: StoreProduct[] }[] }
const sites = gz('sites.json.gz').sites as Site[]
const byName = (n: string) => exp.competitors.find((c) => c.name === n)!
const site = (n: string) => sites.find((s) => s.name === n)!
const pagesOf = (s: Site) => resultPages({ key: s.id, pages: s.pages.map((p) => ({ ...p, products: p.ld?.length ? p.ld : undefined })), store: s.store || undefined, products: s.products })
const names = (cs: Combo[]) => cs.map((c) => c.name)
const DAY = 864e5

describe('Combos guardados en la exportación', () => {
  it('se descartan las frases, las líneas de la página y lo leído de artículos', () => {
    const all = exp.competitors.flatMap((c) => c.combos || [])
    const kept = names(all.filter(validCombo))
    for (const junk of ['Hay existencias', 'Ver combos', '3 a 10 días', 'Pinar del Río a Sancti Spíritus', 'Cuándo conviene el combo', 'Combo es un paquete cerrado',
      'Paquete llega al almacén.', 'Artemisa La Habana Mayabeque', 'Plazo no indicado en la ficha; puede variar según la zona', 'Según provincia y municipio', 'Regalo de bienvenida',
      'Cuartos de Pollo (paquete 10lb)', '2 Pomos de Aceite 1 Lt', '1 Café La Llave 284 g', 'Paquete de Arroz Premuim White 5 lb']) expect(kept).not.toContain(junk)
    expect(kept.some((n) => /^ver detalles/i.test(n))).toBe(false)
    // los de verdad se quedan
    for (const ok of ['Combo Familiar', 'Combo Criollo', 'Combo Res Express', 'Combo Premium Variado', 'Combos Asere']) expect(kept).toContain(ok)
  })
  it('el combo más barato del mercado ya no sale de un artículo de DimeCuba', () => {
    const food = exp.competitors.flatMap((c) => c.combos || []).filter(validCombo).filter((c) => c.currency === 'USD')
    const min = food.reduce((a, c) => (c.price < a.price ? c : a))
    expect(min.price).toBeGreaterThanOrEqual(5)
    expect(min.url || '').not.toMatch(/\/(blog|revista|noticias?)\//)
  })
  it('nombres que no son de combo', () => {
    expect(badComboName('Hay existencias')).toBe(true)
    expect(badComboName('3 a 10 días hábiles desde la compra')).toBe(true)
    expect(badComboName('Combo te quita la decisión de qué elegir.')).toBe(true)
    expect(badComboName('Combo A')).toBe(false)
    expect(badComboName('Combo Explosión de Ahorra')).toBe(false)
  })
})

describe('Precios, pagos y plazos con textos reales', () => {
  it('los precios de trozos de frase no son productos', () => {
    for (const p of ['Ver combos', '($39.99) y Esencial Pollo (desde $40.17) salen a unos', 'Tu Caja Ready pesa 42 lb', ', aseo, medicamentos o insumos médicos , está exento hasta',
      'Dentro de los paquetes enviados, con un mínimo requerido', 'De alimentos, aseo, medicamentos e insumos médicos (hasta', 'Zelle** Pernil de cerdo asado (20 libras) +']) expect(isProductName(p)).toBe(false)
    expect(isProductName('Combo Familiar')).toBe(true)
  })
  it('el selector de moneda y el «Cash Back» no son formas de pago', () => {
    expect(paymentsIn('Elige ubicación Moneda $ USD € EUR £ GBP')).toEqual([])
    expect(paymentsIn('Está a punto de cambiar a , una moneda distinta a la sugerida para su ubicación ( USD ).')).toEqual([])
    expect(paymentsIn('¡Date de alta y gana hasta $100 de Cash Back!')).toEqual([])
    expect(paymentsIn('Aceptamos Zelle y pago en efectivo al entregar')).toEqual(expect.arrayContaining(['Zelle', 'Efectivo']))
  })
  it('las 24 h de una recarga no son el plazo de entrega', () => {
    const p = profileFromSite([{ url: 'https://www.cuballama.com/', title: 'Cuballama', text: 'En Cuba recibe 500 CUP de Saldo Principal + Internet Ilimitado 24H por 10 días.' }])
    expect(p.deliveryHours).toBe(0)
  })
})

describe('Publicaciones de los competidores', () => {
  const kept = ownPosts(exp.socialPosts.posts, exp.competitors)
  const perfil = kept.filter((p) => p.source === 'perfil')
  it('fuera las que no son suyas: repetidas en varias cuentas, páginas vacías, notificaciones y otras cuentas', () => {
    expect(perfil.some((p) => /^\(\d+\) Facebook$/.test(p.text))).toBe(false)
    expect(perfil.some((p) => /^Hello les amis/.test(p.text))).toBe(false)
    expect(perfil.some((p) => /avioneta acaba de sobrevolar/i.test(p.text))).toBe(false)
    expect(perfil.some((p) => /seguidores ·/.test(p.text))).toBe(false)
    expect(perfil.some((p) => /\/reel\/\?s=tab/.test(p.url))).toBe(false)
    expect(perfil.some((p) => /notif_id=/.test(p.url))).toBe(false)
    expect(perfil.some((p) => p.text === 'Notificaciones')).toBe(false)
  })
  it('las suyas se quedan', () => {
    expect(perfil.some((p) => p.who === 'Cubakilos' && /Black Friday a CUBAKILOS/.test(p.text))).toBe(true)
    expect(perfil.some((p) => p.who === 'DimeCuba' && /comprueba que sea DimeCuba/.test(p.text))).toBe(true)
  })
})

describe('Sitios reales capturados', () => {
  it('ningún combo leído tiene un nombre de frase, de línea de la página o de artículo', () => {
    for (const s of sites) {
      for (const c of combosOf(pagesOf(s))) {
        if (c.food === false) continue
        expect(badComboName(c.name), `${s.name}: ${c.name}`).toBe(false)
        expect(c.name.length, `${s.name}: ${c.name}`).toBeLessThan(70)
        expect(c.url, `${s.name}: ${c.name}`).not.toMatch(/\/(blog|revista|noticias?)\//)
      }
    }
  })
  it('el nombre del sitio y «para Cuba» no forman parte del nombre del combo', () => {
    expect(cleanProductName('Combo La Habana: Pescado, Picadillo, Huevos, Leche, Aceite y Pan para Cuba | Cubakilos')).toBe('Combo La Habana')
    expect(cleanProductName('Combo BBQ Premium - Esencial Pack', 'https://esencialpack.com/producto/combo-bbq-premium/')).toBe('Combo BBQ Premium')
    expect(cleanProductName('Combo – La Jabapack Básica', 'https://lajabalina.com/x')).toBe('Combo – La Jabapack Básica')
    const ck = names(combosOf(pagesOf(site('Cubakilos'))))
    expect(ck.some((n) => /\|\s*Cubakilos|para Cuba$/.test(n))).toBe(false)
    const ep = names(combosOf(pagesOf(site('Esencial Pack'))))
    expect(ep.some((n) => /Esencial Pack$/.test(n))).toBe(false)
  })
  it('con descuento se toma el precio actual y un producto suelto no se lleva el contenido del siguiente', () => {
    const fs = combosOf(pagesOf(site('La Family Shop')))
    expect(fs.find((c) => /langosta/i.test(c.name))?.price ?? 13.15).toBe(13.15)
    expect(names(fs)).toEqual(expect.arrayContaining(['Combo Merienda Escolar', 'Combo Desayuno', 'Combo Variado', 'Combo Res Express']))
  })
  it('los combos de aparatos no cuentan como combos de comida', () => {
    const es = combosOf(pagesOf(site('Express Solutions Cuba')))
    expect(es.filter(validCombo)).toEqual([])
  })
  it('las tiendas con catálogo dan sus combos con precio y contenido', () => {
    const dc = combosOf(pagesOf(site('Dímelo Cubano')))
    expect(dc.length).toBeGreaterThanOrEqual(20)
    expect(dc.filter((c) => c.items.length >= 3).length).toBeGreaterThanOrEqual(15)
    const jb = combosOf(pagesOf(site('La Jabalina')))
    expect(jb.filter(validCombo).length).toBeGreaterThanOrEqual(20)
    expect(jb.every((c) => c.price >= 5)).toBe(true)
  })
})

describe('Plan de lectura: anuncios, Telegram y sitios sin cambios', () => {
  const now = Date.UTC(2026, 11, 4)
  const comp = (x: Partial<Competitor> = {}) => newCompetitor(x.name || 'Tienda', { status: 'confirmado', url: 'https://tienda.com', ...x }) as Competitor
  it('los anuncios se leen cada 4 días y Telegram cada semana (también con la fecha guardada antes del plan)', () => {
    const c = markRead(comp(), ['ads', 'telegram'], now - 3 * DAY)
    expect(isDue(c, 'ads', now)).toBe(false)
    expect(isDue(c, 'ads', now + DAY)).toBe(true)
    expect(isDue(c, 'telegram', now + 3 * DAY)).toBe(false)
    expect(isDue(c, 'telegram', now + 4 * DAY)).toBe(true)
    const old = comp({ ads: { at: now - DAY, url: '', active: 2, since: '', samples: [], prices: [] } })
    expect(lastRead(old, 'ads')).toBe(now - DAY)
    expect(isDue(old, 'ads', now)).toBe(false)
  })
  it('los anuncios: primero los que hace más que no se leen', () => {
    const a = markRead(comp({ name: 'A' }), ['ads'], now - 10 * DAY), b = markRead(comp({ name: 'B' }), ['ads'], now - 5 * DAY), c = markRead(comp({ name: 'C' }), ['ads'], now - DAY)
    expect(planFor([c, b, a], 'ads', 6, now).map((x) => x.name)).toEqual(['A', 'B'])
  })
  it('huella de las páginas: igual si no cambian, distinta si cambia el texto o el catálogo', () => {
    const s = site('Dímelo Cubano')
    const ps = pagesOf(s)
    expect(pagesSig(ps)).toBe(pagesSig([...ps].reverse()))
    expect(pagesSig(ps)).not.toBe(pagesSig([{ ...ps[0], text: ps[0].text + ' Combo nuevo $40' }, ...ps.slice(1)]))
    expect(pagesSig(ps)).not.toBe(pagesSig([{ ...ps[0], products: [...(ps[0].products || []), { name: 'Combo X', price: 1, currency: 'USD', url: '' }] }, ...ps.slice(1)]))
  })
  it('un sitio que no cambió se vuelve a leer con la mitad de frecuencia', () => {
    const full = { payments: ['Zelle'], provinces: ['Holguín' as const], deliveryHours: 48, combos: [{ name: 'Combo', price: 30, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: '' }] }
    const c = markRead(comp(full), ['site'], now - 8 * DAY)
    expect(isDue(c, 'site', now)).toBe(true)
    expect(isDue({ ...c, siteSame: 1 }, 'site', now)).toBe(false)
    expect(isDue({ ...c, siteSame: 1 }, 'site', now + 7 * DAY)).toBe(true)
  })
})

it('los datos de prueba existen y tienen sitios con páginas', () => {
  expect(sites.length).toBeGreaterThanOrEqual(10)
  expect(byName('DimeCuba')).toBeTruthy()
})
