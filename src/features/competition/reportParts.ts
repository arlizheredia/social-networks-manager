/**
 * Qué secciones del informe se exportan: selecciones rápidas y la selección recordada (en este navegador).
 * Por defecto va todo; las secciones fijas (portada, resumen y desde las propuestas de contenido) no se pueden quitar.
 */
import { optionalIds, REPORT_PARTS } from './html'

const KEY = 'snm.report.omit'
export const PRESETS: { id: string; label: string; keep: string[] | null }[] = [
  { id: 'completo', label: 'Completo', keep: null },
  { id: 'ejecutivo', label: 'Ejecutivo', keep: ['panorama.principales', 'oportunidades.priorizadas', 'oportunidades.recomendaciones', 'voz.recomendacion'] },
  { id: 'comercial', label: 'Comercial', keep: ['oferta.combos', 'oferta.precios', 'oferta.contenido', 'provincias'] },
  { id: 'marketing', label: 'Marketing', keep: ['digital.sitio', 'digital.anuncios', 'digital.dinamicas', 'digital.competidores', 'digital.influencers', 'digital.diaspora', 'digital.faq', 'voz.competencia', 'voz.gusta', 'voz.amenazas', 'voz.recomendacion'] },
]
/** Lo que se quita con una selección rápida. */
export const presetOmit = (id: string) => { const p = PRESETS.find((x) => x.id === id); return p?.keep ? optionalIds().filter((x) => !p.keep!.includes(x)) : [] }
/** La selección rápida que coincide con lo elegido (o ninguna). */
export const presetOf = (omit: readonly string[]) => PRESETS.find((p) => { const o = presetOmit(p.id); return o.length === omit.length && o.every((x) => omit.includes(x)) })?.id || ''
/** Ids de los apartados de un grupo (el propio grupo si no tiene apartados). */
export const leavesOf = (groupId: string) => { const g = REPORT_PARTS.find((p) => p.id === groupId); return g ? (g.children ? g.children.map((c) => c.id) : [g.id]) : [] }
/** Marca o desmarca un grupo entero o un apartado. */
export function toggle(omit: readonly string[], ids: string[], on: boolean) {
  const s = new Set(omit)
  ids.forEach((id) => (on ? s.delete(id) : s.add(id)))
  return optionalIds().filter((x) => s.has(x))
}
/** Secciones que se exportan (fijas incluidas) frente al total. */
export const countSections = (omit: readonly string[]) => ({ total: REPORT_PARTS.length, kept: REPORT_PARTS.filter((p) => p.fixed || leavesOf(p.id).some((x) => !omit.includes(x))).length })

export const loadOmit = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => optionalIds().includes(x)) : [] } catch { return [] } }
export const isRemembered = () => { try { return localStorage.getItem(KEY) !== null } catch { return false } }
export function remember(omit: readonly string[] | null) {
  try { if (omit) localStorage.setItem(KEY, JSON.stringify(omit)); else localStorage.removeItem(KEY) } catch { /* sin almacenamiento */ }
}
