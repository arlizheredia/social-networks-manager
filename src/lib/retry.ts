/**
 * Reintentos ante problemas de conexión para los procesos automáticos: si no hay Internet se espera a que vuelva y,
 * si falla por la red, se reintenta con esperas crecientes. Así el usuario puede dejar un proceso en marcha e irse.
 */
const NET = /(red|conexi[oó]n|network|internet|tiempo|timeout|timed out|no respond|sin respuesta|failed to fetch|err_|desconect|offline)/i

/** ¿El error (o el mensaje) es de conexión? */
export const isNetProblem = (msg: unknown) => (typeof navigator !== 'undefined' && !navigator.onLine) || NET.test(String((msg as Error)?.message ?? msg ?? ''))

/** Espera a que vuelva la conexión (o a que pase `maxMs`, o a que `cancelled` diga que se dejó). Devuelve true si hay conexión. */
export function waitOnline(maxMs = 30 * 60_000, cancelled?: () => boolean): Promise<boolean> {
  if (typeof navigator === 'undefined' || navigator.onLine) return Promise.resolve(true)
  return new Promise((resolve) => {
    const done = (v: boolean) => { clearTimeout(t); clearInterval(c); window.removeEventListener('online', on); resolve(v) }
    const on = () => done(true)
    const t = setTimeout(() => done(navigator.onLine), maxMs)
    const c = setInterval(() => { if (cancelled?.()) done(navigator.onLine) }, 1000)
    window.addEventListener('online', on)
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Ejecuta `fn` y, si falla por la conexión (excepción o resultado con `isNetFail`), espera y reintenta: primero a que
 * vuelva Internet y después con esperas crecientes (`baseMs`, el doble… hasta 5 min), como mucho `tries` veces.
 * `onWait` recibe el aviso para mostrarlo («Sin conexión: se reintenta en 40 s»).
 */
export async function withNetRetry<T>(fn: () => Promise<T>, o: { tries?: number; baseMs?: number; isNetFail?: (r: T) => boolean; onWait?: (msg: string) => void; cancelled?: () => boolean } = {}): Promise<T> {
  const tries = o.tries ?? 6, base = o.baseMs ?? 15_000
  for (let i = 1; ; i++) {
    let r: T | undefined, err: unknown = null
    if (!navigator.onLine && !o.cancelled?.()) { o.onWait?.('Sin conexión a Internet: se reanuda sola cuando vuelva…'); await waitOnline(undefined, o.cancelled) }
    try { r = await fn() } catch (e) { err = e }
    const failed = err ? isNetProblem(err) : r !== undefined && !!o.isNetFail?.(r)
    if (!failed || i >= tries || o.cancelled?.()) { if (err) throw err; return r as T }
    const ms = Math.min(5 * 60_000, base * 2 ** (i - 1))
    o.onWait?.(`${navigator.onLine ? 'Problema de conexión' : 'Sin conexión a Internet'}: se reintenta en ${Math.round(ms / 1000)} s (intento ${i + 1} de ${tries})…`)
    const end = Date.now() + ms
    // si se va la conexión durante la espera, se espera a que vuelva y se reintenta en el acto
    while (Date.now() < end && !o.cancelled?.()) { if (!navigator.onLine) { await waitOnline(undefined, o.cancelled); break } await sleep(Math.min(1000, end - Date.now())) }
  }
}
