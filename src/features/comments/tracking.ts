/**
 * Seguimientos: lista de publicaciones y extracción automática de sus comentarios con la extensión.
 * Reglas del original: secuencial, reintentos con espera exponencial, vigilancia de la extensión, guardados parciales,
 * ritmo prudente y fusión con lo ya guardado (nunca se pierden comentarios).
 */
import { rememberDuration } from '@/lib/eta'
import { isLite } from '@/store/settings'
import { create } from 'zustand'
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval'
import { createStore } from '@/lib/idbStore'
import { download } from '@/lib/util'
import { toast } from '@/components/ui'
import { wsleep } from '@/lib/timers'
import { extractorSend, onExtractorMessage, onPublisherProgress, publisherCommand, stopExtensionJobs, useExtension, type PublisherResult } from '@/features/extension/bridge'
import { isReviewsUrl, reviewsToParsed, REVIEWS_VERSION, versionAtLeast, type RawReview } from './reviews'
import { DB, postLabel, resKey, todayISO, uid, type Post, type TrackItem, type Tracking } from './db'
import { fromExtractor, parseCSV } from './normalize'
import { getPrefs, maxAgeDays } from './prefs'
import { canonUrl, detectPlatform, normL, parseFbDate, platName } from './text'
import type { Parsed, Platform, RawComment } from './types'

export interface Sessions { facebook: boolean; instagram: boolean; tiktok: boolean; known: boolean }
interface TRState {
  posts: Post[]; tracks: Tracking[]
  /** papelera: seguimientos eliminados (con sus comentarios), que se pueden restaurar */
  trash: Tracking[]
  /** seguimientos en curso (pueden ser varios: se turnan en la ventana de extracción) */
  runs: string[]
  /** el primero en curso (compatibilidad) */
  running: string | null
  /** seguimientos en curso pasados a segundo plano */
  bgIds: string[]
  /** seguimiento que se muestra en la ventana flotante */
  win: string | null
  loaded: boolean; sessions: Sessions; tick: number
}
export const useTR = create<TRState>(() => ({ posts: [], tracks: [], trash: [], runs: [], running: null, bgIds: [], win: null, loaded: false, sessions: { facebook: false, instagram: false, tiktok: false, known: false }, tick: 0 }))
/**
 * Repinta el progreso de los seguimientos. La extensión puede avisar varias veces por segundo: se agrupa en un repintado
 * cada 250 ms (800 ms en modo ligero) para no saturar equipos de pocas prestaciones.
 */
let bumpAt = 0, bumpTimer: ReturnType<typeof setTimeout> | null = null
const doBump = () => { bumpAt = Date.now(); bumpTimer = null; useTR.setState((s) => ({ tick: s.tick + 1, tracks: [...s.tracks] })) }
const bump = () => {
  const gap = isLite() ? 800 : 250, wait = gap - (Date.now() - bumpAt)
  if (wait <= 0) doBump()
  else if (!bumpTimer) bumpTimer = setTimeout(doBump, wait)
}

