/**
 * Preguntas frecuentes con la página real de Kanasta24 (/en/preguntas-frecuentes, acordeones cerrados): preguntas y
 * respuestas por sección y tema, la cobertura por provincias y municipios de «Envíos y entregas», pagos sin lo que se
 * niega, políticas, la página encontrada sin indicarla, la comparativa y las preguntas propuestas.
 */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'

const sent: { sites: { key: string; urls: string[] }[] }[] = []
let pageFor: (url: string) => { url: string; title: string; text: string; faq?: string } | null = () => null
vi.mock('@/features/extension/bridge', async (orig) => {
  const a = await orig<typeof import('@/features/extension/bridge')>()
  const send = async (_cmd: string, job: { sites: { key: string; urls: string[] }[] }) => { sent.push(job); return { ok: true, sites: job.sites.map((s) => ({ key: s.key, pages: s.urls.map(pageFor).filter(Boolean) })) } }
  return { ...a, publisherCommand: send, publisherCommandRetry: send }
})
const { parseFaq } = await import('@/features/competition/faqParse')
const { applyFaq, buildFaqCompare, faqFacts, faqFromPages } = await import('@/features/competition/faq')
const { profileFromSite } = await import('@/features/competition/brandsite')
const { readFaqs } = await import('@/features/competition/websearch')
const { newCompetitor } = await import('@/features/competition/store')

const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a: string, b: string) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
const ext = new Function(`${grab('const NAMED', '/* Vista previa')}\n${grab('function pageText', '/* Señales de diseño')}\nreturn { pageText, faqText }`)() as { pageText: (h: string) => { title: string; text: string }; faqText: (h: string) => string }
const html = gunzipSync(readFileSync('src/test/fixtures/faq/kanasta24-preguntas-frecuentes.html.gz')).toString()
const URL_FAQ = 'https://www.kanasta24.com/en/preguntas-frecuentes'
const page = { url: URL_FAQ, ...ext.pageText(html), faq: ext.faqText(html) }

describe('Lectura de la página de preguntas frecuentes (extensión)', () => {
  it('15 preguntas con su sección y su tema, también las de los acordeones cerrados', () => {
    const items = parseFaq(page.faq)
    expect(items).toHaveLength(15)
    expect([...new Set(items.map((x) => x.section))]).toEqual(['Sobre los pedidos', 'Envíos y entregas', 'Pagos y facturación'])
    const cov = items.find((x) => x.q === '¿A qué provincias entregan?')!
    expect(cov).toMatchObject({ section: 'Envíos y entregas', topic: 'cobertura' })
    expect(cov.a).toMatch(/Provincia Holguín[\s\S]*Moa[\s\S]*Provincia Guantánamo/)
    expect(items.find((x) => /pesos \(CUP\)/.test(x.q))!.topic).toBe('moneda')
    expect(items.find((x) => /tarda en llegar/.test(x.q))!.topic).toBe('plazos')
  })
  it('una página sin preguntas no da preguntas frecuentes', () => {
    expect(ext.faqText('<main><h1>Combos</h1><p>Combo Familiar 45.99 USD</p></main>')).toBe('')
    expect(parseFaq('Combos\nCombo Familiar 45.99 USD')).toEqual([])
  })
  it('las preguntas de los datos estructurados (FAQPage)', () => {
    const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [1, 2, 3].map((i) => ({ '@type': 'Question', name: `¿Pregunta ${i}?`, acceptedAnswer: { '@type': 'Answer', text: `<p>Respuesta ${i}</p>` } })) }
    const t = ext.faqText(`<script type="application/ld+json">${JSON.stringify(ld)}</script>`)
    expect(parseFaq(t).map((x) => x.a)).toEqual(['Respuesta 1', 'Respuesta 2', 'Respuesta 3'])
  })
})

describe('Lo que sale de las respuestas', () => {
  it('la ficha: cobertura por provincia y municipios de «Envíos y entregas»; pagos sin el CUP que niega', () => {
    const p = profileFromSite([page])
    expect(Object.keys(p.coverage).sort()).toEqual(['Granma', 'Guantánamo', 'Holguín', 'Las Tunas', 'Santiago de Cuba'])
    expect(p.coverage['Holguín']).toMatch(/^14 municipios/)
    expect(p.payments).toEqual(expect.arrayContaining(['Visa', 'Mastercard']))
    expect(p.payments).not.toContain('Pago en CUP')
    expect(p.deliveryHours).toBe(72)
  })
  it('datos y políticas con su frase', () => {
    const f = faqFacts(parseFaq(page.faq)).map((x) => x.label)
    expect(f[0]).toMatch(/^Entrega en 5 provincias: .*Holguín \(14 municipios\)/)
    expect(f).toEqual(expect.arrayContaining(['Plazo de entrega: hasta 72 h', 'El destinatario no paga nada', 'Foto como prueba de entrega', 'Nueva entrega sin coste si no está el destinatario', 'Se puede cancelar antes del envío', 'Reclamaciones dentro de 24 horas']))
    expect(f.some((x) => /^No: Puedo pagar en pesos \(CUP\)/.test(x))).toBe(true)
    expect(f.some((x) => /Envío gratis/.test(x))).toBe(false)
    expect(f.find((x) => x.startsWith('Pagos:'))).toMatch(/Visa, Mastercard/)
  })
  it('en la ficha de un competidor (sin tocar lo corregido a mano)', () => {
    const info = faqFromPages([page])!
    const c = applyFaq(newCompetitor('K', { url: 'https://www.kanasta24.com' }), info)
    expect(c.provinces).toHaveLength(5)
    expect(c.coverage).toMatch(/Holguín: 14 municipios/)
    expect(c.deliveryHours).toBe(72)
    expect(c.infoUrls).toEqual([URL_FAQ])
    const man = applyFaq(newCompetitor('K', { provinces: ['Holguín'], manual: ['provinces'] }), info)
    expect(man.provinces).toEqual(['Holguín'])
  })
})

