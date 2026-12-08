/**
 * Decisión del modo IA dentro de la extensión (con Chrome simulado): si responde se usan sus fuentes; si no está
 * disponible o no termina, la misma consulta va en modo normal; tras 3 fallos seguidos se deja unas horas.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a: string, b: string) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
type AiOut = { challenge: boolean; unavailable: boolean; answer: string; len: number; results: { title: string; url: string; snippet: string }[] }

/** webSearch con Chrome simulado: `ai` decide qué devuelve el modo IA en cada consulta. */
function harness(ai: (q: string) => AiOut | 'normal-only', store: Record<string, unknown> = {}, net = () => true) {
  let url = '', opened = 0
  const chrome = {
    tabs: { create: async (o: { url: string }) => { opened++; url = o.url; return { id: 1 } }, update: async (_id: number, o: { url?: string }) => { if (o.url) { opened++; url = o.url } return {} }, remove: async () => {}, get: async () => ({ windowId: 1 }) },
    windows: { update: async () => {} },
    storage: { local: { get: async (k: string) => ({ [k]: store[k] }), set: async (o: Record<string, unknown>) => Object.assign(store, o) } },
    scripting: { executeScript: async (o: { func: { name: string } }) => {
      const q = decodeURIComponent((url.match(/[?&]q=([^&]+)/) || [])[1] || '').replace(/\+/g, ' ')
      if (o.func.name === 'readAi') { const r = ai(q); return [{ result: r === 'normal-only' ? { challenge: false, unavailable: true, answer: '', len: 0, results: [] } : r }] }
      return [{ result: { challenge: false, empty: false, results: Array.from({ length: 5 }, (_, i) => ({ title: `R${i}`, url: `https://normal${i}.com/`, snippet: '' })) } }]
    } },
  }
  const webSearch = new Function('chrome', 'progress', 'osNotify', 'appTabId', 'netOk', `const sleep = () => Promise.resolve();\nconst stopped = () => false;\nconst sleepStop = () => Promise.resolve();\nconst OFFLINE = 'Sin conexión a Internet';\nfunction readResults() {}\nfunction readAi() {}\n${grab('const aiState =', '/* Resultados de Bing')}\n${grab('function cleanHits', 'async function preview')}\nreturn webSearch`)(chrome, () => {}, () => {}, null, async () => net()) as (job: unknown) => Promise<{ ok: boolean; error?: string; results: { query: string; url: string; mode: string }[]; answers: Record<string, string>; ai: { state: string; reason: string; used: number; fallbacks: { q: string; reason: string }[] } }>
  return { webSearch, store, opened: () => opened }
}
const answer = (n = 2): AiOut => ({ challenge: false, unavailable: false, answer: 'x'.repeat(400), len: 400, results: Array.from({ length: n }, (_, i) => ({ title: `F${i}`, url: `https://fuente${i}.com/`, snippet: 'contexto' })) })

describe('Modo IA con respaldo a la búsqueda normal', () => {
  it('sin conexión no se abren más pestañas: devuelve el fallo de conexión (la app espera a que vuelva)', async () => {
    let n = 0
    const h = harness(() => answer(), {}, () => ++n <= 1)
    const r = await h.webSearch({ queries: ['a', 'b', 'c', 'd'], cacheDays: 0 })
    expect(h.opened()).toBe(1)
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/Sin conexión/)
    expect(r.results.length).toBe(5) // lo leído antes del corte se devuelve
  })
  it('si responde, sus fuentes (modo «ai») y su respuesta; las demás consultas, normales', async () => {
    const { webSearch } = harness(() => answer())
    const r = await webSearch({ queries: [{ q: '¿Qué tiendas…?', mode: 'ai' }, 'kanasta24 facebook'], cacheDays: 0 })
    expect(r.results.filter((x) => x.mode === 'ai').map((x) => x.url)).toEqual(['https://fuente0.com/', 'https://fuente1.com/'])
    expect(r.results.filter((x) => x.query === 'kanasta24 facebook').every((x) => x.mode === 'normal')).toBe(true)
    expect(r.answers['¿Qué tiendas…?']).toHaveLength(400)
    expect(r.ai).toMatchObject({ state: 'ok', used: 1, fallbacks: [] })
  })
  it('no disponible: esa consulta va en modo normal y el modo IA se deja un día', async () => {
    const { webSearch, store } = harness(() => 'normal-only')
    const r = await webSearch({ queries: [{ q: '¿A?', mode: 'ai' }, { q: '¿B?', mode: 'ai' }], cacheDays: 0 })
    expect(r.results.every((x) => x.mode === 'normal')).toBe(true)
    expect(r.results.filter((x) => x.query === '¿B?').length).toBe(5)
    expect(r.ai.fallbacks).toEqual([{ q: '¿A?', reason: 'unavailable' }]) // la segunda ya no lo intenta
    expect((store.aiMode as { offUntil: number }).offUntil).toBeGreaterThan(Date.now() + 20 * 3600e3)
    expect(r.ai.state).toBe('off')
  })
  it('sin respuesta (no termina): a normal; con 3 fallos seguidos, se deja 6 horas', async () => {
    const { webSearch, store } = harness(() => ({ challenge: false, unavailable: false, answer: '', len: 0, results: [] }))
    const r = await webSearch({ queries: ['¿1?', '¿2?', '¿3?', '¿4?'].map((q) => ({ q, mode: 'ai' })), cacheDays: 0 })
    expect(r.ai.fallbacks.map((f) => f.reason)).toEqual(['timeout', 'timeout', 'timeout'])
    expect(r.results.filter((x) => x.query === '¿4?').every((x) => x.mode === 'normal')).toBe(true)
    const off = (store.aiMode as { offUntil: number }).offUntil
    expect(off).toBeGreaterThan(Date.now() + 5 * 3600e3)
    expect(off).toBeLessThan(Date.now() + 7 * 3600e3)
  })
  it('sin el seguimiento de Google (srsltid) ni la misma dirección repetida, también en lo guardado', async () => {
    const store = { searchCache: { 'ai|¿a?|0': { at: Date.now(), results: [{ query: '¿A?', pos: 0, title: 'C', url: 'https://c.com/x?srsltid=1', snippet: '', mode: 'ai' }, { query: '¿A?', pos: 1, title: 'C', url: 'https://c.com/x', snippet: '', mode: 'ai' }] } } }
    const { webSearch } = harness(() => answer(), store)
    const r = await webSearch({ queries: [{ q: '¿A?', mode: 'ai' }] })
    expect(r.results.map((x) => x.url)).toEqual(['https://c.com/x'])
  })
  it('con el modo IA desactivado en la app, todo en normal', async () => {
    const { webSearch } = harness(() => answer())
    const r = await webSearch({ queries: [{ q: '¿A?', mode: 'ai' }], cacheDays: 0, ai: false })
    expect(r.results.every((x) => x.mode === 'normal')).toBe(true)
  })
})
