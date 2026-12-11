/**
 * Respuesta a una pregunta sobre los comentarios: la app calcula las cifras (exactas) a partir de los datos de cada
 * comentario y arma el resumen, la tabla, las barras y los comentarios de ejemplo. La IA solo ayuda a entender la
 * pregunta (búsqueda por significado) y, si se quiere, a redactar el resumen con esas mismas cifras.
 */
import { aiAuto, dot, embed, generate } from '@/features/ai/engine'
import { checkAI } from '@/features/ai/guard'
import { activity, impactOf, semanticScores } from '../analysis'
import { ASPECTS, type AspectKey } from '../aspects'
import type { Intent } from '../replies'
import { normL, platName } from '../text'
import type { Comment, Sentiment } from '../types'
import { factsOf, type Fact } from './facts'
import { CUBA_PROVINCES } from './geo'
import { describePlan, EXAMPLES, planByRules, type Filters, type GroupBy, type Metric, type Plan } from './parse'

export interface Table { head: string[]; rows: (string | number)[][] }
export interface Answer {
  plan: Plan
  /** Cómo se interpretó la pregunta. */
  understood: string[]
  /** Comentarios del público que entran en la respuesta (tras los filtros) y personas distintas. */
  base: number
  people: number
  /** Cuántos de esos comentarios tienen provincia (propia o de la misma persona). */
  withProv: number
  summary: string
  bars?: { label: string; key: string; value: number; sub?: string }[]
  barsUnit?: string
  table?: Table
  examples: Comment[]
  /** Aviso sobre los datos (pocos comentarios, muchos sin provincia…). */
  notes: string[]
}

