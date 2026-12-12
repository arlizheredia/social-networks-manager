/** IA de la app en dos niveles (ligera y recomendada): cuál se usa, qué se reconoce y cómo se limpia la redacción. */
import { afterEach, describe, expect, it } from 'vitest'
import { AI_TIERS, chooseTier, modelFilesInFolder, scanCache, stripThink, tierMb, useAI } from '@/features/ai/engine'

/** Caché del navegador simulada con los archivos de los modelos indicados. */
function fakeCache(models: string[], onnx: Record<string, string> = {}) {
  const urls = models.flatMap((m) => ['config.json', 'tokenizer.json', 'onnx/' + (onnx[m] || 'model_quantized.onnx')].map((f) => ({ url: `https://huggingface.co/${m}/resolve/main/${f}` })))
  ;(globalThis as { caches?: unknown }).caches = { open: async () => ({ keys: async () => urls }) }
}
const L = AI_TIERS.ligera, R = AI_TIERS.recomendada
afterEach(() => { localStorage.clear(); delete (globalThis as { caches?: unknown }).caches })

describe('Niveles de la IA', () => {
  it('por defecto se elige la recomendada; si no está instalada, se usa la ligera', async () => {
    fakeCache([L.sem.id, L.llm.id])
    expect(await scanCache()).toBe(true)
    expect(useAI.getState()).toMatchObject({ want: 'recomendada', tier: 'ligera', installed: true, have: { ligera: true, recomendada: false } })
  })
  it('con las dos instaladas se usa la elegida', async () => {
    fakeCache([L.sem.id, L.llm.id, R.sem.id, R.llm.id], { [R.sem.id]: 'model_q4.onnx', [R.llm.id]: 'model_q4f16.onnx' })
    await chooseTier('recomendada')
    expect(useAI.getState()).toMatchObject({ tier: 'recomendada', installed: true })
    await chooseTier('ligera')
    expect(useAI.getState().tier).toBe('ligera')
  })
  it('un nivel a medias (falta un modelo) no cuenta como instalado', async () => {
    fakeCache([R.sem.id])
    expect(await scanCache()).toBe(false)
    expect(useAI.getState()).toMatchObject({ installed: false, have: { ligera: false, recomendada: false } })
  })
  it('tamaños: la recomendada pesa más sin tarjeta gráfica (formato para el procesador)', () => {
    expect(tierMb('ligera')).toBe(630)
    expect(tierMb('recomendada', true)).toBeLessThan(tierMb('recomendada', false))
  })
  it('EmbeddingGemma no usa fp16 y lleva sus prefijos de consulta y texto', () => {
    expect(R.sem.dtype).toBe('q4')
    expect(R.sem.query).toBe('task: search result | query: ')
    expect(R.sem.passage).toBe('title: none | text: ')
    expect(R.sem.pooled).toBe(true)
  })
})

describe('Redacción y carpetas', () => {
  it('quita el razonamiento de Qwen3 de la respuesta', () => {
    expect(stripThink('<think>\n\n</think>\n\nHola, gracias.')).toBe('Hola, gracias.')
    expect(stripThink('<think>pienso…</think>Respuesta')).toBe('Respuesta')
    expect(stripThink('Respuesta <think>sin cerrar')).toBe('Respuesta')
    expect(stripThink('Texto normal')).toBe('Texto normal')
  })
  it('reconoce las carpetas de los modelos de la IA recomendada', () => {
    const f = (path: string) => Object.assign(new File(['x'], path.split('/').pop()!), { webkitRelativePath: path })
    const r = modelFilesInFolder([f('ia/embeddinggemma-300m-ONNX/onnx/model_q4.onnx'), f('ia/embeddinggemma-300m-ONNX/onnx/model_q4.onnx_data'), f('ia/Qwen3-1.7B-ONNX/config.json')])
    expect(r.map((x) => `${x.model}|${x.file}`)).toEqual([`${R.sem.id}|onnx/model_q4.onnx`, `${R.sem.id}|onnx/model_q4.onnx_data`, `${R.llm.id}|config.json`])
  })
})
