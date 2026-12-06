/**
 * Ficha de la marca a partir de su sitio online: la extensión lee las páginas públicas (con permiso solo para ese
 * dominio) y aquí se deduce la cobertura por provincia, los métodos de pago, el plazo de entrega, si publica combos
 * con precio y dónde tiene reseñas. La IA de la app resume la propuesta de valor. Lo corregido a mano se respeta.
 */
import type { StoreProduct } from './combos'
import { aiTextProblem } from '@/features/ai/guard'
import { aiAuto, generate } from '@/features/ai/engine'
import { normL } from '@/features/comments/text'
import { deliveryHoursIn, MUNICIPALITIES, paymentsIn, pricesIn, PROVINCE_ALIASES, PROVINCES, type Province } from './data'
import type { BrandProfile } from './store'
import type { SiteAudit } from './siteAudit'
import { isNegative, parseFaq } from './faqParse'

export interface SitePage { url: string; title: string; text: string; /** señales de la portada (extensión 2.3.7+) */ audit?: SiteAudit; /** enlaces a perfiles de redes sociales que hay en la página */ social?: string[]
  /** productos de sus datos estructurados (JSON-LD, extensión 2.7.0+) y, en la primera página, los de su catálogo (WooCommerce o Shopify) */
  ld?: StoreProduct[]; products?: StoreProduct[]
  /** página de preguntas frecuentes: su texto con los títulos y las preguntas marcados (extensión 2.7.7+) */
  faq?: string }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const has = (t: string, w: string) => new RegExp('(^|[^a-z])' + esc(normL(w)) + '($|[^a-z])').test(t)
/** Nombres que también son palabras comunes o de otros países: solo cuentan con contexto de entrega cerca. */
const AMBIGUOUS = new Set(['colombia', 'mella', 'yara', 'guisa', 'moa', 'cueto', 'banes', 'antilla', 'guama', 'jobabo', 'amancio'])

/** Frase del sitio donde aparece algo (para que el usuario vea de dónde salió cada dato). */
const snippet = (sentences: string[], test: (n: string) => boolean) => { const f = sentences.find((x) => test(normL(x))); return f ? f.replace(/\s+/g, ' ').trim().slice(0, 180) : '' }

/** Lo que se deduce del texto del sitio, con la frase de evidencia de cada dato. */
/**
 * Listas de cobertura por provincia («¿A qué provincias entregan?» → «Provincia Holguín / Municipios: 1. Moa 2. Banes…»):
 * los municipios que aparecen bajo el título de su provincia cuentan todos, también los de nombre ambiguo (Colombia, Mella…).
 */
/** Municipio de la provincia escrito con variantes («Cacocun», «Báguano», «II Frente», «Songo la Maya»). */
const flatMun = (x: string) => normL(x).replace(/\biii\b/g, 'tercer').replace(/\bii\b/g, 'segundo').replace(/[^a-z]/g, '')
const near = (a: string, b: string) => {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1 || a.length < 5) return false
  let i = 0, j = 0, d = 0
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++ } }
  return d + (a.length - i) + (b.length - j) <= 1
}
function munOf(p: Province, text: string) { const f = flatMun(text); return f ? MUNICIPALITIES[p].find((m) => near(flatMun(m), f)) : undefined }