export const countTxt = (n: number, one: string, many: string) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`

/** Rehace una publicación con lo guardado de sus comentarios (enlace, título y autor) o de su última extracción. */
async function rebuildPost(pid: string, tracks: Tracking[]): Promise<Post | null> {
  const pc = await DB.pc(pid)
  let url = pc.url || '', title = pc.title || '', author = pc.postAuthor || ''
  if (!url) {
    const tids = tracks.filter((t) => t.postIds.includes(pid)).map((t) => t.id)
    for (const tid of tids) { const r = (await DB.resultsOfRaw(tid)).filter((x) => x.postId === pid && x.meta?.url).pop(); if (r) { url = r.meta.url || ''; title ||= r.meta.title || ''; author ||= r.meta.postAuthor || ''; break } }
  }
  if (!url) return null
  return { id: pid, url, platform: detectPlatform(url) || 'facebook', name: '', title, author, addedAt: pc.updatedAt || new Date().toISOString(), method: 'extension', notes: 'Recuperada de sus comentarios guardados' }
}

export async function loadTR() {
  try {
    const [posts, tracks] = await Promise.all([DB.all<Post>('posts'), DB.all<Tracking>('trackings')])
    // publicaciones de algún seguimiento que faltan (se borraron de la lista): se reconstruyen con el enlace y el título
    // guardados junto a sus comentarios, para que el seguimiento vuelva a mostrarlas y se puedan extraer de nuevo
    const known = new Set(posts.map((p) => p.id))
    for (const pid of [...new Set(tracks.flatMap((t) => t.postIds))].filter((id) => !known.has(id))) {
      const rebuilt = await rebuildPost(pid, tracks).catch(() => null)
      if (rebuilt) { await DB.put('posts', rebuilt).catch(() => {}); posts.push(rebuilt); known.add(pid) }
    }
    posts.sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''))
    tracks.sort((a, b) => trackTs(b) - trackTs(a))
    // un seguimiento que quedó «en curso» al recargar o cerrar la página pasa a «en pausa» sin perder lo recogido:
    // los comentarios ya extraídos de la publicación en curso se recuperan del punto de control y se guardan como parciales
    const orphans: string[] = []
    for (const t of tracks) if (t.status === 'running' && !useTR.getState().runs.includes(t.id)) {
      t.status = 'paused'; t.interrupted = true
      for (const [pid, i] of Object.entries(t.items)) {
        if (i.status !== 'running') continue
        if (i.jobId) orphans.push(i.jobId)
        const ck = await idbGet<RawComment[]>(ckKey(t.id, pid), ckStore()).catch(() => undefined)
        const p = posts.find((x) => x.id === pid)
        if (ck?.length && p) {
          await storeResult(t, p, fromExtractor({ source: 'social-dom-extractor', platform: p.platform, version: 3, url: p.url, title: p.title || '', comments: ck }), 'extension', true).catch(() => {})
        }
        Object.assign(i, { status: 'pending', phase: '', jobId: undefined, ...(ck?.length ? { partial: true } : {}) })
        delete i.retry
        await idbDel(ckKey(t.id, pid), ckStore()).catch(() => {})
      }
      await DB.put('trackings', t)
    }
    if (orphans.length) stopOrphans(orphans)
    // una sola vez: fecha de extracción e índice para los comentarios guardados antes de existir
    try { if (!localStorage.getItem('snm.extractedAt.v1')) { await DB.backfillExtractedAt(); localStorage.setItem('snm.extractedAt.v1', '1') } } catch { /* */ }
    useTR.setState({ posts, tracks: tracks.filter((t) => !t.deletedAt), trash: tracks.filter((t) => !!t.deletedAt), loaded: true })
  } catch (e) {
    useTR.setState({ loaded: true })
    toast('No se pudo abrir el almacenamiento del navegador: ' + (e as Error).message)
  }
}

/* ---------- Publicaciones ---------- */
export async function addPosts(urls: string[], name = '') {
  let added = 0, dup = 0, bad = 0
  const fresh: string[] = []
  const posts = [...useTR.getState().posts]
  for (let u of urls) {
    u = u.trim()
    if (!u) continue
    const plat = detectPlatform(u)
    if (!plat) { bad++; continue }
    const url = canonUrl(u)
    // si estaba oculta (quitada antes de la lista), vuelve a la lista con sus datos
    const hid = posts.findIndex((p) => p.url === url && p.hidden)
    if (hid >= 0) { const p = { ...posts[hid], hidden: false, ...(urls.length === 1 && name ? { name } : {}) }; await DB.put('posts', p); posts.splice(hid, 1); posts.unshift(p); added++; continue }
    if (posts.some((p) => p.url === url)) { dup++; continue }
    const p: Post = { id: uid('p_'), url, platform: plat, name: urls.length === 1 && name ? name : '', title: '', author: '', addedAt: new Date().toISOString(), method: 'auto', notes: '' }
    await DB.put('posts', p)
    posts.unshift(p)
    fresh.push(p.id)
    added++
  }
  useTR.setState({ posts })
  // sus datos (texto, autor y fecha) se leen de la red
  if (fresh.length) void hydratePosts(fresh)
  const parts = [added && countTxt(added, 'publicación añadida', 'publicaciones añadidas'), dup && countTxt(dup, 'ya estaba en la lista', 'ya estaban en la lista'), bad && countTxt(bad, 'enlace no reconocido', 'enlaces no reconocidos')].filter(Boolean)
  toast(parts.join(' · ') || 'No había enlaces')
  return added
}
/** Fecha mínima creíble de una publicación (antes de 2004 no existían estas redes): descarta lecturas erróneas. */
const MIN_POST_MS = Date.UTC(2004, 0, 1)
const okPostTs = (n: number) => !isNaN(n) && n >= MIN_POST_MS && n <= Date.now() + 2 * 864e5
/**
 * Fecha de publicación (en milisegundos) si se conoce o, si no, la del comentario más antiguo guardado.
 * null si no se sabe todavía (p. ej. antes de la primera extracción) o si la guardada no es creíble.
 */
export function postDate(p: Pick<Post, 'publishedAt' | 'firstCommentAt'>): number | null {
  const ts = p.publishedAt ? Date.parse(p.publishedAt) : NaN
  if (okPostTs(ts)) return ts
  const f = p.firstCommentAt ? Date.parse(p.firstCommentAt) : NaN
  return okPostTs(f) ? f : null
}
/**
 * Días desde que se publicó: la fecha de publicación si se conoce o, si no, la del comentario más antiguo guardado
 * (la publicación es al menos así de antigua). null si no se sabe (p. ej. antes de la primera extracción).
 */
export function postAgeDays(p: Pick<Post, 'publishedAt' | 'firstCommentAt'>, comments: RawComment[], now = Date.now()): number | null {
  let ts = postDate(p)
  if (ts == null) for (const c of comments) { const x = Date.parse(String(c.createdAt || '')); if (!isNaN(x) && (ts == null || x < ts)) ts = x }
  return ts == null ? null : Math.max(0, Math.floor((now - ts) / 864e5))
}

/**
 * ¿Hay que leerle los datos (título, texto y autor) a esta publicación? Una sola vez por publicación y lector, con la
 * lectura rápida (sin abrir pestañas). La fecha de publicación no se busca aquí: la trae la extracción de comentarios.
 */
export function postNeedsInfo(p: Post, reader: string = POSTINFO_VERSION): boolean {
  if (p.hidden || isReviewsUrl(p.url)) return false
  if (!p.infoAt && !p.infoTriedAt) return true // nunca se le leyó
  // leída con otro lector (uno anterior podía tomar datos de otra publicación de la página): se vuelve a leer una vez
  return p.infoVer !== reader
}

/** Ordena por fecha de publicación, de la más reciente a la más antigua; las que aún no tienen fecha, al final. */
export function sortByPublished<T extends Pick<Post, 'publishedAt' | 'firstCommentAt' | 'addedAt'>>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const ta = postDate(a), tb = postDate(b)
    if (ta == null && tb == null) return (b.addedAt || '').localeCompare(a.addedAt || '')
    if (ta == null) return 1
    if (tb == null) return -1
    return tb - ta
  })
}

/* ---------- Datos de una publicación (texto, autor y fecha) ---------- */
/** Versión de la extensión que lee los datos de una publicación. */
export const POSTINFO_VERSION = '2.7.19'
/** Primera versión de la extensión que sabe leer los datos de una publicación. */
export const POSTINFO_MIN = '2.7.14'
/**
 * Lector disponible: la versión de la extensión (hasta la actual del lector) o '' si no sabe leerlos. Con una
 * extensión anterior se lee igual y, al actualizarla, cada publicación se vuelve a leer una vez con el lector nuevo.
 */
export function postReader(v = useExtension.getState().publisher): string {
  if (versionAtLeast(v, POSTINFO_VERSION)) return POSTINFO_VERSION
  return v && versionAtLeast(v, POSTINFO_MIN) ? String(v) : ''
}

/**
 * Lo que se guarda de una publicación leída de la red (como la vista previa de Publicar): texto, autor, fecha e
 * su imagen no (la lista no la muestra). No se pisa el nombre que puso el usuario y se conserva lo que ya se sabía si la respuesta viene vacía.
 */
export function postInfoPatch(p: Post, r: Record<string, unknown>, now = new Date().toISOString(), replace = false): Partial<Post> {
  const s = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  const title = s(r.title, 140), text = s(r.description, 1200), author = s(r.author, 120)
  // (una página de inicio de sesión no es la publicación: no se guarda su texto)
  const loginTitle = /^(facebook|instagram|tiktok)$/i.test(title) || /^(iniciar sesi[oó]n|log ?in|log into facebook|sign up|crear cuenta)\b/i.test(title)
  const loginText = /^(inicia sesi[oó]n|iniciar sesi[oó]n|log ?in to facebook|log into facebook)\b/i.test(text)
  const ch: Partial<Post> = { infoAt: now }
  // al volver a leerla (a mano o con un lector mejor) se sustituye lo leído antes, que podía ser de otra publicación
  if (replace) { ch.title = ''; ch.text = undefined; ch.author = '' }
  // (las imágenes que se guardaban antes ocupan espacio sin mostrarse: se quitan)
  if (p.image) ch.image = undefined
  if (title && !loginTitle && (!p.title || replace)) ch.title = title
  if (text && !loginText && text !== p.text) ch.text = text
  if (author && author !== p.author) ch.author = author
  // (la fecha de publicación no se toma de aquí: la trae la extracción de comentarios)
  return ch
}

/** Una lectura por publicación a la vez. */
const HYDRATING = new Map<string, Promise<Post | null>>()
/**
 * Lee de la red el título, el texto y el autor de una publicación con la lectura rápida (el HTML de la página, sin abrir
 * pestañas). La fecha de publicación la trae la extracción de comentarios.
 */
export function hydratePost(id: string): Promise<Post | null> {
  const cur = HYDRATING.get(id)
  if (cur) return cur
  const job = doHydratePost(id)
  HYDRATING.set(id, job)
  const clear = () => { if (HYDRATING.get(id) === job) HYDRATING.delete(id) }
  job.then(clear, clear)
  return job
}
async function doHydratePost(id: string): Promise<Post | null> {
  const p = useTR.getState().posts.find((x) => x.id === id)
  if (!p) return null
  // (una lectura repetida en el mismo momento no aporta nada: ya la hizo otra llamada)
  if (p.infoTriedAt && Date.now() - Date.parse(p.infoTriedAt) < 60e3) return p
  const reader = postReader()
  if (!reader) return p
  /** Se anota el intento aunque falle: así no se repite solo en cada recarga (una vez por publicación). */
  const mark = () => ({ infoTriedAt: new Date().toISOString(), infoVer: reader })
  try {
    const r = await publisherCommand('postinfo', { url: p.url, deep: false, image: false }, 45000)
    const cur = useTR.getState().posts.find((x) => x.id === id) || p
    if (!r.ok) { await updatePost({ ...cur, ...mark() }); return cur }
    const np = { ...cur, ...postInfoPatch(cur, r, undefined, cur.infoVer !== reader), ...mark() }
    await updatePost(np)
    return np
  } catch {
    const cur = useTR.getState().posts.find((x) => x.id === id) || p
    await updatePost({ ...cur, ...mark() })
    return cur
  }
}
/** Lee los datos de varias publicaciones, de una en una (sin abrir pestañas). */
export async function hydratePosts(ids: string[]) { for (const id of ids) await hydratePost(id) }

let MISSING_RUN = false
/**
 * En segundo plano, al mostrar la lista: lee el título, el texto y el autor de las publicaciones que aún no los tienen,
 * sin abrir pestañas. Lo leído queda guardado: cada publicación se intenta una sola vez (lo decide `postNeedsInfo`).
 */
export async function hydrateMissingInfo() {
  const reader = postReader()
  if (MISSING_RUN || !reader) return
  MISSING_RUN = true
  const tried = new Set<string>()
  try {
    for (;;) {
      const next = useTR.getState().posts.find((p) => !tried.has(p.id) && postNeedsInfo(p, reader))
      if (!next) break
      tried.add(next.id)
      // (solo la lectura rápida: al mostrar la lista nunca se abren pestañas)
      await hydratePost(next.id)
    }
  } finally { MISSING_RUN = false }
}

/** Publicación con ese enlace (la crea si no existe, o la vuelve a mostrar si estaba quitada), sin avisos. */
export async function ensurePost(u: string, name = '') {
  const url = canonUrl(u), plat = detectPlatform(url)
  if (!plat) return null
  const posts = [...useTR.getState().posts]
  const i = posts.findIndex((p) => p.url === url)
  if (i >= 0) {
    if (!posts[i].hidden) return posts[i]
    const p = { ...posts[i], hidden: false }
    await DB.put('posts', p); posts[i] = p; useTR.setState({ posts })
    return p
  }
  const p: Post = { id: uid('p_'), url, platform: plat, name, title: '', author: '', addedAt: new Date().toISOString(), method: 'auto', notes: '' }
  await DB.put('posts', p)
  useTR.setState({ posts: [p, ...posts] })
  return p
}
/* ---------- Importar / exportar publicaciones ---------- */
export interface PostIn { url: string; name?: string; title?: string; author?: string; notes?: string }
const URL_RE = /https?:\/\/[^\s"'<>,;]+/i
const clean = (v: unknown, n = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/** Lee publicaciones de un archivo: JSON (de esta app o una lista), CSV/Excel con columna de enlace, o texto con un enlace por línea. */
export function parsePostsFile(text: string, fileName = ''): PostIn[] {
  text = text.replace(/^\uFEFF/, '')
  const t = text.trim()
  if (/\.json$/i.test(fileName) || /^[[{]/.test(t)) {
    try {
      const d = JSON.parse(t)
      const arr: unknown[] = Array.isArray(d) ? d : Array.isArray(d?.posts) ? d.posts : Array.isArray(d?.data?.posts) ? d.data.posts : []
      return arr.map((x) => (typeof x === 'string' ? { url: x } : x && typeof x === 'object' ? (() => { const o = x as Record<string, unknown>; return { url: String(o.url || o.link || o.enlace || ''), name: clean(o.name || o.nombre), title: clean(o.title || o.titulo, 140), author: clean(o.author || o.autor), notes: clean(o.notes || o.notas, 500) } })() : { url: '' })).filter((x) => x.url)
    } catch { /* no es JSON: se lee como texto */ }
  }
  const first = t.split('\n')[0] || ''
  if (!URL_RE.test(first) && /[,;\t]/.test(first)) {
    const rows = parseCSV(text)
    const key = (r: Record<string, string>, re: RegExp) => Object.keys(r).find((k) => re.test(normL(k)))
    if (rows.length) {
      const r0 = rows[0], ku = key(r0, /^(url|enlace|link|direccion|publicacion)/)
      if (ku) {
        const kn = key(r0, /^(nombre|name)/), kt = key(r0, /^(titulo|title)/), ka = key(r0, /^(autor|author|pagina)/), ko = key(r0, /^(notas?|notes?)/)
        return rows.map((r) => ({ url: (String(r[ku] || '').match(URL_RE) || [''])[0], name: kn ? clean(r[kn]) : '', title: kt ? clean(r[kt], 140) : '', author: ka ? clean(r[ka]) : '', notes: ko ? clean(r[ko], 500) : '' })).filter((x) => x.url)
      }
    }
  }
  // texto: un enlace por línea; lo demás de la línea es el nombre
  return t.split(/\r?\n/).map((l): PostIn | null => { const m = l.match(URL_RE); return m ? { url: m[0], name: clean(l.replace(m[0], ' ').replace(/^[\s\-–—:|,;\t]+|[\s\-–—:|,;\t]+$/g, '')) } : null }).filter((x): x is PostIn => !!x)
}

/** Añade las publicaciones importadas: no duplica y completa el nombre o las notas de las que ya estaban sin ellos. */
export async function importPosts(items: PostIn[]) {
  let added = 0, updated = 0, dup = 0, bad = 0
  const fresh: string[] = []
  const posts = [...useTR.getState().posts]
  for (const it of items) {
    const plat = detectPlatform(it.url || '')
    if (!plat) { bad++; continue }
    const url = canonUrl(it.url.trim())
    const ex = posts.find((p) => p.url === url)
    if (ex) {
      const ch: Partial<Post> = {}
      if (!ex.name && it.name) ch.name = it.name
      if (!ex.notes && it.notes) ch.notes = it.notes
      if (!ex.title && it.title) ch.title = it.title
      if (!ex.author && it.author) ch.author = it.author
      if (ex.hidden) ch.hidden = false   // importarla de nuevo la devuelve a la lista
      if (Object.keys(ch).length) { const np = { ...ex, ...ch }; await DB.put('posts', np); posts[posts.indexOf(ex)] = np; updated++ } else dup++
      continue
    }
    const p: Post = { id: uid('p_'), url, platform: plat, name: it.name || '', title: it.title || '', author: it.author || '', addedAt: new Date().toISOString(), method: 'auto', notes: it.notes || '' }
    await DB.put('posts', p)
    posts.unshift(p)
    fresh.push(p.id)
    added++
  }
  useTR.setState({ posts })
  // los datos que no trajera el archivo (texto, fecha, imagen) se leen de la red
  if (fresh.length) void hydratePosts(fresh)
  const parts = [added && countTxt(added, 'publicación importada', 'publicaciones importadas'), updated && countTxt(updated, 'actualizada', 'actualizadas'), dup && countTxt(dup, 'ya estaba', 'ya estaban'), bad && countTxt(bad, 'enlace no reconocido', 'enlaces no reconocidos')].filter(Boolean)
  toast(parts.join(' · ') || 'El archivo no tiene enlaces de publicaciones')
  return { added, updated, dup, bad }
}

export function exportPosts(list: Post[], kind: 'json' | 'csv') {
  const day = todayISO()
  if (kind === 'json') {
    const data = { app: 'social-networks-manager', type: 'posts', version: 1, exportedAt: new Date().toISOString(), posts: list.map((p) => ({ name: p.name, url: p.url, platform: p.platform, title: p.title, author: p.author, notes: p.notes })) }
    download(`publicaciones-${day}.json`, JSON.stringify(data, null, 2), 'application/json')
  } else {
    const q = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const rows = [['Nombre', 'Enlace', 'Red', 'Título', 'Autor', 'Notas'], ...list.map((p) => [p.name || postLabel(p), p.url, platName(p.platform), p.title, p.author, p.notes])]
    download(`publicaciones-${day}.csv`, '\uFEFF' + rows.map((r) => r.map(q).join(';')).join('\r\n'), 'text/csv')
  }
  toast(countTxt(list.length, 'publicación exportada', 'publicaciones exportadas'))
}

export async function updatePost(p: Post) { await DB.put('posts', p); useTR.setState((s) => ({ posts: s.posts.map((x) => (x.id === p.id ? p : x)) })) }
/**
 * Quita publicaciones de la lista: se ocultan, no se borran (un seguimiento que las use conserva su enlace y su nombre y
 * se pueden volver a extraer). Antes se borraban y el seguimiento quedaba con su identificador.
 */
export async function deletePosts(ids: string[]) {
  // (nunca se borran: se ocultan de la lista; su enlace y su nombre se conservan)
  const hide: Post[] = []
  for (const id of ids) {
    const p = useTR.getState().posts.find((x) => x.id === id)
    if (p) { const h = { ...p, hidden: true }; await DB.put('posts', h); hide.push(h) }
  }
  useTR.setState((s) => ({ posts: [...s.posts.filter((p) => !ids.includes(p.id)), ...hide] }))
}

/* ---------- Seguimientos ---------- */
/**
 * Crea o actualiza un seguimiento. Sus publicaciones se pueden cambiar en cualquier momento: al quitar una, sus
 * comentarios siguen en la caché (no salen en nuevos informes) y, si se vuelve a añadir, la extracción continúa
 * desde su índice. El tipo de comentarios a revisar ya no se elige: lo decide la extracción.
 */
export async function saveTracking(data: { id?: string; name: string; date?: string; postIds: string[]; fbLimit: number }) {
  const tracks = [...useTR.getState().tracks]
  let t = data.id ? tracks.find((x) => x.id === data.id) : undefined
  if (!t) { t = { id: uid('t_'), createdAt: new Date().toISOString(), status: 'draft', items: {}, name: '', date: '', postIds: [], fbOrder: 'all', fbLimit: 1500 }; tracks.unshift(t) }
  Object.assign(t, { name: data.name.trim() || 'Seguimiento', date: t.date || data.date || todayISO(), postIds: data.postIds, fbLimit: data.fbLimit })
  data.postIds.forEach((id) => { t!.items[id] ||= { status: 'pending', count: 0 } })
  // con publicaciones nuevas, un seguimiento completado queda pendiente de extraerlas
  if (t.status === 'done' && data.postIds.some((id) => t!.items[id].status === 'pending')) t.status = 'paused'
  Object.keys(t.items).forEach((id) => { if (!data.postIds.includes(id)) delete t!.items[id] })
  await DB.put('trackings', t)
  tracks.sort((a, b) => trackTs(b) - trackTs(a))
  useTR.setState({ tracks })
  return t
}
export async function putTracking(t: Tracking) { await DB.put('trackings', t); bump() }
/**
 * «Eliminar» un seguimiento lo lleva a la papelera: deja de verse en las listas, informes y análisis, pero se conserva
 * con todos sus comentarios y se puede restaurar (Ajustes › Datos › Papelera). Antes se borraba con sus comentarios.
 */
export async function deleteTracking(id: string) {
  const t = useTR.getState().tracks.find((x) => x.id === id)
  if (!t) return
  const d = { ...t, deletedAt: new Date().toISOString() }
  await DB.put('trackings', d)
  useTR.setState((s) => ({ tracks: s.tracks.filter((x) => x.id !== id), trash: [d, ...s.trash.filter((x) => x.id !== id)] }))
}
/** Saca un seguimiento de la papelera. */
export async function restoreTracking(id: string) {
  const t = useTR.getState().trash.find((x) => x.id === id)
  if (!t) return
  const r = { ...t }; delete r.deletedAt
  await DB.put('trackings', r)
  useTR.setState((s) => ({ trash: s.trash.filter((x) => x.id !== id), tracks: [r, ...s.tracks].sort((a, b) => trackTs(b) - trackTs(a)) }))
}

export const hasResult = (it?: TrackItem) => !!it && (it.status === 'done' || (it.saved ?? 0) > 0 || (!!it.partial && it.count > 0))
/**
 * ¿Está en el Historial (y entra en los informes y en el análisis de la competencia)? Si se completó alguna vez o
 * tiene comentarios guardados. Antes solo contaban los «terminados»: un seguimiento ya completado que se volvía a
 * extraer (actualización continua) y se quedaba en pausa (página recargada, error de conexión, una publicación que
 * fallaba) desaparecía de todas partes aunque conservara sus comentarios.
 */
export const inHistory = (t: Tracking) => t.status === 'done' || ((t.status === 'paused' || t.status === 'running') && (t.inHist === true || !!t.finishedAt || !!t.rounds?.length || t.postIds.some((id) => hasResult(t.items[id]))))
export function trackProgress(t: Tracking) {
  const ids = t.postIds, n = ids.length || 1
  let done = 0, frac = 0, hasRunning = false
  ids.forEach((id) => {
    const it = t.items[id]
    if (!it) return
    if (['done', 'skipped', 'error'].includes(it.status)) done++
    else if (it.status === 'running') {
      hasRunning = true
      if (it.limit || (it.total && (it.order || 'all') === 'all')) {
        const goal = (it.order || 'all') === 'all' && it.total ? (it.limit ? Math.min(it.total, it.limit) : it.total) : it.limit!
        frac += Math.min(0.99, (it.count || 0) / goal)
      } else frac += it.count ? 0.5 : 0.1
    }
  })
  const comments = ids.reduce((s, id) => { const it = t.items[id]; if (!it) return s; return s + (it.status === 'running' ? Math.max(it.count || 0, it.saved || 0) : it.count || it.saved || 0) }, 0)
  const raw = Math.round(((done + frac) / n) * 100)
  // extraídos en la vuelta actual: los leídos de las publicaciones ya terminadas y los que lleva la que está en curso
  const roundRead = ids.reduce((s, id) => { const it = t.items[id]; return !it ? s : s + (it.read || 0) + (it.status === 'running' ? it.count || 0 : 0) }, 0)
  const roundNew = ids.reduce((s, id) => s + (t.items[id]?.newCount || 0), 0)
  return { pct: hasRunning ? Math.min(99, raw) : Math.min(100, raw), done, n: ids.length, comments, roundRead, roundNew, errors: ids.filter((id) => t.items[id]?.status === 'error').length }
}
/** Última actualización del seguimiento (la última vuelta de extracción), o su creación si aún no se ha extraído. */
export const trackTs = (t: Tracking) => Date.parse(t.rounds?.[t.rounds.length - 1]?.at || t.finishedAt || t.startedAt || t.createdAt || '') || Date.parse((t.date || '') + 'T12:00:00') || 0
export function trackWhen(t: Tracking) {
  const ts = trackTs(t)
  if (!ts) return ''
  const d = new Date(ts)
  return d.toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + ' · ' + d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
}
const dayL = (ts: number) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
/** ¿El seguimiento tuvo actividad en ese periodo? (desde que se creó hasta su última actualización) */
export function activeIn(t: Tracking, from?: string, to?: string) {
  const first = t.createdAt ? dayL(Date.parse(t.createdAt)) : t.date, last = dayL(trackTs(t))
  return (!from || last >= from) && (!to || first <= to)
}
/** Comentarios nuevos en las vueltas de los últimos días. */
export const newSince = (t: Tracking, days: number) => (t.rounds || []).filter((r) => Date.parse(r.at) >= Date.now() - days * 864e5).reduce((a, r) => a + r.newComments, 0)

/* ---------- Extensión: sesiones y extracción ---------- */
const CP_TAG = '\u0001sca-cp:'
interface Job { acc: RawComment[]; accKeys: Set<string>; watchdog?: boolean; resolve: (v: ExtResult) => void; reject: (e: Error) => void; onProgress: (m: Record<string, unknown>) => void }
interface ExtResult { data?: Record<string, unknown>; stopped?: boolean; closed?: boolean; watchdog?: boolean; acc?: RawComment[] }
const jobs = new Map<string, Job>()

onExtractorMessage((m) => {
  if (m.type === 'sessions') { useTR.setState({ sessions: { facebook: !!m.facebook, instagram: !!m.instagram, tiktok: !!m.tiktok, known: true } }); return }
  const job = jobs.get(String(m.jobId))
  if (!job) return
  if (m.type === 'progress') job.onProgress(m)
  else if (m.type === 'result') { jobs.delete(String(m.jobId)); job.resolve(m as ExtResult) }
  else if (m.type === 'error' && /Se cerró la (pestaña|ventana)/i.test(String(m.error || ''))) { jobs.delete(String(m.jobId)); job.resolve({ closed: true }) }
  else if (m.type === 'error' || m.type === 'stopped') { jobs.delete(String(m.jobId)); m.type === 'stopped' ? job.resolve({ stopped: true }) : job.reject(new Error(String(m.error || 'Error de la extensión'))) }
})

export const requestSessions = () => { if (useExtension.getState().extractor) extractorSend({ type: 'sessions' }) }
export function refreshSessions() {
  if (!useExtension.getState().extractor) return Promise.resolve()
  return new Promise<void>((res) => {
    const off = onExtractorMessage((m) => { if (m.type === 'sessions') { off(); clearTimeout(t); res() } })
    const t = setTimeout(() => { off(); res() }, 3000)
    requestSessions()
  })
}
export const LOGIN_URL: Record<Platform, string> = { facebook: 'https://www.facebook.com/login', instagram: 'https://www.instagram.com/accounts/login/', tiktok: 'https://www.tiktok.com/login' }
export function missingAuth(posts: Post[]): Platform[] {
  const s = useTR.getState().sessions
  return [...new Set(posts.map((p) => p.platform).filter((p) => !s[p]))]
}

function extOpts() {
  const e = getPrefs().extract
  return { window: e.win, visible: e.win === 'normal', keepOpen: e.keep, maxMinutes: e.maxMin || 60, gap: e.gap, retries: Math.min(10, Math.max(1, Math.round(e.retries) || 10)), retryBase: Math.max(0.01, e.retryBase || 15), careful: e.careful }
}
const extStop = (jobId: string) => extractorSend({ type: 'stop', jobId })

/* Punto de control: los comentarios que la extensión va enviando se guardan cada pocos segundos para no perderlos si
   la página se recarga a mitad de una publicación. */
let ck_: ReturnType<typeof createStore> | null = null
const ckStore = () => (ck_ ||= createStore('snm-ckpt', 'ckpt'))
const ckKey = (tid: string, pid: string) => tid + '|' + pid
/** Detiene en la extensión las extracciones que quedaron huérfanas tras recargar (espera a que la extensión conteste). */
function stopOrphans(ids: string[]) {
  let tries = 0
  const go = () => { if (useExtension.getState().extractor) ids.forEach(extStop); else if (++tries < 20) setTimeout(go, 1500) }
  setTimeout(go, 500)
}

function extExtract(url: string, onProgress: (m: Record<string, unknown>) => void, fb: { order: string; limit: number } | null) {
  const opts = extOpts(), cfg = fb || { order: 'all', limit: 0 }
  const jobId = uid('j_') + '~o=' + cfg.order + '~l=' + cfg.limit // el orden pedido viaja en el identificador (lo lee el extractor)
  const promise = new Promise<ExtResult>((resolve, reject) => {
    let last = Date.now(), asked = 0
    const idleMax = 5 * 60000, hardMax = (opts.maxMinutes + 3) * 60000, started = Date.now()
    const wd = setInterval(() => {
      const now = Date.now()
      if (!asked && (now - last > idleMax || now - started > hardMax)) { asked = now; extStop(jobId); const j = jobs.get(jobId); if (j) j.watchdog = true }
      else if (asked && now - asked > 30000) {
        const j = jobs.get(jobId)
        if (j && j.acc.length) finish(resolve)({ watchdog: true, stopped: true, acc: j.acc })
        else finish(reject)(new Error('La extensión dejó de responder (la pestaña o Chrome pueden haberse bloqueado).'))
      }
    }, 15000)
    const finish = <T,>(fn: (v: T) => void) => (v: T) => { clearInterval(wd); jobs.delete(jobId); fn(v) }
    const job: Job = {
      acc: [], accKeys: new Set(),
      resolve: (v) => finish(resolve)({ ...v, acc: job.acc, ...(job.watchdog ? { watchdog: true } : {}) }),
      reject: finish(reject),
      onProgress: (m) => {
        last = Date.now()
        if (typeof m.note === 'string' && m.note.startsWith(CP_TAG)) {
          try {
            (JSON.parse(m.note.slice(CP_TAG.length)) as RawComment[]).forEach((c) => {
              const k = String(c.id || (c.authorName || '') + '|' + (c.text || ''))
              if (!job.accKeys.has(k)) { job.accKeys.add(k); job.acc.push(c) }
            })
          } catch { /* */ }
          m = { ...m, note: '' }
        }
        // (si la extensión no dice cuántos lleva, cuentan los que ya han llegado por lotes: así se ve el avance)
        if (m.count == null && job.acc.length) m = { ...m, count: job.acc.length }
        onProgress(m)
      },
    }
    jobs.set(jobId, job)
    extractorSend({ type: 'extract', jobId, url, options: opts })
  })
  return { jobId, promise }
}

/* ---------- Motor ---------- */
/** Control de cada seguimiento en curso (detener, reintentar, trabajo de la extensión, error que lo detuvo). */
interface Ctl { stopReq: boolean; job: string | null; halt: { post: string; error: string } | null; retryNow: boolean }
const CTL = new Map<string, Ctl>()
const ctl = (tid: string) => { let c = CTL.get(tid); if (!c) { c = { stopReq: false, job: null, halt: null, retryNow: false }; CTL.set(tid, c) } return c }
/* Varios seguimientos pueden estar en curso: se turnan en la ventana de extracción, una publicación cada vez, con la
   pausa entre publicaciones (y la pausa larga del modo prudente) común a todos. */
const EXT = { tail: Promise.resolve() as Promise<void>, lastEnd: 0, count: 0 }
function takeTurn(): Promise<() => void> {
  let release!: () => void
  const mine = new Promise<void>((res) => { release = res })
  const prev = EXT.tail
  EXT.tail = prev.then(() => mine)
  return prev.then(() => release)
}
const setRuns = (f: (ids: string[]) => string[]) => useTR.setState((s) => { const runs = f(s.runs); return { runs, running: runs[0] ?? null, bgIds: s.bgIds.filter((x) => runs.includes(x)) } })
/**
 * Pasa un seguimiento a segundo plano (su tarjeta queda arriba a la derecha) o lo trae a la ventana flotante; el que
 * estaba en la ventana y sigue en curso pasa a segundo plano.
 */
export const setTrackBg = (tid: string, bg: boolean) => useTR.setState((s) => bg
  ? { bgIds: [...new Set([...s.bgIds, tid])] }
  : { win: tid, bgIds: [...new Set([...s.bgIds.filter((x) => x !== tid), ...(s.win && s.win !== tid && s.runs.includes(s.win) ? [s.win] : [])])] })
/** Cierra la ventana flotante (si sigue en curso, pasa a segundo plano). */
export const closeTrackWin = () => useTR.setState((s) => (s.win && s.runs.includes(s.win) ? { bgIds: [...new Set([...s.bgIds, s.win])] } : { win: null }))
const NO_RETRY = /no está instalada|Enlace no admitido|no admitido|no responde\. Instálala|actualiza la extensión|no tiene opiniones visibles|No se encontraron reseñas|Inicia sesión en Facebook/i
const isRetryable = (e: Error) => !!e && e.name !== 'AbortError' && !NO_RETRY.test(e.message || '')
const isFatal = (e: Error) => /no está instalada|no responde\. Instálala/i.test(e?.message || '')
const retryDelay = (n: number, base: number) => Math.min(300000, base * 1000 * Math.pow(2, Math.min(10, n - 1)))
/** Fallos de conexión (sin Internet, red, tiempo agotado, extensión sin responder): se reintentan sin límite. */
const NET_ERR = /(red|conexi[oó]n|network|internet|tiempo|timeout|timed out|no respond|sin respuesta|failed to fetch|err_|desconect|offline|se cerr[oó] la conexi)/i
export const isNetError = (e: Error) => !navigator.onLine || NET_ERR.test(e?.message || '')
export const retryNow = (tid = useTR.getState().running) => { if (tid) ctl(tid).retryNow = true }
// al volver la conexión, los seguimientos que esperaban reintentan en el acto
if (typeof window !== 'undefined') window.addEventListener('online', () => CTL.forEach((c) => { c.retryNow = true }))

function uniqueIds(parsed: Parsed, postId: string) {
  const fix = (v: string) => (v && /^(x|local)-/.test(v) ? postId + '-' + v : v)
  parsed.comments.forEach((c) => { c.id = fix(String(c.id || '')); if (c.parentId) c.parentId = fix(String(c.parentId)) })
  return parsed
}
/** Guarda lo extraído en la caché de la publicación; devuelve cuántos comentarios son nuevos. */
async function storeResult(t: Tracking, p: Post, parsed: Parsed, method: string, partial: boolean): Promise<number> {
  uniqueIds(parsed, p.id)
  const meta = { ...parsed.meta, platform: parsed.meta.platform || p.platform, url: parsed.meta.url || p.url }
  let comments = parsed.comments
  const prev = await DB.getResult(t.id + '|' + p.id).catch(() => undefined)
  if (prev?.comments?.length) {
    const seen = new Set(comments.map(resKey)), kept = prev.comments.filter((c) => !seen.has(resKey(c)))
    if (kept.length) comments = comments.concat(kept)
  }
  const { fresh, total } = await DB.saveResult({ key: t.id + '|' + p.id, tid: t.id, postId: p.id, date: t.date, meta, extractedAt: new Date().toISOString(), method, partial: !!partial }, comments, { cursor: !partial })
  const it = t.items[p.id]
  Object.assign(it, { status: 'done', count: total, saved: total, newCount: (it.newCount || 0) + fresh, read: (it.read || 0) + parsed.comments.length, method, finishedAt: new Date().toISOString(), partial: !!partial, error: '' })
  let ch = false
  if (meta.title && !p.title) { p.title = String(meta.title).replace(/\s+/g, ' ').slice(0, 140); ch = true }
  if (meta.postAuthor && !p.author) { p.author = meta.postAuthor; ch = true }
  // fecha de publicación (para dejar de seguir las publicaciones antiguas)
  const pub = meta.postDate ? parseFbDate(meta.postDate, meta.extractedAt || new Date().toISOString()) : null
  if (pub && pub !== p.publishedAt && !isNaN(Date.parse(pub))) { p.publishedAt = pub; ch = true }
  // (y, si no la da la red, la del comentario más antiguo: la publicación es al menos así de antigua)
  const first = comments.reduce<number>((m, c) => { const x = Date.parse(String(c.createdAt || '')); return !isNaN(x) && (isNaN(m) || x < m) ? x : m }, NaN)
  if (!isNaN(first) && (!p.firstCommentAt || first < Date.parse(p.firstCommentAt))) { p.firstCommentAt = new Date(first).toISOString(); ch = true }
  if (ch) await updatePost(p)
  return fresh
}

/**
 * Cómo extraer una publicación (lo decide la app, no el usuario). El máximo de la preferencia es un CUPO POR EXTRACCIÓN:
 * cada vez que se inicia o se continúa el seguimiento, cada publicación trae como mucho esos comentarios (o los que le
 * queden, si son menos); después el proceso se detiene solo hasta que se pulse continuar.
 * - Primera vez: todos los comentarios, hasta el cupo.
 * - Quedan comentarios antiguos por extraer (la red tiene más que los guardados): se sigue el orden de «todos» desde
 *   donde se quedó (los ya guardados más el cupo).
 * - Al día: los más recientes en una ventana que basta para llegar a los ya guardados (índice); si toda la ventana son
 *   comentarios nuevos, se amplía (sin pasar del cupo). Instagram y TikTok no permiten ordenar: se recorren y se suman
 *   los nuevos.
 */
export interface Plan { mode: 'full' | 'catch' | 'inc'; fb: { order: 'all' | 'rec'; limit: number } | null; quota: number }
export const INC_WINDOW = 150
export function planFor(p: Pick<Post, 'platform'>, st: { known: number; total?: number | null }, policy: number, window = INC_WINDOW): Plan {
  const quota = policy   // 0 = sin límite
  if (!st.known) return { mode: 'full', fb: { order: 'all', limit: quota }, quota }
  const backlog = !!st.total && st.known < st.total * 0.97
  if (backlog || p.platform !== 'facebook') return { mode: backlog ? 'catch' : 'inc', fb: { order: 'all', limit: quota ? st.known + quota : 0 }, quota }
  return { mode: 'inc', fb: { order: 'rec', limit: quota ? Math.min(quota, window) : window }, quota }
}
/** Con «al día»: ¿hay que ampliar la ventana? (todo lo leído era nuevo y se llegó al tope de la ventana, sin pasar del cupo) */
export const needsWider = (plan: Plan, got: number, overlap: number) =>
  plan.mode === 'inc' && plan.fb?.order === 'rec' && overlap === 0 && got >= plan.fb.limit && (!plan.quota || plan.fb.limit < plan.quota)

/** Opiniones (reseñas) de una página de Facebook: las lee la extensión (canal de publicación) en una ventana aparte. */
async function collectReviews(t: Tracking, p: Post, it: TrackItem, onProg: (u: Record<string, unknown>) => void) {
  const ver = useExtension.getState().publisher
  if (!ver) throw new Error('La extensión de Chrome no está instalada o no responde. Instálala (Ajustes › Extensión) y recarga la página.')
  if (!versionAtLeast(ver, REVIEWS_VERSION)) throw new Error(`Para leer las opiniones, actualiza la extensión de Chrome a la versión ${REVIEWS_VERSION} o superior (Ajustes › Extensión).`)
  it.order = null; it.limit = 0
  onProg({ phase: 'opening', note: 'Abriendo la pestaña Opiniones de la página…' })
  const off = onPublisherProgress((st) => { if (st) { const n = Number((st.match(/(\d+) reseñas?/) || [])[1]); onProg({ phase: 'extracting', note: st, ...(n ? { count: n } : {}) }) } })
  const C = ctl(t.id)
  // «Detener» corta la lectura en curso
  const watch = setInterval(() => { if (C.stopReq) stopExtensionJobs(['reviews']) }, 500)
  let r: PublisherResult
  try { r = await publisherCommand('reviews', { url: p.url, max: t.fbLimit || 1500 }, 25 * 60_000) } finally { off(); clearInterval(watch) }
  if (r.step === 'stopped' || C.stopReq) return { stopped: true as const }
  if (!r.ok) throw new Error(String(r.error || 'No se pudieron leer las opiniones.'))
  const reviews = (r.reviews as RawReview[]) || []
  if (!reviews.length) throw Object.assign(new Error(r.none ? 'La página no tiene opiniones visibles (o tiene la pestaña Opiniones desactivada).' : 'No se encontraron reseñas en la pestaña Opiniones: puede que Facebook haya cambiado su diseño. Copia el diagnóstico y envíalo.'), { diag: { url: r.url, title: r.title, sample: r.sample } })
  return { parsed: reviewsToParsed({ pageName: String(r.pageName || ''), reviews }, p.url), partial: false }
}

async function collectPost(t: Tracking, p: Post, it: TrackItem, onProg: (u: Record<string, unknown>) => void, plan?: Plan) {
  if (isReviewsUrl(p.url)) return collectReviews(t, p, it, onProg)
  if (!useExtension.getState().extractor) throw new Error('La extensión de Chrome no está instalada o no responde. Instálala (Ajustes › Extensión) y recarga la página.')
  const fb = plan ? plan.fb : p.platform === 'facebook' ? { order: 'all' as const, limit: t.fbLimit ?? 1500 } : null
  it.order = fb ? fb.order : null; it.limit = fb ? fb.limit : 0
  const job = extExtract(p.url, (m) => onProg({ phase: m.phase, count: m.count, total: m.total, note: m.note }), fb)
  const C = ctl(t.id)
  C.job = job.jobId
  it.jobId = job.jobId
  await DB.put('trackings', t).catch(() => {})
  let ckN = 0
  const ck = setInterval(() => {
    const j = jobs.get(job.jobId)
    if (j && j.acc.length > ckN) { ckN = j.acc.length; idbSet(ckKey(t.id, p.id), j.acc, ckStore()).catch(() => {}) }
  }, 4000)
  let r: ExtResult
  try { r = await job.promise } finally { clearInterval(ck); delete it.jobId; idbDel(ckKey(t.id, p.id), ckStore()).catch(() => {}) }
  C.job = null
  if (!r.data && r.acc?.length) r.data = { source: 'social-dom-extractor', platform: p.platform, version: 3, url: p.url, title: p.title || '', comments: r.acc }
  if (r.closed) {
    onProg({ note: 'Se cerró la ventana de extracción: se da por terminada con lo recogido.' })
    return { parsed: r.data ? fromExtractor(r.data) : { meta: { platform: p.platform, url: p.url }, comments: [] }, partial: false }
  }
  if (r.watchdog && !C.stopReq) {
    if (r.data && ((r.data.comments as unknown[]) || []).length) { await storeResult(t, p, fromExtractor(r.data), 'extension', true); Object.assign(it, { status: 'running', partial: true }) }
    throw new Error('La extensión dejó de dar noticias durante varios minutos; se guardó lo recogido y se reintenta.')
  }
  if (r.stopped && !r.data) return { stopped: true as const }
  if (!r.data) throw new Error('La extensión no devolvió datos.')
  if (r.data.cambioDePublicacion) onProg({ note: 'La página cambió de publicación durante la extracción; se guardó solo lo de la original.' })
  if (!r.stopped && !((r.data.comments as unknown[]) || []).length) throw Object.assign(new Error('No se encontraron comentarios: la sección de comentarios no se abrió o la red cambió su diseño. Reintenta; si sigue fallando, copia el diagnóstico y envíalo.'), { diag: r.data.diag })
  return { parsed: fromExtractor(r.data), partial: !!r.stopped, stopped: !!r.stopped && C.stopReq }
}

/** Al terminar un seguimiento: los posibles competidores que nombran sus comentarios pasan a Competencia (por confirmar). */
async function rivalsOfTracking(tid: string, name: string) {
  try {
    const [{ gather }, { finalize }, { competitorsFromComments }] = await Promise.all([import('./report'), import('./normalize'), import('@/features/competition/fromComments')])
    const g = await gather([tid])
    if (!g.comments.length) return
    await competitorsFromComments(finalize(g.comments.map((c, i) => ({ ...c, id: c.id || 't' + i })), { platform: g.platform }), { where: `el seguimiento «${name}»` })
  } catch { /* sin competidores nuevos */ }
}

function notifyDesk(title: string, body: string, link?: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted' || document.visibilityState === 'visible') return
    const n = new Notification(title, { body, tag: 'snm-tracking' })
    // al pulsarla se vuelve a la app y, si hay enlace, se abre el seguimiento en el historial
    n.onclick = () => { window.focus(); if (link) location.hash = link; n.close() }
  } catch { /* */ }
}

/** Enlace a un seguimiento en Historial › Análisis de comentarios. */
export const historyLink = (tid: string) => `#/historial?tab=seg&t=${encodeURIComponent(tid)}`

