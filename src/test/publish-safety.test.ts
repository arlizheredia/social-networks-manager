/** Ritmo de publicación en grupos: pausas que varían, descansos, máximos por hora y día, y bloqueo tras un aviso. */
import { beforeEach, describe, expect, it } from 'vitest'
import { dayCapNow, estimateMs, gate, humanTimes, shuffled, waitAfter } from '@/features/publisher/logic'
import { finalText, hasVariants, pickVariants } from '@/features/publisher/fb'
import { DEF_SETTINGS, getPub, lockHours, registerWarning, SAFE, setPub, type PublisherState } from '@/features/publisher/store'

const T0 = Date.parse('2026-12-19T10:00:00Z'), min = 60e3
/** estado con publicaciones hechas a esas horas */
const st = (times: number[], x: Partial<PublisherState> = {}): PublisherState => ({
  ...getPub(), settings: { ...DEF_SETTINGS }, lock: null, warnings: [],
  history: [{ id: 'h', date: T0, url: '', text: '', mediaCount: 0, appendUrl: false, ack: false, items: times.map((at, i) => ({ gid: 'g' + i, name: 'G' + i, url: '', notes: '', status: 'done' as const, at })) }], ...x,
})
beforeEach(() => setPub({ warnings: [], lock: null, lockMsg: '' }))

describe('Pausa variable y descansos', () => {
  it('la pausa varía entre el 60 % y el 160 % y es estable para la misma publicación', () => {
    const waits = Array.from({ length: 40 }, (_, i) => waitAfter([T0 + i * 7 * min], 150).ms / 1000)
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(90)
    expect(Math.max(...waits)).toBeLessThanOrEqual(240)
    expect(new Set(waits.map(Math.round)).size).toBeGreaterThan(20)
    expect(waitAfter([T0], 150)).toEqual(waitAfter([T0], 150))
  })
  it('tras 8 a 12 grupos seguidos hay un descanso de 4 a 8 minutos', () => {
    const streak = (n: number) => Array.from({ length: n }, (_, i) => T0 + i * 3 * min)
    expect(waitAfter(streak(7), 150).rest).toBe(false)
    const at = [8, 9, 10, 11, 12].find((n) => waitAfter(streak(n), 150).rest)!
    expect(at).toBeGreaterThanOrEqual(8)
    const w = waitAfter(streak(at), 150).ms / min
    expect(w).toBeGreaterThanOrEqual(4); expect(w).toBeLessThanOrEqual(8)
    // con pausas largas ya no hace falta
    expect(waitAfter(streak(12), 300).rest).toBe(false)
  })
})

describe('Máximos y bloqueo', () => {
  it('como mucho 15 grupos por hora y el límite diario', () => {
    const hour = Array.from({ length: 15 }, (_, i) => T0 + i * 3 * min)
    expect(gate(st(hour), T0 + 50 * min)).toMatchObject({ ok: false, reason: 'hour', until: T0 + 60 * min })
    const day = Array.from({ length: 60 }, (_, i) => T0 + i * 20 * min)
    expect(gate(st(day), T0 + 60 * 20 * min + 30 * min)).toMatchObject({ ok: false, reason: 'day' })
    expect(gate(st([T0]), T0 + 10 * min)).toEqual({ ok: true })
  })
  it('un aviso bloquea 24 h; otro en la misma semana, 72 h', () => {
    expect(registerWarning('aviso', T0)).toBe(24)
    expect(getPub().lock).toBe(T0 + 24 * 3600e3)
    expect(lockHours(getPub().warnings, T0 + 3 * 864e5)).toBe(72)
    expect(registerWarning('otro', T0 + 3 * 864e5)).toBe(72)
    expect(lockHours(getPub().warnings, T0 + 11 * 864e5)).toBe(24)
  })
  it('después del bloqueo se vuelve poco a poco: la mitad, tres cuartos y luego todo', () => {
    const s = st([], { lock: T0 })
    expect(dayCapNow(s, T0 - 1).cap).toBe(60)
    expect(dayCapNow(s, T0 + 3600e3)).toEqual({ cap: 30, warm: true })
    expect(dayCapNow(s, T0 + 30 * 3600e3)).toEqual({ cap: 45, warm: true })
    expect(dayCapNow(s, T0 + 50 * 3600e3)).toEqual({ cap: 60, warm: false })
  })
  it('60 grupos con el ritmo por defecto llevan unas 4 horas', () => {
    const h = estimateMs(60, 120) / 3600e3
    expect(h).toBeGreaterThan(3.5); expect(h).toBeLessThan(4.5)
    expect(SAFE.MIN_PAUSE).toBe(60)
  })
})

describe('En el grupo, como una persona', () => {
  it('cada difusión recorre los grupos en otro orden (el mismo si se reanuda)', () => {
    const g = Array.from({ length: 20 }, (_, i) => i)
    const a = shuffled(g, 1), b = shuffled(g, 2)
    expect([...a].sort((x, y) => x - y)).toEqual(g)
    expect(a).not.toEqual(g); expect(a).not.toEqual(b)
    expect(shuffled(g, 1)).toEqual(a)
  })
  it('unos segundos mirando el grupo antes de escribir y otros tras publicar, distintos cada vez', () => {
    const t = Array.from({ length: 30 }, (_, i) => humanTimes(T0 + i))
    expect(t.every((x) => x.dwell >= 2500 && x.dwell <= 6000 && x.linger >= 1500 && x.linger <= 4000)).toBe(true)
    expect(new Set(t.map((x) => x.dwell)).size).toBeGreaterThan(20)
  })
})

describe('Variantes del texto', () => {
  it('cada grupo recibe una opción, siempre la misma para el mismo grupo', () => {
    const t = '{Hola|Buenas|Saludos} {grupo}, mira esto'
    const out = ['Ventas Holguín', 'Compras Bayamo', 'Tunas', 'Santiago', 'Moa', 'Gibara'].map((g) => finalText(t, '', g, false))
    expect(out[0]).toMatch(/^(Hola|Buenas|Saludos) Ventas Holguín, mira esto$/)
    expect(new Set(out.map((x) => x.split(' ')[0])).size).toBeGreaterThan(1)
    expect(pickVariants(t, 'Moa')).toBe(pickVariants(t, 'Moa'))
  })
  it('no toca {grupo}, {fecha} ni {enlace}', () => {
    expect(hasVariants('Hola {grupo} {fecha} {enlace}')).toBe(false)
    expect(hasVariants('{a|b}')).toBe(true)
    expect(finalText('Hola {grupo}', 'https://x', 'Ventas', false)).toBe('Hola Ventas')
  })
})
