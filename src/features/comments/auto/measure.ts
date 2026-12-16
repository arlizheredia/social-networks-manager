/**
 * Simulación y medición: qué comentarios activaría cada automatización y cuál respondería.
 *
 * Aproximación a Meta: la palabra o frase clave debe aparecer entera («gas» no salta con «gastos»), sin distinguir
 * mayúsculas, tildes, signos ni emojis. Si un comentario activa varias, responde una sola: la primera en el orden.
 */
import { normName } from '../db'
import { brandIn, brandKeys } from '../normalize'
import type { TeamMember } from '../prefs'
import { intentOf } from '../replies'
import { normL } from '../text'
import type { RawComment, Sentiment } from '../types'
import { MAX_KEYWORDS, type Automation, type AutoScope, type RaffleCfg } from './types'

/** Texto comparable: minúsculas, sin tildes, signos ni emojis, con las palabras separadas por un espacio. */
export const foldText = (s: unknown) => normL(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Lista de palabras clave escrita por el usuario (comas, punto y coma o líneas), sin vacías ni equivalentes. */
export function parseKeywords(text: string): string[] {
  const seen = new Set<string>()
  return text.split(/[,;\n]+/).map((k) => k.replace(/\s+/g, ' ').trim()).filter((k) => {
    // «holguín» y «holguin» se conservan las dos: en Meta hacen falta; solo se quitan las repetidas tal cual
    const id = k.toLowerCase()
    if (!foldText(k) || seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/* ---------- Comentarios de clientes ---------- */
export interface RawItem { c: RawComment; postId: string; postAuthor?: string }
/** Comentario de un cliente, listo para medir. */
export interface Item {
  id: string; postId: string; author: string; text: string; url: string; ts: number
  /** texto comparable, con un espacio a cada lado para buscar palabras enteras */
  t: string
  /** necesita respuesta: no es solo una etiqueta de amigos ni solo emojis */
  needs: boolean
  complaint: boolean
}
export interface Excluded { brand: number; postAuthor: number; duplicate: number; empty: number; teamNames: string[] }

const TEAM_SIGN = /\b(el )?equipo (de )?[ck]anasta ?24 (te|le|les|os) (agradece|saluda|desea)/
const UI_NOISE = /^(giphy|destacar|gif|sticker|editado|me gusta|responder)$/
const COMPLAINT = /\b(estafa\w*|no (me |nos |les )?(ha |han )?lleg(a|o|ado|aron)|reclam\w+|devolucion\w*|reembols\w+|muy caros?|carisim\w+|pesim[oa]s?|mal servicio|mala atencion)\b/

/** Solo nombres de personas (etiquetar a un amigo): menciones, o de 2 a 6 palabras, todas con mayúscula inicial. */
function onlyTags(text: string, mentions: string[]): boolean {
  let rest = text
  mentions.filter(Boolean).forEach((m) => { rest = rest.split(m).join(' ') })
  rest = rest.replace(/@[\p{L}\p{N}._-]+/gu, ' ')
  if (mentions.length && !foldText(rest)) return true
  const words = rest.match(/[\p{L}\p{N}'’-]+/gu) || []
  if (words.length < 2 || words.length > 6 || /[?¿!¡]/.test(rest)) return false
  return words.every((w) => /^\p{Lu}[\p{Ll}'’-]+$/u.test(w)) && !COMMON.test(' ' + foldText(rest) + ' ')
}
/** Palabras que no son de un nombre de persona, aunque vayan con mayúscula («Muchas Gracias», «Santiago De Cuba»). */
const COMMON = / (gracias|muchas|saludos?|bendiciones|felicidades|suerte|dios|buen[oa]?s?|excelente|servicio|feliz|hermos[oa]s?|lind[oa]s?|bell[oa]s?|quiero|caja|naranja|verde|cuba|holguin|tunas|santiago|granma|guantanamo|habana|provincia|desde|para|por|con|que|los|las|el|la|mi|me|yo|un|una|en|es|si|no|todos?|todas?|familia|amor|combos?|precio|kanasta|canasta) /

/**
 * Deja solo los comentarios de clientes: fuera la marca, su equipo (Ajustes y quien firma «El equipo de Kanasta24 te
 * agradece»), los autores de las publicaciones (colaboradores), los repetidos y los vacíos.
 */
export function customerItems(raw: RawItem[], team: TeamMember[]): { items: Item[]; excluded: Excluded } {
  const bk = brandKeys(false)
  const names = new Set(team.map((m) => normName(m.name))), ids = new Set(team.map((m) => m.id).filter(Boolean) as string[])
  const signs = new Map<string, number>()
  raw.forEach(({ c }) => { if (TEAM_SIGN.test(foldText(c.text))) { const n = normName(String(c.authorName || '')); if (n) signs.set(n, (signs.get(n) || 0) + 1) } })
  // (dos firmas como mínimo: un cliente puede escribir esa frase una vez)
  signs.forEach((n, who) => { if (n >= 2) names.add(who) })
  const x: Excluded = { brand: 0, postAuthor: 0, duplicate: 0, empty: 0, teamNames: [] }
  const seen = new Set<string>(), teamNames = new Set<string>(), items: Item[] = []
  for (const { c, postId, postAuthor } of raw) {
    const author = String(c.authorName || ''), n = normName(author), text = String(c.text || ''), t = foldText(text)
    const id = c.id && !/^(x|local)-/.test(String(c.id)) ? String(c.id) : postId + '|' + n + '|' + t
    if (seen.has(id)) { x.duplicate++; continue }
    seen.add(id)
    if (names.has(n) || (!!c.authorId && ids.has(String(c.authorId))) || brandIn(foldText(author), bk)) { x.brand++; teamNames.add(author); continue }
    if ((c.badges || []).some((b) => /^autor/i.test(b)) || (!!postAuthor && n === normName(postAuthor))) { x.postAuthor++; teamNames.add(author); continue }
    if (!text.trim() && !(c.attachments || []).length) { x.empty++; continue }
    const sentiment = (c.sentiment || 'neutral') as Sentiment
    items.push({
      id, postId, author, text, url: String(c.permalink || ''), ts: Number(c.createdTs) || Date.parse(String(c.createdAt || '')) || 0, t: ' ' + t + ' ',
      needs: !!t && !UI_NOISE.test(t) && !onlyTags(text, c.mentions || []),
      complaint: !!t && (COMPLAINT.test(t) || intentOf({ text, sentiment, isQuestion: /\?/.test(text) }) === 'queja'),
    })
  }
  x.teamNames = [...teamNames].sort((a, b) => a.localeCompare(b))
  return { items, excluded: x }
}

/* ---------- Dónde se activa ---------- */
const RAFFLE = /\b(sorteos?|sorteamos|rifas?|ganador(a|es)?|participa(r|ndo)?|premios?)\b/
/** ¿Parece una publicación de sorteo? (propuesta inicial: el usuario la puede corregir) */
export const looksRaffle = (text: string) => RAFFLE.test(foldText(text))
const closedTs = (r?: RaffleCfg) => {
  if (!r?.closed) return 0
  // solo el día: cierra al terminar ese día
  return Date.parse(/T/.test(r.closed) ? r.closed : r.closed + 'T23:59:59') || 0
}
export function inScope(a: Pick<Automation, 'scope' | 'postIds'>, it: Pick<Item, 'postId' | 'ts'>, raffles: Record<string, RaffleCfg>): boolean {
  const r = raffles[it.postId], on = !!r?.on, end = closedTs(r), closed = on && !!end && it.ts > end
  const by: Record<AutoScope, () => boolean> = {
    todas: () => true, 'fuera-sorteos': () => !on, 'salvo-sorteos-abiertos': () => !on || closed,
    'sorteos-abiertos': () => on && !closed, 'sorteos-cerrados': () => closed,
    publicaciones: () => !!a.postIds?.includes(it.postId), mensajes: () => false,
  }
  return by[a.scope]()
}

/* ---------- Medición ---------- */
export interface AutoResult {
  /** comentarios que la activan, en el lugar donde se aplica */
  matched: Item[]
  /** los que respondería ella: activada y sin otra con más prioridad */
  answered: Item[]
  /** quejas que respondería por error (deben ir siempre al revisor) */
  complaints: Item[]
  /** cuántos comentarios activa cada palabra clave */
  byKeyword: { k: string; n: number }[]
  /** con qué otras coincide */
  overlaps: { id: string; n: number }[]
}
export interface Measure {
  total: number
  needs: number
  covered: number
  coveredNeeds: number
  multi: number
  complaints: number
  uncovered: Item[]
  by: Map<string, AutoResult>
}
/** Las palabras que activan una automatización en un texto ya comparable (con espacios a los lados). */
const hits = (ks: { k: string; f: string }[], t: string) => ks.filter((x) => t.includes(x.f))
const compile = (a: Pick<Automation, 'keywords'>) => a.keywords.map((k) => ({ k, f: ' ' + foldText(k) + ' ' })).filter((x) => x.f.trim())

/** Mide las automatizaciones en su orden de prioridad (la primera que se activa es la que responde). */
export function measure(items: Item[], autos: Automation[], raffles: Record<string, RaffleCfg>): Measure {
  const C = autos.map((a) => ({ a, ks: compile(a), kn: new Map<string, number>(), ov: new Map<string, number>(), matched: [] as Item[], answered: [] as Item[] }))
  const uncovered: Item[] = []
  let covered = 0, coveredNeeds = 0, multi = 0, complaints = 0
  for (const it of items) {
    const on = C.filter((x) => {
      if (!inScope(x.a, it, raffles)) return false
      const h = hits(x.ks, it.t)
      // «holguín» y «holguin» son la misma al comparar: cada una cuenta igual
      h.forEach((y) => x.kn.set(y.k, (x.kn.get(y.k) || 0) + 1))
      return h.length > 0
    })
    if (!on.length) { uncovered.push(it); continue }
    covered++
    if (it.needs) coveredNeeds++
    if (it.complaint) complaints++
    if (on.length > 1) multi++
    on[0].answered.push(it)
    on.forEach((x) => { x.matched.push(it); on.forEach((y) => { if (y !== x) x.ov.set(y.a.id, (x.ov.get(y.a.id) || 0) + 1) }) })
  }
  return {
    total: items.length, needs: items.filter((x) => x.needs).length, covered, coveredNeeds, multi, complaints, uncovered,
    by: new Map(C.map((x) => [x.a.id, {
      matched: x.matched, answered: x.answered, complaints: x.answered.filter((i) => i.complaint),
      byKeyword: x.ks.map(({ k }) => ({ k, n: x.kn.get(k) || 0 })).sort((a, b) => b.n - a.n),
      overlaps: [...x.ov].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n),
    }])),
  }
}

/**
 * Las palabras clave que se quedan cuando hay más del máximo: primero las que más comentarios nuevos cubren y, si sobra
 * sitio, las demás en su orden. Se saltan las que otra ya incluye («caja» vale por «caja 1») y las repetidas con tilde.
 */
export function bestKeywords(a: Pick<Automation, 'keywords' | 'scope' | 'postIds'>, items: Item[], raffles: Record<string, RaffleCfg>, max = MAX_KEYWORDS): string[] {
  const all = compile(a), uniq = all.filter((x, i) => all.findIndex((y) => y.f === x.f) === i)
  const core = uniq.filter((x) => !uniq.some((y) => y !== x && x.f.includes(y.f)))
  // sin tilde, si está escrita de las dos maneras
  const word = (f: string) => all.filter((x) => x.f === f).map((x) => x.k).sort((x, y) => (/[áéíóúü]/i.test(x) ? 1 : 0) - (/[áéíóúü]/i.test(y) ? 1 : 0))[0]
  let rest = items.filter((it) => inScope(a, it, raffles)), left = core
  const keep: string[] = []
  while (left.length && keep.length < max) {
    let best = left[0], n = -1
    for (const x of left) { const c = rest.filter((it) => it.t.includes(x.f)).length; if (c > n) { best = x; n = c } }
    keep.push(best.f); left = left.filter((x) => x !== best); rest = rest.filter((it) => !it.t.includes(best.f))
  }
  return core.filter((x) => keep.includes(x.f)).map((x) => word(x.f))
}

/** Prueba un comentario suelto: qué automatizaciones se activarían, en orden (la primera es la que responde). */
export function tryComment(text: string, autos: Automation[]): { a: Automation; keys: string[] }[] {
  const t = ' ' + foldText(text) + ' '
  return autos.filter((a) => a.scope !== 'mensajes').map((a) => ({ a, keys: hits(compile(a), t).map((x) => x.k) })).filter((x) => x.keys.length)
}
export const isComplaint = (text: string) => COMPLAINT.test(foldText(text)) || intentOf({ text, sentiment: 'neutral', isQuestion: /\?/.test(text) }) === 'queja'

/** Porcentaje con un decimal («21,4 %»); lo que no llega a una décima no se muestra como cero. */
export const pctTxt = (n: number, of: number) => (n > 0 && n / of < 0.0005 ? '<0,1' : of ? ((n / of) * 100).toLocaleString('es', { maximumFractionDigits: 1 }) : '0') + ' %'
