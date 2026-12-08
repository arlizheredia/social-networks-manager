/**
 * Índice de recomendación (al estilo NPS) a partir de los comentarios de experiencia en los perfiles de la marca.
 *
 * Solo cuentan los comentarios que cuentan una experiencia de compra o recomiendan (o desaconsejan) la marca: «llegó
 * todo perfecto, los recomiendo», «mi mamá ya recibió el combo», «todavía no me llega»; los saludos a la familia, las
 * preguntas de compra y los comentarios del equipo no cuentan. Cada uno se clasifica:
 *  - promotor: recomienda, repite compra o cuenta su experiencia con entusiasmo;
 *  - pasivo: experiencia correcta pero tibia («gracias, llegó») o con lo bueno y lo malo;
 *  - detractor: experiencia mala, queja o desaconseja («no los recomiendo», «estafa»).
 * Índice = % de promotores − % de detractores (de −100 a +100). Es una estimación a partir de lo que se escribe (no
 * una encuesta): el sentimiento corregido a mano en los comentarios se respeta.
 *
 * Las reseñas de la pestaña Opiniones de Facebook (seguida en Comentarios › Seguimiento) cuentan también: quien
 * recomienda la página es promotor (pasivo si su texto es negativo) y quien no la recomienda, detractor.
 *
 * Para subirlo: agradecer a los promotores sin respuesta y pedirles que recomienden la marca en la página, recuperar a
 * los detractores por privado y preguntar a los pasivos qué mejorar.
 */
import { aspectsIn, ASPECTS, type AspectKey } from './aspects'
import { normL } from './text'
import { intentOf } from './replies'
import type { Comment, Platform } from './types'

export type RecGroup = 'promotor' | 'pasivo' | 'detractor'
export const REC_LABEL: Record<RecGroup, string> = { promotor: 'Promotores', pasivo: 'Pasivos', detractor: 'Detractores' }

/** Desaconseja o acusa: detractor aunque el resto del comentario suene bien. */
const NO_REC = /\b(no (te |se |les |lo |los |la |las )*recomiendo|no (son |es )?recomendables?|nada recomendables?|no se los recomiendo|no compren|no les compren|eviten|cuidado con|nunca mas (les )?compro|no vuelvo a comprar|jamas (vuelvo|les compro)|estafa\w*|ladron\w*|fraude|timo\b|enganad\w*)/
/** Recomienda o repite: promotor (si no es negativo). */
const REC = /\b(recomiend\w*|recomendad\w*|recomendables?|10 de 10|de diez|los mejores|son lo mejor|siempre (les )?compro|vuelvo a comprar|volvere a comprar|seguire comprando|clientes? fiel|ya es (mi|la) (segunda|tercera|cuarta)|no es la primera vez)/
/** Cuenta una experiencia de compra o de entrega. */
const EXP = /\b(recib\w*|me llego|le llego|les llego|nos llego|ya llego|llego (todo|bien|rapido|perfecto|completo|a tiempo|hoy|ayer|en)|entregaron|entregad[oa]s?|compre|pedi\b|mi pedido|el pedido|mi orden|mi combo|el combo|hice (un|mi|el) pedido|mande|envie|todavia no (me |le |les )?llega|aun no (me |le |les )?llega|sigo esperando|servicio|atencion|puntual\w*|demora\w*)/

/** Entusiasmo: una experiencia positiva con estas palabras es de promotor (sin ellas, «gracias, llegó», es pasivo). */
const STRONG = /\b(excelent\w*|perfect\w*|encant\w*|feliz|felices|super content\w*|contentisim\w*|rapidisim\w*|buenisim\w*|maravill\w*|espectacular\w*|increible\w*|lo mejor|muy (buen\w*|rapid\w*|content\w*|bien)|mil gracias|gracias infinitas)/

/** Queja por un pedido propio dentro de una pregunta («¿por qué todavía no llega mi pedido?»). */
const MY_ORDER = /\b(mi|el|nuestro) (pedido|orden|combo)|todavia no|aun no|sigo esperando|no (me |le |les )?(ha )?llega|nadie (me )?respond|no contestan|\d+ dias/

export const isReview = (c: Comment) => !!c.review && !c.parentId

const answeredOf = (c: Comment, teamOn: boolean) => !!c.teamAnswered || (!teamOn && (c.repliesCount || 0) > 0)

/** Grupo del comentario (null si no cuenta una experiencia ni recomienda). */
export function recGroup(c: Pick<Comment, 'text' | 'sentiment' | 'sentimentScore' | 'isQuestion' | 'isTeam'> & { review?: Comment['review']; parentId?: string }): RecGroup | null {
  if (c.isTeam) return null
  // reseña de la pestaña Opiniones: la persona dice expresamente si recomienda o no la página
  if (c.review && c.review.recommends != null && !c.parentId) return !c.review.recommends ? 'detractor' : c.sentiment === 'negativo' ? 'pasivo' : 'promotor'
  const t = normL(c.text)
  if (t.length < 4) return null
  if (NO_REC.test(t)) return 'detractor'
  const rec = REC.test(t)
  if (!rec && !EXP.test(t) && !aspectsIn(c.text).length) return null
  // preguntas de compra («¿cuánto demora a Holguín?»): no son experiencia, salvo que sean una queja
  if (c.isQuestion && !rec && !(intentOf(c) === 'queja' && MY_ORDER.test(t))) return null
  if (c.sentiment === 'negativo') return 'detractor'
  if (rec) return 'promotor'
  if (c.sentiment === 'positivo') return (c.sentimentScore || 0) >= 2 || STRONG.test(t) ? 'promotor' : 'pasivo'
  return 'pasivo'
}

