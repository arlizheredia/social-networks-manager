/**
 * Almacenamiento de los estados grandes que se guardan en el navegador (zustand persist): la ficha de la marca, los
 * competidores y los influencers.
 *
 * - Se guardan en IndexedDB (cientos de MB), no en localStorage (unos 5 MB por sitio, compartidos con el resto de la
 *   app): con muchos competidores, páginas leídas y fotos de influencers, localStorage se llenaba, los cambios dejaban
 *   de guardarse sin aviso y, al recargar la página (p. ej. tras publicar una versión nueva), volvía una copia antigua.
 *   Lo guardado antes en localStorage se traslada solo la primera vez.
 * - Agrupa los cambios y escribe como mucho una vez por segundo, y siempre al ocultar, cerrar o recargar la página (en
 *   equipos de pocas prestaciones evita reescribir datos grandes en cada punto de progreso).
 * - No escribe nada hasta haber leído lo guardado: así un cambio hecho antes de terminar de cargar nunca pisa los datos.
 * - Con la app abierta en varias pestañas, cuando una guarda, las demás vuelven a leer lo guardado.
 * Sin IndexedDB (p. ej. en las pruebas) se usa localStorage, como antes.
 */
import { get as idbGet, set as idbSet, del as idbDel, type UseStore } from 'idb-keyval'
import { createStore } from './idbStore'
import type { PersistStorage, StorageValue } from 'zustand/middleware'

const idb: UseStore | null = typeof indexedDB !== 'undefined' ? createStore('snm-state', 'kv') : null
const pending = new Map<string, StorageValue<unknown>>()
/** Estados ya cargados del todo: hasta entonces no se escribe (un estado aún vacío no puede pisar lo guardado). */
const loaded = new Set<string>()
/** Estados cuya lectura falló: no se escribe nada en esta sesión (mejor no guardar que borrar lo guardado). */
const failed = new Set<string>()
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('snm-state') : null
let timer: ReturnType<typeof setTimeout> | undefined
let warned = false

/** Si no se puede guardar, se avisa una vez (antes fallaba en silencio). */
function warn(e: unknown) {
  console.error('[Social Networks Manager] No se pudieron guardar los datos:', e)
  if (warned) return
  warned = true
  void import('@/components/ui/Toast').then((m) => m.toast('No se pudieron guardar los últimos cambios: el almacenamiento del navegador está lleno o bloqueado. Haz una copia de seguridad (Ajustes) y libera espacio.', 'warning')).catch(() => {})
}

function writeLocal(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { warn(e) } }

function flush() {
  clearTimeout(timer); timer = undefined
  pending.forEach((v, k) => {
    if (idb) idbSet(k, JSON.stringify(v), idb).then(() => channel?.postMessage(k), (e) => { warn(e); writeLocal(k, v) })
    else writeLocal(k, v)
  })
  pending.clear()
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush)
  window.addEventListener('beforeunload', flush)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
}

/** Para `persist(…, { storage: lazyStorage() })`. */
export function lazyStorage<S>(delay = 1000): PersistStorage<S> {
  const readLocal = (name: string) => { try { const raw = localStorage.getItem(name); return raw ? (JSON.parse(raw) as StorageValue<S>) : null } catch { return null } }
  return {
    getItem: (name) => {
      if (pending.has(name)) return pending.get(name) as StorageValue<S>
      if (!idb) { loaded.add(name); return readLocal(name) }
      return (async () => {
        let v: StorageValue<S> | null = null
        try {
          const raw = await idbGet<string>(name, idb)
          if (raw) {
            v = JSON.parse(raw) as StorageValue<S>
            // una pestaña con la versión anterior de la app pudo seguir guardando en localStorage: si esa copia tiene
            // más datos, se recupera (y se libera ese espacio)
            const old = (() => { try { return localStorage.getItem(name) } catch { return null } })()
            // (la de IndexedDB se guarda aparte antes, por si la recuperada fuera más antigua: nada se pierde)
            if (old && old.length > raw.length * 1.2) { try { v = JSON.parse(old) as StorageValue<S>; await idbSet(name + '.antes', raw, idb); await idbSet(name, old, idb); localStorage.removeItem(name) } catch { /* se queda la de IndexedDB */ } }
            else if (old) { try { localStorage.removeItem(name) } catch { /* */ } }
            // copia de lo que había al abrir la app (para recuperarlo si algo saliera mal durante la sesión)
            void idbSet(name + '.inicio', raw, idb).catch(() => {})
          }
        } catch (e) {
          // no se pudo leer: en esta sesión no se escribe, para no pisar lo guardado con un estado vacío
          failed.add(name); console.error('[Social Networks Manager] No se pudieron leer los datos guardados:', e)
          // los datos siguen guardados; mientras no se lean, lo que se cambie no se guarda (para no pisarlos): se avisa
          void import('@/components/ui/Toast').then((m) => m.toast('No se pudieron leer los datos guardados en este navegador (siguen guardados). Recarga la página: hasta entonces, los cambios no se guardan para no sobrescribirlos.', 'warning')).catch(() => {})
          return readLocal(name)
        }
        if (!v) {
          // primera vez con IndexedDB: se trae lo que había en localStorage y se libera ese espacio
          v = readLocal(name)
          if (v) { try { await idbSet(name, JSON.stringify(v), idb); localStorage.removeItem(name) } catch { /* se queda en localStorage */ } }
        }
        // (se marca como cargado cuando el estado termina de hidratarse: ver syncAcrossTabs)
        return v
      })()
    },
    setItem: (name, value) => {
      if (!loaded.has(name) || failed.has(name)) return
      pending.set(name, value as StorageValue<unknown>)
      // en equipos de pocas prestaciones se agrupan más cambios: cada escritura convierte a texto todo el estado
      if (!timer) timer = setTimeout(flush, typeof document !== 'undefined' && document.documentElement.classList.contains('lite') ? Math.max(delay, 4000) : delay)
    },
    removeItem: (name) => {
      pending.delete(name)
      try { localStorage.removeItem(name) } catch { /* */ }
      if (idb) void idbDel(name, idb).catch(() => {})
    },
  }
}

/**
 * Con la app abierta en varias pestañas, cada una tiene su copia del estado: cuando otra pestaña guarda, esta vuelve a
 * leer lo guardado (así una pestaña antigua no pisa lo que se cambió en otra). Vale para los estados en IndexedDB
 * (aviso entre pestañas) y en localStorage (evento «storage»).
 */
export function syncAcrossTabs(name: string, store: { persist: { rehydrate: () => unknown; hasHydrated: () => boolean; onFinishHydration: (fn: () => void) => () => void } }) {
  // solo se escribe cuando el estado guardado ya se cargó y se mezcló con el de la app (nunca un estado a medias)
  if (store.persist.hasHydrated()) loaded.add(name)
  store.persist.onFinishHydration(() => loaded.add(name))
  if (typeof window === 'undefined') return
  const reload = () => { if (!pending.has(name)) void store.persist.rehydrate() }
  window.addEventListener('storage', (e) => { if (e.key === name && e.newValue != null) reload() })
  channel?.addEventListener('message', (e) => { if (e.data === name) reload() })
}
/** ¿Ya se leyó lo guardado de este estado, sin errores? (si no, no se debe escribir nada que dependa de él) */
export const storageReady = (name: string) => loaded.has(name) && !failed.has(name)
/** Escribe ya lo pendiente (p. ej. antes de exportar una copia de seguridad). */
export const flushStorage = flush