describe('La página se encuentra sola', () => {
  it('leída en esta actualización (enlazada desde el sitio): sin lecturas de más', async () => {
    sent.length = 0
    const r = await readFaqs({ brand: { url: 'https://www.kanasta24.com', profile: { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }, pages: [{ url: 'https://www.kanasta24.com/', title: '', text: 'Inicio' }, page] }, competitors: [], pagesOf: () => [] }, () => {})
    expect(r.brand?.info?.items).toHaveLength(15)
    expect(sent).toHaveLength(0)
  })
  it('si no se enlaza, se prueban las direcciones habituales', async () => {
    sent.length = 0
    pageFor = (u) => (u === URL_FAQ ? page : null)
    const c = newCompetitor('Kanasta', { url: 'https://www.kanasta24.com', status: 'confirmado' })
    const r = await readFaqs({ competitors: [c], pagesOf: () => [] }, () => {})
    expect(sent[0].sites.map((s) => s.urls[0])).toContain(URL_FAQ)
    expect(r.comps.get(c.id)?.info?.urls).toEqual([URL_FAQ])
    // ya encontrada: el mes siguiente se lee su página guardada
    sent.length = 0
    const c2 = { ...applyFaq(c, r.comps.get(c.id)!.info!), reads: { faq: 0 } }
    await readFaqs({ competitors: [c2], pagesOf: () => [] }, () => {})
    expect(sent[0].sites).toEqual([expect.objectContaining({ urls: [URL_FAQ] })])
  })
})

describe('Comparativa y preguntas propuestas', () => {
  it('lo que responde la competencia y la marca no, lo que preguntan los clientes y el código FAQPage', () => {
    const info = faqFromPages([page])!
    const rival = applyFaq(newCompetitor('Kanasta24', { url: 'https://www.kanasta24.com', status: 'confirmado' }), info)
    const F = buildFaqCompare({ brand: 'Mi Tienda', brandProfile: { coverage: { Holguín: '3 municipios (Moa, Banes, Gibara)' }, payments: ['Zelle'], deliveryHours: 48, publicPrices: true, reviews: '' }, competitors: [rival],
      comments: ['¿Llegan a Mayarí?', '¿Cuánto tarda en llegar a Moa?', 'Muy buenos combos'], asked: [{ q: '¿Se puede pagar con Zelle para enviar a Cuba?', source: 'google', at: 1 }] })!
    expect(F.rows.map((r) => [r.name, r.n])).toEqual([['Mi Tienda', 0], ['Kanasta24', 15]])
    expect(F.missing.map((x) => x.topic)).toEqual(expect.arrayContaining(['cobertura', 'plazos', 'pagos', 'devoluciones']))
    expect(F.demand.map((d) => [d.topic, d.comments, d.google])).toEqual(expect.arrayContaining([['cobertura', 1, 0], ['plazos', 1, 0], ['pagos', 0, 1]]))
    const cob = F.recommended.find((r) => r.topic === 'cobertura')!
    expect(cob).toMatchObject({ q: '¿Llegan a Mayarí?', a: 'Entregamos en Holguín (3 municipios).', draft: false })
    expect(cob.why).toMatch(/1 comentario lo preguntan · lo responde Kanasta24/)
    expect(F.recommended.find((r) => r.topic === 'devoluciones')).toMatchObject({ draft: true })
    expect(F.recommended.find((r) => r.topic === 'devoluciones')!.a).toMatch(/Kanasta24: Reclamaciones dentro de 24 horas/)
    const ld = JSON.parse(F.jsonLd)
    expect(ld['@type']).toBe('FAQPage')
    expect(ld.mainEntity.every((x: { acceptedAnswer: { text: string } }) => !/Completar/.test(x.acceptedAnswer.text))).toBe(true)
  })
})

describe('Recorrido del sitio (extensión)', () => {
  it('desde la portada de Kanasta24 se llega a sus preguntas frecuentes (el enlace está al pie, tras más de 100 categorías)', async () => {
    const home = gunzipSync(readFileSync('src/test/fixtures/faq/kanasta24-portada.html.gz')).toString()
    const fetchMock = async (u: string) => {
      const body = u.replace(/\/$/, '') === 'https://www.kanasta24.com' ? home : /preguntas-frecuentes/.test(u) ? html : '<html><body><main><h1>Categoría</h1><p>' + 'Productos de la categoría. '.repeat(10) + '</p></main></body></html>'
      return { ok: true, url: u, headers: { get: () => 'text/html; charset=utf-8' }, text: async () => body }
    }
    const crawl = new Function('fetch', 'progress', 'sleep', 'chrome', `const stopped = () => false;\n${grab('const NAMED', '/* ---------- Búsqueda en Google')}\nreturn crawl`)(fetchMock, () => {}, async () => {}, {}) as (seeds: string[], allowed: Set<string>, limit: number, label: string, render: boolean) => Promise<{ url: string; faq?: string }[]>
    const pages = await crawl(['https://www.kanasta24.com/'], new Set(['https://www.kanasta24.com']), 4, 'brand', false)
    const faqPage = pages.find((p) => /preguntas-frecuentes/.test(p.url))
    expect(faqPage).toBeTruthy()
    expect(parseFaq(faqPage!.faq || '')).toHaveLength(15)
  })
})
