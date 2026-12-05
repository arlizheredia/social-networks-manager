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
    expect(compHtml(none)).toMatch(/<h3>\d\.\d Combos de comida<\/h3>\s*<p>No se encontraron combos con precio/)
    const old = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Santiago de Cuba'], tids: [], competitors: [
      newCompetitor('Fagales Market', { status: 'confirmado', provinces: ['Santiago de Cuba'], prices: [{ product: 'Combo Cárnico', price: 117.65, currency: 'USD', note: '' }] }),
      // sin cobertura confirmada en el oriente: no entra en la comparativa de combos
      newCompetitor('Habana Market', { status: 'confirmado', provinces: [], prices: [{ product: 'Combo Cárnico', price: 60, currency: 'USD', note: '' }] }),
      // con cobertura nacional sí entra
      newCompetitor('Envío Nacional', { status: 'confirmado', coverage: 'Entregamos en todas las provincias', prices: [{ product: 'Combo Pollo', price: 90, currency: 'USD', note: '' }] }),
    ], brandProfile: bp })
    expect(old.combos?.floor).toMatchObject({ who: 'Envío Nacional', combo: { price: 90 } })
    expect(old.combos?.cheapest.map((x) => x.who)).toEqual(['Envío Nacional', 'Fagales Market'])
    // sin presencia identificada en ninguna provincia: no entra en el informe
    expect(old.combos?.scope?.excluded).toEqual([])
    expect(old.noPresence).toEqual(['Habana Market'])
    expect(old.threats.map((t) => t.name)).not.toContain('Habana Market')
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
    expect(html).not.toMatch(/La voz del cliente/)
    // los apartados siguen numerados sin huecos
    const nums = [...html.matchAll(/<h2>(\d+)\. /g)].map((x) => +x[1])
    expect(nums).toEqual(nums.map((_, i) => i + 1))
    expect(html).toMatch(/<h2>\d+\. Oportunidades y recomendaciones<\/h2>/)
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
    // solo las fuentes citadas en el texto (una por competidor y las páginas de combos), no todas las guardadas
    const listed = [...html.matchAll(/<li id="ref-\d+">.*?<a href="([^"]+)">/g)].map((x) => x[1])
    expect(listed).toEqual(['https://cubakilos.com/', 'https://www.kanasta24.com/shop/category/combos-25'])
    for (const u of listed) expect(html).toContain(`<a href="${u}">${u}</a>`)
    // en el texto, la llamada enlaza con su referencia
    const n = html.match(/<li id="ref-(\d+)"><a name="ref-\d+"><\/a>Sitio de Cubakilos/)![1]
    expect(html).toContain(`href="#ref-${n}">[${n}]`)
  })
})

describe('Informe: dinámicas en redes sociales y estudio de la competencia', () => {
  it('apartados 2.8 y 2.9 con las publicaciones del sector y su referencia', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const { setComp } = await import('@/features/competition/store')
    const { postFromPage } = await import('@/features/competition/social')
    const fag = newCompetitor('Fagales Market', { status: 'confirmado', provinces: ['Holguín'], socials: [{ network: 'facebook', url: 'https://www.facebook.com/fagalesmarket', handle: 'fagalesmarket', followers: 52000 }] })
    // una publicación leída de su cuenta y otra de un seguimiento de comentarios (esta no cuenta)
    const reel = postFromPage(fag, 'facebook', 'https://www.facebook.com/fagalesmarket/posts/1', { title: '', text: '', stats: { likes: 2000, comments: 900, desc: 'SORTEO de un combo para tu familia en Cuba' } })
    setComp({ socialPosts: { at: Date.now(), posts: [reel, { ...reel, url: 'https://www.facebook.com/holguinenfotos/posts/9', who: 'Holguín en fotos', source: 'seguimiento' }] } })
    const bp = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Holguín'], tids: [], competitors: [fag], brandProfile: bp })
    const html = compHtml(m)
    expect(html).toMatch(/<h3>4\.\d Dinámicas en redes sociales con más alcance<\/h3>/)
    expect(html).toMatch(/Sorteos y concursos/)
    expect(html).toMatch(/<h3>4\.\d Contenidos, ofertas y comunidad de cada competidor<\/h3>/)
    expect(html).toContain('Facebook: 52.000')
    expect(html).toContain('<a href="https://www.facebook.com/fagalesmarket/posts/1">')
    expect(m.recommendations.join(' ')).toMatch(/Probar sorteos y concursos/)
    expect(html).not.toContain('Holguín en fotos')
    // el enlace de cada publicación se ve en la tabla
    expect(html).toContain('>facebook.com/fagalesmarket/posts/1</a>')
    setComp({ socialPosts: null })
  })
})

