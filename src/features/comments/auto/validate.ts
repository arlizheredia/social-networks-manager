/**
 * Revisión de una automatización con las reglas del equipo y las normas de Meta: sin limitar el alcance, terminada en
 * una pregunta, sin cebo de interacción, sin enlaces en público, atemporal, y con palabras clave que no salten con quejas.
 */
import { foldText } from './measure'
import { MAX_KEYWORDS, type Automation } from './types'

export interface Issue { level: 'error' | 'aviso'; field: 'publicReply' | 'privateReply' | 'keywords'; text: string }

const LIMIT = /\b(no (llegamos|entregamos|enviamos|hacemos (envios|entregas)|aceptamos|tenemos|vendemos|damos servicio)|(todavia|aun) no|por ahora (no|solo)|solo (en|entregamos en|llegamos a) |fuera de (la )?(cobertura|zona)|lamentablemente|desafortunadamente)/
const BAIT = /\b(etiqueta(r|n)? a|etiquetanos|menciona(r|n)? a|arroba a|(comenta|comente|comenten) |comparte(n|lo|la)?\b|dale (me gusta|like)|deja(nos)? (tu|un) (me gusta|like|comentario)|reacciona con)/
const DATED = /\b(hoy|ayer|esta (semana|noche|tarde)|este (mes|ano|fin de semana)|fin de (ano|semana)|ano nuevo|navidad(es)?|navid\w+|nochebuena|black friday|dia de (las madres|los padres|reyes)|san valentin|halloween|hasta el \d{1,2}|(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)|20\d\d)\b/
const LINK = /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|cu)\b/i
const PHONE = /\+?\d[\d\s-]{7,}\d/
/** Neutras: salen igual en elogios, preguntas y quejas. */
const NEUTRAL = new Set(['servicio', 'servicios', 'tiempo', 'entrega', 'entregas', 'pedido', 'pedidos', 'envio', 'envios', 'kanasta', 'kanasta24', 'cuba', 'si', 'no', 'ok', 'que', 'como', 'bien', 'todo'])
const ACCUSE = /\b(estafa\w*|fraude\w*|mentira\w*|ladron\w*|robo|reclam\w+|devolucion\w*|reembols\w+|no (ha )?lleg\w+|pesim[oa]s?|mal servicio)\b/

const found = (re: RegExp, t: string) => t.match(re)?.[0]?.trim()
/** ¿Acaba en pregunta? (los emojis, comillas y espacios del final no cuentan) */
export const endsInQuestion = (s: string) => /\?[^\p{L}\p{N}]*$/u.test(s.trim())

export function validateAuto(a: Automation, list: Automation[] = []): Issue[] {
  const out: Issue[] = []
  const add = (level: Issue['level'], field: Issue['field'], text: string) => out.push({ level, field, text })
  for (const [field, name] of [['publicReply', 'La respuesta pública'], ['privateReply', 'El mensaje privado']] as const) {
    const raw = a[field].trim(), t = foldText(raw)
    if (!t) continue
    const limit = found(LIMIT, t), bait = found(BAIT, t + ' '), date = found(DATED, t), blank = raw.match(/\[[^\]]+\]/)?.[0]
    if (limit) add('error', field, `${name} limita el alcance («${limit}»): di lo que sí hay.`)
    if (bait) add('error', field, `${name} parece cebo de interacción («${bait}»): Meta reduce el alcance. Haz una pregunta genuina.`)
    if (date) add('aviso', field, `${name} menciona una fecha o temporada («${date}»): quedará desfasada.`)
    if (blank) add('error', field, `${name} tiene una parte sin rellenar: ${blank}.`)
    if (/\busted\b/.test(t)) add('aviso', field, `${name} trata de usted: el equipo escribe de tú.`)
    if (/\S {2,}\S| [,.;:!?](\s|$)/.test(raw)) add('aviso', field, `${name} tiene espacios de más.`)
  }
  const pub = a.publicReply.trim(), pri = a.privateReply.trim()
  if (a.scope !== 'mensajes') {
    if (!pub) add('error', 'publicReply', 'Falta la respuesta pública.')
    else {
      if (!endsInQuestion(pub)) add('aviso', 'publicReply', 'La respuesta pública no termina en una pregunta: la conversación se corta ahí.')
      if (LINK.test(pub)) add('error', 'publicReply', 'La respuesta pública lleva un enlace: Meta puede ocultarla como spam. Ponlo en el mensaje privado.')
      if (PHONE.test(pub)) add('aviso', 'publicReply', 'La respuesta pública lleva un teléfono: mejor en el mensaje privado.')
      if (pub.length > 220) add('aviso', 'publicReply', `La respuesta pública es larga (${pub.length} caracteres): deja el detalle para el mensaje privado.`)
    }
    if (pri && a.scope === 'sorteos-abiertos') add('aviso', 'privateReply', 'Un mensaje privado a cada participante de un sorteo puede parecer spam.')
  } else if (!pri) add('error', 'privateReply', 'Falta el mensaje privado.')
  if (pri && !pri.includes('?')) add('aviso', 'privateReply', 'El mensaje privado no hace ninguna pregunta: si la persona contesta, se abren 24 horas para seguir hablando.')

  const ks = a.keywords.map((k) => ({ k, f: foldText(k) })), lower = new Set(a.keywords.map((k) => k.toLowerCase()))
  if (!ks.length && a.scope !== 'mensajes') add('error', 'keywords', 'No tiene palabras clave.')
  if (ks.length > MAX_KEYWORDS) add('error', 'keywords', `Tiene ${ks.length} palabras clave: el máximo es ${MAX_KEYWORDS}.`)
  const bad = ks.filter((x) => ACCUSE.test(x.f)), neutral = ks.filter((x) => NEUTRAL.has(x.f) || x.f.length < 3)
  if (bad.length) add('error', 'keywords', `Salta con quejas o acusaciones, que responde el revisor: ${bad.map((x) => x.k).join(', ')}.`)
  if (neutral.length) add('aviso', 'keywords', `Demasiado generales, salen también en quejas y charla: ${neutral.map((x) => x.k).join(', ')}.`)
  const missing = withoutTilde(a.keywords).filter((k) => !lower.has(k))
  if (missing.length) add('aviso', 'keywords', `Falta la versión sin tilde: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '…' : ''}.`)
  // misma palabra, mismo sitio: la segunda nunca respondería por ella
  for (const b of list) {
    if (b.id === a.id || b.status === 'descartada' || b.scope !== a.scope || a.scope === 'publicaciones') continue
    const other = new Set(b.keywords.map(foldText)), same = [...new Set(ks.filter((x) => other.has(x.f)).map((x) => x.k))]
    if (same.length) add('aviso', 'keywords', `Ya están en ${b.code}: ${same.slice(0, 6).join(', ')}${same.length > 6 ? '…' : ''}. Solo responde la que va antes.`)
  }
  return out
}
/** La versión sin tilde (con ñ) de las palabras clave que la llevan: desde el móvil se escribe sin tildes. */
export const withoutTilde = (ks: string[]) => [...new Set(ks.map((k) => k.toLowerCase()).map((k) => [k, k.replace(/[áéíóúü]/g, (c) => ({ á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u', ü: 'u' })[c]!)]).filter(([k, p]) => k !== p).map(([, p]) => p))]
