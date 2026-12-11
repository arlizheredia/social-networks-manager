/**
 * De la pregunta al plan: qué se quiere saber (métrica), cómo se agrupa y con qué filtros (provincia, producto, mes,
 * red, tipo de comentario). Lo concreto (provincias, productos, meses, redes) se reconoce con reglas, que son exactas;
 * qué se pregunta, con reglas y, si no bastan, comparando su significado con preguntas de ejemplo (IA de búsqueda).
 */
import type { Platform, Sentiment } from '../types'
import type { Intent } from '../replies'
import { ASPECTS, type AspectKey } from '../aspects'
import { normL } from '../text'
import { provincesIn, type CubaProvince } from './geo'
import { productsIn } from './products'

export type Metric = 'productos' | 'participantes' | 'personas' | 'comentarios' | 'temas' | 'intenciones' | 'sentimiento' | 'actividad' | 'buscar'
export type GroupBy = 'provincia' | 'red' | 'mes' | 'producto' | 'tema' | 'ninguno'
export interface Filters {
  provinces?: CubaProvince[]
  /** «sin provincia»: solo los comentarios que no dicen su provincia */
  noProvince?: boolean
  products?: string[]
  months?: string[]
  platforms?: Platform[]
  sentiment?: Sentiment
  intents?: Intent[]
  aspects?: AspectKey[]
  questions?: boolean
}
export interface Plan { q: string; metric: Metric; by: GroupBy; f: Filters; top: number; /** cómo se decidió la métrica */ via: 'reglas' | 'ia' | 'búsqueda' }

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const has = (t: string, re: RegExp) => re.test(t)

/** Métricas que se reconocen por sus palabras (en orden: lo más concreto primero). */
const METRIC_RULES: [Metric, RegExp][] = [
  ['personas', /(quien(es)? (comenta|escribe|participa|pregunta|se queja)\w* mas|mas activ|que mas comentan|top (de )?(comentaristas|personas|usuarios)|personas que mas)/],
  ['participantes', /(participant|participa|participacion|cuant[ao]s? personas|cuanta gente|cuant[ao]s? (usuarios|clientes)|personas distintas|gente (que )?(comenta|participa|escribe)|quienes (son|comentan|escriben)|de donde (son|es|escriben|comentan)|relacion de participantes)/],
  ['productos', /(producto|que (piden|quieren|compran|buscan|mencionan|prefieren|encargan)|mas pedid|mas mencionad|mas solicitad|demanda|que les gusta|articulo|surtido|que combo)/],
  ['actividad', /((cuando|a que hora|que horas?|que dias?|en que momento) (se )?(comentan|escriben|participan|hay mas|comenta mas|se comenta)|horario de (los )?comentarios|hora(s)? con mas|dias? de la semana|momento del dia|hora pico)/],
  ['temas', /(tema|de que (hablan|se quejan|se habla)|aspecto|motivo|por que se quejan|que critican|que valoran|que elogian|razon)/],
  ['intenciones', /(que tipo de comentarios|intencion|que (preguntan|consultan)|que (dudas|consultas)|tipos? de mensaje)/],
  ['sentimiento', /(sentimiento|opinion|que opina|como (opinan|ven|valoran)|contentos|satisfech|insatisfech|positiv|negativ|estan (felices|molestos)|tono)/],
  ['comentarios', /(cuant[ao]s? comentarios|numero de comentarios|cantidad de comentarios|total de comentarios|cuantos (hay|son))/],
]
/** Preguntas de ejemplo de cada métrica (para las que no se reconocen por sus palabras). */
export const EXAMPLES: Record<Exclude<Metric, 'buscar'>, string[]> = {
  productos: ['¿Qué productos se mencionan más?', '¿Qué es lo que más pide la gente?', '¿Qué cosas quieren comprar los clientes?'],
  participantes: ['¿Cuántas personas comentaron?', '¿De qué provincias son los que comentan?', '¿Cuánta gente participó?'],
  personas: ['¿Quiénes comentan más?', '¿Cuáles son los clientes más activos?'],
  comentarios: ['¿Cuántos comentarios hay?', '¿Cuántos mensajes se recibieron?'],
  temas: ['¿De qué se quejan?', '¿Qué temas preocupan a los clientes?', '¿Qué es lo que más valoran?'],
  intenciones: ['¿Qué preguntan los clientes?', '¿Qué tipo de mensajes escriben?'],
  sentimiento: ['¿Están contentos los clientes?', '¿Cómo es la opinión general?', '¿Hay más comentarios positivos o negativos?'],
  actividad: ['¿A qué hora comentan más?', '¿Qué días hay más comentarios?'],
}

/** Agrupación pedida («por provincia», «en cada provincia», «por mes»…). */
function groupOf(t: string): GroupBy | null {
  if (has(t, /(por|cada|segun( la)?|en (las|cada)|de cada|entre (las )?) provincias?|provincia por provincia|por territorio|por region/)) return 'provincia'
  if (has(t, /(por|cada|segun( la)?) (red|redes|plataforma)|en cada red/)) return 'red'
  if (has(t, /(por|cada) (mes|meses)|mes a mes|mensual|evolucion|tendencia/)) return 'mes'
  if (has(t, /(por|cada) (producto|articulo)/)) return 'producto'
  if (has(t, /(por|cada) (tema|aspecto|motivo)/)) return 'tema'
  return null
}