/** Entidades HTML que quedan en el texto («Antilla&nbsp;», «Municipios:&nbsp;»). */
export const decodeEntities = (t: string) => String(t || '').replace(/&(nbsp|#160|#xa0);/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&([aeiou])acute;/gi, (_, v: string) => ({ a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' } as Record<string, string>)[v] || v).replace(/&ntilde;/g, 'ñ').replace(/&Ntilde;/g, 'Ñ').replace(/\u00a0/g, ' ')
export function coverageLists(text: string): Map<Province, string[]> {
  const out = new Map<Province, string[]>()
  const lines = decodeEntities(text).split(/\n+/).map((l) => l.trim()).filter(Boolean)
  // solo en páginas que hablan de entregas
  if (!/(entrega|envio|enviamos|domicilio|cobertura|deliver|shipping)/.test(normL(lines.join(' ')))) return out
  let cur: Province | null = null, gap = 0
  for (const l of lines) {
    const n = normL(l).replace(/^[\d.)\-•*\s]+/, '').replace(/[:.]$/, '').trim()
    const head = n.match(/^(provincia|province|prov\.?)\s+(?:de\s+)?(.+)$/)
    const hp = head ? PROVINCES.find((p) => PROVINCE_ALIASES[p].some((a) => normL(a) === head[2].trim())) : undefined
    if (head) { cur = hp || null; gap = 0; continue }
    if (!cur) continue
    if (/^(municipios?|municipalities|municipality)\b/.test(n) && n.split(/\s+/).length <= 2) continue
    const m = munOf(cur, n.replace(/^(municipios?|municipality)\s*:?\s*/, ''))
    if (m) { out.set(cur, [...new Set([...(out.get(cur) || []), m])]); gap = 0; continue }
    // la lista termina en la primera línea que no es un municipio de la provincia (tras un margen de 2)
    if (++gap > 2) cur = null
  }
  return out
}

export function profileFromSite(pages: SitePage[]): Omit<BrandProfile, 'urls' | 'manual' | 'analyzedAt' | 'pages'> & { found: string[]; evidence: Record<string, string> } {
  const all = decodeEntities(pages.map((p) => p.title + '\n' + p.text).join('\n'))
  const t = normL(all)
  const sentences = all.split(/(?<=[.!?…])\s+|\n+/).filter((x) => x.trim().length > 3)
  // frases que hablan de entregas: para plazos y para municipios ambiguos
  const DELIV = /(entrega|entregamos|envio|enviamos|domicilio|llegamos|cobertura|reparto|delivery|despacho|recibe|recibir)/
  const deliv = sentences.filter((s) => DELIV.test(normL(s)))
  const dt = normL(deliv.join(' '))
  const evidence: Record<string, string> = {}
  const coverage: Partial<Record<Province, string>> = {}
  const listed = new Map<Province, string[]>()
  pages.forEach((pg) => coverageLists(pg.text).forEach((ms, p) => listed.set(p, [...new Set([...(listed.get(p) || []), ...ms])])))
  PROVINCES.forEach((p) => {
    const muns = [...new Set([...(listed.get(p) || []), ...MUNICIPALITIES[p].filter((m) => normL(m) !== normL(p) && (AMBIGUOUS.has(normL(m)) ? has(dt, m) : has(t, m)))])]
    const named = PROVINCE_ALIASES[p].some((a) => has(t, a))
    if (muns.length) coverage[p] = `${muns.length} municipio${muns.length === 1 ? '' : 's'} (${muns.slice(0, 6).join(', ')}${muns.length > 6 ? '…' : ''})`
    else if (named || listed.has(p)) coverage[p] = PROVINCE_ALIASES[p].some((a) => has(dt, a)) ? 'Entregas en la provincia' : 'Mencionada en el sitio'
  })
  if (Object.keys(coverage).length) evidence.coverage = snippet(sentences, (n) => PROVINCES.some((p) => PROVINCE_ALIASES[p].some((a) => has(n, a)) || MUNICIPALITIES[p].some((m) => has(n, m))))
  // (sin lo que una pregunta frecuente niega: «¿Puedo pagar en pesos (CUP)? No.»)
  const negLines = new Set(pages.flatMap((p) => parseFaq(p.faq || p.text).filter(isNegative).flatMap((x) => [x.q, ...x.a.split('\n')])).map((l) => l.replace(/\s+/g, ' ').trim()))
  const payText = negLines.size ? all.split('\n').filter((l) => !negLines.has(l.replace(/\s+/g, ' ').trim())).join('\n') : all
  const payments = paymentsIn(payText)
  if (payments.length) evidence.payments = snippet(sentences, (n) => paymentsIn(n).length > 0)
  // (no las promociones de recargas o datos: «Internet ilimitado 24H por 10 días»; las entregas exprés solo si no hay otras)
  const NOT_DELIV = /(internet|saldo|recarga|megas|\bgb\b|datos moviles|nauta|cubacel|ilimitad|validez|vigencia|cash ?back)/
  const all0 = deliv.filter((x) => !NOT_DELIV.test(normL(x))).map((x) => ({ x, h: deliveryHoursIn(x).filter((h) => h >= 2 && h <= 24 * 30) })).filter((y) => y.h.length)
  const std = all0.filter((y) => !/(express|expres|exprés|mismo dia|urgente)/.test(normL(y.x)))
  const hs = std.length ? std : all0
  const hours = hs.flatMap((y) => y.h)
  const deliveryHours = hours.length ? Math.max(...hours.filter((h) => h <= Math.min(...hours) * 4)) : 0
  if (deliveryHours) evidence.deliveryHours = (hs.find((y) => y.h.includes(deliveryHours))?.x || '').replace(/\s+/g, ' ').trim().slice(0, 180)
  const prices = pricesIn(all)
  if (prices.length) evidence.publicPrices = `${prices.length} precio${prices.length === 1 ? '' : 's'} en el sitio, p. ej. ${prices.slice(0, 3).map((p) => p.raw).join(', ')}`
  const reviews = [
    /trustpilot/.test(t) && 'Trustpilot', /google/.test(t) && /(resena|opinion|review|estrellas)/.test(t) && 'Google', /(testimonio|lo que dicen nuestros clientes|opiniones de clientes)/.test(t) && 'testimonios en el sitio',
  ].filter(Boolean) as string[]
  if (reviews.length) evidence.reviews = snippet(sentences, (n) => /(trustpilot|resena|opinion|testimonio|review)/.test(n))
  const found = [
    Object.keys(coverage).length ? `cobertura en ${Object.keys(coverage).length} provincia${Object.keys(coverage).length === 1 ? '' : 's'}` : '',
    payments.length ? `${payments.length} método${payments.length === 1 ? '' : 's'} de pago` : '',
    deliveryHours ? `plazo de ${deliveryHours <= 48 ? deliveryHours + ' h' : Math.round(deliveryHours / 24) + ' días'}` : '',
    prices.length ? `${prices.length} precio${prices.length === 1 ? '' : 's'}` : '',
  ].filter(Boolean)
  return { coverage, payments, deliveryHours, publicPrices: prices.length >= 3, reviews: reviews.join(', '), summary: '', found, evidence }
}

/** Mezcla lo detectado con la ficha actual sin tocar lo corregido a mano. */
export function mergeBrand(cur: BrandProfile, det: Partial<BrandProfile>): BrandProfile {
  const man = new Set(cur.manual || [])
  const next = { ...cur }
  ;(['coverage', 'payments', 'deliveryHours', 'publicPrices', 'reviews', 'summary'] as const).forEach((k) => {
    if (man.has(k) || det[k] === undefined) return
    if (k === 'deliveryHours' && !det.deliveryHours) return
    ;(next as Record<string, unknown>)[k] = det[k]
  })
  return next
}

/** Palabras de lo que vende una tienda de combos y envíos (un resumen de la marca habla de alguna). */
const DOMAIN = /(combo|envio|envia|entrega|domicilio|pago|pagar|tarjeta|zelle|paypal|remesa|aliment|comida|producto|tienda|compra|cuba|provincia|municipio|cobertura|rapid|precio|oferta|mercado|delivery|cliente)/
/** Señales de que la IA no resumió, sino que divagó (preguntas, opciones de examen, hablar de sí misma, instrucciones). */
const OFF = /(\?|(^|\s)[a-d]\)|\bpregunta|\brespuesta|\bopcion|\bentender|\bentenderia|\bpausa|\bteclado|\bcomo modelo|\blo siento|\bno puedo|\binstruccion|\bresumen:|\btexto proporcionado|\bsobre la clave)/
/**
 * ¿El resumen de la marca es creíble? Debe hablar de lo que ofrece (envíos, pagos, combos…), sin divagar, y —si se
 * da el texto de origen— con palabras que salen en él. Un resumen inventado no llega al informe.
 */
