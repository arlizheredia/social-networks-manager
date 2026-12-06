/**
 * Preguntas frecuentes de un sitio: preguntas y respuestas con su sección («Envíos y entregas») y su tema.
 *
 * El texto llega de la extensión (2.7.7+) con los títulos marcados («§H§Envíos y entregas») y, si el sitio las publica
 * como datos estructurados (FAQPage), con cada pregunta marcada («§Q§¿…?»); los acordeones cerrados también entran
 * porque se lee el HTML. Sin marcas (páginas leídas antes), se reconocen las preguntas por sus signos («¿…?»).
 */
import { normL } from '@/features/comments/text'

export type FaqTopic = 'cobertura' | 'plazos' | 'costeEnvio' | 'moneda' | 'pagos' | 'seguimiento' | 'devoluciones' | 'destinatario' | 'confianza' | 'pedido' | 'productos' | 'contacto' | 'otros'
export interface FaqItem { q: string; a: string; section?: string; topic: FaqTopic }

/** Temas, del más concreto al más general (la pregunta se clasifica por el primero que encaja). */
export const FAQ_TOPICS: { id: FaqTopic; label: string; re: RegExp }[] = [
  { id: 'cobertura', label: 'Cobertura (provincias y municipios)', re: /(provincia|municipio|cobertura|a que (lugar|zona|ciudad|parte)|donde (entregan|llegan|envian)|entregan en|llegan a|zonas? de entrega)/ },
  { id: 'plazos', label: 'Plazos de entrega', re: /(cuanto (tiempo|tarda|demora)|cuando (llega|recib|entregan)|plazo|demora|tarda en llegar|dias habiles)/ },
  { id: 'costeEnvio', label: 'Coste del envío', re: /((costo|coste|precio|cuanto cuesta|cobran|tarifa|gratis)[^?]*(envio|entrega|domicilio|transporte))|((envio|entrega|domicilio)[^?]*(costo|coste|gratis|tarifa|cobran|cuesta))/ },
  { id: 'moneda', label: 'Moneda (USD, EUR, CUP…)', re: /(moneda|\bcup\b|\bmlc\b|dolar|\busd\b|euro|\beur\b|divisa|pesos)/ },
  { id: 'pagos', label: 'Formas de pago', re: /(pago|pagar|tarjeta|zelle|paypal|bizum|tropipay|metodos? de|factura|cobro|cobran)/ },
  { id: 'seguimiento', label: 'Seguimiento y confirmación', re: /(seguimiento|rastre|en camino|estado (de|del) (mi )?(pedido|orden)|confirmad|como se si)/ },
  { id: 'devoluciones', label: 'Reclamaciones, devoluciones y garantía', re: /(devol|reembols|garantia|reclam|dan(o|ad)|no (me )?lleg|falta|incomplet|revisar al recibir|que (debo )?revisar|error en)/ },
  { id: 'destinatario', label: 'Destinatario y entrega', re: /(destinatario|recib|no esta en casa|no esta\b|otra persona|carne|identidad|firma|ausente)/ },
  { id: 'confianza', label: 'Quiénes son y de dónde sale', re: /(es seguro|confiable|quienes (son|somos)|empresa|almacen|desde donde|de donde (sale|salen|vienen)|origen|legal|fiable)/ },
  { id: 'pedido', label: 'Cómo comprar, cambiar o cancelar', re: /(cancel|cambiar|modificar|pedido|orden|compra|como funciona|como (comprar|pido|hago)|registr|cuenta|varias personas|mas de una persona)/ },
  { id: 'productos', label: 'Productos y combos', re: /(producto|caduc|vencim|fresco|congelad|calidad|stock|disponib|combo|peso|libras?)/ },
  { id: 'contacto', label: 'Atención y contacto', re: /(contact|atencion|whatsapp|telefono|correo|horario|ayuda)/ },
]
export const TOPIC_LABEL: Record<FaqTopic, string> = { ...Object.fromEntries(FAQ_TOPICS.map((t) => [t.id, t.label])), otros: 'Otros' } as Record<FaqTopic, string>
/** Tema de una pregunta (si no encaja, el de su sección). */
export function topicOf(q: string, section = ''): FaqTopic {
  const n = normL(q)
  return FAQ_TOPICS.find((t) => t.re.test(n))?.id || FAQ_TOPICS.find((t) => t.re.test(normL(section)))?.id || 'otros'
}

const isQ = (l: string) => l.length >= 8 && l.length <= 220 && (/^¿/.test(l) || (/\?$/.test(l) && /^[A-ZÁÉÍÓÚÑ]/.test(l) && l.length <= 140))
/** Final de la página (pie): corta la última respuesta. */
const FOOTER = /^(©|copyright|todos los derechos|all rights reserved|suscr[ií]bete|newsletter|síguenos|siguenos|follow us|términos y condiciones$|política de privacidad$)/i

/** Preguntas y respuestas de una página (con 2 o más; si no, ninguna: no es una página de preguntas frecuentes). */
export function parseFaq(text: string): FaqItem[] {
  const out: FaqItem[] = []
  let section = '', cur: { q: string; a: string[]; section: string } | null = null
  const close = () => {
    if (cur && cur.a.length) {
      const a = cur.a.join('\n').replace(/[ \t]+([.,;:)])/g, '$1').trim().slice(0, 1500)
      if (a && !out.some((x) => normL(x.q) === normL(cur!.q))) out.push({ q: cur.q, a, ...(cur.section ? { section: cur.section } : {}), topic: topicOf(cur.q, cur.section) })
    }
    cur = null
  }
  for (const raw of String(text || '').split('\n')) {
    let l = raw.replace(/\s+/g, ' ').trim()
    if (!l) continue
    const marked = l.startsWith('§Q§') ? 'q' : l.startsWith('§H§') ? 'h' : ''
    if (marked) l = l.slice(3).trim()
    if (!l) continue
    if (FOOTER.test(l)) { close(); section = ''; continue }
    if (marked === 'q' || isQ(l)) { close(); cur = { q: l, a: [], section }; continue }
    if (marked === 'h') { close(); if (l.length <= 80) section = l.replace(/[:.]$/, ''); continue }
    if (cur && cur.a.join('\n').length < 1500) cur.a.push(l)
  }
  close()
  return out.length >= 2 ? out : []
}

/** Respuesta negativa («No. Los pagos se realizan en…»): lo que nombra la pregunta no se ofrece. */
export const isNegative = (x: FaqItem) => /^no\b[.,:;!]?/i.test(x.a.trim())
