/**
 * Copias automáticas de todos los datos de la app (difusiones, grupos, plantillas, seguimientos y comentarios,
 * competencia, informes e influencers), en una base aparte del navegador. Se hace una al abrir la app (si la última
 * tiene más de 6 horas) y otra cada 6 horas con la app abierta; se conservan las 10 más recientes.
 * Restaurar una copia solo añade lo que falta: nunca borra ni sustituye lo que hay.
 */
import { del, get, keys, set } from 'idb-keyval'
import { createStore } from '@/lib/idbStore'
import { storageReady } from '@/lib/lazyStorage'
import { collectBackup, mergeBackup } from './backup'

const store = () => (st_ ||= createStore('snm-snapshots', 'snap'))
let st_: ReturnType<typeof createStore> | null = null
const KEEP = 10, EVERY = 6 * 3600_000
export interface SnapshotMeta { key: string; at: number; counts: { difusiones: number; grupos: number; seguimientos: number; publicaciones: number; informes: number; competidores: number; influencers: number } }

/** Copia ahora (si hay datos que copiar). Devuelve su resumen o null. */
export async function takeSnapshot(): Promise<SnapshotMeta | null> {
  // solo con los datos ya leídos sin errores: una copia de un estado vacío no sirve
  if (!storageReady('snm.publisher') || !storageReady('snm.competition')) return null
  const data = await collectBackup()
  const counts = { difusiones: data.publisher.history.length, grupos: data.publisher.groups.length, seguimientos: data.comments.db.trackings.length, publicaciones: data.comments.db.posts.length,
    informes: data.competition.reports.length, competidores: data.competition.competitors.length, influencers: data.influencers.length }
  if (!Object.values(counts).some(Boolean)) return null
  const at = Date.now(), key = 'snap:' + new Date(at).toISOString()
  await set(key, data, store())
  const meta: SnapshotMeta = { key, at, counts }
  await set('meta:' + key, meta, store())
  try { localStorage.setItem('snm.snapshotAt', String(at)) } catch { /* */ }
  // también en la carpeta elegida del equipo (sobrevive aunque se borren los datos del navegador)
  await saveToFolder(data, at).catch((e) => console.error('[Social Networks Manager] No se pudo guardar la copia en la carpeta:', e))
  // se conservan las más recientes
  const old = (await listSnapshots()).slice(KEEP)
  for (const m of old) { await del(m.key, store()); await del('meta:' + m.key, store()) }
  return meta
}

/** Copias guardadas, de la más reciente a la más antigua (solo su resumen). */
export async function listSnapshots(): Promise<SnapshotMeta[]> {
  const ks = (await keys(store())).map(String).filter((k) => k.startsWith('meta:'))
  const ms = (await Promise.all(ks.map((k) => get<SnapshotMeta>(k, store())))).filter((x): x is SnapshotMeta => !!x)
  return ms.sort((a, b) => b.at - a.at)
}

/** Restaura una copia: añade lo que falta (no borra ni sustituye nada). */
export async function restoreSnapshot(key: string) {
  const data = await get(key, store())
  if (!data) throw new Error('No se encontró esa copia.')
  await mergeBackup(data as Record<string, unknown>)
}

/* ---------- Copias en una carpeta del equipo (fuera del navegador) ---------- */
type DirHandle = FileSystemDirectoryHandle & { queryPermission?: (o: { mode: string }) => Promise<string>; requestPermission?: (o: { mode: string }) => Promise<string>; values?: () => AsyncIterable<FileSystemHandle> }
const FOLDER_KEY = 'folder'
/** ¿El navegador permite guardar en una carpeta del equipo? (Chrome y Edge de escritorio) */
export const folderSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window
/** Carpeta elegida y si hay permiso para escribir en ella ahora. */
export async function folderStatus(): Promise<{ name: string; granted: boolean; lastAt: number | null } | null> {
  const h = await get<DirHandle>(FOLDER_KEY, store()).catch(() => undefined)
  if (!h) return null
  const p = await h.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt')
  const lastAt = Number(localStorage.getItem('snm.folderAt') || 0) || null
  return { name: h.name, granted: p === 'granted', lastAt }
}
/** Elige la carpeta (con un clic del usuario) y guarda en ella una copia ya. */
export async function chooseFolder() {
  const h = await (window as unknown as { showDirectoryPicker: (o: object) => Promise<DirHandle> }).showDirectoryPicker({ id: 'snm-copias', mode: 'readwrite', startIn: 'documents' })
  await set(FOLDER_KEY, h, store())
  await saveToFolder(await collectBackup(), Date.now())
  return h.name
}
/** Vuelve a dar permiso (el navegador lo pide de nuevo tras reiniciarse): necesita un clic del usuario. */
export async function regrantFolder() {
  const h = await get<DirHandle>(FOLDER_KEY, store())
  if (!h) return false
  const ok = (await h.requestPermission?.({ mode: 'readwrite' })) === 'granted'
  if (ok) await saveToFolder(await collectBackup(), Date.now())
  return ok
}
export const forgetFolder = () => del(FOLDER_KEY, store())
/** Guarda la copia como archivo en la carpeta (si hay permiso) y conserva las 20 más recientes. */
async function saveToFolder(data: unknown, at: number) {
  const h = await get<DirHandle>(FOLDER_KEY, store()).catch(() => undefined)
  if (!h || (await h.queryPermission?.({ mode: 'readwrite' }).catch(() => 'prompt')) !== 'granted') return false
  const name = `social-networks-manager-copia-${new Date(at).toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`
  const f = await h.getFileHandle(name, { create: true })
  const w = await f.createWritable()
  await w.write(JSON.stringify(data)); await w.close()
  try { localStorage.setItem('snm.folderAt', String(at)) } catch { /* */ }
  // se conservan las 20 más recientes de la app (no se toca ningún otro archivo de la carpeta)
  const mine: string[] = []
  if (h.values) for await (const e of h.values()) if (e.kind === 'file' && /^social-networks-manager-copia-.*\.json$/.test(e.name)) mine.push(e.name)
  for (const old of mine.sort().reverse().slice(20)) await h.removeEntry(old).catch(() => {})
  return true
}

/** Programa las copias: una al abrir (si la última tiene más de 6 h, tras unos segundos) y luego cada 6 h. */
export function startSnapshots() {
  const due = () => { try { return Date.now() - Number(localStorage.getItem('snm.snapshotAt') || 0) > EVERY } catch { return true } }
  const tick = () => { if (due()) void takeSnapshot().catch((e) => console.error('[Social Networks Manager] No se pudo hacer la copia automática:', e)) }
  // que el navegador no borre los datos de la app por falta de espacio
  void navigator.storage?.persist?.().catch(() => {})
  setTimeout(tick, 45_000)
  setInterval(tick, 30 * 60_000)
}
