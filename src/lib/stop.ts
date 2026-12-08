/**
 * Detener los procesos largos (análisis de la competencia, «Buscar en Internet», búsqueda de influencers…).
 *
 * Cada proceso se registra al empezar (`startJob`) y comprueba en cada paso (`checkStop`) si el usuario pidió
 * detenerlo: entonces lanza `StopError`, que sus `catch` dejan pasar hasta el final del proceso, donde se conserva lo
 * leído hasta ese momento. Al detener, las búsquedas y lecturas de la extensión en curso terminan ya (si ningún otro
 * proceso las está usando) para no esperar a que acaben.
 */
import { create } from 'zustand'
import { setStopGate, stopExtensionJobs } from '@/features/extension/bridge'

export type JobKind = 'competencia' | 'internet' | 'influencers'

export class StopError extends Error {
  constructor() { super('Detenido por el usuario'); this.name = 'StopError' }
}
export const isStop = (e: unknown) => e instanceof StopError || (!!e && typeof e === 'object' && (e as Error).name === 'StopError')

interface StopState { running: JobKind[]; stopping: JobKind[] }
export const useStop = create<StopState>(() => ({ running: [], stopping: [] }))

/** Empieza un proceso (borra una petición de detenerlo que hubiera quedado de antes). */
export function startJob(kind: JobKind) {
  useStop.setState((s) => ({ running: [...s.running.filter((k) => k !== kind), kind], stopping: s.stopping.filter((k) => k !== kind) }))
}
/** Termina un proceso (detenido o no). */
export function endJob(kind: JobKind) {
  useStop.setState((s) => ({ running: s.running.filter((k) => k !== kind), stopping: s.stopping.filter((k) => k !== kind) }))
}
export const stopRequested = (kind: JobKind) => useStop.getState().stopping.includes(kind)
/** Lanza `StopError` si el usuario pidió detener el proceso. */
export function checkStop(kind: JobKind) {
  if (stopRequested(kind)) throw new StopError()
}
/** Algún proceso se está deteniendo y ninguno sigue en marcha (las búsquedas y lecturas nuevas ya no se hacen). */
export function anyStopping() {
  const st = useStop.getState()
  return st.stopping.length > 0 && st.running.every((k) => st.stopping.includes(k))
}
setStopGate((cmd) => (cmd === 'search' || cmd === 'sites' || cmd === 'site' || cmd === 'reviews') && anyStopping())

/** El usuario pide detener el proceso: para en el siguiente paso. */
export function requestStop(kind: JobKind) {
  const st = useStop.getState()
  if (!st.running.includes(kind) || st.stopping.includes(kind)) return
  useStop.setState({ stopping: [...st.stopping, kind] })
  // las búsquedas de la extensión son de todos: solo se cortan si no hay otro proceso en marcha que las use
  if (st.running.every((k) => k === kind || st.stopping.includes(k))) stopExtensionJobs()
}