/** Seguimientos que quedaron a medias al recargar (F5) o cerrar la página y que el usuario no descartó. */
export const toResume = (tracks: Tracking[]) => tracks.filter((t) => t.interrupted && t.status === 'paused' && !t.deletedAt && !t.archived)
/**
 * Al abrir la app, sigue sola la extracción de los seguimientos que se interrumpieron al recargar o cerrar la página,
 * desde la publicación en que iban (lo ya extraído se conserva y no se vuelve a leer). Espera a que carguen los
 * seguimientos y la extensión; sin la extensión quedan en pausa con el aviso para continuarlos.
 */
export async function resumeInterruptedTracks() {
  for (let i = 0; i < 20 && (!useTR.getState().loaded || !useExtension.getState().extractor); i++) await wsleep(1000)
  const st = useTR.getState()
  if (!st.loaded || !useExtension.getState().extractor) return
  const list = toResume(st.tracks).filter((t) => !st.runs.includes(t.id))
  if (!list.length) return
  toast(list.length === 1
    ? `Se reanuda el seguimiento «${list[0].name}», que se interrumpió al recargar la página (lo ya extraído se conserva).`
    : `Se reanudan ${list.length} seguimientos que se interrumpieron al recargar la página (lo ya extraído se conserva).`, 'forum')
  for (const t of list) void runTracking(t.id, { bg: true })
}

