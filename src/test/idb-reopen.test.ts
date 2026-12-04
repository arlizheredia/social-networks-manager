import { describe, expect, it } from 'vitest'
import { isClosedError, reopening } from '@/lib/idbStore'

/** Petición de apertura simulada: cada apertura da una conexión nueva; la primera ya está «cerrándose». */
function fakeOpen() {
  let n = 0
  const open = () => {
    const i = ++n
    const db = { id: i, close() {}, onclose: null, onversionchange: null,
      transaction() { if (i === 1) throw new DOMException("Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing.", 'InvalidStateError'); return { ok: i } } }
    const req = { result: db, onsuccess: null as null | (() => void), onerror: null, onblocked: null, error: null }
    setTimeout(() => req.onsuccess?.(), 0)
    return req as unknown as IDBOpenDBRequest
  }
  return { open, opened: () => n }
}

describe('Bases de datos del navegador: conexión cerrada', () => {
  it('si el navegador cerró la conexión, se reabre y la operación se repite (sin perder los datos)', async () => {
    const f = fakeOpen()
    const withDb = reopening(f.open)
    const r = await withDb((d) => (d as unknown as { transaction(): { ok: number } }).transaction())
    expect(r).toEqual({ ok: 2 })
    expect(f.opened()).toBe(2)
    // la siguiente usa la conexión nueva, sin reabrir
    await withDb((d) => (d as unknown as { transaction(): unknown }).transaction())
    expect(f.opened()).toBe(2)
  })
  it('reconoce el error de conexión cerrada; los demás errores no se reintentan', async () => {
    expect(isClosedError(new DOMException('The database connection is closing.', 'InvalidStateError'))).toBe(true)
    expect(isClosedError(new Error('QuotaExceededError'))).toBe(false)
    const withDb = reopening(fakeOpen().open)
    await expect(withDb(() => { throw new Error('otro') })).rejects.toThrow('otro')
  })
})