const NO_PROV = 'Sin provincia'
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const monthName = (m: string) => { const [y, mm] = m.split('-'); return `${MONTHS[+mm - 1]} ${y}` }
const INTENT_LABEL: Record<Intent, string> = {
  queja: 'Quejas', precio: 'Preguntas de precio', envio: 'Preguntas de envío y cobertura', disponibilidad: 'Preguntas de disponibilidad', pregunta: 'Otras preguntas',
  saludo: 'Saludos y dedicatorias', elogio: 'Elogios y agradecimientos', negativo: 'Comentarios negativos', general: 'Otros',
}
const SENT_LABEL: Record<Sentiment, string> = { positivo: 'Positivos', neutral: 'Neutrales', negativo: 'Negativos' }
const aspName = (k: AspectKey) => ASPECTS.find((a) => a.key === k)!.name
const n = (x: number) => x.toLocaleString('es')
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const pl = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`
/** «A, B y C» */
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1])

/* ---------- Filtros y grupos ---------- */
export function applyFilters(facts: Fact[], f: Filters): Fact[] {
  return facts.filter((x) => {
    if (f.provinces?.length && !(x.prov && f.provinces.includes(x.prov))) return false
    if (f.noProvince && x.prov) return false
    if (f.products?.length && !x.products.some((p) => f.products!.includes(p))) return false
    if (f.months?.length && !(x.month && f.months.includes(x.month))) return false
    if (f.platforms?.length && !f.platforms.includes(x.c.platform)) return false
    if (f.sentiment && x.c.sentiment !== f.sentiment) return false
    if (f.intents?.length && !f.intents.includes(x.intent) && !(f.intents.includes('negativo') && x.c.sentiment === 'negativo')) return false
    if (f.questions && !(x.c.isQuestion || /\?/.test(x.c.text))) return false
    if (f.aspects?.length && !x.aspects.some((a) => f.aspects!.includes(a))) return false
    return true
  })
}
/** Grupos de un comentario según la agrupación pedida (un comentario puede nombrar varios productos o temas). */
function groupsOf(x: Fact, by: GroupBy): string[] {
  switch (by) {
    case 'provincia': return [x.prov ?? NO_PROV]
    case 'red': return [platName(x.c.platform)]
    case 'mes': return [x.month ? monthName(x.month) : 'Sin fecha']
    case 'producto': return x.products.length ? x.products : ['Sin producto']
    case 'tema': return x.aspects.length ? x.aspects.map(aspName) : ['Sin tema reconocido']
    default: return ['Todos']
  }
}
interface Group { key: string; facts: Fact[]; people: Set<string> }
function grouped(facts: Fact[], by: GroupBy): Group[] {
  const m = new Map<string, Group>()
  for (const x of facts) for (const k of groupsOf(x, by)) {
    const g = m.get(k) ?? m.set(k, { key: k, facts: [], people: new Set() }).get(k)!
    g.facts.push(x); g.people.add(x.who)
  }
  const out = [...m.values()]
  // provincias en orden oficial; meses en orden; el resto por tamaño; «sin …» siempre al final
  const last = (k: string) => /^Sin /.test(k)
  if (by === 'provincia') return out.sort((a, b) => (last(a.key) ? 1 : 0) - (last(b.key) ? 1 : 0) || b.people.size - a.people.size || CUBA_PROVINCES.indexOf(a.key as never) - CUBA_PROVINCES.indexOf(b.key as never))
  if (by === 'mes') return out.sort((a, b) => (last(a.key) ? 1 : 0) - (last(b.key) ? 1 : 0) || (a.facts[0].month || '').localeCompare(b.facts[0].month || ''))
  return out.sort((a, b) => (last(a.key) ? 1 : 0) - (last(b.key) ? 1 : 0) || b.people.size - a.people.size || b.facts.length - a.facts.length)
}
const peopleOf = (facts: Fact[]) => new Set(facts.map((x) => x.who)).size
/** Los de más impacto primero (reacciones y respuestas) y, a igualdad, los más largos. */
const best = (facts: Fact[], max = 5) => [...facts].sort((a, b) => impactOf(b.c) - impactOf(a.c) || b.c.text.length - a.c.text.length).slice(0, max).map((x) => x.c)

/** Productos por personas que los nombran (y comentarios). */
function productCounts(facts: Fact[]) {
  const m = new Map<string, { people: Set<string>; n: number; facts: Fact[] }>()
  for (const x of facts) for (const p of x.products) {
    const e = m.get(p) ?? m.set(p, { people: new Set(), n: 0, facts: [] }).get(p)!
    e.people.add(x.who); e.n++; e.facts.push(x)
  }
  return [...m.entries()].map(([name, e]) => ({ name, people: e.people.size, n: e.n, facts: e.facts })).sort((a, b) => b.people - a.people || b.n - a.n)
}

/* ---------- Métricas ---------- */
type Partial_ = Pick<Answer, 'summary' | 'bars' | 'barsUnit' | 'table' | 'examples'> & { notes?: string[] }

function productos(facts: Fact[], p: Plan): Partial_ {
  const top = p.top || (p.by === 'ninguno' ? 10 : 3)
  const all = productCounts(facts)
  if (!all.length) return { summary: 'Ningún comentario de este conjunto nombra productos reconocibles.', examples: best(facts, 3) }
  const bars = all.slice(0, 10).map((x) => ({ label: x.name, key: x.name, value: x.people, sub: pl(x.n, 'comentario', 'comentarios') }))
  if (p.by === 'ninguno') {
    const t = all.slice(0, top)
    const head = t.slice(0, 3).map((x) => `${x.name.toLowerCase()} (${pl(x.people, 'persona', 'personas')})`)
    return {
      summary: `Lo más mencionado es ${list(head)}. En total, ${pl(peopleOf(facts.filter((x) => x.products.length)), 'persona nombra', 'personas nombran')} algún producto.`,
      bars, barsUnit: 'personas',
      table: { head: ['Producto', 'Personas', 'Comentarios'], rows: t.map((x) => [x.name, x.people, x.n]) },
      examples: best(all[0].facts, 5),
    }
  }
  const groups = grouped(facts.filter((x) => x.products.length), p.by)
  const rows = groups.map((g) => { const pc = productCounts(g.facts); return [g.key, g.people.size, ...Array.from({ length: top }, (_, i) => (pc[i] ? `${pc[i].name} (${pc[i].people})` : '—'))] })
  const named = groups.filter((g) => !/^Sin /.test(g.key)).slice(0, 4).map((g) => { const pc = productCounts(g.facts)[0]; return `en ${g.key}, ${pc.name.toLowerCase()} (${pl(pc.people, 'persona', 'personas')})` })
  const topG = groups.find((g) => !/^Sin /.test(g.key))
  return {
    summary: named.length ? `Lo más mencionado ${list(named)}.` : `Ningún comentario que nombra productos dice ${p.by === 'provincia' ? 'su provincia' : 'a qué grupo pertenece'}.`,
    bars, barsUnit: 'personas',
    table: { head: [cap(p.by), 'Personas', ...Array.from({ length: top }, (_, i) => `${i + 1}.º producto (personas)`)], rows },
    examples: topG ? best(productCounts(topG.facts)[0].facts, 5) : best(all[0].facts, 5),
  }
}
const cap = (by: GroupBy) => ({ provincia: 'Provincia', red: 'Red', mes: 'Mes', producto: 'Producto', tema: 'Tema', ninguno: '' }[by])

function participantes(facts: Fact[], p: Plan): Partial_ {
  const total = peopleOf(facts)
  const by = p.by === 'ninguno' && !p.f.provinces?.length ? 'provincia' : p.by
  if (by === 'ninguno') {
    return {
      summary: `Participan ${pl(total, 'persona', 'personas')} con ${pl(facts.length, 'comentario', 'comentarios')} (${(facts.length / Math.max(1, total)).toFixed(1).replace('.', ',')} por persona).`,
      examples: best(facts, 5),
    }
  }
  // cada persona cuenta una vez en cada grupo en el que comenta (y, por provincia, en «Sin provincia» solo si nunca dijo la suya)
  const groups = grouped(facts, by)
  const known = by === 'provincia' ? new Set(facts.filter((x) => x.prov).map((x) => x.who)) : null
  const rows = groups.map((g) => {
    const ppl = g.key === NO_PROV && known ? [...g.people].filter((w) => !known.has(w)).length : g.people.size
    return { key: g.key, people: ppl, n: g.facts.length }
  }).filter((r) => r.people > 0)
  const withKey = rows.filter((r) => !/^Sin /.test(r.key))
  const knownPeople = withKey.reduce((s, r) => s + r.people, 0)
  const lead = withKey[0]
  const noProv = rows.find((r) => r.key === NO_PROV)
  return {
    summary: lead
      ? `Participan ${pl(total, 'persona', 'personas')}. ${by === 'provincia' ? `La provincia que más participa es ${lead.key}` : `El grupo con más participantes es ${lead.key}`} (${pl(lead.people, 'persona', 'personas')}${knownPeople ? `, el ${pct(lead.people, knownPeople)} % de las que dicen ${by === 'provincia' ? 'su provincia' : 'el dato'}` : ''})` +
        (withKey[1] ? `, seguida de ${list(withKey.slice(1, 3).map((r) => `${r.key} (${n(r.people)})`))}` : '') + '.' +
        (noProv ? ` ${pl(noProv.people, 'persona no dice', 'personas no dicen')} su provincia.` : '')
      : `Participan ${pl(total, 'persona', 'personas')}, pero ninguna dice su provincia en los comentarios.`,
    bars: withKey.map((r) => ({ label: r.key, key: r.key, value: r.people, sub: pl(r.n, 'comentario', 'comentarios') })), barsUnit: 'personas',
    table: { head: [cap(by), 'Personas', '% (de las que lo dicen)', 'Comentarios'], rows: rows.map((r) => [r.key, r.people, /^Sin /.test(r.key) ? '—' : `${pct(r.people, knownPeople)} %`, r.n]) },
    examples: best(facts.filter((x) => x.provFrom === 'texto'), 5),
  }
}

function personas(facts: Fact[], p: Plan): Partial_ {
  const m = new Map<string, { name: string; facts: Fact[] }>()
  for (const x of facts) (m.get(x.who) ?? m.set(x.who, { name: x.c.authorName || 'Sin nombre', facts: [] }).get(x.who)!).facts.push(x)
  const rows = [...m.values()].sort((a, b) => b.facts.length - a.facts.length).slice(0, p.top || 10)
  const provOf = (fs: Fact[]) => fs.find((x) => x.prov)?.prov ?? '—'
  return {
    summary: rows.length ? `Quien más comenta es ${rows[0].name} (${pl(rows[0].facts.length, 'comentario', 'comentarios')})${rows[1] ? `, seguido de ${list(rows.slice(1, 3).map((r) => `${r.name} (${r.facts.length})`))}` : ''}.` : 'No hay comentarios del público.',
    bars: rows.map((r) => ({ label: r.name, key: r.name, value: r.facts.length, sub: String(provOf(r.facts)) })), barsUnit: 'comentarios',
    table: { head: ['Persona', 'Comentarios', 'Provincia', 'Reacciones'], rows: rows.map((r) => [r.name, r.facts.length, provOf(r.facts), r.facts.reduce((s, x) => s + (x.c.reactions || 0), 0)]) },
    examples: rows[0] ? best(rows[0].facts, 3) : [],
  }
}

function comentarios(facts: Fact[], p: Plan): Partial_ {
  if (p.by === 'ninguno') return { summary: `Hay ${pl(facts.length, 'comentario', 'comentarios')} de ${pl(peopleOf(facts), 'persona', 'personas')}.`, examples: best(facts, 5) }
  const groups = grouped(facts, p.by)
  return {
    summary: `Hay ${pl(facts.length, 'comentario', 'comentarios')}; ${groups[0] && !/^Sin /.test(groups[0].key) ? `el grupo con más es ${groups[0].key} (${n(groups[0].facts.length)})` : 'la mayoría no se puede asignar a un grupo'}.`,
    bars: groups.filter((g) => !/^Sin /.test(g.key)).map((g) => ({ label: g.key, key: g.key, value: g.facts.length })), barsUnit: 'comentarios',
    table: { head: [cap(p.by), 'Comentarios', 'Personas'], rows: groups.map((g) => [g.key, g.facts.length, g.people.size]) },
    examples: best(facts, 5),
  }
}

function temas(facts: Fact[], p: Plan): Partial_ {
  const count = (fs: Fact[]) => ASPECTS.map((a) => {
    const of = fs.filter((x) => x.aspects.includes(a.key))
    return { a, n: of.length, neg: of.filter((x) => x.c.sentiment === 'negativo').length, pos: of.filter((x) => x.c.sentiment === 'positivo').length, facts: of }
  }).filter((x) => x.n).sort((a, b) => b.n - a.n)
  const all = count(facts)
  const quejas = !!p.f.intents?.includes('queja')
  if (!all.length) return { summary: `Ninguno de estos ${pl(facts.length, 'comentario', 'comentarios')} trata de un tema reconocible (servicio, entrega, precio, variedad o pago). Estos son los de más impacto:`, examples: best(facts, 6) }
  if (p.by !== 'ninguno') {
    const groups = grouped(facts, p.by)
    const rows = groups.map((g) => { const c = count(g.facts); return [g.key, g.facts.length, c[0] ? `${c[0].a.name} (${c[0].n})` : '—', c[1] ? `${c[1].a.name} (${c[1].n})` : '—'] })
    const named = groups.filter((g) => !/^Sin /.test(g.key)).slice(0, 4).map((g) => { const c = count(g.facts)[0]; return c ? `en ${g.key}, ${c.a.short} (${n(c.n)})` : '' }).filter(Boolean)
    return {
      summary: `${quejas ? 'Las quejas tratan sobre todo' : 'Se habla sobre todo'} de ${list(named) || all[0].a.short}.`,
      bars: all.map((x) => ({ label: x.a.name, key: x.a.key, value: x.n, sub: `${x.neg} negativos · ${x.pos} positivos` })), barsUnit: 'comentarios',
      table: { head: [cap(p.by), 'Comentarios', 'Tema principal', 'Segundo tema'], rows },
      examples: best(all[0].facts, 5),
    }
  }
  return {
    summary: `${quejas ? 'Las quejas tratan sobre todo de' : 'Lo que más se comenta es'} ${list(all.slice(0, 3).map((x) => `${x.a.short} (${pl(x.n, 'comentario', 'comentarios')})`))}.`,
    bars: all.map((x) => ({ label: x.a.name, key: x.a.key, value: x.n, sub: `${x.neg} negativos · ${x.pos} positivos` })), barsUnit: 'comentarios',
    table: { head: ['Tema', 'Comentarios', 'Negativos', 'Positivos'], rows: all.map((x) => [x.a.name, x.n, x.neg, x.pos]) },
    examples: best(all[0].facts, 5),
  }
}

function intenciones(facts: Fact[], p: Plan): Partial_ {
  const count = (fs: Fact[]) => (Object.keys(INTENT_LABEL) as Intent[]).map((k) => ({ k, facts: fs.filter((x) => x.intent === k) })).filter((x) => x.facts.length).sort((a, b) => b.facts.length - a.facts.length)
  const all = count(facts)
  const qs = all.filter((x) => ['precio', 'envio', 'disponibilidad', 'pregunta'].includes(x.k))
  const focus = /pregunt|consult|duda/.test(normL(p.q)) && qs.length ? qs : all
  if (!focus.length) return { summary: 'No hay comentarios.', examples: [] }
  const rows = p.by === 'ninguno' ? focus.map((x) => [INTENT_LABEL[x.k], x.facts.length, peopleOf(x.facts)])
    : grouped(facts, p.by).map((g) => { const c = count(g.facts); return [g.key, g.facts.length, c[0] ? `${INTENT_LABEL[c[0].k]} (${c[0].facts.length})` : '—', c[1] ? `${INTENT_LABEL[c[1].k]} (${c[1].facts.length})` : '—'] })
  return {
    summary: `Predominan: ${list(focus.slice(0, 3).map((x) => `${INTENT_LABEL[x.k].toLowerCase()} (${n(x.facts.length)})`))}.`,
    bars: focus.map((x) => ({ label: INTENT_LABEL[x.k], key: x.k, value: x.facts.length })), barsUnit: 'comentarios',
    table: { head: p.by === 'ninguno' ? ['Tipo', 'Comentarios', 'Personas'] : [cap(p.by), 'Comentarios', 'Tipo principal', 'Segundo tipo'], rows },
    examples: best(focus[0].facts, 5),
  }
}

function sentimiento(facts: Fact[], p: Plan): Partial_ {
  const c = (fs: Fact[]) => ({ pos: fs.filter((x) => x.c.sentiment === 'positivo').length, neu: fs.filter((x) => x.c.sentiment === 'neutral').length, neg: fs.filter((x) => x.c.sentiment === 'negativo').length })
  const all = c(facts)
  const groups = p.by === 'ninguno' ? [{ key: 'Todos', facts, people: new Set<string>() }] : grouped(facts, p.by)
  const mood = all.pos >= all.neg * 2 ? 'mayoritariamente positiva' : all.neg > all.pos ? 'más negativa que positiva' : 'dividida'
  return {
    summary: `La opinión es ${mood}: ${pct(all.pos, facts.length)} % positivos, ${pct(all.neu, facts.length)} % neutrales y ${pct(all.neg, facts.length)} % negativos (${pl(facts.length, 'comentario', 'comentarios')}).`,
    bars: (Object.keys(SENT_LABEL) as Sentiment[]).map((k) => ({ label: SENT_LABEL[k], key: k, value: k === 'positivo' ? all.pos : k === 'neutral' ? all.neu : all.neg })), barsUnit: 'comentarios',
    table: { head: [p.by === 'ninguno' ? '' : cap(p.by), 'Positivos', 'Neutrales', 'Negativos', '% positivos'].filter((h, i) => i || h), rows: groups.map((g) => { const x = c(g.facts); return [...(p.by === 'ninguno' ? [] : [g.key]), x.pos, x.neu, x.neg, `${pct(x.pos, g.facts.length)} %`] }) },
    examples: best(facts.filter((x) => x.c.sentiment === (all.neg > all.pos ? 'negativo' : 'positivo')), 5),
  }
}

function actividadM(facts: Fact[]): Partial_ {
  const a = activity(facts.map((x) => x.c))
  const days = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
  const maxD = a.byWeekday.indexOf(Math.max(...a.byWeekday))
  const hours = a.byHour.map((v, h) => ({ h, v })).sort((x, y) => y.v - x.v).filter((x) => x.v)
  if (!facts.some((x) => x.c.createdTs > 0)) return { summary: 'Estos comentarios no tienen fecha, así que no se puede saber cuándo comentan.', examples: [] }
  return {
    summary: `Se comenta más los ${days[maxD]} (${pl(a.byWeekday[maxD], 'comentario', 'comentarios')})${hours.length && !a.approx ? ` y las horas con más comentarios son ${list(hours.slice(0, 3).map((x) => `las ${x.h} h`))}` : ''}.${a.approx ? ' (Algunas fechas son aproximadas: la red solo da «hace 2 d», así que las horas no se tienen en cuenta.)' : ''}`,
    bars: a.byWeekday.map((v, i) => ({ label: days[i][0].toUpperCase() + days[i].slice(1), key: String(i), value: v })), barsUnit: 'comentarios',
    table: { head: ['Hora', 'Comentarios'], rows: a.byHour.map((v, h) => [`${String(h).padStart(2, '0')}:00`, v]).filter((r) => (r[1] as number) > 0) },
    examples: [],
  }
}

async function buscar(facts: Fact[], p: Plan): Promise<Partial_> {
  const cs = facts.map((x) => x.c)
  const whoOf = new Map(facts.map((x) => [x.c, x.who]))
  let scored: { c: Comment; s: number }[] = []
  if (aiAuto()) {
    try { const sc = await semanticScores(cs, p.q); scored = cs.map((c) => ({ c, s: sc.get(c.id) ?? 0 })) } catch { /* sin IA: por palabras */ }
  }
  if (!scored.length) {
    const words = normL(p.q).split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !/^(que|cual|cuales|como|donde|cuando|quien|quienes|sobre|dicen|comentan|hablan|gente|personas|comentarios)$/.test(w))
    scored = cs.map((c) => { const t = normL(c.text); return { c, s: words.length ? words.filter((w) => t.includes(w.slice(0, Math.max(4, w.length - 2)))).length / words.length : 0 } })
  }
  const hits = scored.filter((x) => x.s >= (aiAuto() ? 0.84 : 0.5)).sort((a, b) => b.s - a.s)
  const ex = (hits.length ? hits : scored.sort((a, b) => b.s - a.s)).slice(0, 8).map((x) => x.c)
  return {
    summary: hits.length ? `${pl(hits.length, 'comentario habla', 'comentarios hablan')} de esto (${pl(new Set(hits.map((x) => whoOf.get(x.c))).size, 'persona', 'personas')}). Estos son los que mejor lo responden:`
      : 'No encontré comentarios que respondan claramente a la pregunta. Estos son los más parecidos:',
    examples: ex,
    notes: [aiAuto() ? 'Buscados por su significado con la IA de la app.' : 'Buscados por palabras (instala la IA de la app en Ajustes para buscar por significado).'],
  }
}

/* ---------- Entender la pregunta ---------- */
let exVecs: { metric: Metric; v: Float32Array }[] | null = null
/** Métrica por significado: la de la pregunta de ejemplo más parecida (si se parece lo suficiente). */
async function metricByMeaning(q: string): Promise<Metric | null> {
  if (!aiAuto()) return null
  try {
    if (!exVecs) {
      const pairs = (Object.entries(EXAMPLES) as [Metric, string[]][]).flatMap(([metric, qs]) => qs.map((t) => ({ metric, t })))
      const vs = await embed(pairs.map((x) => x.t), 'query')
      exVecs = pairs.map((x, i) => ({ metric: x.metric, v: vs[i] }))
    }
    const [qv] = await embed([q], 'query')
    const sc = exVecs.map((x) => ({ m: x.metric, s: dot(qv, x.v) })).sort((a, b) => b.s - a.s)
    return sc[0] && sc[0].s >= 0.86 ? sc[0].m : null
  } catch { return null }
}

/** Responde una pregunta sobre los comentarios. */
export async function answer(q: string, list: Comment[]): Promise<Answer> {
  const r = planByRules(q)
  let metric: Metric | null = r.metric, via: Plan['via'] = 'reglas'
  if (!metric) { metric = await metricByMeaning(q); via = 'ia' }
  // sin métrica clara: con filtros, cuántos y cuáles; si no, los comentarios que mejor responden
  if (!metric) { metric = Object.keys(r.f).length && !/^(que|como|por que)\b/.test(normL(q)) ? 'comentarios' : 'buscar'; via = 'búsqueda' }
  const plan: Plan = { ...r, metric, via }
  const facts = applyFilters(factsOf(list), plan.f)
  const notes: string[] = []
  const all = factsOf(list)
  const withProv = facts.filter((x) => x.prov).length
  const head = { plan, understood: describePlan(plan), base: facts.length, people: peopleOf(facts), withProv }
  if (!facts.length) {
    return { ...head, summary: all.length ? 'Ningún comentario cumple esas condiciones. Prueba a quitar alguna (provincia, producto, mes…).' : 'No hay comentarios del público en este conjunto.', examples: [], notes }
  }
  const part = await ({
    productos, participantes, personas, comentarios, temas, intenciones, sentimiento,
    actividad: (f: Fact[]) => actividadM(f), buscar,
  } as Record<Metric, (f: Fact[], p: Plan) => Partial_ | Promise<Partial_>>)[metric](facts, plan)
  // avisos sobre los datos, para que la respuesta no engañe
  const usesProv = plan.by === 'provincia' || !!plan.f.provinces?.length || metric === 'participantes'
  if (usesProv) {
    const allProv = all.filter((x) => x.prov).length
    notes.push(`La provincia se conoce en ${n(allProv)} de ${pl(all.length, 'comentario', 'comentarios')} (${pct(allProv, all.length)} %): la que nombra el comentario o la que dijo esa persona en otro. El resto no la dice.`)
  }
  if (facts.length < 20 && metric !== 'buscar') notes.push(`Son pocos comentarios (${n(facts.length)}): tómalo como orientación.`)
  return { ...head, ...part, notes: [...notes, ...(part.notes || [])] }
}

/* ---------- Texto para copiar y redacción con la IA ---------- */
/** La respuesta como texto (para WhatsApp o un informe). */
export function answerText(a: Answer): string {
  const L = [`*${a.plan.q.trim()}*`, '', a.summary]
  if (a.table?.rows.length) { L.push(''); L.push(a.table.head.filter(Boolean).join(' · ')); a.table.rows.slice(0, 20).forEach((r) => L.push('• ' + r.join(' · '))) }
  if (a.notes.length) { L.push(''); a.notes.forEach((x) => L.push('_' + x + '_')) }
  return L.join('\n')
}

/**
 * El resumen redactado por la IA de la app con las cifras ya calculadas. Se descarta (y queda el resumen fijo) si
 * no está en español, se sale del tema o trae alguna cifra que no esté en los datos.
 */
export async function polishSummary(a: Answer, signal?: AbortSignal): Promise<string> {
  if (!aiAuto() || !a.table?.rows.length && !a.bars?.length) return ''
  const data = [a.summary, ...(a.table ? [a.table.head.join(' | '), ...a.table.rows.slice(0, 12).map((r) => r.join(' | '))] : []), ...a.notes].join('\n')
  const out = await generate(
    'Eres analista de redes sociales de una tienda online que envía combos de comida a Cuba. Redactas en español, en 2 o 3 frases claras, la respuesta a la pregunta usando SOLO las cifras de los datos. No inventes cifras ni nombres.',
    `Pregunta: ${a.plan.q}\n\nDatos:\n${data}\n\nRespuesta:`, { maxTokens: 160, temperature: 0.3, signal, timeoutMs: 60_000 },
  )
  const t = checkAI(out, { source: data, grounded: 0.5, min: 30, max: 600 })
  if (!t) return ''
  // cada cifra de la redacción debe estar en los datos
  const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) || []).map((x) => x.replace(/[.,]/g, ''))
  const ok = new Set(nums(data))
  return nums(t).every((x) => ok.has(x)) ? t : ''
}