export interface RecCount { n: number; pro: number; pas: number; det: number; index: number | null }
export interface RecIndex extends RecCount {
  level: { label: string; tone: 'good' | 'warn' | 'bad' } | null
  /** Pocos comentarios de experiencia: el índice es orientativo. */
  small: boolean
  byNet: (RecCount & { platform: Platform })[]
  /** Por fuente: reseñas de la pestaña Opiniones y comentarios de las publicaciones (null si no hay de esa fuente). */
  bySource: { reviews: RecCount | null; comments: RecCount | null }
  /** Por mes (del más antiguo al más reciente), si hay al menos dos meses con datos. */
  trend: (RecCount & { label: string; key: string })[]
  /** Promotores sin respuesta: agradecer y pedir que recomienden la marca en la página. */
  toThank: Comment[]
  /** Detractores sin respuesta: recuperar por privado. */
  toRecover: Comment[]
  /** Pasivos sin respuesta: preguntar qué mejorar. */
  toAsk: Comment[]
  /** Quienes recomiendan más de una vez: posibles embajadores. */
  ambassadors: { name: string; n: number }[]
  /** Qué hace recomendar y qué hace desaconsejar (aspectos del servicio más mencionados). */
  whyPro: { key: AspectKey; name: string; n: number }[]
  whyDet: { key: AspectKey; name: string; n: number }[]
  groups: Map<string, RecGroup>
}

export const SMALL_SAMPLE = 20

function count(list: { g: RecGroup }[]): RecCount {
  const n = list.length, pro = list.filter((x) => x.g === 'promotor').length, det = list.filter((x) => x.g === 'detractor').length
  return { n, pro, pas: n - pro - det, det, index: n ? Math.round((pro / n) * 100) - Math.round((det / n) * 100) : null }
}

