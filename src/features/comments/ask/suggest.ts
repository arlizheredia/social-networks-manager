/**
 * Preguntas sugeridas según los comentarios abiertos: solo las que tienen respuesta con esos datos (la provincia y
 * el producto que más aparecen, quejas si las hay, varias redes, varios meses, horas exactas…).
 */
import type { Comment } from '../types'
import { factsOf } from './facts'
import { CUBA_PROVINCES, type CubaProvince } from './geo'

const GENERIC = 'Combos (sin decir cuál)'
/** «Pollo» → «pollo»; los nombres de combos del catálogo se dejan como están. */
const lowerName = (s: string) => (/^combo/i.test(s) ? s : s.toLowerCase())

export function suggestions(list: Comment[], max = 8): string[] {
  const facts = factsOf(list)
  const out = ['Productos más mencionados por provincia', 'Participantes por provincia']
  if (!facts.length) return out
  const people = (fs: typeof facts) => new Set(fs.map((x) => x.who)).size

  // la provincia que más participa (con algún producto nombrado): qué piden allí
  const byProv = new Map<CubaProvince, typeof facts>()
  for (const x of facts) if (x.prov) (byProv.get(x.prov) ?? byProv.set(x.prov, []).get(x.prov)!).push(x)
  const topProv = [...byProv.entries()].filter(([, fs]) => fs.some((x) => x.products.length))
    .sort((a, b) => people(b[1]) - people(a[1]) || CUBA_PROVINCES.indexOf(a[0]) - CUBA_PROVINCES.indexOf(b[0]))[0]
  if (topProv) out.push(`¿Qué piden en ${topProv[0]}?`)

  // el producto concreto más nombrado (por al menos dos personas): quiénes lo piden, por provincia
  const byProd = new Map<string, Set<string>>()
  for (const x of facts) for (const p of x.products) if (p !== GENERIC) (byProd.get(p) ?? byProd.set(p, new Set()).get(p)!).add(x.who)
  const topProd = [...byProd.entries()].sort((a, b) => b[1].size - a[1].size)[0]
  if (topProd && topProd[1].size >= 2) out.push(`Participantes que piden ${lowerName(topProd[0])} por provincia`)

  // quejas: de qué, y por provincia si bastantes dicen la suya
  const quejas = facts.filter((x) => x.intent === 'queja' || x.c.sentiment === 'negativo')
  if (quejas.length >= 3) out.push('¿De qué se quejan?')
  if (quejas.filter((x) => x.prov).length >= 5) out.push('Quejas por provincia')

  if (facts.filter((x) => x.c.isQuestion || /\?/.test(x.c.text)).length >= 3) out.push('¿Qué preguntan los clientes?')
  if (people(facts) >= 5) out.push('¿Quiénes comentan más?')
  if (new Set(facts.map((x) => x.c.platform)).size >= 2) out.push('Opinión por red social')
  if (new Set(facts.map((x) => x.month).filter(Boolean)).size >= 2) out.push('¿Cuántos comentarios hay por mes?')
  if (facts.filter((x) => x.c.createdTs > 0 && !x.c.dateApprox).length >= 10) out.push('¿A qué hora comentan más?')
  return out.slice(0, max)
}
