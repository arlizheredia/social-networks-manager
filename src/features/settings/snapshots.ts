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
import { publisherCommand, useExtension } from '@/features/extension/bridge'
import { versionAtLeast } from '@/features/competition/siteAudit'
import { alertBox, toast } from '@/components/ui'

const store = () => (st_ ||= createStore('snm-snapshots', 'snap'))
let st_: ReturnType<typeof createStore> | null = null
const KEEP = 10, EVERY = 6 * 3600_000
export interface SnapshotMeta { key: string; at: number; counts: { difusiones: number; grupos: number; seguimientos: number; publicaciones: number; informes: number; competidores: number; influencers: number } }

/** Copia ahora (si hay datos que copiar). Devuelve su resumen o null. */
export async function takeSnapshot(): Promise<SnapshotMeta | null> {
  // solo con los datos ya leídos sin errores: una copia de un estado vacío no sirve
  if (!storageReady('snm.publisher') || !storageReady('snm.competition')) return null
  const data = await collectBackup()
  const counts = countsOf(data)
  if (!Object.values(counts).some(Boolean)) return null
  const at = Date.now(), key = 'snap:' + new Date(at).toISOString()
  await set(key, data, store())
  const meta: SnapshotMeta = { key, at, counts }
  await set('meta:' + key, meta, store())
  try { localStorage.setItem('snm.snapshotAt', String(at)) } catch { /* */ }
  // también en la carpeta elegida del equipo y en la extensión (sobreviven aunque el navegador borre los datos de la página)
  await saveToFolder(data, at).catch((e) => console.error('[Social Networks Manager] No se pudo guardar la copia en la carpeta:', e))
  await saveToExtension(data, at, counts).catch((e) => console.error('[Social Networks Manager] No se pudo guardar la copia en la extensión:', e))
  // se conservan las más recientes
  const old = (await listSnapshots()).slice(KEEP)
  for (const m of old) { await del(m.key, store()); await del('meta:' + m.key, store()) }
  return meta
}

type Counts = SnapshotMeta['counts']
const countsOf = (data: Awaited<ReturnType<typeof collectBackup>>): Counts => ({ difusiones: data.publisher.history.length, grupos: data.publisher.groups.length, seguimientos: data.comments.db.trackings.length, publicaciones: data.comments.db.posts.length,
  informes: data.competition.reports.length, competidores: data.competition.competitors.length, influencers: data.influencers.length })
export const COUNT_TXT: Record<keyof Counts, string> = { difusiones: 'difusiones', grupos: 'grupos', seguimientos: 'seguimientos', publicaciones: 'publicaciones con comentarios', informes: 'informes de la competencia', competidores: 'competidores', influencers: 'influencers' }

/* ---------- Copias en la extensión (Chrome no las borra aunque borre los datos de la página) ---------- */
/** Extensión que guarda copias. */
export const BACKUP_EXT_VERSION = '2.7.8'
const extOk = () => versionAtLeast(useExtension.getState().publisher, BACKUP_EXT_VERSION)
export interface ExtBackupMeta { at: number; counts: Partial<Counts>; origin: string; size: number }
async function saveToExtension(data: unknown, at: number, counts: Counts) {
  if (!extOk()) return false
  const r = await publisherCommand('backupSave', { at, counts, origin: location.origin, data }, 2 * 60_000)
  if (r.ok) try { localStorage.setItem('snm.extBackupAt', String(at)) } catch { /* */ }
  return !!r.ok
}
/** Copias guardadas en la extensión (de la más reciente a la más antigua). */
export async function listExtBackups(): Promise<ExtBackupMeta[]> {
  if (!extOk()) return []
  const r = await publisherCommand('backupList', {}, 20_000).catch(() => null)
  return r?.ok ? ((r.list as ExtBackupMeta[]) || []) : []
}
/** Restaura una copia de la extensión: añade lo que falta (no borra ni sustituye nada). */
export async function restoreExtBackup(at: number) {
  const r = await publisherCommand('backupGet', { at }, 2 * 60_000)
  if (!r.ok || !r.data) throw new Error(String(r.error || 'No se pudo leer la copia de la extensión.'))
  await mergeBackup(r.data as Record<string, unknown>)
}
/**
 * Lo que tiene una copia y falta aquí (por tipo de dato): p. ej. tras borrar el navegador los datos de la página por
 * falta de espacio en el disco.
 */
