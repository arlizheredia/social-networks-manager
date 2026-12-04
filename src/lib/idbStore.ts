/**
 * Almacén de IndexedDB que se recupera solo. El navegador puede cerrar la conexión con la base de datos (pestaña en
 * segundo plano mucho tiempo, ahorro de memoria, cambios desde las herramientas de desarrollo…): con la conexión
 * guardada y ya cerrada, cada lectura fallaba («The database connection is closing») y la app parecía vacía aunque
 * los datos seguían ahí. Aquí, si la conexión se cierra, se vuelve a abrir y la operación se repite.
 * Es compatible con idb-keyval (mismo nombre de base y de almacén: los datos guardados se siguen leyendo).
 */
import type { UseStore } from 'idb-keyval'

/** ¿El error es de una conexión cerrada (se arregla reabriendo)? */
export const isClosedError = (e: unknown) => {
  const n = (e as DOMException | null)?.name || '', m = String((e as Error | null)?.message || e || '')
  return n === 'InvalidStateError' || /connection is clos|database connection|is closing|closed database/i.test(m)
}

/** Abre una base de datos y la reabre si el navegador cierra la conexión. */
export function reopening(open: () => IDBOpenDBRequest) {
  let dbp: Promise<IDBDatabase> | null = null
  const get = () => (dbp ||= new Promise<IDBDatabase>((res, rej) => {
    const r = open()
    r.onsuccess = () => {
      const d = r.result
      // si el navegador la cierra (o otra pestaña necesita actualizarla), la próxima operación abre otra
      d.onclose = () => { if (dbp && d === current) dbp = null }
      d.onversionchange = () => { try { d.close() } catch { /* */ } if (d === current) dbp = null }
      current = d
      res(d)
    }
    r.onerror = () => { dbp = null; rej(r.error || new Error('No se pudo abrir la base de datos del navegador.')) }
    r.onblocked = () => { /* otra pestaña con la versión anterior: se abre cuando la cierre */ }
  }))
  let current: IDBDatabase | null = null
  /** Ejecuta `fn` con la base abierta; si la conexión estaba cerrada, la reabre y lo intenta de nuevo (hasta 2 veces). */
  return async function withDb<T>(fn: (d: IDBDatabase) => PromiseLike<T> | T): Promise<T> {
    for (let i = 0; ; i++) {
      try { return await fn(await get()) } catch (e) {
        if (i < 2 && isClosedError(e)) { dbp = null; current = null; continue }
        throw e
      }
    }
  }
}

/** Igual que `createStore` de idb-keyval, pero se recupera si la conexión se cierra. */
export function createStore(dbName: string, storeName: string): UseStore {
  const withDb = reopening(() => {
    const r = indexedDB.open(dbName)
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(storeName)) r.result.createObjectStore(storeName) }
    return r
  })
  return (mode, callback) => withDb((d) => callback(d.transaction(storeName, mode).objectStore(storeName)))
}
