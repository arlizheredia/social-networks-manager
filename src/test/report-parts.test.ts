/**
 * Secciones del informe que se exportan: se quitan grupos o apartados, la numeración se rehace, las fijas siempre van,
 * los anexos de lo quitado tampoco y las referencias solo incluyen las fuentes citadas en lo que queda.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { buildCompetitionModel } from '@/features/competition/analyze'
import { compHtml, compParts, optionalIds } from '@/features/competition/html'
import { countSections, isRemembered, loadOmit, presetOf, presetOmit, remember, toggle } from '@/features/competition/reportParts'
import { newCompetitor } from '@/features/competition/store'

const bp = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
const model = () => buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Santiago de Cuba'], tids: [],
  competitors: [newCompetitor('Fagales Market', { status: 'confirmado', provinces: ['Santiago de Cuba'], prices: [{ product: 'Combo Cárnico', price: 117.65, currency: 'USD', note: '' }] })],
  brandProfile: { ...bp, combos: [{ name: 'Combo Alimenticio Rápido', price: 45.99, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: 'https://www.kanasta24.com/shop/category/combos-25' }] } })
const h2s = (html: string) => [...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((x) => x[1])
const cites = (html: string) => new Set([...html.matchAll(/href="#ref-(\d+)"/g)].map((x) => +x[1]))
const refs = (html: string) => [...html.matchAll(/<li id="ref-(\d+)">/g)].length

describe('Secciones elegidas en el informe', () => {
  it('sin quitar nada, el informe de siempre', async () => {
    const m = await model()
    expect(compHtml(m, [])).toBe(compHtml(m))
  })
  it('sin «Oferta y precios»: la numeración se rehace, su anexo no va y las referencias solo lo citado', async () => {
    const m = await model()
    const full = compHtml(m), cut = compHtml(m, ['oferta.combos', 'oferta.precios', 'oferta.contenido'])
    expect(h2s(full)).toContain('3. Oferta y precios')
    expect(h2s(cut).some((t) => /Oferta y precios/.test(t))).toBe(false)
    expect(h2s(cut)[2]).toMatch(/^3\. /)
    expect(full).toMatch(/Anexo [A-Z]\. Precios detectados/)
    expect(cut).not.toMatch(/Precios detectados/)
    // la página de combos de la marca solo se cita en la oferta
    expect(full).toMatch(/kanasta24\.com\/shop\/category\/combos-25/)
    expect(cut).not.toMatch(/combos-25/)
    expect(refs(cut)).toBe(cites(cut).size)
    expect(refs(cut)).toBeLessThan(refs(full))
  })
  it('las fijas van siempre (resumen, conclusiones, referencias) aunque se quite todo lo demás', async () => {
    const m = await model()
    const html = compHtml(m, optionalIds())
    const t = h2s(html)
    expect(t[0]).toBe('1. Resumen ejecutivo')
    expect(t.some((x) => /Conclusiones/.test(x))).toBe(true)
    expect(t.some((x) => /Panorama|Oferta|Presencia|Consolidación|Oportunidades/.test(x))).toBe(false)
    expect(compHtml(m, ['resumen', 'conclusiones'])).toBe(compHtml(m))
  })
  it('un apartado suelto: la sección sigue con los demás', async () => {
    const m = await model()
    const html = compHtml(m, ['oferta.precios'])
    expect(html).toMatch(/Combos de comida<\/h3>/)
    expect(html).not.toMatch(/Rango de precios publicados<\/h3>/)
  })
  it('qué apartados tienen contenido', async () => {
    const p = compParts(await model())
    expect(p.has('oferta.combos')).toBe(true)
    expect(p.has('provincias')).toBe(true)
    expect(p.has('voz.competencia')).toBe(false)
  })
})

describe('Selección de secciones', () => {
  afterEach(() => remember(null))
  it('selecciones rápidas, grupos y recuento', () => {
    expect(presetOmit('completo')).toEqual([])
    const ej = presetOmit('ejecutivo')
    expect(ej).toContain('oferta.combos')
    expect(ej).not.toContain('panorama.principales')
    expect(presetOf(ej)).toBe('ejecutivo')
    const o = toggle([], ['oferta.combos', 'oferta.precios', 'oferta.contenido'], false)
    expect(countSections(o)).toEqual({ total: 12, kept: 11 })
    expect(toggle(o, ['oferta.precios'], true)).toEqual(['oferta.combos', 'oferta.contenido'])
    expect(toggle([], ['resumen'], false)).toEqual([])
  })
  it('la selección se recuerda solo si se pide', () => {
    expect(isRemembered()).toBe(false)
    expect(loadOmit()).toEqual([])
    remember(['provincias', 'no-existe'])
    expect(loadOmit()).toEqual(['provincias'])
  })
})
