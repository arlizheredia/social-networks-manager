/**
 * Comunicación con la extensión unificada de Social Networks Manager.
 *
 * La extensión inyecta dos puentes en la página (ver extension/):
 *  - Publicación en grupos: la app envía {src:'fbp-app', cmd, id, job} y recibe {src:'fbp-ext', reply:id, res} o {src:'fbp-ext', type:'progress', step}.
 *  - Extracción de comentarios: la app envía {source:'sca-app', type, ...} y recibe {source:'sca-ext', type, ...} (job, progreso, resultados).
 * Ambos anuncian {type:'hello', version} al cargar.
 */
import { isNetProblem, withNetRetry } from '@/lib/retry'
import { isLite } from '@/store/settings'
import { create } from 'zustand'

export interface ExtensionState {
  version: string | null
  /** Versión de cada canal (publicar / comentarios). */
  publisher: string | null
  extractor: string | null
}

export const useExtension = create<ExtensionState>(() => ({ version: null, publisher: null, extractor: null }))

type ScaListener = (msg: Record<string, unknown>) => void
const scaListeners = new Set<ScaListener>()
type ProgressListener = (step: string) => void
const progressListeners = new Set<ProgressListener>()
const pending = new Map<string, (res: PublisherResult) => void>()
/** Orden de cada espera (para poder cortar las búsquedas y lecturas al detener un proceso). */
const pendingCmd = new Map<string, string>()

export interface PublisherResult { ok: boolean; step?: string; error?: string; [k: string]: unknown }
/** Resultado de una orden cortada por el usuario (no es un fallo de red: no se reintenta). */
export const STOPPED: PublisherResult = { ok: false, step: 'stopped', error: 'Detenido por el usuario' }

let started = false
export function startExtensionBridge() {
  if (started) return
  started = true
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object') return
    const d = e.data as Record<string, unknown>
    if (d.src === 'fbp-ext') {
      if (d.type === 'hello') useExtension.setState((s) => ({ publisher: String(d.version), version: s.version ?? String(d.version) }))
      else if (d.type === 'progress') progressListeners.forEach((l) => { try { l(String(d.step ?? '')) } catch { /* un oyente que falla (o que detiene su proceso) no corta a los demás */ } })
      else if (typeof d.reply === 'string') {
        pending.get(d.reply)?.(d.res as PublisherResult)
        pending.delete(d.reply)
        pendingCmd.delete(d.reply)
      }
    } else if (d.source === 'sca-ext') {
      if (d.type === 'hello' || d.type === 'pong') useExtension.setState((s) => ({ extractor: String(d.version), version: s.version ?? String(d.version) }))
      scaListeners.forEach((l) => l(d))
    }
  })
  const ver = document.documentElement.dataset.scaExt
  if (ver) useExtension.setState({ extractor: ver, version: ver })
  pingExtension()
}

export function pingExtension() {
  window.postMessage({ src: 'fbp-app', cmd: 'hello' }, location.origin === 'null' ? '*' : location.origin)
  window.postMessage({ source: 'sca-app', type: 'ping' }, '*')
}

/**
 * Gancho de las búsquedas en Google: prepara cada búsqueda (qué consultas van en modo IA) y recibe su resultado
 * (modo usado, pasos a la búsqueda normal) para el estado y la comparación de rendimiento. Lo registra googleMode.
 */
type SearchHook = { prepare: (job: Record<string, unknown>) => Record<string, unknown>; done: (res: PublisherResult) => void }
let searchHook: SearchHook | null = null
export const setSearchHook = (h: SearchHook | null) => { searchHook = h }

/** ¿Se está deteniendo el proceso que usa esta orden? (lo registra lib/stop: las órdenes nuevas ya no se envían) */
let stopGate: (cmd: string) => boolean = () => false
export const setStopGate = (g: (cmd: string) => boolean) => { stopGate = g }

/** Envía una orden al canal de publicación y espera la respuesta. */
export function publisherCommand(cmd: string, job?: unknown, timeoutMs = 10 * 60_000): Promise<PublisherResult> {
  if (stopGate(cmd)) return Promise.resolve({ ...STOPPED })
  const id = Math.random().toString(36).slice(2)
  const hook = cmd === 'search' ? searchHook : null
  return new Promise((resolve) => {
    const t = setTimeout(() => { pending.delete(id); pendingCmd.delete(id); resolve({ ok: false, step: 'ext', error: 'La extensión no respondió a tiempo.' }) }, timeoutMs)
    pendingCmd.set(id, cmd)
    pending.set(id, (res) => { clearTimeout(t); const r = res ?? { ok: false, error: 'Sin respuesta de la extensión' }; try { hook?.done(r) } catch { /* sin estadísticas */ } resolve(r) })
    // en modo ligero, la extensión abre las pestañas y hace las búsquedas de una en una
    let j = job && typeof job === 'object' && !Array.isArray(job) ? { ...(job as object), lite: isLite() } : job
    if (hook && j && typeof j === 'object') { try { j = hook.prepare(j as Record<string, unknown>) } catch { /* tal cual */ } }
    window.postMessage({ src: 'fbp-app', cmd, id, job: j }, location.origin === 'null' ? '*' : location.origin)
  })
}

/**
 * Como `publisherCommand`, pero si falla por la conexión (sin Internet, la extensión o la red sin responder) espera y
 * reintenta solo (con esperas crecientes): para las búsquedas y lecturas de los procesos automáticos.
 */
export function publisherCommandRetry(cmd: string, job?: unknown, timeoutMs = 10 * 60_000, onWait?: (msg: string) => void, send: typeof publisherCommand = publisherCommand) {
  return withNetRetry(() => send(cmd, job, timeoutMs), { tries: 4, isNetFail: (r) => !r.ok && !r.blocked && r.step !== 'stopped' && (r.step === 'ext' || isNetProblem(r.error)), onWait, cancelled: () => stopGate(cmd) })
}

/**
 * Detiene las búsquedas y lecturas en curso: sus esperas terminan ya (como detenidas) y la extensión deja de abrir
 * pestañas nuevas. No toca la publicación en grupos (tiene su propio «Detener»).
 */
export function stopExtensionJobs(cmds = ['search', 'sites', 'site', 'reviews']) {
  for (const [id, cmd] of [...pendingCmd]) {
    if (!cmds.includes(cmd)) continue
    const r = pending.get(id)
    pending.delete(id); pendingCmd.delete(id)
    r?.({ ...STOPPED })
  }
  try { window.postMessage({ src: 'fbp-app', cmd: 'stop', id: 'stop-' + Date.now() }, location.origin === 'null' ? '*' : location.origin) } catch { /* sin ventana */ }
}

export function onPublisherProgress(l: ProgressListener) {
  progressListeners.add(l)
  return () => { progressListeners.delete(l) }
}

/** Envía un mensaje al canal de extracción de comentarios. */
export function extractorSend(msg: Record<string, unknown>) {
  window.postMessage({ source: 'sca-app', ...msg }, '*')
}

export function onExtractorMessage(l: ScaListener) {
  scaListeners.add(l)
  return () => { scaListeners.delete(l) }
}
