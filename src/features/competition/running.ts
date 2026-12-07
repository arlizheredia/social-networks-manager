/**
 * Actualización o búsqueda en curso, anotada en el navegador: si se recarga (F5) o se cierra la página a medias, al
 * volver a abrir la app se reanuda sola. Lo ya leído se guarda tras cada fase, así que al reanudar no se vuelve a leer.
 */
export type Running = { kind: 'analysis'; id: string; at: number; auto?: boolean } | { kind: 'research'; at: number }
const KEY = 'snm.comp.running'
/** Se reanuda si se interrumpió hace menos de 12 horas. */
export const RESUME_MS = 12 * 3600_000
export function markRunning(r: Running | null) {
  try { if (r) localStorage.setItem(KEY, JSON.stringify(r)); else localStorage.removeItem(KEY) } catch { /* sin almacenamiento */ }
}
export function readRunning(now = Date.now()): Running | null {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) || 'null') as Running | null
    if (!r || typeof r.at !== 'number' || (r.kind !== 'analysis' && r.kind !== 'research')) return null
    if (now - r.at > RESUME_MS) { markRunning(null); return null }
    return r
  } catch { return null }
}
