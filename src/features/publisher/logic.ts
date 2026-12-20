/** Reglas de negocio del publicador: destinos, límites de seguridad, fallos e informes. */
import { getPub, mutateGroups, mutateHistory, SAFE, setPub, type PublisherState } from './store'
import { groupKey, parseFbUrl, contentIds } from './fb'
import type { Group, HistoryEntry, HistoryItem } from './types'

/* ---------- Destinos ---------- */
export const isRecent = (g: Group, now = Date.now()) => !!g.lastShared && now - g.lastShared < SAFE.RECENT_H * 3600e3
export const availAt = (g: Group) => (g.lastShared ?? 0) + SAFE.RECENT_H * 3600e3
export const activeGroups = (s: PublisherState = getPub()) => s.groups.filter((g) => g.active)

/** Calcula el conjunto de destinos seleccionados aplicando las reglas (nuevos activos seleccionados, recientes excluidos). */
export function computeSel(s: PublisherState): Set<string> {
  const act = activeGroups(s)
  const ids = new Set(act.map((g) => g.id))
  let sel: Set<string>
  if (s.sel) {
    sel = new Set(s.sel.ids.filter((i) => ids.has(i)))
    const known = new Set(s.sel.known)
    act.forEach((g) => { if (!known.has(g.id)) sel.add(g.id) })
  } else sel = new Set(act.map((g) => g.id))
  act.forEach((g) => { if (isRecent(g)) sel.delete(g.id) })
  return sel
}
export function saveSel(sel: Set<string>) {
  setPub((s) => ({ sel: { ids: [...sel], known: activeGroups(s).map((g) => g.id) } }))
}
export const selectedGroups = (s: PublisherState = getPub()) => {
  const sel = computeSel(s)
  return activeGroups(s).filter((g) => sel.has(g.id))
}
export const allTags = (list: Group[]) => [...new Set(list.map((g) => g.tags[0]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))

/* ---------- Límites de seguridad ---------- */
export function doneTimes(history: HistoryEntry[]) {
  return history.flatMap((h) => h.items.filter((i) => i.status === 'done' && i.at).map((i) => i.at!)).sort((a, b) => a - b)
}
export function usage(s: PublisherState = getPub(), now = Date.now()) {
  const t = doneTimes(s.history)
  return { day: t.filter((x) => x > now - 864e5), hour: t.filter((x) => x > now - 3600e3), last: t[t.length - 1] || 0, all: t }
}
/** Número entre 0 y 1 que depende solo de la semilla: la misma espera aunque se recargue la página. */
export const rnd = (seed: number) => { let x = (Math.floor(seed) ^ 0x9e3779b9) >>> 0; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0; x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0; return ((x ^ (x >>> 16)) >>> 0) / 4294967296 }
/**
 * Límite diario en vigor: tras un bloqueo se vuelve poco a poco (el primer día, la mitad; el segundo, tres cuartas
 * partes), para no volver de golpe al ritmo que provocó el aviso.
 */
export function dayCapNow(s: PublisherState = getPub(), now = Date.now()): { cap: number; warm: boolean } {
  const cap = s.settings.dayCap, L = s.lock
  if (!L || L > now) return { cap, warm: false }
  if (now < L + 864e5) return { cap: Math.max(1, Math.ceil(cap * 0.5)), warm: true }
  if (now < L + 2 * 864e5) return { cap: Math.max(1, Math.ceil(cap * 0.75)), warm: true }
  return { cap, warm: false }
}
/**
 * Espera tras la última publicación: la pausa elegida, variando al azar entre el 60 % y el 160 % (una persona no
 * publica cada X segundos exactos) y, cada 8 a 12 grupos seguidos, un descanso de 4 a 8 minutos.
 */
export function waitAfter(times: number[], pauseSec: number): { ms: number; rest: boolean } {
  const last = times[times.length - 1]
  if (pauseSec < 300) {
    let i = times.length - 1
    while (i > 0 && times[i] - times[i - 1] < 6 * 60e3) i--
    const streak = times.length - i, first = times[i]
    const every = SAFE.BREAK_EVERY[0] + Math.floor(rnd(first) * (SAFE.BREAK_EVERY[1] - SAFE.BREAK_EVERY[0] + 1))
    if (streak >= every) return { ms: (SAFE.BREAK_MIN[0] + rnd(first + 1) * (SAFE.BREAK_MIN[1] - SAFE.BREAK_MIN[0])) * 60e3, rest: true }
  }
  return { ms: pauseSec * 1000 * (0.6 + rnd(last)), rest: false }
}
export type Gate = { ok: true } | { ok: false; reason: 'lock' | 'day' | 'hour' | 'pause' | 'break'; until: number; total?: number }
export function gate(s: PublisherState = getPub(), now = Date.now()): Gate {
  const st = s.settings, u = usage(s, now), { cap } = dayCapNow(s, now)
  if (s.lock && s.lock > now) return { ok: false, reason: 'lock', until: s.lock }
  if (u.day.length >= cap) return { ok: false, reason: 'day', until: u.day[u.day.length - cap] + 864e5 }
  if (u.hour.length >= SAFE.MAX_HOUR) return { ok: false, reason: 'hour', until: u.hour[u.hour.length - SAFE.MAX_HOUR] + 3600e3 }
  if (u.last) {
    const w = waitAfter(u.all, st.pause)
    if (now < u.last + w.ms) return { ok: false, reason: w.rest ? 'break' : 'pause', until: u.last + w.ms, total: Math.round(w.ms / 1000) }
  }
  return { ok: true }
}
/** Copia barajada (siempre igual para la misma semilla): los grupos de cada difusión, en otro orden. */
export function shuffled<T>(list: T[], seed: number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(seed + i) * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
/**
 * Tiempos dentro del grupo, distintos cada vez: unos segundos mirándolo antes de escribir (4 a 14 s) y otros tras
 * publicar antes de pasar al siguiente (3 a 9 s), como haría una persona.
 */
/** Esperas de una persona con prisa: un vistazo a la página antes de empezar (2,5–6 s en el grupo; 1–2,5 s al compartir,
    que ya va a la publicación) y un momento después de publicar (1,5–4 s). */
export const humanTimes = (seed: number, share = false) => ({ dwell: Math.round(share ? 1000 + rnd(seed) * 1500 : 2500 + rnd(seed) * 3500), linger: Math.round(1500 + rnd(seed + 7) * 2500) })

/** Tiempo estimado para publicar en n grupos: pausas que varían, descansos, el máximo por hora y ~1 min por grupo. */
export function estimateMs(n: number, pauseSec: number) {
  if (n <= 0) return 0
  const breaks = pauseSec < 300 ? Math.floor((n - 1) / ((SAFE.BREAK_EVERY[0] + SAFE.BREAK_EVERY[1]) / 2)) : 0
  const paced = n * 60e3 + (n - 1) * pauseSec * 1.1 * 1000 + breaks * ((SAFE.BREAK_MIN[0] + SAFE.BREAK_MIN[1]) / 2) * 60e3
  return Math.max(paced, ((n - 1) / SAFE.MAX_HOUR) * 3600e3)
}

export const hhmm = (ts: number) =>
  new Date(ts).toLocaleString('es', { weekday: new Date(ts).toDateString() === new Date().toDateString() ? undefined : 'short', hour: '2-digit', minute: '2-digit' })
export const hm = (ts: number) => new Date(ts).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })

export const PACES = [60, 90, 120, 150, 180, 240, 300, 600, 900]
export const paceLabel = (v: number) => (v < 60 ? `${v} s` : v % 60 ? `${Math.floor(v / 60)} min ${v % 60} s` : `${v / 60} min`)

/* ---------- Fallos ---------- */
const NOT_FAIL = /^(Descartado|Marcado como no publicado)|24 h/
export const failedItems = (h: HistoryEntry) => h.items.filter((i) => i.status === 'skipped' && i.error && !NOT_FAIL.test(i.error))
export const cleanErr = (e?: string) => String(e || '').replace(/\s*\[[a-z]+\]\s*$/, '')
export function reasonOf(e?: string) {
  const s = String(e || '')
  if (/miembro/i.test(s)) return 'no somos miembros del grupo'
  if (/no permite publicar|Escribe algo|no puedes publicar|solo los administradores|can'?t post|only admins|desactivadas/i.test(s)) return 'el grupo no permite publicar'
  if (/24 h/i.test(s)) return 'ya se había publicado en las últimas 24 horas'
  if (/no publicado/i.test(s)) return 'finalmente no se publicó'
  if (/sesi[oó]n/i.test(s)) return 'no había sesión iniciada en Facebook'
  return 'incidencia técnica al publicar'
}
export const RX_PEND = /(pendiente|pending|se est[aá] revisando|being reviewed|aprob(ar|aci[oó]n)|approv(e|al))/i

/** Corrige un registro «Publicado» que en realidad no se publicó: recalcula el último uso del grupo. */
export function recomputeShared(gid: string, url: string) {
  const { history } = getPub()
  mutateGroups((groups) => {
    const g = groups.find((x) => x.id === gid) || groups.find((x) => groupKey(x.url) === groupKey(url))
    if (!g) return
    const ts = history.flatMap((h) => h.items.filter((i) => i.status === 'done' && i.at && (i.gid === g.id || groupKey(i.url) === groupKey(g.url))).map((i) => i.at!))
    g.lastShared = ts.length ? Math.max(...ts) : null
  })
}
export function unpublishItem(hid: string, idx: number) {
  let it: HistoryItem | undefined
  mutateHistory((hs) => {
    it = hs.find((h) => h.id === hid)?.items[idx]
    if (it) Object.assign(it, { status: 'skipped', error: 'Marcado como no publicado', review: undefined, verify: undefined })
  })
  if (it) recomputeShared(it.gid, it.url)
}
export function unlockGroup(gid: string) {
  const g = getPub().groups.find((x) => x.id === gid)
  if (!g) return
  mutateHistory((hs) => hs.forEach((h) => h.items.forEach((i) => {
    if (i.status === 'done' && i.at && i.at > Date.now() - SAFE.RECENT_H * 3600e3 && (i.gid === g.id || groupKey(i.url) === groupKey(g.url)))
      Object.assign(i, { status: 'skipped', error: 'Marcado como no publicado', review: undefined, verify: undefined })
  })))
  recomputeShared(g.id, g.url)
  mutateGroups((gs) => { const x = gs.find((y) => y.id === gid); if (x && isRecent(x)) x.lastShared = null })
  const s = getPub()
  const sel = computeSel(s); sel.add(gid); saveSel(sel)
}

/* ---------- Etiquetas de publicaciones ---------- */
export function postLabel(h: Pick<HistoryEntry, 'url' | 'text'>) {
  const k = parseFbUrl(h.url || '').kind || 'Publicación'
  const sents = (h.text || '').replace(/https?:\/\/\S+/g, ' ').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ')
    .split(/[\n.!?¡¿]+/).map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x.replace(/[^\p{L}\p{N}]/gu, '').length >= 4)
  let t = sents.find((x) => !/\{(grupo|fecha|enlace)\}/i.test(x) && !/^(hola|buen[oa]s|saludos|hey)\b/i.test(x)) || ''
  t = t.replace(/^[¡!,.;:\s-]+|[,;:\s-]+$/g, '')
  if (t.length > 80) t = t.slice(0, 80).replace(/\s+\S*$/, '') + '…'
  return t ? `${h.url ? k : 'Publicación'} «${t}»` : h.url ? `${k} ${contentIds(h.url).values().next().value || ''}`.trim() : 'Publicación sin texto'
}

export const entryTitle = (h: HistoryEntry) => h.name?.trim() || (h.text || '').trim().split('\n')[0] || h.url || 'Publicación sin texto'
/** Cómo se cita la publicación en los informes: su nombre (si lo tiene) y el enlace. */
export const entryRef = (h: HistoryEntry) => (h.name?.trim() ? `«${h.name.trim()}»${h.url ? ' · ' + h.url : ''}` : h.url || 'Publicación sin enlace')
export const awaitingItems = (history: HistoryEntry[]) =>
  history.flatMap((h) => h.items.map((i, idx) => ({ h, i, idx })).filter(({ i }) => i.status === 'done' && i.review === 'awaiting'))