describe('Propuesta de contenidos por provincia y red social', () => {
  it('cada provincia tiene, en cada red, hasta 5 ejemplos de publicaciones y reels', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const bp = { coverage: { Holguín: '14 municipios', 'Las Tunas': '7 municipios' }, payments: ['Visa'], deliveryHours: 72, publicPrices: true, reviews: '' }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Holguín', 'Las Tunas'], tids: [], competitors: [], brandProfile: bp })
    const nets = m.regional!.networks
    // solo Facebook, Instagram y TikTok
    expect(nets.map((n) => n.network)).toEqual(['Facebook', 'Instagram', 'TikTok'])
    for (const n of nets) for (const x of n.ideas) {
      expect(x.examples!.length).toBeGreaterThan(0)
      expect(x.examples!.length).toBeLessThanOrEqual(5)
      expect(x.examples!.every((e) => e.format && e.title && e.copy)).toBe(true)
    }
    expect(nets[0].ideas.find((x) => x.province === 'Holguín')!.examples!.map((e) => e.title).join(' ')).toMatch(/Holguín/)
    const html = compHtml(m)
    expect(html).toContain('Ideas de publicaciones y reels')
    // (con una fecha en curso, el primer ejemplo es su campaña; el reel de entrega sigue entre los ejemplos)
    expect(html).toMatch(/<li><b>Reel 20–30 s<\/b> · Así llega un combo a /)
    // agrupado por provincia primero y, dentro, por red social
    const part = html.slice(html.indexOf('Por red social'))
    expect(part.indexOf('<h4>Holguín</h4>')).toBeGreaterThan(0)
    expect(part.indexOf('<h4>Holguín</h4>')).toBeLessThan(part.indexOf('<b>Instagram</b>', part.indexOf('<h4>Holguín</h4>')))
  })
})

describe('La propuesta de contenidos no copia reels de la competencia', () => {
  it('las ideas son propias para la marca, aunque haya reels de la competencia leídos', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const { setComp } = await import('@/features/competition/store')
    const { postFromPage } = await import('@/features/competition/social')
    const fag = newCompetitor('Fagales Market', { status: 'confirmado', provinces: ['Holguín'] })
    const tt = postFromPage(fag, 'tiktok', 'https://www.tiktok.com/@x/video/2', { title: '', text: '', stats: { likes: 10, comments: 1, views: 20000, desc: 'SORTEO de un combo para tu familia' } })
    setComp({ socialPosts: { at: Date.now(), posts: [tt] } })
    const bp = { coverage: { Holguín: '14 municipios' }, payments: [], deliveryHours: 72, publicPrices: true, reviews: '' }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Holguín'], tids: [], competitors: [fag], brandProfile: bp })
    const tk = m.regional!.networks.find((n) => n.network === 'TikTok')!.ideas.find((x) => x.province === 'Holguín')!
    expect(tk.fromRivals).toBeUndefined()
    expect(tk.examples!.length).toBeGreaterThan(0)
    const html = compHtml(m)
    expect(html).toContain('Ideas de publicaciones y reels')
    setComp({ socialPosts: null })
  })
})

describe('Competidores sin confirmar en el informe', () => {
  it('entran en el ranking y en la comparativa, aclarando «sin confirmar»', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const bp = { coverage: { Holguín: '14 municipios' }, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Holguín'], tids: [], brandProfile: bp, competitors: [
      newCompetitor('Fagales Market', { status: 'confirmado', provinces: ['Holguín'], payments: ['Zelle'] }),
      newCompetitor('Cubakilos', { status: 'pendiente', source: 'web', provinces: ['Holguín'], url: 'https://cubakilos.com/' }),
    ] })
    expect(m.threats.map((t) => [t.name, !!t.pending])).toEqual(expect.arrayContaining([['Fagales Market', false], ['Cubakilos', true]]))
    const html = compHtml(m)
    expect(html).toMatch(/Cubakilos<\/b> <i>\(sin confirmar\)<\/i>|Cubakilos <i>\(sin confirmar\)<\/i>/)
    expect(html).not.toMatch(/\(por confirmar\)/)
  })
})

describe('Comparativa: combo desde y combos leídos', () => {
  it('sin precios en dólares, el combo más barato en su moneda; y cuántos combos se leyeron', async () => {
    const { compHtml } = await import('@/features/competition/html')
    const combo = (name: string, price: number, currency: string) => ({ name, price, currency, weightLb: null, items: [], perLb: null, bestSeller: false, url: 'https://esencialpack.com/combos' })
    const bp = { coverage: { Holguín: '14 municipios' }, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Holguín'], tids: [], brandProfile: bp, competitors: [
      newCompetitor('Esencial Pack', { status: 'confirmado', provinces: ['Holguín'], combos: [combo('Combo cárnico', 77.69, 'EUR'), combo('Combo básico', 45.5, 'EUR')] as never }),
    ] })
    const r = m.comparison!.find((x) => x.name === 'Esencial Pack')!
    expect(r.minPrice).toMatchObject({ value: 45.5, currency: 'EUR' })
    expect(r.combosRead).toBe(2)
    const html = compHtml(m)
    expect(html).toContain('<th>Combos leídos</th>')
    expect(html).toContain('45.5 EUR')
  })
})