export async function runTracking(tid: string, o: { /** en segundo plano (lecturas automáticas): sin traer la ventana al frente */ bg?: boolean } = {}) {
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission() } catch { /* */ }
  const st = useTR.getState()
  if (st.runs.includes(tid)) { if (!o.bg) setTrackBg(tid, false); return }   // ya está en curso: se trae al frente
  const t = st.tracks.find((x) => x.id === tid)
  if (!t) return
  // el seguimiento es continuo: si la última vuelta terminó, empieza otra (solo traerá los comentarios nuevos)
  const fresh = t.status === 'done' || t.status === 'draft' || !t.postIds.some((id) => ['pending', 'running', 'error'].includes(t.items[id]?.status))
  if (fresh) t.postIds.forEach((id) => { const it = (t.items[id] ||= { status: 'pending', count: 0 }); Object.assign(it, { status: 'pending', newCount: 0, read: 0, error: '', partial: false }); delete it.diag })
  const pend = t.postIds.map((id) => st.posts.find((p) => p.id === id)).filter((p): p is Post => !!p && !['done', 'skipped'].includes(t.items[p.id]?.status))
  if (!useExtension.getState().extractor && pend.length) { toast('Para extraer automáticamente necesitas la extensión de Chrome (Ajustes › Extensión).'); return }
  await refreshSessions()
  const miss = missingAuth(pend)
  if (miss.length) { toast(`Inicia sesión en ${miss.map(platName).join(', ')} en este navegador para iniciar el seguimiento.`); return }
  const RUN = ctl(tid)
  Object.assign(RUN, { stopReq: false, halt: null, retryNow: false, job: null })
  setRuns((ids) => [...ids, tid])
  setTrackBg(tid, !!o.bg)   // se muestra en la ventana flotante (si había otro, pasa a segundo plano); las automáticas, como tarjeta
  if (useTR.getState().runs.length > 1) toast(`Seguimientos en paralelo: ${useTR.getState().runs.length} en curso. Se turnan publicación a publicación en la misma ventana.`, 'stacks')
  delete t.halt; delete t.interrupted
  t.status = 'running'; t.startedAt ||= new Date().toISOString()
  const roundStart = new Date().toISOString()
  t.runAt = Date.now()
  await putTracking(t)
  const opts = extOpts(), gap = opts.gap * 1000
  let last = 0, failsInRow = 0
  const save = () => { const now = Date.now(); if (now - last > 1500) { last = now; DB.put('trackings', t).catch(() => {}) } bump() }

  for (const id of t.postIds) {
    if (RUN.stopReq) break
    const it = t.items[id], p = useTR.getState().posts.find((x) => x.id === id)
    if (!p) { it.status = 'skipped'; continue }
    if (['done', 'skipped'].includes(it.status)) continue
    // plan: todos la primera vez; después, solo los nuevos (a partir del índice de la publicación)
    const pc = await DB.pc(p.id).catch(() => ({ comments: [] as RawComment[], cursor: undefined }))
    const knownKeys = new Set(pc.comments.map(resKey))
    // pausada por el usuario (interruptor «Seguir» apagado): no se extrae; sus comentarios guardados se conservan
    const cur = useTR.getState().posts.find((x) => x.id === p.id) || p
    if (cur.paused) {
      Object.assign(it, { status: 'skipped', phase: '', error: '', paused: true, note: 'No se sigue: la pausaste tú. Sus comentarios guardados se conservan.' })
      delete it.retry; delete it.aged
      await putTracking(t)
      continue
    }
    delete it.paused
    // publicación antigua (más días que los de Ajustes): deja de seguirse; sus comentarios guardados se conservan
    const age = isReviewsUrl(p.url) ? null : postAgeDays(p, pc.comments), maxAge = maxAgeDays()
    if (age != null && age > maxAge) {
      Object.assign(it, { status: 'skipped', phase: '', error: '', aged: { days: age, max: maxAge }, note: `Publicada hace ${age} días: ya no se sigue (más de ${maxAge} días; se cambia en Ajustes › Comentarios). Sus comentarios guardados se conservan.` })
      delete it.retry
      await putTracking(t)
      continue
    }
    const policy = t.fbLimit ?? 1500
    let plan = planFor(p, { known: knownKeys.size, total: pc.cursor?.total }, policy)
    // las opiniones se leen siempre enteras (no hay orden por recientes ni ampliación)
    if (isReviewsUrl(p.url)) plan = { mode: plan.mode, fb: null, quota: 0 }
    delete it.aged
    const cupo = plan.quota ? ` · hasta ${plan.quota.toLocaleString('es')} en esta extracción` : ''
    Object.assign(it, { status: 'running', count: 0, total: null, phase: '', error: '', method: 'extension', mode: plan.mode, startedAt: new Date().toISOString(),
      note: plan.mode === 'full' ? `Primera vez: se extraen todos los comentarios${cupo}` : plan.mode === 'catch' ? `Continúa con los que faltan (ya hay ${knownKeys.size.toLocaleString('es')})${cupo}` : `Solo los nuevos (ya hay ${knownKeys.size.toLocaleString('es')})${cupo}` })
    bump()
    try {
      let r: Awaited<ReturnType<typeof collectPost>>, attempt = 0
      delete it.retry; it.attempts = 0
      for (;;) {
        attempt++; it.attempts = attempt
        try {
          // turno en la ventana de extracción (compartida con los demás seguimientos en curso)
          const busy = useTR.getState().runs.length > 1
          if (busy) { it.phase = ''; it.note = 'Esperando turno: otro seguimiento está usando la ventana de extracción…'; bump() }
          // sin conexión no se pide abrir la publicación: se espera a que vuelva (sin abrir ventanas)
          if (!navigator.onLine) {
            Object.assign(it, { phase: 'retry', note: 'Sin conexión a Internet: se sigue sola cuando vuelva…' }); bump()
            while (!RUN.stopReq && !navigator.onLine) await wsleep(1000)
            it.phase = ''
          }
          const release = await takeTurn()
          try {
            if (RUN.stopReq || !navigator.onLine) throw Object.assign(new Error(RUN.stopReq ? 'Detenido' : 'Sin conexión a Internet'), { name: RUN.stopReq ? 'AbortError' : 'Error' })
            // pausa entre publicaciones, común a todos (±50 %) y, en modo prudente, una pausa larga cada 5 publicaciones
            let wait = EXT.lastEnd && gap ? EXT.lastEnd + gap * (0.5 + Math.random()) - Date.now() : 0
            if (opts.careful && EXT.count && EXT.count % 5 === 0) wait += 30000 + Math.random() * 30000
            const end = Date.now() + Math.max(0, wait)
            if (wait > 0) { it.note = 'Pausa entre publicaciones…'; bump() }
            while (!RUN.stopReq && Date.now() < end) await wsleep(Math.min(500, end - Date.now()))
            if (RUN.stopReq) throw Object.assign(new Error('Detenido'), { name: 'AbortError' })
            it.note = plan.mode === 'full' ? 'Primera vez: se extraen todos los comentarios' : plan.mode === 'catch' ? 'Continúa con los que faltan' : 'Solo los nuevos'
            r = await collectPost(t, p, it, (u) => {
              if (u.phase) it.phase = u.phase as TrackItem['phase']
              if (u.count != null) it.count = Number(u.count)
              if (u.total) it.total = Number(u.total)
              if (u.note) it.note = String(u.note)
              save()
            }, plan)
          } finally { EXT.lastEnd = Date.now(); EXT.count++; release() }
          // continuación: si todo lo leído era nuevo y se llegó al tope de la ventana, faltan comentarios: se amplía
          if ('parsed' in r && r.parsed && !('stopped' in r && r.stopped)) {
            uniqueIds(r.parsed, p.id)
            const overlap = r.parsed.comments.filter((c) => knownKeys.has(resKey(c))).length
            if (needsWider(plan, r.parsed.comments.length, overlap) && attempt < opts.retries) {
              await storeResult(t, p, r.parsed, 'extension', true)
              r.parsed.comments.forEach((c) => knownKeys.add(resKey(c)))
              const wider = plan.fb!.limit * 4
              plan = { ...plan, fb: { ...plan.fb!, limit: plan.quota ? Math.min(plan.quota, wider) : wider } }
              Object.assign(it, { status: 'running', note: `Hay más comentarios nuevos: ampliando a ${plan.fb!.limit.toLocaleString('es')}…`, count: 0 })
              continue
            }
          }
          delete it.retry
          break
        } catch (err) {
          const e = err as Error & { exhausted?: boolean; attempts?: number }
          if (e.name === 'AbortError' || RUN.stopReq || !isRetryable(e)) throw e
          // los problemas de conexión no agotan los reintentos: se espera (cada vez más, hasta 5 min) y se sigue solo
          const net = isNetError(e)
          if (!net && attempt >= opts.retries) { e.exhausted = true; e.attempts = attempt; throw e }
          const ms = retryDelay(attempt, opts.retryBase)
          it.retry = { attempt: attempt + 1, max: net ? 0 : opts.retries, error: e.message, left: Math.ceil(ms / 1000) }
          Object.assign(it, { phase: 'retry', count: 0, total: null })
          await DB.put('trackings', t).catch(() => {})
          const end = Date.now() + ms
          RUN.retryNow = false
          while (!RUN.stopReq && !RUN.retryNow && (Date.now() < end || !navigator.onLine)) {
            it.retry.left = Math.max(0, Math.ceil((end - Date.now()) / 1000)); it.retry.offline = !navigator.onLine
            bump()
            await wsleep(Math.min(1000, Math.max(10, end - Date.now())))
          }
          if (RUN.stopReq) throw Object.assign(new Error('Detenido'), { name: 'AbortError' })
          it.phase = ''
        }
      }
      if ('stopped' in r! && r.stopped && !('parsed' in r!)) it.status = 'pending'
      else if ('parsed' in r!) {
        const res = r as { parsed: Parsed; partial: boolean; stopped?: boolean }
        if ((res.stopped || (RUN.stopReq && res.partial)) && res.parsed.comments.length) { await storeResult(t, p, res.parsed, 'extension', true); it.status = 'pending'; it.partial = true }
        else {
          if (res.parsed.meta.netTotal) it.total = res.parsed.meta.netTotal
          it.limitReached = !!res.parsed.meta.order?.alcanzado
          it.diag = res.parsed.meta.diag || null
          await storeResult(t, p, res.parsed, 'extension', res.partial)
          // ¿quedan comentarios por extraer? (se llegó al cupo de esta extracción y la red tiene más)
          it.more = !!it.total && (it.count || 0) < it.total * 0.97
        }
      }
    } catch (err) {
      const e = err as Error & { exhausted?: boolean; attempts?: number; diag?: unknown }
      if (e.name === 'AbortError' || (RUN.stopReq && !RUN.halt)) it.status = 'pending'
      else {
        it.status = 'error'; it.diag = e.diag || null
        it.error = e.exhausted ? `${e.message} (sin éxito tras ${countTxt(e.attempts!, 'intento', 'intentos')})` : e.message
        // una publicación que falla se marca y se sigue con las demás; si fallan dos seguidas (p. ej. sesión cerrada), se detiene
        failsInRow++
        if (isFatal(e) || failsInRow >= 2) { RUN.stopReq = true; RUN.halt = { post: postLabel(p), error: it.error } }
      }
    }
    if (it.status === 'done') failsInRow = 0
    delete it.retry
    it.phase = ''
    await putTracking(t)
  }

  const pr = trackProgress(t), left = t.postIds.some((id) => t.items[id].status === 'pending')
  // registro de la vuelta: cuántas publicaciones se revisaron y cuántos comentarios nuevos aparecieron
  const touched = t.postIds.filter((id) => (t.items[id]?.finishedAt || '') >= roundStart)
  // lo que tardó cada publicación en esta vuelta: para estimar las próximas
  if (touched.length && t.runAt && !RUN.halt) rememberDuration('seguimiento', Date.now() - t.runAt, touched.length)
  if (touched.length) {
    const newComments = touched.reduce((a, id) => a + (t.items[id].newCount || 0), 0)
    t.rounds = [...(t.rounds || []), { at: new Date().toISOString(), posts: touched.length, newComments }].slice(-200)
  }
  const agedN = t.postIds.filter((id) => t.items[id]?.aged).length
  if (agedN) toast(`${countTxt(agedN, 'publicación ya no se sigue', 'publicaciones ya no se siguen')} en «${t.name}» porque ${agedN === 1 ? 'tiene' : 'tienen'} más de ${maxAgeDays()} días (Ajustes › Comentarios); sus comentarios se conservan.`, 'history')
  if (RUN.halt) { t.status = 'paused'; t.halt = { ...RUN.halt, at: new Date().toISOString() }; toast(`Extracción detenida: «${RUN.halt.post}» falló. Revisa la conexión o la sesión y pulsa Continuar.`) }
  else if (RUN.stopReq || left) { t.status = 'paused'; toast(pr.comments ? `Seguimiento en pausa: ${countTxt(pr.comments, 'comentario guardado', 'comentarios guardados')}. Pulsa Continuar cuando quieras.` : `Seguimiento en pausa: ${pr.done} de ${pr.n} publicaciones`) }
  else if (pr.errors) { t.status = 'paused'; toast(countTxt(pr.errors, 'publicación no se pudo extraer', 'publicaciones no se pudieron extraer') + ': reinténtalas o finaliza el seguimiento') }
  else {
    t.status = 'done'; t.finishedAt = new Date().toISOString(); t.inHist = true
    const nuevos = t.postIds.reduce((a, id) => a + (t.items[id]?.newCount || 0), 0)
    toast(pr.comments ? `✓ Seguimiento «${t.name}» actualizado: ${countTxt(nuevos, 'comentario nuevo', 'comentarios nuevos')} · ${countTxt(pr.comments, 'comentario', 'comentarios')} en total.` : '⚠ El seguimiento terminó sin comentarios: reintenta las publicaciones.', undefined, { label: 'Ver en el historial', href: historyLink(t.id) })
  }
  if (t.status === 'done') void rivalsOfTracking(t.id, t.name)
  if (t.status === 'done') notifyDesk('Seguimiento completado', `${t.name}: ${countTxt(pr.comments, 'comentario', 'comentarios')}. Pulsa para verlo en el historial.`, historyLink(t.id))
  else if (RUN.halt) notifyDesk('Extracción detenida', `${t.name}: ${RUN.halt.error}`)
  setRuns((ids) => ids.filter((x) => x !== tid))
  CTL.delete(tid)
  await putTracking(t)
}

