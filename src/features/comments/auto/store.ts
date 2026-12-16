/**
 * Automatizaciones propuestas, su estado y su orden de prioridad (se guardan en el navegador y en las copias). Sus textos
 * son internos del equipo: no van en el código (que es público), se importan de un archivo.
 */
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { lazyStorage, syncAcrossTabs } from '@/lib/lazyStorage'
import { uid } from '../db'
import { foldText } from './measure'
import { SCOPE_TXT, STATUS_TXT, type Automation, type AutoStatus, type RaffleCfg } from './types'

interface AutoState {
  /** En orden de prioridad: si un comentario activa varias, responde la primera. */
  list: Automation[]
  /** Publicaciones de sorteo corregidas por el usuario (las demás se deducen de su texto). */
  raffles: Record<string, RaffleCfg>
  /** Propuestas detectadas que el usuario no quiere ver. */
  ignored: string[]
}
export const useAutos = create<AutoState>()(persist(() => ({ list: [] as Automation[], raffles: {} as Record<string, RaffleCfg>, ignored: [] as string[] }), {
  name: 'snm.automations', version: 1, storage: lazyStorage(),
}))
syncAcrossTabs('snm.automations', useAutos)

const now = () => new Date().toISOString()
/** Siguiente código libre de la convención K24-NN (del 90 en adelante son plantillas de campaña). */
export function nextCode(list: Automation[]): string {
  const used = new Set(list.map((a) => +(a.code.match(/^K24-(\d+)$/)?.[1] || 0)))
  let n = Math.max(0, ...[...used].filter((x) => x < 90)) + 1
  while (used.has(n) || n === 90) n++
  return 'K24-' + String(n).padStart(2, '0')
}
/** Nombre para Meta: K24-01-como-comprar-y-precios. */
export const metaName = (a: Pick<Automation, 'code' | 'name'>) => [a.code, foldText(a.name.replace(/\(.*?\)/g, '')).replace(/\s+/g, '-')].filter(Boolean).join('-')

export const blankAuto = (list: Automation[]): Automation => ({
  id: uid('auto_'), code: nextCode(list), name: '', priority: 'Media', status: 'prueba', purpose: '', importance: '', scope: 'todas', keywords: [],
  publicReply: '', privateReply: '', notes: '', measure: '', origin: 'usuario', createdAt: now(),
})
export const duplicateAuto = (a: Automation, list: Automation[]): Automation => ({
  ...a, id: uid('auto_'), code: nextCode(list), name: a.name.replace(/\s*\(plantilla\)/i, '') + ' (copia)', status: 'prueba', origin: 'usuario', general: undefined, createdAt: now(), updatedAt: undefined, approvedAt: undefined,
})

/**
 * Sitio de una nueva en el orden: detrás de las más concretas (sorteos, gas, saludos desde Oriente…), para no quitarles
 * comentarios, y delante de las generales (comprar, información, agradecer…). Una general va la última, antes de las de
 * mensajes privados.
 */
export function insertNew(list: Automation[], a: Automation): Automation[] {
  const at = list.findIndex((x) => (a.general ? x.scope === 'mensajes' : x.general))
  return at < 0 ? [...list, a] : [...list.slice(0, at), a, ...list.slice(at)]
}

/** Guarda una ficha. Si cambia una aprobada, vuelve a prueba: se aprobó otra versión. */
export function saveAuto(a: Automation) {
  const { list } = useAutos.getState(), old = list.find((x) => x.id === a.id)
  const next = { ...a, updatedAt: now(), ...(a.status !== 'prueba' ? { status: 'prueba' as const, approvedAt: undefined } : {}) }
  if (old) { useAutos.setState({ list: list.map((x) => (x.id === a.id ? next : x)) }); return }
  useAutos.setState({ list: insertNew(list, next) })
}
export function setStatus(id: string, status: AutoStatus) {
  useAutos.setState((s) => ({ list: s.list.map((a) => (a.id === id ? { ...a, status, updatedAt: now(), approvedAt: status === 'aprobada' ? now() : undefined } : a)) }))
}
/** Sube o baja una automatización en el orden, saltando las que no están en `visible`. */
export function moveAuto(id: string, dir: -1 | 1, visible: Set<string>) {
  const list = [...useAutos.getState().list], i = list.findIndex((a) => a.id === id)
  let j = i + dir
  while (j >= 0 && j < list.length && !visible.has(list[j].id)) j += dir
  if (i < 0 || j < 0 || j >= list.length) return
  const [x] = list.splice(i, 1)
  list.splice(j, 0, x)
  useAutos.setState({ list })
}
export const ignoreProposal = (key: string) => useAutos.setState((s) => ({ ignored: [...new Set([...s.ignored, key])] }))
export const restoreProposals = () => useAutos.setState({ ignored: [] })
export const setRaffle = (postId: string, r: RaffleCfg) => useAutos.setState((s) => ({ raffles: { ...s.raffles, [postId]: r } }))

