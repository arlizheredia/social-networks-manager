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

export interface PublisherResult { ok: boolean; step?: string; error?: string; [k: string]: unknown }

let started = false
export function startExtensionBridge() {
  if (started) return
  started = true
  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || typeof e.data !== 'object') return
    const d = e.data as Record<string, unknown>
    if (d.src === 'fbp-ext') {
      if (d.type === 'hello') useExtension.setState((s) => ({ publisher: String(d.version), version: s.version ?? String(d.version) }))
      else if (d.type === 'progress') progressListeners.forEach((l) => l(String(d.step ?? '')))
      else if (typeof d.reply === 'string') {
        pending.get(d.reply)?.(d.res as PublisherResult)
        pending.delete(d.reply)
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

/** Envía una orden al canal de publicación y espera la respuesta. */
export function publisherCommand(cmd: string, job?: unknown, timeoutMs = 10 * 60_000): Promise<PublisherResult> {
  const id = Math.random().toString(36).slice(2)
  const hook = cmd === 'search' ? searchHook : null
  return new Promise((resolve) => {
    const t = setTimeout(() => { pending.delete(id); resolve({ ok: false, step: 'ext', error: 'La extensión no respondió a tiempo.' }) }, timeoutMs)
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
  return withNetRetry(() => send(cmd, job, timeoutMs), { tries: 4, isNetFail: (r) => !r.ok && !r.blocked && (r.step === 'ext' || isNetProblem(r.error)), onWait })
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