export function missingFrom(local: Counts, copy: Partial<Counts>) {
  return (Object.keys(COUNT_TXT) as (keyof Counts)[]).filter((k) => (copy[k] || 0) > (local[k] || 0)).map((k) => ({ k, copy: copy[k] || 0, here: local[k] || 0 }))
}

/**
 * Al abrir la app: si una copia de la extensión de las últimas 2 semanas tiene datos que aquí faltan, se ofrece
 * restaurarlos (solo se añade lo que falta). Cada copia se ofrece una vez.
 */
export async function checkLostData() {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  for (let i = 0; i < 30 && (!storageReady('snm.publisher') || !storageReady('snm.competition') || !useExtension.getState().publisher); i++) await wait(1000)
  if (!storageReady('snm.publisher') || !storageReady('snm.competition') || !extOk()) return
  const list = (await listExtBackups()).filter((m) => Date.now() - m.at < 14 * 864e5 && m.origin === location.origin)
  if (!list.length) return
  const local = countsOf(await collectBackup())
  const seen = (() => { try { return JSON.parse(localStorage.getItem('snm.lostOffered') || '[]') as number[] } catch { return [] } })()
  // la copia con más datos que faltan aquí
  const best = list.map((m) => ({ m, miss: missingFrom(local, m.counts) })).filter((x) => x.miss.length && !seen.includes(x.m.at))
    .sort((a, b) => b.miss.reduce((s, x) => s + x.copy - x.here, 0) - a.miss.reduce((s, x) => s + x.copy - x.here, 0))[0]
  if (!best) return
  try { localStorage.setItem('snm.lostOffered', JSON.stringify([...seen, best.m.at].slice(-20))) } catch { /* */ }
  const when = new Date(best.m.at).toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' })
  const ok = await alertBox('restore', 'Faltan datos en la app',
    `La copia guardada en la extensión el ${when} tiene datos que aquí no están:\n\n${best.miss.map((x) => `· ${COUNT_TXT[x.k]}: ${x.copy} en la copia, ${x.here} aquí`).join('\n')}\n\nEl navegador puede borrar los datos de la página (por ejemplo, si el disco está casi lleno). ¿Restaurar lo que falta? Solo se añade lo que falta; no se borra ni se sustituye nada.`,
    { ok: 'Restaurar', cancel: 'Ahora no' })
  if (!ok) { toast('Puedes restaurarla cuando quieras en Ajustes › Datos › Copias en la extensión.', 'restore'); return }
  try { await restoreExtBackup(best.m.at); toast('Datos restaurados desde la copia de la extensión.', 'restore') } catch (e) { toast((e as Error).message) }
}

/** Protección del navegador: si los datos de la app están protegidos de su borrado automático y el espacio libre. */
export async function storageStatus() {
  const persisted = await navigator.storage?.persisted?.().catch(() => false) ?? false
  const est = await navigator.storage?.estimate?.().catch(() => null) ?? null
  return { persisted, usage: est?.usage ?? 0, quota: est?.quota ?? 0 }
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
  // si faltan datos que sí están en la copia de la extensión (p. ej. el navegador los borró), se ofrece restaurarlos
  setTimeout(() => { void checkLostData().catch((e) => console.error('[Social Networks Manager] No se pudo comprobar la copia de la extensión:', e)) }, 5000)
  // con poco espacio libre, el navegador puede borrar los datos de la página: se avisa (una vez por sesión)
  setTimeout(() => { void storageStatus().then((s) => { if (!s.persisted && s.quota && s.quota - s.usage < 3 * 1024 ** 3) toast('Queda poco espacio en el disco: el navegador puede borrar los datos de la app. Libera espacio; mientras tanto se guardan copias en la extensión (Ajustes › Datos).', 'warning') }).catch(() => {}) }, 8000)
  setTimeout(tick, 45_000)
  setInterval(tick, 30 * 60_000)
}