function monthsOf(t: string, now = new Date()): string[] {
  const out: string[] = []
  const key = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, '0')}`
  if (has(t, /(este mes|mes actual|en lo que va de mes)/)) out.push(key(now.getFullYear(), now.getMonth()))
  if (has(t, /(mes pasado|ultimo mes|mes anterior)/)) { const d = new Date(now.getFullYear(), now.getMonth() - 1, 1); out.push(key(d.getFullYear(), d.getMonth())) }
  MONTHS.forEach((m, i) => {
    const r = t.match(new RegExp(`(?<![a-z])${m}(?: (?:de |del )?(20\\d\\d))?(?![a-z])`))
    if (!r) return
    // sin año: el último mes con ese nombre que no esté en el futuro
    const y = r[1] ? +r[1] : (i > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear())
    out.push(key(y, i))
  })
  return [...new Set(out)]
}

function filtersOf(t: string, raw: string): Filters {
  const f: Filters = {}
  const provs = provincesIn(raw)
  if (provs.length) f.provinces = provs
  if (has(t, /sin provincia|no (dicen|indican|mencionan) (su |la )?provincia/)) f.noProvince = true
  const prods = productsIn(raw).filter((p) => p !== 'Combos (sin decir cuál)')
  if (prods.length) f.products = prods
  const ms = monthsOf(t)
  if (ms.length) f.months = ms
  const nets = (['facebook', 'instagram', 'tiktok'] as Platform[]).filter((p) => t.includes(p))
  if (nets.length) f.platforms = nets
  if (has(t, /(quej|reclam|molest|problema|insatisf|mal servicio|critica)/)) f.intents = ['queja', 'negativo']
  else if (has(t, /(elogi|felicit|agradec|recomiend|satisfech|contentos|bien hablan|positiv)/)) f.sentiment = 'positivo'
  else if (has(t, /negativ/)) f.sentiment = 'negativo'
  if (has(t, /(pregunt|duda|consult)/) && !has(t, /que (preguntan|consultan)/)) f.questions = true
  const asp = ASPECTS.filter((a) => {
    const re: Record<AspectKey, RegExp> = {
      servicio: /(atencion|servicio|calidad)/, entrega: /(entrega|envio|demora|llega|domicilio)/, precio: /(precio|caro|barato|cuesta)/,
      variedad: /(variedad|surtido)/, friccion: /(forma de pago|pagar con|tarjeta|pasarela)/,
    }
    return re[a.key].test(t)
  }).map((a) => a.key)
  if (asp.length) f.aspects = asp
  return f
}

/**
 * Plan por reglas. `metric` es null si las palabras no dicen qué se quiere saber (se decidirá por significado).
 */
export function planByRules(q: string): Omit<Plan, 'metric'> & { metric: Metric | null } {
  const t = ' ' + normL(q).replace(/[¿?¡!.,;:()"]/g, ' ').replace(/\s+/g, ' ') + ' '
  let metric: Metric | null = METRIC_RULES.find(([, re]) => re.test(t))?.[0] ?? null
  let by = groupOf(t)
  const f = filtersOf(t, q)
  // «¿de dónde son?», «¿qué provincias participan más?»: participantes por provincia
  if (!metric && has(t, /(que|cuales|cuantas) provincias|de donde/)) metric = 'participantes'
  if ((metric === 'participantes') && !by && has(t, /(provincia|de donde)/)) by = 'provincia'
  // «quejas por provincia» o «¿de qué se quejan en Holguín?»: los temas de las quejas
  if (!metric && f.intents?.includes('queja')) metric = 'temas'
  // la provincia de un filtro no se usa también para agrupar
  if (by === 'provincia' && f.provinces?.length === 1) by = 'ninguno'
  const top = (() => { const m = t.match(/(?:los|las) (\d{1,2}|tres|cinco|diez) /); const w: Record<string, number> = { tres: 3, cinco: 5, diez: 10 }; return m ? Math.max(1, Math.min(20, w[m[1]] ?? +m[1])) : 0 })()
  return { q, metric, by: by ?? 'ninguno', f, top, via: 'reglas' }
}

/** Texto de «lo que entendí» (para que el usuario vea cómo se interpretó su pregunta). */
export function describePlan(p: Plan): string[] {
  const M: Record<Metric, string> = {
    productos: 'Productos más mencionados', participantes: 'Participantes (personas distintas)', personas: 'Personas que más comentan', comentarios: 'Número de comentarios',
    temas: 'Temas de los que hablan', intenciones: 'Tipos de comentario', sentimiento: 'Opinión (positiva, neutral, negativa)', actividad: 'Cuándo comentan', buscar: 'Comentarios que responden a la pregunta',
  }
  const B: Record<GroupBy, string> = { provincia: 'por provincia', red: 'por red social', mes: 'por mes', producto: 'por producto', tema: 'por tema', ninguno: '' }
  const out = [M[p.metric] + (B[p.by] ? ' ' + B[p.by] : '')]
  const f = p.f
  if (f.provinces?.length) out.push('Provincia: ' + f.provinces.join(', '))
  if (f.noProvince) out.push('Solo los que no dicen su provincia')
  if (f.products?.length) out.push('Producto: ' + f.products.join(', '))
  if (f.months?.length) out.push('Mes: ' + f.months.map((m) => { const [y, mm] = m.split('-'); return `${MONTHS[+mm - 1]} ${y}` }).join(', '))
  if (f.platforms?.length) out.push('Red: ' + f.platforms.map((x) => x[0].toUpperCase() + x.slice(1)).join(', '))
  if (f.intents?.includes('queja')) out.push('Solo quejas y comentarios negativos')
  if (f.sentiment) out.push(`Solo comentarios ${f.sentiment}s`)
  if (f.questions) out.push('Solo preguntas')
  if (f.aspects?.length) out.push('Tema: ' + f.aspects.map((k) => ASPECTS.find((a) => a.key === k)!.short).join(', '))
  return out
}
