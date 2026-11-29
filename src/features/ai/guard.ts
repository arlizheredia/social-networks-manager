/**
 * Control de calidad de todo texto que redacta la IA de la app antes de que llegue a un informe, una ficha o un
 * mensaje. El modelo es pequeño y a veces divaga (preguntas con opciones, hablar de sí mismo, otro idioma, temas
 * ajenos): un texto así se descarta y se usa el texto fijo con los datos.
 */
import { normL } from '@/features/comments/text'

/** Señales de que la IA no hizo lo que se le pidió. */
const OFF = [
  /(^|\s)[a-d]\)\s/i,                                     // opciones de examen: «A) … B) …»
  /\b(como (modelo|ia|asistente|inteligencia artificial)|soy un (modelo|asistente)|lo siento|no puedo (ayudar|responder|hacer)|no tengo (acceso|informaci[oó]n))/i,
  /\b(aqu[ií] (tienes|est[aá]|va)|claro[,!] (aqu[ií]|te)|por supuesto[,!]|espero que (esto|te) (ayude|sirva))/i,
  /\b(comencemos|comenzemos|empecemos|entender[ií]a|pregunta (sobre|y le)|respuesta correcta|opci[oó]n correcta|palabra clave)/i,
  /\b(ensayo|art[ií]culo de blog|en este art[ií]culo|en conclusi[oó]n, este)/i,
  /\b(as an ai|i'm sorry|i cannot|here is|here's|sure[,!])/i,
  /```|<\/?[a-z]+>|\{\s*"|\[\s*"/,                         // código, HTML o JSON sueltos
  /(.)\1{6,}/,                                             // caracteres repetidos
]
const ES = /\b(el|la|los|las|de|del|que|en|y|con|para|por|una?|se|su|sus|m[aá]s|es|son|est[aá]n?)\b/g
const EN = /\b(the|and|of|to|in|is|are|with|for|this|that|you|your|it)\b/g

/** ¿Está en español? (en un texto con más palabras inglesas que españolas, no). */
export function isSpanish(t: string) {
  const es = (t.toLowerCase().match(ES) || []).length, en = (t.toLowerCase().match(EN) || []).length
  return es >= 2 && es > en * 2
}

/** ¿Repite la misma frase o el mismo trozo varias veces? */
export function repetitive(t: string) {
  const w = normL(t).split(/\s+/).filter(Boolean)
  if (w.length < 12) return false
  const seen = new Map<string, number>()
  for (let i = 0; i + 4 <= w.length; i++) { const k = w.slice(i, i + 4).join(' '); seen.set(k, (seen.get(k) || 0) + 1); if ((seen.get(k) || 0) >= 3) return true }
  return false
}

/** Proporción de palabras con contenido (5+ letras) del texto que aparecen en el texto de origen. */
export function groundedRatio(t: string, source: string) {
  const src = normL(source)
  const words = [...new Set(normL(t).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 5))]
  if (!words.length) return 0
  return words.filter((w) => src.includes(w) || src.includes(w.slice(0, -1)) || src.includes(w.slice(0, 5))).length / words.length
}

export interface GuardOpts {
  /** Texto o datos de los que debe salir (las palabras del resultado deben estar ahí en buena parte). */
  source?: string
  /** Proporción mínima de palabras que salen del origen (por defecto 0,35). */
  grounded?: number
  /** Debe nombrar al menos una de estas palabras (p. ej. la marca). */
  mustInclude?: string[]
  /** Debe tratar del tema (alguna de estas raíces). */
  topic?: RegExp
  min?: number
  max?: number
}

/** Motivo por el que se descarta un texto de la IA (vacío = es válido). */
export function aiTextProblem(text: string, o: GuardOpts = {}): string {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  if (t.length < (o.min ?? 20)) return 'demasiado corto'
  if (o.max && t.length > o.max * 1.5) return 'demasiado largo'
  if (OFF.some((re) => re.test(t))) return 'se sale de lo pedido'
  if (!isSpanish(t)) return 'no está en español'
  if (repetitive(t)) return 'se repite'
  if (o.mustInclude?.length && !o.mustInclude.some((k) => k && normL(t).includes(normL(k)))) return 'no nombra lo que debe'
  if (o.topic && !o.topic.test(normL(t))) return 'no trata del tema'
  if (o.source && groundedRatio(t, o.source) < (o.grounded ?? 0.35)) return 'habla de cosas que no están en los datos'
  return ''
}

/** El texto limpio si pasa el control; si no, cadena vacía (y se usa el texto fijo). */
export function checkAI(text: string, o: GuardOpts = {}): string {
  const t = String(text || '').replace(/^```\w*\n?|```$/g, '').replace(/^["«]|["»]$/g, '').trim()
  if (aiTextProblem(t, o)) return ''
  return o.max && t.length > o.max ? t.slice(0, o.max).replace(/\s+\S*$/, '') + '…' : t
}

/** Temas de los informes de la app (venta de combos, envíos, pagos, redes y comentarios). */
export const COMMERCE_TOPIC = /(combo|envio|envia|entrega|domicilio|pago|pagar|tarjeta|zelle|paypal|remesa|aliment|comida|producto|tienda|compra|vende|precio|oferta|cliente|servicio|cuba|provincia|calidad|rapid)/
