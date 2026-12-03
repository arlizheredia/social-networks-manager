/**
 * Tiempo de los procesos largos (difusión en grupos, seguimientos de comentarios y análisis de la competencia):
 * cuánto lleva, cuánto le queda y a qué hora termina. Se calcula con lo que avanza y con lo que tardó las otras veces
 * (lo que tardó cada proceso se guarda en este navegador).
 */
const KEY = 'snm-durations'
type Kind = 'difusion' | 'seguimiento' | 'competencia' | 'competencia-web'

/** «45 s», «3 min», «1 h 12 min». */
export function fmtDur(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} s`
  const m = Math.round(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
/** «2:05» (minutos:segundos) o «1:02:05». */
export function fmtClock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`
}
/** Hora a la que terminaría («14:35», o «mañana 09:10»). */
export function fmtEnd(at: number, now = Date.now()) {
  const d = new Date(at), t = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date(now).toDateString() ? t : `${d.toLocaleDateString('es', { weekday: 'short' })} ${t}`
}

const read = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') } catch { return {} } }
/** Guarda lo que tardó un proceso (por unidad: un grupo, una publicación…); se promedia con las veces anteriores. */
export function rememberDuration(kind: Kind, ms: number, units = 1) {
  if (!(ms > 0) || !(units > 0)) return
  const d = read(), per = ms / units
  d[kind] = d[kind] ? Math.round(d[kind] * 0.6 + per * 0.4) : Math.round(per)
  try { localStorage.setItem(KEY, JSON.stringify(d)) } catch { /* sin almacenamiento: se estima sin historial */ }
}
/** Lo que suele tardar (por unidad), si ya se hizo alguna vez en este navegador. */
export const typicalDuration = (kind: Kind, units = 1) => { const v = read()[kind]; return v ? v * units : null }

/**
 * Tiempo restante: con lo que lleva y su porcentaje (a partir del 5 % y 20 s, cuando el ritmo ya es fiable) y, antes,
 * con lo que suele tardar. Mezcla ambos mientras el porcentaje es bajo.
 */
export function remaining(startedAt: number, pct: number, expected: number | null, now = Date.now()) {
  const el = now - startedAt
  const byPace = pct >= 5 && el >= 20_000 ? (el * (100 - pct)) / pct : null
  const byHist = expected != null ? Math.max(0, expected - el) : null
  if (byPace != null && byHist != null && pct < 30) { const w = pct / 30; return byPace * w + byHist * (1 - w) }
  return byPace ?? byHist
}
