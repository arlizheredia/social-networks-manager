/**
 * Preguntas frecuentes de la marca y de la competencia:
 *  - se leen de sus sitios (la página se encuentra sola: enlazada desde el sitio, guardada o probando las direcciones
 *    habituales) y se clasifican por tema;
 *  - de las respuestas salen datos para la ficha (cobertura por provincia y municipios, plazos, pagos) y políticas
 *    (reembolso, envío gratis, foto como prueba de entrega…), con la frase de la que salen;
 *  - se comparan los temas que responde cada uno, se juntan las preguntas reales de los clientes (comentarios y «Más
 *    preguntas» de Google) y se proponen las preguntas frecuentes que le faltan al sitio de la marca, con su código
 *    FAQPage para que Google (y su IA) las entienda.
 */
import { profileFromSite, type SitePage } from './brandsite'
import { FAQ_TOPICS, isNegative, parseFaq, topicOf, TOPIC_LABEL, type FaqItem, type FaqTopic } from './faqParse'
import { deliveryHoursIn, paymentsIn, PROVINCES, type Province } from './data'
import { normL } from '@/features/comments/text'
import type { BrandProfile, Competitor } from './store'

export interface FaqFact { topic: FaqTopic; label: string; evidence: string }
export interface FaqInfo { urls: string[]; at: number; items: FaqItem[]; facts: FaqFact[] }
/** Pregunta de clientes o de Google («Más preguntas»). */
export interface AskedQuestion { q: string; source: 'google' | 'comentario'; at: number }

/** Dirección de una página de ayuda o de preguntas frecuentes. */
export const FAQ_URL_RE = /pregunta|faq|frecuente|ayuda|help|soporte|support/i
/** Direcciones habituales de la página de preguntas frecuentes (se prueban si el sitio no la enlaza). */
export const FAQ_PATHS = ['/preguntas-frecuentes', '/faq', '/faqs', '/ayuda', '/es/preguntas-frecuentes', '/en/preguntas-frecuentes', '/pages/faq', '/pages/preguntas-frecuentes', '/informacion/preguntas-frecuentes']

const sentence = (text: string, re: RegExp) => (text.split(/(?<=[.!?])\s+|\n+/).find((x) => re.test(normL(x))) || '').replace(/\s+/g, ' ').trim().slice(0, 220)
const block = (xs: FaqItem[]) => xs.map((x) => x.q + '\n' + x.a).join('\n')

/** Cobertura de las respuestas sobre cobertura (provincias y municipios). */
function coverageOf(items: FaqItem[]) {
  const cov = items.filter((x) => x.topic === 'cobertura' && !isNegative(x))
  return cov.length ? profileFromSite([{ url: '', title: '', text: block(cov) }]).coverage : {}
}

