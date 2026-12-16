/**
 * Detección de automatizaciones a partir de los comentarios que necesitan respuesta y hoy no activan ninguna. Todo se
 * cuenta por personas distintas, y las quejas nunca generan una propuesta: las responde el revisor.
 *
 *  1. Por tema (saludos, ganas de participar, elogios, contacto…): si ya hay una automatización de ese tema que actúa
 *     en el mismo sitio, se propone ampliarla; si no, una nueva.
 *  2. Dinámicas: palabras que se concentran en una sola publicación (las respuestas a su pregunta).
 *  3. Frases que se repiten en varias publicaciones y no son de ningún tema: las valora el usuario.
 */
import { STOP } from '../text'
import { inScope, measure, type Item } from './measure'
import { blankAuto } from './store'
import { MAX_KEYWORDS, type Automation, type AutoScope, type RaffleCfg } from './types'

export interface Proposal {
  /** identifica la propuesta para poder ignorarla */
  key: string
  kind: 'nueva' | 'ampliar' | 'dinamica' | 'frase'
  /** ficha propuesta (en «ampliar», la existente con las palabras añadidas) */
  auto: Automation
  /** palabras que se añaden a la existente */
  adds?: string[]
  /** comentarios que hoy no se cubren y cubriría */
  gain: number
  people: number
  samples: Item[]
}
interface Theme {
  key: string; name: string; purpose: string; importance: string; measure: string; reply: string
  phrases: string[]
  /** muy general: debe responder la última, para no contestar con un saludo a «Hola, ¿cuánto cuesta?» */
  general?: boolean
  /** palabras clave que delatan que una automatización ya es de este tema */
  same: RegExp
}
/* Del más concreto al más general: un comentario con «felicidades y bendiciones» es una felicitación. */
const THEMES: Theme[] = [
  { key: 'contacto', name: 'Contacto y horario', same: /horario|telefono|whatsapp|contacto/, purpose: 'Indicar cómo y cuándo contactar con el equipo.', importance: 'Quien busca un teléfono o un horario quiere hablar ya con nosotros.', measure: 'Preguntas de contacto respondidas y conversaciones privadas que continúan.',
    reply: '¡Hola! 🧡 Te enviamos por privado cómo contactarnos. ¿En qué te podemos ayudar?', phrases: ['horario', 'a que hora', 'telefono', 'numero de telefono', 'whatsapp', 'como los contacto', 'como contacto', 'contacto'] },
  { key: 'disponibilidad', name: 'Disponibilidad de productos', same: /^(tienen|venden|disponible)/, purpose: 'Responder a quien pregunta si tenemos un producto.', importance: 'Es una intención de compra: una respuesta rápida puede cerrar la venta.', measure: 'Preguntas de producto respondidas y pedidos desde la tienda.',
    reply: '¡Hola! 🧡 Te enviamos por privado lo que tenemos en la tienda. ¿Qué te gustaría encontrar?', phrases: ['tienen', 'venden', 'disponible', 'disponibles', 'hay existencia'] },
  { key: 'empleo', name: 'Trabajar con nosotros', same: /trabaj|empleo/, purpose: 'Atender a quien pregunta por empleo.', importance: 'Quien se ofrece a trabajar con la marca merece una respuesta clara.', measure: 'Preguntas de empleo respondidas.',
    reply: '¡Hola! 🧡 Gracias por tu interés en nuestro equipo. Te escribimos por privado. ¿En qué te gustaría trabajar?', phrases: ['empleo', 'busco trabajo', 'trabajar con ustedes', 'vacante', 'necesitan personal'] },
  { key: 'felicitar', name: 'Felicitaciones', general: true, same: /felici|enhorabuena/, purpose: 'Agradecer las felicitaciones a los ganadores y a la iniciativa.', importance: 'Quien felicita a otra persona da una imagen muy buena de la comunidad: responderle la refuerza.', measure: 'Felicitaciones respondidas y respuestas a la pregunta final.',
    reply: '¡Qué bonito leerte! 🧡 Gracias por compartir esta alegría con nosotros. ¿Desde dónde nos escribes?', phrases: ['felicidades', 'felicitaciones', 'enhorabuena', 'muchos exitos', 'exitos', 'para la ganadora', 'al ganador'] },
  { key: 'participar', name: 'Ganas de participar', same: /particip|gustaria|encantaria|quiero|ganar/, purpose: 'Agradecer a quien expresa sus ganas de participar o de ganar.', importance: 'Son personas ilusionadas con la marca que hoy se quedan sin respuesta.', measure: 'Comentarios respondidos y respuestas a la pregunta final.',
    reply: '¡Gracias por participar! 🍀🧡 Te deseamos mucha suerte. ¿Para quién de tu familia sería?', phrases: ['me gustaria', 'me encantaria', 'me interesa', 'participar', 'lo necesito', 'la necesito', 'necesito', 'quisiera', 'quiero una', 'quiero uno', 'ganar', 'me hace falta'] },
  { key: 'elogio', name: 'Elogios y agradecimientos', general: true, same: /excelente|lo mejor|recomend|buen servicio|gracias/, purpose: 'Agradecer los elogios e invitar a seguir conversando.', importance: 'Un cliente contento que recibe respuesta vuelve a comentar, y otras personas lo leen.', measure: 'Elogios respondidos y respuestas a la pregunta final.',
    reply: '¡Muchas gracias por tus palabras! 🧡 Nos alegra mucho leerte. ¿Desde dónde nos escribes?', phrases: ['buena iniciativa', 'bonita iniciativa', 'linda iniciativa', 'gracias por', 'muchas gracias', 'gracias', 'me encanta', 'me gusta', 'que bueno', 'muy buena', 'muy bueno', 'muy bien', 'excelente', 'exelente', 'calidad', 'lindo gesto', 'bello gesto', 'super'] },
  { key: 'saludos', name: 'Saludos y bendiciones', general: true, same: /bendicion|saludos?$|^hola/, purpose: 'Devolver el saludo o la bendición con calidez.', importance: 'Es una muestra de cariño muy frecuente, y sin respuesta la conversación termina ahí.', measure: 'Saludos respondidos y respuestas a la pregunta final.',
    reply: '¡Un saludo muy grande! 🧡 Gracias por tu cariño. ¿Desde dónde nos escribes?', phrases: ['bendiciones', 'bendicion', 'dios los bendiga', 'dios te bendiga', 'dios les bendiga', 'saludos', 'saludo', 'un abrazo', 'hola', 'buenos dias', 'buenas tardes', 'buenas noches'] },
]
/** Mínimo de personas distintas para proponer algo. */
export const MIN_PEOPLE = 5
const people = (xs: Item[]) => new Set(xs.map((x) => x.author)).size
const pad = (s: string) => ' ' + s + ' '