export function stopTracking(tid = useTR.getState().running, saveToHistory = true) {
  if (!tid || !useTR.getState().runs.includes(tid)) return
  const t = useTR.getState().tracks.find((x) => x.id === tid)
  if (t && saveToHistory) t.inHist = true
  const RUN = ctl(tid)
  RUN.stopReq = true
  if (RUN.job) extStop(RUN.job)
  toast('Deteniendo… se guardará lo ya extraído, también lo de la publicación en curso')
}

export async function retryItem(t: Tracking, postId: string) {
  Object.assign(t.items[postId], { status: 'pending', error: '' })
  if (t.status === 'done') t.status = 'paused'
  await putTracking(t)
}
export async function skipItem(t: Tracking, postId: string) { t.items[postId].status = 'skipped'; await putTracking(t) }
/** Archiva un seguimiento: deja de actualizarse y sale de la lista de activos (conserva sus comentarios). */
export async function finishTracking(t: Tracking) {
  t.postIds.forEach((id) => { if (t.items[id].status === 'pending' || t.items[id].status === 'error') t.items[id].status = 'skipped' })
  t.status = 'done'; t.finishedAt ||= new Date().toISOString(); t.archived = true
  await putTracking(t)
}
export async function unarchiveTracking(t: Tracking) { t.archived = false; await putTracking(t) }

/** Añade un comentario (p. ej. una respuesta enviada desde la app) al resultado de un seguimiento. */
export async function appendToResult(tid: string, postId: string, raw: RawComment) {
  const r = await DB.getResult(tid + '|' + postId)
  if (!r) return false
  const { keys: _k, comments, ...rest } = r // eslint-disable-line @typescript-eslint/no-unused-vars
  const list = [...(comments || []), raw]
  await DB.saveResult(rest, list)
  const t = useTR.getState().tracks.find((x) => x.id === tid)
  if (t?.items[postId]) { t.items[postId].count = list.length; t.items[postId].saved = list.length; await putTracking(t) }
  return true
}