/** Ficha leída de un archivo: solo los campos conocidos y con su tipo; null si no es una automatización. */
function cleanAuto(x: unknown): Automation | null {
  const a = x as Partial<Automation> | null
  const t = (v: unknown, max = 5000) => (typeof v === 'string' ? v.slice(0, max) : '')
  const code = t(a?.code, 12).toUpperCase().trim()
  if (!a || !/^K24-\d{2,}$/.test(code) || !t(a.name).trim()) return null
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && !!k.trim()) : [])
  return {
    id: t(a.id, 80) || uid('auto_'), code, name: t(a.name, 80).trim(), priority: a.priority === 'Alta' || a.priority === 'Baja' ? a.priority : 'Media',
    status: a.status && Object.hasOwn(STATUS_TXT, a.status) ? a.status : 'propuesta', scope: a.scope && Object.hasOwn(SCOPE_TXT, a.scope) ? a.scope : 'todas',
    purpose: t(a.purpose), importance: t(a.importance), keywords: strs(a.keywords).slice(0, 500), publicReply: t(a.publicReply), privateReply: t(a.privateReply), notes: t(a.notes), measure: t(a.measure),
    origin: a.origin === 'usuario' || a.origin === 'detectada' ? a.origin : 'inicial', ...(a.general ? { general: true } : {}), ...(strs(a.postIds).length ? { postIds: strs(a.postIds) } : {}),
    ...(t(a.createdAt) ? { createdAt: a.createdAt } : {}), ...(t(a.updatedAt) ? { updatedAt: a.updatedAt } : {}), ...(t(a.approvedAt) ? { approvedAt: a.approvedAt } : {}),
  }
}
/**
 * Une fichas a las que hay: añade las que faltan y actualiza las que aquí no se han editado. Las editadas aquí se
 * respetan, y no se repiten códigos.
 */
function mergeAutos(input: unknown): { added: number; updated: number; kept: number } {
  const got = (Array.isArray(input) ? input : []).map(cleanAuto).filter((a): a is Automation => !!a)
  let list = useAutos.getState().list
  const r = { added: 0, updated: 0, kept: 0 }
  const fresh: Automation[] = []
  for (const a of got) {
    const old = list.find((x) => x.id === a.id || x.code === a.code)
    if (!old) { if (!fresh.some((x) => x.code === a.code)) { fresh.push(a); r.added++ } } else if (old.updatedAt) r.kept++
    else { list = list.map((x) => (x === old ? { ...a, id: old.id } : x)); r.updated++ }
  }
  // en una lista vacía se conserva el orden del archivo, que es el de prioridad
  list = list.length ? fresh.reduce(insertNew, list) : fresh
  useAutos.setState({ list })
  return r
}
/** Importa un archivo de automatizaciones. */
export function importAutos(text: string) {
  let j: { list?: unknown } | unknown[] | null = null
  try { j = JSON.parse(text) } catch { throw new Error('El archivo no es un JSON válido.') }
  const r = mergeAutos(Array.isArray(j) ? j : j?.list)
  if (!(r.added + r.updated + r.kept)) throw new Error('El archivo no contiene automatizaciones.')
  return r
}
export const exportAutos = () => JSON.stringify({ app: 'social-networks-manager', kind: 'automations', version: 1, exportedAt: now(), list: useAutos.getState().list }, null, 1)

/** Al restaurar una copia: añade las que falten y los sorteos marcados, sin pisar lo que se cambió aquí. */
export function restoreAutos(x: unknown) {
  const b = x as Partial<AutoState> | null
  if (!b || !Array.isArray(b.list)) return
  mergeAutos(b.list)
  useAutos.setState((s) => ({ raffles: { ...(b.raffles || {}), ...s.raffles }, ignored: [...new Set([...s.ignored, ...(Array.isArray(b.ignored) ? b.ignored : [])])] }))
}
