/**
 * Modo IA de Google: el lector de la extensión (respuesta y fuentes), la decisión de qué consultas van en modo IA,
 * las estadísticas de cada modo, «¿te recomienda la IA?» y las mejoras del sitio para que la IA lo cite.
 */
import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { aiRows, diasporaAiQuestions, diaSignals, DIA_ITEMS } from '@/features/competition/diaspora'
import { aiReady, isQuestion, recordNewSites, recordSearch, resetGoogleStats, setGoogleAi, toJobQueries, useGoogleAi } from '@/features/competition/googleMode'
import { useExtension } from '@/features/extension/bridge'
import { buildBrandQueries, similarQueries } from '@/features/competition/websearch'

/* el lector del modo IA de la extensión, tal cual */
const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a: string, b: string) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
type Read = { challenge: boolean; unavailable: boolean; answer: string; len: number; results: { title: string; url: string; snippet: string }[] }
const readAi = new Function(`${grab('function readAi()', '/* Estado del modo IA')}\nreturn readAi`)() as () => Read
beforeAll(() => { Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, get() { return this.textContent } }) })

// una respuesta como la de la captura: «kanasta24, informacion de combos»
const PAGE = `<header><form id="searchform"><a href="https://www.google.com/advanced_search">Avanzada</a></form></header>
<div role="main"><div data-container-id="main-col">
  <p><a href="https://www.kanasta24.com/">Kanasta24</a> es una tienda en línea enfocada en envíos de alimentos, aseo y artículos para el hogar hacia el Oriente de Cuba (incluyendo Santiago de Cuba, Holguín, Las Tunas, Granma y Guantánamo).</p>
  <h2>Catálogo y precios de combos destacados</h2>
  <p>Los paquetes disponibles en la <a href="/url?q=https://www.kanasta24.com/shop/category/combos-25&amp;sa=U">sección de Combos de Kanasta24</a> se dividen por tipo de necesidad y presupuesto (precios en USD):</p>
  <table><tr><th>Categoría</th><th>Ejemplos de Combos</th><th>Precio aprox. (USD)</th><th>Contenido típico</th></tr>
  <tr><td>Alimentos básicos y cocina</td><td>Combo Alimenticio Rápido, Combo Alimento Básico, Combo Mixto para Cocinar</td><td>$45.99 – $57.99</td><td>Aceite, arroz, azúcar, café, granos, pastas</td></tr>
  <tr><td>Familiares y cenas</td><td>Combo Parrillada, Combo Alimenticio Familiar, Combo Cena K24</td><td>$111.99 – $158.99</td><td>Cárnicos, embutidos, aceite, arroz, frijoles, café y vinos.</td></tr></table>
  <ul><li><a href="https://www.kanasta24.com/#:~:text=combos">kanasta24.com</a> Kanasta24 | Envíe productos a Cuba</li>
  <li><span data-url="https://www.trustpilot.com/review/kanasta24.com">Trustpilot</span> Opiniones de clientes</li>
  <li><a href="https://support.google.com/websearch">Más información sobre el Modo IA</a></li></ul>
</div></div><footer><a href="https://policies.google.com/privacy">Privacidad</a></footer>`
const setPage = (html: string, path = '/search?udm=50&q=kanasta24') => { document.body.innerHTML = html; window.history.pushState({}, '', path) }

describe('Lector del modo IA (extensión)', () => {
  it('lee la respuesta y sus fuentes: enlaces reales, sin los de Google, en su orden y con su contexto', () => {
    setPage(PAGE)
    const r = readAi()
    expect(r.challenge).toBe(false)
    expect(r.unavailable).toBe(false)
    expect(r.answer).toMatch(/Catálogo y precios de combos destacados/)
    expect(r.answer).toMatch(/Combo Cena K24/)
    expect(r.results.map((x) => x.url)).toEqual(['https://www.kanasta24.com/', 'https://www.kanasta24.com/shop/category/combos-25', 'https://www.trustpilot.com/review/kanasta24.com'])
    expect(r.results[1].title).toBe('sección de Combos de Kanasta24')
    expect(r.results[1].snippet).toMatch(/precios en USD/)
  })
  it('no disponible (país, idioma o cuenta) o Google mandó a los resultados normales', () => {
    setPage('<div role="main">El Modo IA no está disponible en tu país todavía.</div>')
    expect(readAi().unavailable).toBe(true)
    setPage('<div id="rso"><a href="https://x.com/"><h3>Resultado</h3></a></div>', '/search?q=kanasta24')
    expect(readAi().unavailable).toBe(true)
  })
  it('detecta la verificación de Google («No soy un robot»)', () => {
    setPage('<form id="captcha-form"></form><p>Nuestros sistemas han detectado tráfico inusual</p>', '/sorry/index')
    expect(readAi().challenge).toBe(true)
  })
})

