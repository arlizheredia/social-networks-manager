import { describe, expect, it, vi } from 'vitest'
import { isNetProblem, withNetRetry } from '@/lib/retry'

describe('Reintentos ante problemas de conexión', () => {
  it('reconoce los errores de conexión', () => {
    expect(isNetProblem(new Error('Failed to fetch'))).toBe(true)
    expect(isNetProblem('La extensión no respondió a tiempo.')).toBe(true)
    expect(isNetProblem('Enlace no admitido')).toBe(false)
  })
  it('reintenta lo que falla por la red y devuelve el resultado cuando sale bien', async () => {
    const fn = vi.fn().mockResolvedValueOnce({ ok: false, error: 'network error' }).mockResolvedValueOnce({ ok: false, error: 'timeout' }).mockResolvedValue({ ok: true })
    const waits: string[] = []
    const r = await withNetRetry(fn, { baseMs: 5, isNetFail: (x: { ok: boolean; error?: string }) => !x.ok && isNetProblem(x.error), onWait: (m) => waits.push(m) })
    expect(r).toEqual({ ok: true })
    expect(fn).toHaveBeenCalledTimes(3)
    expect(waits[0]).toMatch(/se reintenta en/)
  })
  it('no reintenta los errores que no son de conexión y se rinde tras el máximo', async () => {
    const bad = vi.fn().mockResolvedValue({ ok: false, error: 'Enlace no admitido' })
    await withNetRetry(bad, { baseMs: 5, isNetFail: (x: { ok: boolean; error?: string }) => !x.ok && isNetProblem(x.error) })
    expect(bad).toHaveBeenCalledTimes(1)
    const net = vi.fn().mockRejectedValue(new Error('Failed to fetch'))
    await expect(withNetRetry(net, { baseMs: 1, tries: 3 })).rejects.toThrow('Failed to fetch')
    expect(net).toHaveBeenCalledTimes(3)
  })
})