/** Datos y políticas que salen de las respuestas (con la frase de la que sale cada uno). */
export function faqFacts(items: FaqItem[]): FaqFact[] {
  const out: FaqFact[] = []
  const pos = items.filter((x) => !isNegative(x))
  const of = (t: FaqTopic) => pos.filter((x) => x.topic === t)
  const cov = coverageOf(items), provs = Object.keys(cov) as Province[]
  if (provs.length) out.push({ topic: 'cobertura', label: `Entrega en ${provs.length} provincia${provs.length === 1 ? '' : 's'}: ${provs.map((p) => `${p} (${String(cov[p]).replace(/\s*\(.*$/, '')})`).join(', ')}`, evidence: of('cobertura')[0]?.a.split('\n')[0].slice(0, 220) || '' })
  const hs = deliveryHoursIn(block(of('plazos'))).filter((h) => h >= 2 && h <= 24 * 30)
  if (hs.length) out.push({ topic: 'plazos', label: `Plazo de entrega: ${Math.min(...hs) === Math.max(...hs) ? 'hasta ' : Math.min(...hs) + '–'}${Math.max(...hs)} h`, evidence: sentence(block(of('plazos')), /\d/) })
  const pays = paymentsIn(block([...of('pagos'), ...of('moneda')])).filter((p) => !/^pago en /i.test(p) || !items.filter(isNegative).some((x) => paymentsIn(x.q).includes(p)))
  if (pays.length) out.push({ topic: 'pagos', label: `Pagos: ${pays.join(', ')}`, evidence: sentence(block(of('pagos')), /(pago|tarjeta|zelle|paypal|bizum)/) })
  // lo que niegan (también es una política: «¿Puedo pagar en CUP? No.»)
  items.filter(isNegative).slice(0, 4).forEach((x) => out.push({ topic: x.topic, label: `No: ${x.q.replace(/^¿|\?$/g, '')}`, evidence: x.a.split('\n')[0].slice(0, 220) }))
  const all = block(pos)
  const rule = (topic: FaqTopic, re: RegExp, label: string | ((m: RegExpMatchArray) => string), text = all) => {
    const n = normL(text), m = n.match(re)
    if (m) out.push({ topic, label: typeof label === 'string' ? label : label(m), evidence: sentence(text, re) })
  }
  rule('devoluciones', /(reembols|devolvemos (el|tu) dinero|devolucion del dinero|reponemos|reposicion|te lo cambiamos)/, 'Reembolso o reposición si hay problemas')
  rule('devoluciones', /garantia/, 'Garantía')
  rule('devoluciones', /dentro de (las |los )?(\d+) (horas|dias)/, (m) => `Reclamaciones dentro de ${m[2]} ${m[3]}`)
  rule('costeEnvio', /((envio|domicilio)[^.]{0,30}(gratis|incluid))|((gratis|incluid)[^.]{0,30}(envio|domicilio))|envio sin costo/, 'Envío gratis o incluido (con sus condiciones)')
  // (también dentro de una respuesta negativa: «No. Los pagos se realizan en USD… Los destinatarios no pagan nada»)
  rule('moneda', /(no pagan? nada|sin (costo|cargo) (alguno )?para el destinatario)/, 'El destinatario no paga nada', block(items))
  rule('destinatario', /(fotograf|\bfoto\b)[^.]{0,120}(entrega|recib|comprobante)/, 'Foto como prueba de entrega')
  rule('destinatario', /(nueva entrega|otro intento|reintent)[^.]{0,80}(sin costo|gratis)|sin costo adicional/, 'Nueva entrega sin coste si no está el destinatario')
  if (of('pedido').some((x) => /cancel/.test(normL(x.q)) && /^(si|claro|puedes)\b/.test(normL(x.a)))) out.push({ topic: 'pedido', label: 'Se puede cancelar antes del envío', evidence: of('pedido').find((x) => /cancel/.test(normL(x.q)))!.a.split('\n')[0].slice(0, 220) })
  if (of('seguimiento').length) out.push({ topic: 'seguimiento', label: 'Explica el seguimiento del pedido', evidence: of('seguimiento')[0].a.split('\n')[0].slice(0, 220) })
  return out
}

/** Preguntas frecuentes entre las páginas leídas de un sitio (la de preguntas frecuentes y las de ayuda). */
export function faqFromPages(ps: SitePage[], now = Date.now()): FaqInfo | null {
  const found = ps.map((p) => ({ url: p.url, items: parseFaq(p.faq || (FAQ_URL_RE.test(p.url) ? p.text : '')) })).filter((x) => x.items.length >= 3)
  if (!found.length) return null
  const items: FaqItem[] = []
  found.forEach((f) => f.items.forEach((x) => { if (!items.some((y) => normL(y.q) === normL(x.q))) items.push(x) }))
  return { urls: found.map((f) => f.url).slice(0, 3), at: now, items: items.slice(0, 80), facts: faqFacts(items) }
}

/** La ficha de un competidor con sus preguntas frecuentes: cobertura, pagos y plazo salen de ellas (sin tocar lo corregido). */
export function applyFaq(c: Competitor, info: FaqInfo): Competitor {
  const man = new Set(c.manual || [])
  const cov = coverageOf(info.items), provs = Object.keys(cov) as Province[]
  const pays = paymentsIn(block(info.items.filter((x) => (x.topic === 'pagos' || x.topic === 'moneda') && !isNegative(x))))
  const hs = deliveryHoursIn(block(info.items.filter((x) => x.topic === 'plazos' && !isNegative(x)))).filter((h) => h >= 2 && h <= 24 * 30)
  return {
    ...c, faq: info,
    infoUrls: [...new Set([...info.urls, ...(c.infoUrls || [])])].slice(0, 3),
    provinces: man.has('provinces') || !provs.length ? c.provinces : PROVINCES.filter((x) => c.provinces.includes(x) || cov[x]),
    coverage: man.has('coverage') || !provs.length ? c.coverage : provs.map((k) => `${k}: ${cov[k]}`).join('; '),
    payments: man.has('payments') ? c.payments : [...new Set([...c.payments, ...pays])],
    deliveryHours: man.has('deliveryHours') || !hs.length ? c.deliveryHours : Math.max(...hs),
  }
}

/* ---------- comparativa, preguntas de los clientes y preguntas recomendadas ---------- */
export interface FaqRow { name: string; brand: boolean; url: string; n: number; topics: Partial<Record<FaqTopic, string>>; facts: string[] }
export interface FaqDemand { topic: FaqTopic; comments: number; google: number; examples: string[] }
export interface FaqRecommended { topic: FaqTopic; q: string; a: string; why: string; draft: boolean }
export interface FaqCompare { topics: FaqTopic[]; rows: FaqRow[]; missing: { topic: FaqTopic; by: string[] }[]; demand: FaqDemand[]; recommended: FaqRecommended[]; jsonLd: string }

/** ¿Es una pregunta? (de un cliente en un comentario o de Google) */
export const isQuestionText = (t: string) => /\?/.test(t) || /^(como|cuanto|cuando|donde|que|cual|hay|tienen|llegan|entregan|aceptan|puedo|se puede)\b/.test(normL(t).trim())

/** Lo que preguntan los clientes por tema (comentarios con pregunta y «Más preguntas» de Google). */
export function faqDemand(comments: string[], asked: AskedQuestion[]): FaqDemand[] {
  const by = new Map<FaqTopic, FaqDemand>()
  const add = (t: string, kind: 'comments' | 'google') => {
    const topic = topicOf(t)
    if (topic === 'otros') return
    const d = by.get(topic) || { topic, comments: 0, google: 0, examples: [] }
    d[kind]++
    const ex = t.replace(/\s+/g, ' ').trim().slice(0, 160)
    if (d.examples.length < 3 && !d.examples.some((x) => normL(x) === normL(ex))) d.examples.push(ex)
    by.set(topic, d)
  }
  comments.filter(isQuestionText).forEach((t) => add(t, 'comments'))
  asked.forEach((a) => add(a.q, 'google'))
  return [...by.values()].sort((a, b) => b.comments * 2 + b.google - (a.comments * 2 + a.google))
}

const DEFAULT_Q: Record<FaqTopic, string> = {
  cobertura: '¿A qué provincias y municipios entregan?', plazos: '¿Cuánto tarda en llegar el pedido?', costeEnvio: '¿Cuánto cuesta el envío?',
  moneda: '¿En qué moneda se paga?', pagos: '¿Qué formas de pago aceptan?', seguimiento: '¿Cómo sé dónde está mi pedido?',
  devoluciones: '¿Qué pasa si falta algo o llega dañado?', destinatario: '¿Qué pasa si el destinatario no está en casa?',
  confianza: '¿Quiénes son y desde dónde salen los pedidos?', pedido: '¿Puedo cambiar o cancelar mi pedido?', productos: '¿Qué llevan los combos y cuánto pesan?',
  contacto: '¿Cómo los contacto?', otros: '',
}

/** Respuesta propuesta con los datos de la marca (o lo que hay que completar, con lo que hace la competencia). */
function draftAnswer(topic: FaqTopic, bp: BrandProfile, hint: string): { a: string; draft: boolean } {
  const cov = Object.entries(bp.coverage || {}).filter(([, v]) => v)
  const pays = (bp.payments || []).filter((p) => !/^pago en /i.test(p))
  if (topic === 'cobertura' && cov.length) return { a: `Entregamos en ${cov.map(([p, v]) => `${p} (${String(v).replace(/\s*\(.*$/, '')})`).join(', ')}.`, draft: false }
  if (topic === 'plazos' && bp.deliveryHours) return { a: `El plazo habitual de entrega es de hasta ${bp.deliveryHours} horas; en fechas especiales puede ser algo mayor.`, draft: false }
  if (topic === 'pagos' && pays.length) return { a: `Aceptamos ${pays.join(', ')}. El destinatario no paga nada al recibir.`, draft: false }
  return { a: `[Completar]${hint ? ` Lo que dice la competencia: ${hint}` : ''}`, draft: true }
}

/** Código FAQPage (schema.org) de unas preguntas, para pegar en la página de preguntas frecuentes. */
export function faqJsonLd(items: { q: string; a: string }[]) {
  if (!items.length) return ''
  return JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a.replace(/\n+/g, ' ') } })) }, null, 2)
}