/** Las frases que de verdad aportan (las que caben): cada una cubre al menos dos comentarios que las anteriores no cubren. */
function pick(phrases: string[], items: Item[], min = 2, max = MAX_KEYWORDS): { keys: string[]; got: Item[] } {
  let rest = items
  const keys: string[] = [], got: Item[] = []
  const left = new Set(phrases)
  for (;;) {
    let best = '', hit: Item[] = []
    for (const p of left) { const h = rest.filter((x) => x.t.includes(pad(p))); if (h.length > hit.length || (h.length === hit.length && h.length && p.length > best.length)) { best = p; hit = h } }
    if (hit.length < min || keys.length >= max) return { keys, got }
    left.delete(best); keys.push(best); got.push(...hit)
    const s = new Set(hit)
    rest = rest.filter((x) => !s.has(x))
  }
}
/** Dónde proponerla, según de qué publicaciones vienen los comentarios. */
function scopeFor(xs: Item[], raffles: Record<string, RaffleCfg>): AutoScope {
  const share = xs.filter((x) => raffles[x.postId]?.on).length / Math.max(1, xs.length)
  return share >= 0.8 ? 'sorteos-abiertos' : share <= 0.2 ? 'fuera-sorteos' : 'todas'
}
/** Nombres de personas y otros nombres propios: van casi siempre con mayúscula aunque no empiecen el comentario. */
function properNames(items: Item[]): Set<string> {
  const n = new Map<string, [number, number]>()
  for (const x of items) for (const m of x.text.matchAll(/(?<=[\p{L}\p{N},;:]\s*)(\p{L}{3,})/gu)) {
    const w = m[1].normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(), v = n.get(w) || [0, 0]
    v[0]++; if (/^\p{Lu}\p{Ll}/u.test(m[1])) v[1]++
    n.set(w, v)
  }
  return new Set([...n].filter(([, [t, up]]) => up / t >= 0.6).map(([w]) => w))
}
const BRAND = /^(k24|[kc]anasta(24)?|24|equipo|jaja\w*|jeje\w*|jjj*)$/

/** Frases de 1 a 3 palabras repetidas por varias personas (sin artículos sueltos, nombres ni la marca). */
function repeated(items: Item[], skip: Set<string>, min: number): string[] {
  const who = new Map<string, Set<string>>()
  const empty = (w: string) => STOP.has(w) || w.length < 4 || skip.has(w) || BRAND.test(w) || /^\d+$/.test(w)
  for (const x of items) {
    const w = x.t.trim().split(' ')
    for (let k = 1; k <= 3; k++) for (let i = 0; i + k <= w.length; i++) {
      const g = w.slice(i, i + k)
      if (empty(g[0]) || empty(g[k - 1]) || g.some((y) => skip.has(y) || BRAND.test(y))) continue
      const s = g.join(' ')
      ;(who.get(s) ?? who.set(s, new Set()).get(s)!).add(x.author)
    }
  }
  return [...who].filter(([, a]) => a.size >= min).map(([s]) => s)
}

