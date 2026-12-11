/**
 * Lo que se sabe de cada comentario para responder preguntas: provincia (la que nombra o la que dijo esa misma persona
 * en otro comentario), productos, intención, temas, mes y persona. Se calcula una vez por conjunto de comentarios.
 */
import { normName } from '../db'
import { aspectsIn, type AspectKey } from '../aspects'
import { intentOf, type Intent } from '../replies'
import type { Comment } from '../types'
import { placesIn, type CubaProvince } from './geo'
import { productDefs, productsIn } from './products'

export interface Fact {
  c: Comment
  /** Persona (para contar participantes sin repetir). */
  who: string
  /** Provincia: la que nombra el comentario o, si no nombra ninguna, la única que dijo esa persona en otro. */
  prov: CubaProvince | null
  /** De dónde sale la provincia: el propio comentario o otro de la misma persona. */
  provFrom: 'texto' | 'persona' | null
  muni?: string
  products: string[]
  intent: Intent
  aspects: AspectKey[]
  /** Mes («2026-12») según la fecha del comentario o, sin ella, la de extracción. */
  month: string | null
  ts: number
}

const monthOf = (c: Comment): { month: string | null; ts: number } => {
  const ts = c.createdTs > 0 ? c.createdTs : c.extractedAt ? Date.parse(c.extractedAt) : NaN
  if (!ts || isNaN(ts)) return { month: null, ts: 0 }
  const d = new Date(ts)
  return { month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, ts }
}
export const personOf = (c: Comment) => (c.authorId ? 'id:' + c.authorId : 'n:' + normName(c.authorName || '')) || 'n:?'

const CACHE = new WeakMap<Comment[], Fact[]>()

/** Datos de cada comentario del público (los del equipo de la marca no cuentan: no son clientes). */
export function factsOf(list: Comment[]): Fact[] {
  const hit = CACHE.get(list)
  if (hit) return hit
  const defs = productDefs()
  const base = list.filter((c) => !c.isTeam && (c.text || '').trim()).map((c): Fact => {
    const places = placesIn(c.text)
    const one = places.length === 1 ? places[0] : null
    return {
      c, who: personOf(c), prov: one ? one.prov : null, provFrom: one ? 'texto' : null, ...(one?.muni ? { muni: one.muni } : {}),
      products: productsIn(c.text, defs), intent: intentOf(c), aspects: aspectsIn(c.text), ...monthOf(c),
    }
  })
  // la provincia de cada persona: si en sus comentarios nombró una sola, vale para los demás que no nombran ninguna
  const byWho = new Map<string, Set<CubaProvince>>()
  for (const f of base) if (f.prov) (byWho.get(f.who) ?? byWho.set(f.who, new Set()).get(f.who)!).add(f.prov)
  for (const f of base) {
    if (f.prov) continue
    const s = byWho.get(f.who)
    if (s && s.size === 1) { f.prov = [...s][0]; f.provFrom = 'persona' }
  }
  CACHE.set(list, base)
  return base
}