export function plausibleBrandSummary(summary: string, source?: string): boolean {
  if (aiTextProblem(summary || '', { min: 20 })) return false
  const n = normL(summary || '')
  if (n.length < 20 || OFF.test(n) || !DOMAIN.test(n)) return false
  if (source) {
    const src = normL(source)
    const words = [...new Set(n.split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 5))]
    if (words.length && words.filter((w) => src.includes(w)).length / words.length < 0.4) return false
  }
  return true
}
/** El resumen guardado, solo si es creíble (los inventados de versiones anteriores dejan de mostrarse). */
export const brandSummary = (s?: string | null) => (s && plausibleBrandSummary(s) ? s : '')

/** La IA de la app resume la propuesta de la marca a partir de lo leído. */
export async function summarizeBrand(pages: SitePage[], brand: string, onStep?: (s: string, pct?: number) => void) {
  if (!aiAuto() || !pages.length) return ''
  try {
    onStep?.('Resumiendo la propuesta de tu marca…', 94)
    const txt = await generate('Eres analista de marketing. Resumes en una o dos frases, en español, solo con lo que dice el texto.',
      `Marca: ${brand}\nTexto sobre la marca (su sitio y lo que dicen de ella):\n${pages.map((p) => p.title + '. ' + p.text).join('\n').replace(/\s+/g, ' ').slice(0, 3500)}\n\n¿Qué ofrece y por qué la elegirían (cobertura, rapidez, pago, combos)?`, { maxTokens: 90, onProgress: (x) => onStep?.('Resumiendo la propuesta de tu marca…', 94 + 5 * x) })
    const s = String(txt || '').replace(/\s+/g, ' ').trim().slice(0, 300)
    return plausibleBrandSummary(s, pages.map((p) => p.title + ' ' + p.text).join(' ')) ? s : ''
  } catch { return '' }
}