export function detectProposals(items: Item[], list: Automation[], raffles: Record<string, RaffleCfg>, posts: { id: string; label: string }[]): Proposal[] {
  const live = list.filter((a) => a.status !== 'descartada')
  const base = measure(items, live, raffles)
  let pool = base.uncovered.filter((x) => x.needs && !x.complaint)
  const take = (xs: Item[]) => { const s = new Set(xs); pool = pool.filter((x) => !s.has(x)) }
  const out: Proposal[] = []
  const make = (x: Partial<Automation>): Automation => ({ ...blankAuto(list), id: 'det', status: 'propuesta', origin: 'detectada', ...x })
  const push = (p: Omit<Proposal, 'people' | 'samples'>, got: Item[]) => { out.push({ ...p, people: people(got), samples: got }) }

  // 2 antes que 1: las respuestas a una dinámica no son elogios ni saludos
  const names = properNames(items)
  const byPost = new Map<string, Item[]>()
  pool.forEach((x) => { if (!raffles[x.postId]?.on) (byPost.get(x.postId) ?? byPost.set(x.postId, []).get(x.postId)!).push(x) })
  // (ni trozos de las frases de un tema: «iniciativa» es de «buena iniciativa»)
  const phrasesOf = THEMES.flatMap((t) => t.phrases.map(pad)), themed = (p: string) => phrasesOf.some((x) => x.includes(pad(p)) || pad(p).includes(x))
  for (const [postId, xs] of byPost) {
    if (people(xs) < MIN_PEOPLE) continue
    const local = repeated(xs, new Set(), 3).filter((p) => {
      if (themed(p) || (!p.includes(' ') && names.has(p) && xs.filter((x) => x.t.includes(pad(p))).length < 6)) return false
      const all = items.filter((x) => x.t.includes(pad(p)))
      return all.filter((x) => x.postId === postId).length / all.length >= 0.7
    })
    const { keys, got } = pick(local, xs)
    if (keys.length < 2 || people(got) < MIN_PEOPLE) continue
    const label = posts.find((p) => p.id === postId)?.label || 'publicación'
    push({ key: 'dinamica:' + postId, kind: 'dinamica', gain: got.length, auto: make({
      name: `Dinámica: ${label}`.slice(0, 80), scope: 'publicaciones', postIds: [postId], keywords: keys,
      purpose: 'Responder a quienes contestan la pregunta de esta publicación.', importance: 'Son personas que ya están conversando con la marca: una respuesta rápida multiplica la interacción.',
      publicReply: '¡Gracias por participar en la dinámica! 🧡 Nos encanta leerte. ¿Desde dónde nos escribes?', measure: 'Respuestas a la dinámica respondidas y comentarios nuevos que genera.', notes: 'Solo para esta publicación. Apágala cuando la dinámica pierda actividad.',
    }) }, got)
    take(got)
  }

  for (const t of THEMES) {
    let { keys, got } = pick(t.phrases, pool)
    if (!keys.length || people(got) < MIN_PEOPLE) continue
    // ¿ya hay una de este tema que actúe donde están estos comentarios?
    // (si ya tiene el máximo de palabras clave no se puede ampliar: se propone otra)
    const own = live.find((a) => a.keywords.length < MAX_KEYWORDS && a.scope !== 'publicaciones' && a.scope !== 'mensajes' && a.keywords.filter((k) => t.same.test(pad(k.toLowerCase()).trim().normalize('NFD').replace(/\p{M}/gu, ''))).length >= 2
      && got.filter((x) => inScope(a, x, raffles)).length / got.length >= 0.7)
    if (own) {
      // solo lo de las publicaciones donde actúa: lo demás no lo cubriría, aunque se amplíe
      const { keys: adds, got: mine } = pick(t.phrases, got.filter((x) => inScope(own, x, raffles)), 2, MAX_KEYWORDS - own.keywords.length)
      got = mine; keys = adds
      if (people(mine) >= MIN_PEOPLE) push({ key: `ampliar:${own.code}:${t.key}`, kind: 'ampliar', gain: mine.length, adds, auto: { ...own, keywords: [...own.keywords, ...adds] } }, mine)
    } else {
      const scope = scopeFor(got, raffles)
      push({ key: `tema:${t.key}:${scope}`, kind: 'nueva', gain: got.length, auto: make({
        name: t.name + (scope === 'sorteos-abiertos' ? ' en sorteos' : ''), scope, keywords: keys, purpose: t.purpose, importance: t.importance, publicReply: t.reply, measure: t.measure, ...(t.general ? { general: true } : {}),
      }) }, got)
    }
    take(got)
  }

  const places = /^(holguin|tunas|granma|santiago|guantanamo|habana|camaguey|matanzas|cuba|stgo)$/
  const phrases = repeated(pool, new Set([...names]), MIN_PEOPLE).filter((p) => !places.test(p))
  for (const p of pick(phrases, pool, MIN_PEOPLE).keys.slice(0, 5)) {
    const got = pool.filter((x) => x.t.includes(pad(p)))
    if (people(got) < MIN_PEOPLE || new Set(got.map((x) => x.postId)).size < 2) continue
    push({ key: 'frase:' + p, kind: 'frase', gain: got.length, auto: make({ name: p[0].toUpperCase() + p.slice(1), scope: scopeFor(got, raffles), keywords: [p] }) }, got)
  }
  return out.sort((a, b) => b.gain - a.gain)
}