/**
 * Comparativa de preguntas frecuentes: qué temas responde cada uno, lo que la competencia responde y la marca no, lo que
 * preguntan los clientes y las preguntas que se proponen para el sitio de la marca.
 */
export function buildFaqCompare(o: { brand: string; brandProfile: BrandProfile; competitors: Competitor[]; comments: string[]; asked: AskedQuestion[] }): FaqCompare | null {
  const comps = o.competitors.filter((c) => c.faq?.items.length)
  const bf = o.brandProfile.faq
  const demand = faqDemand(o.comments, o.asked)
  if (!comps.length && !bf?.items.length && !demand.length) return null
  const rowOf = (name: string, brand: boolean, f: FaqInfo | undefined, url = ''): FaqRow => ({ name, brand, url: f?.urls[0] || url, n: f?.items.length || 0,
    topics: Object.fromEntries((f?.items || []).filter((x) => x.topic !== 'otros').map((x) => [x.topic, x.q]).reverse()), facts: (f?.facts || []).map((x) => x.label) })
  const rows = [rowOf(o.brand, true, bf, o.brandProfile.urls?.[0]), ...comps.sort((a, b) => (b.faq!.items.length - a.faq!.items.length)).slice(0, 8).map((c) => rowOf(c.name, false, c.faq, c.url))]
  const topics = FAQ_TOPICS.map((t) => t.id).filter((t) => rows.some((r) => r.topics[t]) || demand.some((d) => d.topic === t))
  const brandRow = rows[0]
  const missing = topics.filter((t) => !brandRow.topics[t]).map((t) => ({ topic: t, by: rows.slice(1).filter((r) => r.topics[t]).map((r) => r.name) })).filter((x) => x.by.length)
  // propuestas: lo que preguntan los clientes y lo que responde la competencia, si el sitio de la marca no lo responde
  const score = (t: FaqTopic) => { const d = demand.find((x) => x.topic === t); return (d ? d.comments * 2 + d.google : 0) + (missing.find((m) => m.topic === t)?.by.length || 0) }
  const recommended: FaqRecommended[] = topics.filter((t) => !brandRow.topics[t] && score(t) > 0).sort((a, b) => score(b) - score(a)).slice(0, 8).map((t) => {
    const d = demand.find((x) => x.topic === t), m = missing.find((x) => x.topic === t)
    const hint = comps.flatMap((c) => (c.faq!.facts || []).filter((f) => f.topic === t).map((f) => `${c.name}: ${f.label}`)).slice(0, 2).join('; ')
    const real = d?.examples.find((x) => x.length <= 120 && /\?$/.test(x))
    const { a, draft } = draftAnswer(t, o.brandProfile, hint)
    const why = [d?.comments ? `${d.comments} comentario${d.comments === 1 ? '' : 's'} lo preguntan` : '', d?.google ? `${d.google} pregunta${d.google === 1 ? '' : 's'} en Google` : '', m?.by.length ? `lo responde${m.by.length === 1 ? '' : 'n'} ${m.by.slice(0, 3).join(', ')}` : ''].filter(Boolean).join(' · ')
    return { topic: t, q: real ? real.charAt(0).toUpperCase() + real.slice(1) : DEFAULT_Q[t], a, why, draft }
  })
  // el código FAQPage: las preguntas que ya tiene el sitio de la marca y las propuestas con respuesta (sin las por completar)
  const jsonLd = faqJsonLd([...(bf?.items || []).map((x) => ({ q: x.q, a: x.a })), ...recommended.filter((r) => !r.draft).map((r) => ({ q: r.q, a: r.a }))])
  return { topics, rows, missing, demand, recommended, jsonLd }
}

export { TOPIC_LABEL }
