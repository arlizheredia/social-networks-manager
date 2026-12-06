/**
 * Modo IA con una respuesta real (6-12-2026, «¿Qué tiendas online envían combos de comida a Holguín, Cuba?»):
 * el lector limpia la respuesta, junta las fuentes repetidas y toma la frase que las cita; las tiendas que solo
 * están en redes (Torres Nexus, en Instagram) quedan como competidores por confirmar.
 */
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { newCompetitor } from '@/features/competition/store'
import { socialShopsFromAi } from '@/features/competition/websearch'

const real = JSON.parse(readFileSync('src/test/fixtures/google/modo-ia-holguin.json', 'utf8')) as { query: string; answer: string; results: { query: string; pos: number; url: string; title: string; snippet: string; mode: string }[] }
const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a: string, b: string) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
const readAi = new Function(`${grab('function readAi()', '/* Estado del modo IA')}\nreturn readAi`)() as () => { answer: string; results: { title: string; url: string; snippet: string }[] }
beforeAll(() => { Object.defineProperty(HTMLElement.prototype, 'innerText', { configurable: true, get() { return this.textContent } }) })

// la página como la muestra Google (texto de la respuesta real; chips de fuentes junto a cada frase)
const ig = '<span><a href="https://www.instagram.com/t_nexuswt/?srsltid=AY6E">Instagram</a>\n·t_nexuswt\n+1</span>'
const PAGE = `<div data-subtree="aimc">
<div>Respuesta del Modo IA para ${real.query}</div>
<div>[Inicio del resaltado]
Varias tiendas online realizan envíos de combos de comida a domicilio en Holguín, Cuba
[Fin del resaltado]</div>
<div>, tanto plataformas con cobertura nacional como negocios enfocados específicamente en la provincia.</div>
<div>${ig}</div>
<h3>Tiendas enfocadas en Holguín y el oriente</h3>
<div>Torres Nexus: Ofrece combos de alimentos, aseo y bebidas con entregas de 24 a 48 horas en la ciudad de Holguín y sus municipios (como Banes, Mayarí, Gibara y Moa), además de punto de recogida local.</div>
<div>${ig}</div>
<p>Cubakilos: Cuenta con una sección dedicada a la ciudad de Holguín con combos básicos de alimentos. <a href="https://cubakilos.com/tienda/provincia/holguin-holguin-2/?srsltid=AY6E961W">Cubakilos</a></p>
<p>DimeCuba: Permite filtrar combos de alimentos según la provincia. <a href="https://www.dimecuba.com/envios/categoria/Combos-de-Comida-para-Cuba?srsltid=x&amp;utm_source=google">DimeCuba</a></p>
<div>+4</div>
<div>Probar sin personalización</div>
<div>+8</div>
<ul><li><a href="https://cubakilos.com/tienda/provincia/holguin-holguin-2/">Cubakilos</a> Envío de comida a Holguín (ciudad), Cuba | Cubakilos</li></ul>
<div>Mostrar todo</div>
</div>`

describe('Lector del modo IA con la respuesta real', () => {
  it('la respuesta sin marcas ni botones de Google', () => {
    document.body.innerHTML = PAGE; window.history.pushState({}, '', '/search?udm=50&q=x')
    const r = readAi()
    expect(r.answer).toMatch(/^Varias tiendas online/)
    expect(r.answer).not.toMatch(/resaltado|Respuesta del Modo IA|Probar sin personalización|^\+\d/m)
    expect(r.answer).not.toMatch(/·t_nexuswt|^Instagram$/m)
    expect(r.answer).toMatch(/^Torres Nexus: Ofrece combos/m)
  })
  it('una fuente por dirección (sin srsltid ni utm) y, para la cuenta citada, la frase que nombra la tienda', () => {
    const r = readAi()
    expect(r.results.map((x) => x.url)).toEqual(['https://www.instagram.com/t_nexuswt/', 'https://cubakilos.com/tienda/provincia/holguin-holguin-2/', 'https://www.dimecuba.com/envios/categoria/Combos-de-Comida-para-Cuba'])
    expect(r.results[0].snippet).toMatch(/^Torres Nexus: Ofrece combos/)
  })
})

describe('Tiendas que solo están en redes', () => {
  const hits = [...real.results, { query: real.query, pos: 12, url: 'https://www.instagram.com/t_nexuswt/', title: 'Instagram', mode: 'ai', snippet: 'Torres Nexus: Ofrece combos de alimentos, aseo y bebidas con entregas de 24 a 48 horas en la ciudad de Holguín. Instagram ·t_nexuswt' }]
  it('Torres Nexus queda por confirmar con su Instagram', () => {
    const r = socialShopsFromAi(hits, { brandKeys: ['Kanasta24'], ignored: [], known: [] })
    expect(r.map((c) => [c.name, c.status, c.url])).toEqual([['Torres Nexus', 'pendiente', 'https://www.instagram.com/t_nexuswt/']])
    expect(r[0].socials?.[0]).toMatchObject({ network: 'instagram', confirmed: false })
  })
  it('no si ya está (por nombre o por la cuenta), si se descartó o sin frase que la nombre', () => {
    expect(socialShopsFromAi(hits, { brandKeys: [], ignored: [], known: [newCompetitor('Torres Nexus')] })).toEqual([])
    expect(socialShopsFromAi(hits, { brandKeys: [], ignored: [], known: [newCompetitor('TN', { socials: [{ network: 'instagram', handle: 't_nexuswt', url: 'https://www.instagram.com/t_nexuswt/' }] as never })] })).toEqual([])
    expect(socialShopsFromAi(hits, { brandKeys: [], ignored: ['Torres Nexus'], known: [] })).toEqual([])
    expect(socialShopsFromAi(real.results, { brandKeys: [], ignored: [], known: [] })).toEqual([])
  })
})
