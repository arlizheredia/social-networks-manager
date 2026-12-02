/**
 * Almacenamiento para los estados que se guardan en el navegador (zustand persist) que no convierte ni escribe todo el
 * estado en cada cambio: agrupa los cambios y escribe como mucho una vez por segundo, y siempre al ocultar, cerrar o
 * recargar la página. En equipos de pocas prestaciones evita que cada punto de progreso reescriba datos grandes
 * (p. ej. la lista de influencers con sus fotos).
 */
import type { PersistStorage, StorageValue } from 'zustand/middleware'

const pending = new Map<string, StorageValue<unknown>>()
let timer: ReturnType<typeof setTimeout> | undefined

function flush() {
  clearTimeout(timer); timer = undefined
  pending.forEach((v, k) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* almacenamiento lleno o bloqueado */ } })
  pending.clear()
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush)
  window.addEventListener('beforeunload', flush)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
}

/** Para `persist(…, { storage: lazyStorage() })`. */
export function lazyStorage<S>(delay = 1000): PersistStorage<S> {
  return {
    getItem: (name) => {
      if (pending.has(name)) return pending.get(name) as StorageValue<S>
      try { const raw = localStorage.getItem(name); return raw ? (JSON.parse(raw) as StorageValue<S>) : null } catch { return null }
    },
    setItem: (name, value) => { pending.set(name, value as StorageValue<unknown>); if (!timer) timer = setTimeout(flush, delay) },
    removeItem: (name) => { pending.delete(name); try { localStorage.removeItem(name) } catch { /* */ } },
  }
}
/**
 * Con la app abierta en varias pestañas, cada una tiene su copia del estado: cuando otra pestaña guarda, esta vuelve a
 * leer lo guardado (así una pestaña antigua no pisa lo que se cambió en otra).
 */
export function syncAcrossTabs(name: string, store: { persist: { rehydrate: () => unknown } }) {
  if (typeof window === 'undefined') return
  window.addEventListener('storage', (e) => { if (e.key === name && e.newValue != null && !pending.has(name)) void store.persist.rehydrate() })
}
/** Escribe ya lo pendiente (p. ej. antes de exportar una copia de seguridad). */
export const flushStorage = flush
