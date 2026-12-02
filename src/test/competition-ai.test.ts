import { describe, expect, it, vi } from 'vitest'

// la IA (simulada) devuelve el texto fuera de tema de la captura
const ESSAY = 'Para crear un ensayo sin inventar datos, se requiere una serie de técnicas clave: 1. Utilizar información única: Asegúrate de tener todos los datos relevantes sobre la entrada objetivo. 2. Redacción personalizada: Si has encontrado algún dato especial sobre la persona.'
let reply = ESSAY
vi.mock('@/features/ai/engine', async (orig) => {
  const a = await orig<typeof import('@/features/ai/engine')>()
  a.useAI.setState({ installed: true })
  return { ...a, generate: async () => reply }
})
const { buildCompetitionModel } = await import('@/features/competition/analyze')
const { getPrefs, setPrefs } = await import('@/features/comments/prefs')
const { newCompetitor } = await import('@/features/competition/store')

describe('Resumen del informe de competencia con la IA', () => {
  setPrefs({ report: { ...getPrefs().report, client: 'Kanasta24', terms: 'Kanasta24' } })
  const run = () => buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Santiago de Cuba'], tids: [],
    competitors: [newCompetitor('Fagales Market', { provinces: ['Santiago de Cuba'], payments: ['Zelle'], deliveryHours: 24, status: 'confirmado' })],
    brandProfile: { coverage: { 'Santiago de Cuba': '8 municipios' }, payments: [], deliveryHours: 48, publicPrices: false, reviews: '' } })
  it('descarta un texto fuera de tema y usa el resumen con los datos', async () => {
    reply = ESSAY
    const m = await run()
    expect(m.aiUsed).toBe(false)
    expect(m.summary.join(' ')).not.toMatch(/ensayo|técnicas clave/)
    expect(m.summary.join(' ')).toMatch(/Fagales Market/)
  })
  it('acepta un resumen que habla de la marca y de la competencia', async () => {
    reply = 'Durante la semana, Kanasta24 mantuvo una conversación favorable en Facebook, aunque Fagales Market presiona en Santiago de Cuba con Zelle y entregas en 24 horas. La prioridad es publicar combos con precio y contenido visibles y comunicar los métodos de pago para la diáspora.'
    const m = await run()
    expect(m.aiUsed).toBe(true)
    expect(m.summary[0]).toBe(reply)
  })
})

describe('Sección 2.4 de combos', () => {
  it('sale siempre; sin combos explica por qué, y los precios guardados cuentan como combos', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const bp = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
    const none = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Santiago de Cuba'], tids: [], competitors: [newCompetitor('Fagales Market', { status: 'confirmado' })], brandProfile: bp })
    expect(compHtml(none)).toMatch(/<h3>2.4 Combos de comida<\/h3>\s*<p>No se encontraron combos con precio/)
    const old = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Santiago de Cuba'], tids: [], competitors: [
      newCompetitor('Fagales Market', { status: 'confirmado', provinces: ['Santiago de Cuba'], prices: [{ product: 'Combo Cárnico', price: 117.65, currency: 'USD', note: '' }] }),
      // sin cobertura confirmada en el oriente: no entra en la comparativa de combos
      newCompetitor('Habana Market', { status: 'confirmado', provinces: [], prices: [{ product: 'Combo Cárnico', price: 60, currency: 'USD', note: '' }] }),
      // con cobertura nacional sí entra
      newCompetitor('Envío Nacional', { status: 'confirmado', coverage: 'Entregamos en todas las provincias', prices: [{ product: 'Combo Pollo', price: 90, currency: 'USD', note: '' }] }),
    ], brandProfile: bp })
    expect(old.combos?.floor).toMatchObject({ who: 'Envío Nacional', combo: { price: 90 } })
    expect(old.combos?.cheapest.map((x) => x.who)).toEqual(['Envío Nacional', 'Fagales Market'])
    expect(old.combos?.scope?.excluded).toEqual(['Habana Market'])
    expect(compHtml(old)).toMatch(/competencia que entrega en el oriente/)
    // la fuente de cada combo: la página del sitio o un precio guardado en la ficha
    expect(compHtml(old)).toMatch(/<th>Fuente<\/th>/)
    expect(compHtml(old)).toMatch(/Precio guardado en la ficha/)
    const withSite = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Santiago de Cuba'], tids: [], competitors: [], brandProfile: { ...bp, combos: [{ name: 'Combo Alimenticio Rápido', price: 45.99, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: 'https://www.kanasta24.com/shop/category/combos-25' }] } })
    expect(compHtml(withSite)).toMatch(/Combo de entrada de .*«Combo Alimenticio Rápido», 45.99 USD · fuente: <sup class="ref"><a href="#ref-\d+">\[\d+\]<\/a><\/sup> <a href="https:\/\/www.kanasta24.com\/shop\/category\/combos-25">kanasta24.com\/shop\/category\/combos-25<\/a>/)
  })
})

describe('Informe sin comentarios analizados', () => {
  it('no incluye el apartado de redes sociales y renumera los siguientes', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const bp = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Santiago de Cuba'], tids: [], competitors: [], brandProfile: bp })
    const html = compHtml(m)
    expect(html).not.toMatch(/Análisis de redes sociales/)
    expect(html).toMatch(/<h2>4\. (Propuesta|Recomendaciones)/)
    expect(html).not.toMatch(/<h2>8\./)
  })
})

describe('Referencias de Internet del informe de competencia', () => {
  it('cada fuente tiene su llamada [n] en el texto y aparece en la sección final', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const bp = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '', urls: ['https://www.kanasta24.com'], pages: [{ url: 'https://www.kanasta24.com/preguntas-frecuentes', title: 'Preguntas frecuentes' }],
      combos: [{ name: 'Combo Alimenticio Rápido', price: 45.99, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: 'https://www.kanasta24.com/shop/category/combos-25' }] }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Holguín'], tids: [], brandProfile: bp, competitors: [
      newCompetitor('Cubakilos', { status: 'confirmado', provinces: ['Holguín'], url: 'https://cubakilos.com/', combos: [{ name: 'Combo Económico', price: 43.89, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: 'https://cubakilos.com/tienda/' }] }),
    ] })
    const html = compHtml(m)
    expect(html).toMatch(/<h2>\d+\. Referencias<\/h2>/)
    expect(html).toMatch(/<li id="ref-1">/)
    for (const u of ['https://cubakilos.com/', 'https://cubakilos.com/tienda/', 'https://www.kanasta24.com/shop/category/combos-25', 'https://www.kanasta24.com/preguntas-frecuentes']) expect(html).toContain(`<a href="${u}">${u}</a>`)
    // en el texto, la llamada enlaza con su referencia
    const n = html.match(/<li id="ref-(\d+)"><a name="ref-\d+"><\/a>Sitio de Cubakilos/)![1]
    expect(html).toContain(`href="#ref-${n}">[${n}]`)
  })
})