export function recLevel(index: number | null): RecIndex['level'] {
  if (index == null) return null
  return index >= 50 ? { label: 'Excelente', tone: 'good' } : index >= 20 ? { label: 'Bueno', tone: 'good' } : index >= 0 ? { label: 'Mejorable', tone: 'warn' } : { label: 'Crítico', tone: 'bad' }
}

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const monthOf = (c: Comment) => {
  const d = c.createdTs ? new Date(c.createdTs) : c.createdAt ? new Date(c.createdAt) : c._date ? new Date(c._date + 'T12:00:00') : null
  return d && !isNaN(d.getTime()) ? { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` } : null
}

/** Índice de recomendación de una lista de comentarios (`exclude`: ids que hablan de la competencia, no de la marca). */
export function recommendIndex(list: Comment[], exclude: Set<string> = new Set()): RecIndex {
  const teamOn = list.some((c) => c.isTeam)
  const items = list.filter((c) => !exclude.has(c.id)).map((c) => ({ c, g: recGroup(c) })).filter((x): x is { c: Comment; g: RecGroup } => !!x.g)
  const base = count(items)
  const nets = [...new Set(items.map((x) => x.c.platform))]
  const byNet = nets.map((platform) => ({ platform, ...count(items.filter((x) => x.c.platform === platform)) })).sort((a, b) => b.n - a.n)
  const months = new Map<string, { label: string; l: { g: RecGroup }[] }>()
  items.forEach((x) => { const m = monthOf(x.c); if (!m) return; const e = months.get(m.key) || { label: m.label, l: [] }; e.l.push(x); months.set(m.key, e) })
  const trend = [...months].sort((a, b) => a[0].localeCompare(b[0])).slice(-12).map(([key, e]) => ({ key, label: e.label, ...count(e.l) }))
  const open = (g: RecGroup) => items.filter((x) => x.g === g && !answeredOf(x.c, teamOn)).map((x) => x.c).sort((a, b) => (b.reactions || 0) - (a.reactions || 0) || (b.createdTs || 0) - (a.createdTs || 0))
  const amb = new Map<string, number>()
  items.filter((x) => x.g === 'promotor' && x.c.authorName).forEach((x) => amb.set(x.c.authorName, (amb.get(x.c.authorName) || 0) + 1))
  const why = (g: RecGroup) => {
    const m = new Map<AspectKey, number>()
    items.filter((x) => x.g === g).forEach((x) => aspectsIn(x.c.text).forEach((k) => m.set(k, (m.get(k) || 0) + 1)))
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([key, n]) => ({ key, name: ASPECTS.find((a) => a.key === key)?.short || key, n }))
  }
  return {
    ...base, level: recLevel(base.index), small: base.n < SMALL_SAMPLE, byNet,
    bySource: (() => { const rv = items.filter((x) => isReview(x.c)), cm = items.filter((x) => !isReview(x.c)); return { reviews: rv.length ? count(rv) : null, comments: cm.length ? count(cm) : null } })(),
    trend: trend.length >= 2 ? trend : [],
    toThank: open('promotor'), toRecover: open('detractor'), toAsk: open('pasivo'),
    ambassadors: [...amb].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, n]) => ({ name, n })),
    whyPro: why('promotor'), whyDet: why('detractor'),
    groups: new Map(items.map((x) => [x.c.id, x.g])),
  }
}

export const fmtIndex = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}`)

/** Respuestas para subir el índice: agradecer y pedir la recomendación, recuperar o preguntar qué mejorar. */
export type RecGoal = 'recomendar' | 'recuperar' | 'mejorar'
/** A quien ya recomendó en la pestaña Opiniones solo se le agradece (no se le pide que recomiende). */
const THANKS_REVIEW = [
  '¡Muchas gracias por tu recomendación, {n}! Nos alegra mucho que confíes en {m}. ❤️',
  '¡Gracias, {n}! Tu recomendación ayuda a que más familias confíen en {m}. 🙏',
  '¡Qué alegría leerte, {n}! Gracias por recomendar {m}. 😊',
]
const GOAL_T: Record<RecGoal, string[]> = {
  recomendar: [
    '¡Muchas gracias, {n}! Nos alegra mucho que todo llegara bien. ¿Nos ayudas recomendando {m} en nuestra página (sección Opiniones)? Así más familias pueden confiar en nosotros. ❤️',
    '¡Qué alegría leerte, {n}! Gracias por confiar en {m}. Si te animas, deja tu recomendación en nuestra página: nos ayuda muchísimo. 🙏',
    '¡Gracias, {n}! Comentarios como el tuyo nos motivan. ¿Nos regalas una recomendación en la página de {m}? 😊',
  ],
  recuperar: [
    'Hola, {n}. Lamentamos mucho lo ocurrido; no es la experiencia que queremos para ti. Escríbenos por privado con tu número de pedido y {m} lo resuelve personalmente.',
    '{n}, sentimos las molestias. Queremos darte una solución: envía a {m} un mensaje privado con los datos del pedido y te atendemos de inmediato.',
    'Hola, {n}. Gracias por decírnoslo. Escríbenos por privado: el equipo de {m} revisa tu caso hoy mismo.',
  ],
  mejorar: [
    '¡Gracias por tu comentario, {n}! ¿Qué podríamos mejorar para que tu próxima compra en {m} sea excelente? Te leemos. 😊',
    'Gracias, {n}. Nos ayuda mucho saber qué podemos hacer mejor; cuéntanos por aquí o por privado. ¡{m} quiere que la próxima vez sea perfecta!',
    '¡Gracias por elegir {m}, {n}! Si algo pudo ser mejor, cuéntanos: lo tomamos en cuenta.',
  ],
}
export const GOAL_FOR: Record<RecGroup, RecGoal> = { promotor: 'recomendar', detractor: 'recuperar', pasivo: 'mejorar' }

/** Sin marca configurada, la frase se adapta para no dejar huecos. */
const NO_BRAND: [RegExp, string][] = [
  [/recomendando \{m\} en/g, 'recomendándonos en'], [/confiar en \{m\}/g, 'confiar en nosotros'], [/envía a \{m\} un/g, 'envíanos un'], [/elegir \{m\}/g, 'elegirnos'], [/recomendar \{m\}/g, 'recomendarnos'], [/confíes en \{m\}/g, 'confíes en nosotros'],
  [/la página de \{m\}/g, 'nuestra página'], [/compra en \{m\}/g, 'compra con nosotros'], [/¡\{m\} quiere/g, '¡Queremos'], [/ y \{m\} lo resuelve/g, ' y lo resolvemos'],
  [/el equipo de \{m\}/g, 'nuestro equipo'], [/\{m\}/g, 'nosotros'],
]
export function goalReplies(c: Pick<Comment, 'authorName'> & { review?: Comment['review']; parentId?: string }, goal: RecGoal, brand = ''): string[] {
  const name = String(c.authorName || '').replace(/^@/, '').trim().split(/\s+/)[0] || ''
  const m = brand.trim()
  const tpl = goal === 'recomendar' && c.review && !c.parentId ? THANKS_REVIEW : GOAL_T[goal]
  return tpl.map((t) => {
    let s = m ? t.replace(/\{m\}/g, m) : NO_BRAND.reduce((x, [re, by]) => x.replace(re, by), t)
    s = name ? s.replace(/\{n\}/g, name) : s.replace(/, \{n\}/g, '').replace(/^\{n\}, (\S)/, (_, ch: string) => ch.toUpperCase()).replace(/\{n\}\s*/g, '')
    return s.trim()
  })
}
