import { describe, expect, it } from 'vitest'

// motor de IA simulado que se queda atascado: nunca responde
let terminated = 0
class StuckWorker { onmessage: unknown = null; onerror: unknown = null; postMessage() {} terminate() { terminated++ } }
;(globalThis as unknown as { Worker: unknown }).Worker = StuckWorker

describe('La IA no deja el análisis esperando para siempre', () => {
  it('si la redacción no termina a tiempo, se para el motor y la tarea falla (el informe sigue con el resumen fijo)', async () => {
    const { generate, useAI } = await import('@/features/ai/engine')
    useAI.setState({ installed: true, checked: true })
    const t0 = Date.now()
    await expect(generate('sistema', 'usuario', { timeoutMs: 50 })).rejects.toThrow(/tardó demasiado/)
    expect(Date.now() - t0).toBeLessThan(2000)
    expect(terminated).toBe(1)
  })
})