describe('Qué consultas van en modo IA', () => {
  afterEach(() => { setGoogleAi(true); useExtension.setState({ publisher: null } as never) })
  it('solo las preguntas abiertas, con el modo IA activado y la extensión 2.7.5 o superior', () => {
    expect(isQuestion('¿Qué tiendas online envían combos a Holguín, Cuba?')).toBe(true)
    expect(isQuestion('site:kanasta24.com combos')).toBe(false)
    expect(isQuestion('¿"Kanasta24" opiniones?')).toBe(false)
    useExtension.setState({ publisher: '2.7.4' } as never)
    expect(toJobQueries(['¿Qué tiendas…?'])).toEqual(['¿Qué tiendas…?'])
    useExtension.setState({ publisher: '2.7.5' } as never)
    expect(toJobQueries(['¿Qué tiendas…?', 'kanasta24 facebook'])).toEqual([{ q: '¿Qué tiendas…?', mode: 'ai' }, 'kanasta24 facebook'])
    setGoogleAi(false)
    expect(aiReady()).toBe(false)
    expect(toJobQueries(['¿Qué tiendas…?'])).toEqual(['¿Qué tiendas…?'])
  })
  it('las búsquedas llevan preguntas solo si se puede usar el modo IA (si no, las de siempre)', () => {
    const bp = { combos: [], coverage: { Holguín: 'sí' } }
    expect(similarQueries('Kanasta24', bp, ['Holguín']).some((q) => q.startsWith('¿'))).toBe(false)
    expect(buildBrandQueries('Kanasta24', [])).toEqual(['Kanasta24 combos a domicilio', 'Kanasta24 opiniones'])
    useExtension.setState({ publisher: '2.7.5' } as never)
    expect(similarQueries('Kanasta24', bp, ['Holguín'])).toContain('¿Qué tiendas online envían combos de comida a domicilio a Holguín, Cuba?')
    expect(buildBrandQueries('Kanasta24', [])).toContain('¿Qué opinan los clientes de Kanasta24? Opiniones, reseñas y quejas')
  })
})

describe('Estado y rendimiento de cada modo', () => {
  it('anota consultas, fuentes, sitios distintos y pasos a normal; y el estado del modo IA', () => {
    resetGoogleStats()
    recordSearch({ ok: true, results: [
      { query: '¿A?', url: 'https://a.com/1', mode: 'ai' }, { query: '¿A?', url: 'https://b.com/', mode: 'ai' },
      { query: 'b', url: 'https://a.com/2', mode: 'normal' },
    ], ai: { state: 'ok', reason: 'nosources', used: 1, fallbacks: [{ q: '¿B?', reason: 'timeout' }] } })
    recordNewSites({ ai: 2, normal: 0 })
    const { stats, status } = useGoogleAi.getState()
    expect(stats.ai).toEqual({ queries: 1, hits: 2, domains: 2 })
    expect(stats.normal).toEqual({ queries: 1, hits: 1, domains: 1 })
    expect(stats.fallbacks).toEqual({ timeout: 1 })
    expect(stats.newSites).toEqual({ ai: 2, normal: 0 })
    expect(status).toMatchObject({ state: 'ok', reason: 'nosources' })
  })
})

describe('¿Te recomienda la IA de Google? y el sitio para la IA', () => {
  it('preguntas de la diáspora y, en cada respuesta, si cita o nombra a la marca y a la competencia', () => {
    const qs = diasporaAiQuestions(['España', 'EE. UU.'], ['Holguín', 'Granma'])
    expect(qs[0].q).toBe('¿Dónde puedo comprar combos de comida para enviar a mi familia en Holguín desde España?')
    expect(qs).toHaveLength(4)
    const rows = aiRows(qs.slice(0, 2), [
      { query: qs[0].q, url: 'https://lafamilyshop.com/combos/', mode: 'ai' }, { query: qs[0].q, url: 'https://www.kanasta24.com/', mode: 'ai' },
      { query: qs[1].q, url: 'https://dimecuba.com/', mode: 'normal' },
    ], { [qs[1].q]: 'Puedes probar con DimeCuba o con Kanasta 24.' }, { url: 'https://kanasta24.com', keys: ['Kanasta24'] }, [{ name: 'La Family Shop', url: 'https://lafamilyshop.com', aliases: [] }, { name: 'DimeCuba', url: 'https://www.dimecuba.com', aliases: [] }])
    expect(rows[0]).toMatchObject({ mode: 'ai', brand: 'citado', rivals: ['La Family Shop'] })
    expect(rows[1]).toMatchObject({ mode: 'normal', brand: 'nombrado', rivals: ['DimeCuba'] })
  })
  it('datos estructurados y «Sobre nosotros»: lo que ayuda a que la IA cite el sitio', () => {
    const s = diaSignals([{ url: 'https://t.com/', title: 'Tienda', text: 'Quiénes somos: una familia que envía combos', ld: [{ name: 'Combo', price: 40, currency: 'USD', url: '' }] }], { dia: { langs: [], en: false, currencySel: false, eur: false, usd: true, tel: [], guest: false, login: false, ld: ['FAQPage'] } } as never, [], 1)
    const has = (id: string) => DIA_ITEMS.find((x) => x.id === id)!.has(s)
    expect([has('ia-producto'), has('ia-faq'), has('ia-empresa'), has('ia-sobre')]).toEqual([true, true, false, true])
  })
})
