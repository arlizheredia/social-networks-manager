import { describe, expect, it, vi } from 'vitest'
import { lazyStorage, flushStorage } from '@/lib/lazyStorage'
import { isLite, lowEndDevice, useSettings } from '@/store/settings'

describe('Equipos de pocas prestaciones', () => {
  it('el almacenamiento agrupa los cambios y escribe una sola vez (y al cerrar la página)', () => {
    vi.useFakeTimers()
    // equipo normal (en un equipo de pocas prestaciones el modo ligero automático espera más: ver abajo)
    document.documentElement.classList.remove('lite')
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const st = lazyStorage<{ n: number }>(1000)
    // antes de leer lo guardado no se escribe nada (un estado aún vacío no puede pisar los datos)
    st.setItem('snm.test', { state: { n: -1 }, version: 1 })
    expect(st.getItem('snm.test')).toBeNull()
    for (let i = 0; i < 50; i++) st.setItem('snm.test', { state: { n: i }, version: 1 })
    expect(set.mock.calls.filter((c) => c[0] === 'snm.test')).toHaveLength(0)
    expect(st.getItem('snm.test')).toEqual({ state: { n: 49 }, version: 1 })   // lo pendiente se lee sin esperar
    vi.advanceTimersByTime(1000)
    expect(set.mock.calls.filter((c) => c[0] === 'snm.test')).toHaveLength(1)
    st.setItem('snm.test', { state: { n: 50 }, version: 1 })
    flushStorage()                                                           // p. ej. al cerrar o recargar
    expect(JSON.parse(localStorage.getItem('snm.test')!).state.n).toBe(50)
    // modo ligero: agrupa más (escribe a los 4 s, no al segundo)
    document.documentElement.classList.add('lite')
    st.setItem('snm.test', { state: { n: 51 }, version: 1 })
    vi.advanceTimersByTime(1000)
    expect(JSON.parse(localStorage.getItem('snm.test')!).state.n).toBe(50)
    vi.advanceTimersByTime(3000)
    expect(JSON.parse(localStorage.getItem('snm.test')!).state.n).toBe(51)
    document.documentElement.classList.remove('lite')
    set.mockRestore(); vi.useRealTimers()
  })
  it('modo ligero: automático según el equipo, o activado/desactivado a mano', () => {
    const hc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'hardwareConcurrency')
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 2, configurable: true })
    expect(lowEndDevice()).toBe(true)
    useSettings.getState().setLite('auto'); expect(isLite()).toBe(true)
    expect(document.documentElement.classList.contains('lite')).toBe(true)
    useSettings.getState().setLite('off'); expect(isLite()).toBe(false)
    expect(document.documentElement.classList.contains('lite')).toBe(false)
    Object.defineProperty(navigator, 'hardwareConcurrency', { value: 16, configurable: true })
    useSettings.getState().setLite('on'); expect(isLite()).toBe(true)
    useSettings.getState().setLite('auto'); expect(isLite()).toBe(false)
    delete (navigator as unknown as Record<string, unknown>).hardwareConcurrency
    if (hc) Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', hc)
  })
})
