/**
 * Ficha de cada comentario negativo, con los criterios del equipo para priorizar, enrutar y actuar (no basta con saber
 * que es negativo):
 *   1. Tema: producto, entrega, servicio, plataforma o precio.
 *   2. Seguridad alimentaria (filtro previo obligatorio): cuerpo extraño, moho, mal olor o sabor, caducado, cadena de
 *      frío rota, malestar tras consumir, contaminación. Siempre es S1.
 *   3. Gravedad S1–S4: S1 crítico (seguridad, salud, problema legal o crisis que se puede difundir); S2 alto (con
 *      pruebas o datos del pedido, o dinero de por medio); S3 medio (causa identificable); S4 bajo (emoción o
 *      preferencia sin datos).
 *   4. Intensidad emocional (baja, media, alta): para el tono de la respuesta, no para la prioridad.
 *   5. Atribución que hace el cliente: tienda, plataforma, reparto, mixta o no clara.
 *   6. Accionabilidad: con datos y pruebas, con datos sin pruebas o genérica; si es un patrón repetido o si ya
 *      contactó sin que se lo resolvieran.
 * Prioridad: seguridad alimentaria → gravedad → atribución → accionabilidad (la intensidad no ordena).
 */
import { norm } from './text'
import type { Comment } from './types'

export type NegTopic = 'producto' | 'entrega' | 'servicio' | 'plataforma' | 'precio'
export type Severity = 'S1' | 'S2' | 'S3' | 'S4'
export type Intensity = 'baja' | 'media' | 'alta'
export type Attribution = 'tienda' | 'plataforma' | 'reparto' | 'mixta' | 'no clara'
export type Actionability = 'datos y pruebas' | 'datos sin pruebas' | 'genérica'

export interface NegTag {
  topics: NegTopic[]
  /** seguridad alimentaria y qué la señala («moho», «malestar tras consumir»…) */
  safety: string | null
  severity: Severity
  /** por qué tiene esa gravedad */
  why: string
  intensity: Intensity
  attribution: Attribution
  action: Actionability
  /** «siempre falta…», «otra vez…» */
  pattern: boolean
  /** ya escribió o llamó y no se lo resolvieron */
  contacted: boolean
}

export const TOPIC_LABEL: Record<NegTopic, string> = { producto: 'Producto', entrega: 'Entrega', servicio: 'Servicio y posventa', plataforma: 'Plataforma', precio: 'Precio' }
export const SEVERITY_LABEL: Record<Severity, string> = { S1: 'S1 · Crítico', S2: 'S2 · Alto', S3: 'S3 · Medio', S4: 'S4 · Bajo' }
export const ATTR_LABEL: Record<Attribution, string> = { tienda: 'Culpa a la tienda', plataforma: 'Culpa a la plataforma', reparto: 'Culpa al reparto', mixta: 'Culpa a varios', 'no clara': 'Responsable no claro' }

/** Igual que en analysis.ts (reacciones + 2 por respuesta); aquí para no importar analysis desde normalize. */
const impactOf = (c: Pick<Comment, 'reactions' | 'repliesCount'>) => (c.reactions || 0) + 2 * (c.repliesCount || 0)
const B = (s: string) => new RegExp(`(^|[^\\p{L}])(${s})(?=$|[^\\p{L}])`, 'u')

/* ---------- 2. Seguridad alimentaria ---------- */
const SAFETY: [string, RegExp][] = [
  ['cuerpo extraño', B('(un|una|unos|unas|con|tenia|tenian|traia|traian|habia|encontre|encontramos|salio|salieron|lleno de|llena de|llenos de|llenas de) (pelo|pelos|insecto|insectos|cucaracha|cucarachas|gusano|gusanos|bicho|bichos|mosca|moscas|hormiga|hormigas|vidrio|vidrios|cristal|metal|alambre|plastico|piedra|piedras|tornillo)|gorgojo|gorgojos|gorgojad[oa]s?|agusanad[oa]s?')],
  ['moho o deterioro', B('moho|mohos[oa]s?|hongos|podrid[oa]s?|descompuest[oa]s?|rancio|rancia|rancios|rancias|en mal estado|echad[oa]s? a perder|se echo a perder|agri[oa]s?|cortad[oa] la leche|leche cortada|baboso|babosa|viscos[oa]s?')],
  ['olor o sabor anormal', B('malolient\\p{L}*|mal olor|olor (raro|feo|extrano|horrible|a podrido)|olia (mal|raro|feo)|apesta|apestaba|hiede|hedia|sabor (raro|extrano|feo|a podrido|amargo)|sabia (mal|raro|feo)')],
  ['envase hinchado o con fuga', B('(lata|latas|envase|envases|paquete|bolsa|pomo|pomos) (hinchad[oa]s?|inflad[oa]s?|abombad[oa]s?|rot[oa]s?|abiert[oa]s?|picad[oa]s?)|hinchad[oa]s?|abombad[oa]s?|se salia|derramad[oa]s?')],
  ['caducado', B('vencid[oa]s?|caducad[oa]s?|pasad[oa]s? de fecha|fecha (vencida|caducada|alterada|borrada|tachada|cambiada)|ya se vencio|a punto de vencer')],
  ['cadena de frío', B('descongelad[oa]s?|cadena de frio|llego (calient[e]|tibi[oa]|derretid[oa])|llegaron (calientes|tibi[oa]s|derretid[oa]s)|sin refrigera(r|cion)|hielo derretido|se descongelo|se descongelaron|derretid[oa]s?')],
  ['malestar tras consumir', B('intoxic\\p{L}*|diarrea|vomit\\p{L}*|me enferme|nos enfermamos|se enfermo|se enfermaron|dolor de (estomago|barriga|panza)|me cayo mal|nos cayo mal|me hizo dano|malestar|reaccion alergica|al hospital')],
  ['contaminación', B('contaminad[oa]s?|contaminacion|sucio|sucia|sucios|sucias|insalubre|antihigienic[oa]')],
]
/** Negado justo antes: «nada vencido», «sin moho», «ningún producto descongelado», «no llegó podrido». */
const NEGATED = /(^|[^\p{L}])(no|nada|ningun|ninguna|ninguno|sin|cero|ni|nunca)( [\p{L}]+){0,2} ?$/u
export function safetyOf(text: string): string | null {
  const t = norm(String(text || '').toLowerCase())
  for (const [why, rx] of SAFETY) {
    const g = new RegExp(rx.source, 'gu')
    for (const m of t.matchAll(g)) if (!NEGATED.test(t.slice(Math.max(0, m.index! - 30), m.index! + m[1].length))) return why
  }
  return null
}
/** Vivencia propia: «me llegó», «compré», «recibimos», «mi pedido»… (frente a una pregunta antes de comprar). */
const LIVED = B('me|nos|mi|mis|nuestro|nuestra|llego|llegaron|recibi|recibimos|compre|compramos|pedi|pedimos|traje|trajeron|abri|abrimos|comi|comimos|tome|probe')
/**
 * Seguridad alimentaria que convierte el comentario en negativo (filtro obligatorio): la señal no está negada y no es
 * una simple pregunta antes de comprar («¿el pollo llega descongelado?»).
 */
export function safetyComplaint(text: string): string | null {
  const why = safetyOf(text)
  if (!why) return null
  const t = norm(String(text || '').toLowerCase())
  return /\?/.test(text) && !LIVED.test(t) ? null : why
}

/* ---------- 1. Tema ---------- */
const TOPIC: [NegTopic, RegExp][] = [
  ['producto', B('sabor|olor|textura|color|apariencia|fresc[oa]s?|marchit[oa]s?|calidad|peso|pesa|pesaba|gramos|libras|kg|kilos?|cantidad|poquit[oa]|muy poco|menos de lo|no (es|era|coincide|se parece) (a |con )?(lo|la|el) (de la foto|que (pedi|compre|anuncian|sale))|no coincide|diferente a la foto|no era (lo|el|la) que|envase|envases|empaque|paquete|roto|rota|rotos|rotas|aplastad[oa]s?|crud[oa]s?|quemad[oa]s?|salad[oa]s?|duro|dura|insipid[oa]s?|pesim[oa]s? (producto|calidad)|mala calidad|producto|productos')],
  ['entrega', B('entrega|entregas|entregaron|entrego|envio|envios|llego|llegaron|llega|llegan|ha llegado|no llega|demor\\p{L}*|retras\\p{L}*|tard\\p{L}*|esperando|incomplet[oa]s?|falta|falto|faltaron|faltaba|faltaban|faltan|equivocad[oa]s?|me trajeron (otro|otra)|no (era|eran) (lo|los) que pedi|no pedi|mensajer[oa]s?|repartidor\\p{L}*|chofer|domicilio|estado del pedido|seguimiento del pedido')],
  ['servicio', B('atencion|atienden|atendio|no (responden|contestan|atienden|resuelven)|nadie (responde|contesta|atiende|resuelve)|reembolso|reembolsos|devolucion|devoluciones|devuelvan|devolver (el|mi) dinero|cupon|cupones|codigo de descuento|promocion|promociones|membresia|cancelaron|cancelado|cancelada|me cobraron|cobraron (dos|2) veces|cobro doble|doble cobro|cargo|cargos|whatsapp|servicio al cliente|atencion al cliente|grosero|grosera|maltrato')],
  ['plataforma', B('app|aplicacion|web|pagina|sitio|plataforma|no carga|se cae|se traba|error|no me deja|no deja (pagar|comprar|entrar)|pago (fallido|rechazado)|no (pasa|acepta|aceptan) (el pago|la tarjeta|mi tarjeta)|tarjeta|tarjetas|transferencia|pasarela|tropipay|zelle|paypal|borraron (mi|el) comentario|eliminaron (mi|el) comentario|resena|resenas|opinion borrada')],
  ['precio', B('precio|precios|car[oa]s?|carisim[oa]s?|cobran|cobrando|tasa|tasas|cargos ocultos|no vale la pena|no sale a cuenta|no compensa|abusiv[oa]s?|estafa de precio|combo (no vale|no sale|caro)|mas car[oa]')],
]

/* ---------- 5. Atribución que hace el cliente ---------- */
const BY_STORE = B('falta|falto|faltaron|faltaba|faltaban|faltan|incomplet[oa]s?|calidad|envase|empaque|fecha|vencid[oa]s?|caducad[oa]s?|cantidad|peso|gramos|libras|descripcion|foto|no coincide|mal estado|podrid[oa]s?|moho|producto|productos|la tienda|ustedes (venden|mandan|envian)')
const BY_PLATFORM = B('app|aplicacion|web|pagina|sitio|plataforma|pago|pagos|tarjeta|cupon|cupones|atencion|reembolso|devolucion|cobraron|cobro|cancelaron|no responden|no contestan|nadie (responde|contesta)|whatsapp|borraron|eliminaron|resena')
const BY_DELIVERY = B('mensajer[oa]s?|repartidor\\p{L}*|chofer|el muchacho|la muchacha|el que (entrega|reparte|trajo)|llego tarde|demor\\p{L}*|retras\\p{L}*|tard\\p{L}*|no ha llegado|no llega|todavia no|aun no|aplastad[oa]s?|derramad[oa]s?|rot[oa]s?|tiraron|lo dejaron|descongelad[oa]s?|derretid[oa]s?|lo manipul\\p{L}*')

/* ---------- 4. Intensidad ---------- */
const HIGH = B('ladr[oa]n\\p{L}*|estafa\\p{L}*|estafador\\p{L}*|fraude\\p{L}*|robo|robaron|nos roban|me robaron|sinverguenz\\p{L}*|descarad[oa]s?|basura|porqueria|mierda|asco|asquero\\p{L}*|verguenza|abusador\\p{L}*|no compren|no les compren|eviten|cuidado con|compartan|difundan|que todos sepan|boicot|denunci\\p{L}*|intoxic\\p{L}*|me enferme|al hospital|peligro\\p{L}*')
const MEDIUM = B('no vuelvo|no volvere|nunca mas|ultima vez|no (lo|la|los|se los) recomiendo|decepci\\p{L}*|pesim[oa]s?|horrible|terrible|fatal|indignad[oa]s?|molest[oa]s?|cansad[oa]s? de|harta|harto|que falta de respeto|falta de respeto|inaceptable|lamentable')
const ANGRY_E = /[😡😠🤬👎💩🤮]/u

/* ---------- 3. Gravedad ---------- */
const LEGAL = B('denunci\\p{L}*|demanda\\p{L}*|abogad[oa]s?|proteccion al consumidor|consumidor|tribunal|policia|reclamacion formal|ilegal|delito')
const SPREAD = B('no compres|compartan|difundan|que todos sepan|que se sepa|no compren|no les compren|eviten comprar|boicot|cuidado con (ellos|esta|este|kanasta)')
const MONEY = B('reembolso|reembolsos|devolucion|devuelvan|mi dinero|el dinero|me cobraron|cobraron (dos|2) veces|cobro doble|doble cobro|pague y|ya pague|pagado y|cobro|cargo|cargos|\\$\\s?\\d+|\\d+\\s?(usd|dolares|euros|eur|mlc|cup|pesos)')
const PREFERENCE = B('no me gusto|no me gusta|no me gustaron|no es de mi gusto|prefiero (el|la|los|las) otr[oa]s?|no me convence|esperaba mas')

/* ---------- 6. Accionabilidad ---------- */
const ORDER_DATA = B('pedido|orden|factura|ticket|recibo|numero de (pedido|orden)|#\\s?\\d{3,}|\\d{5,}|combo|lote|el dia \\d{1,2}|\\d{1,2} de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)|ayer|antier|el (lunes|martes|miercoles|jueves|viernes|sabado|domingo)|pollo|arroz|aceite|azucar|frijol\\p{L}*|carne|cerdo|picadillo|jamon|queso|leche|huevo\\p{L}*|salchich\\p{L}*|perrito\\p{L}*|refresco\\p{L}*|cerveza\\p{L}*|harina|pasta|spaguetti|espagueti|cafe|galleta\\p{L}*|detergente|jabon|aseo|pañal\\p{L}*|panal\\p{L}*|bistec|muslo\\p{L}*|lomo|chorizo|atun|sardina\\p{L}*|mayonesa|pure|tomate|malta|helado|yogur\\p{L}*|habana|pinar|artemisa|mayabeque|matanzas|cienfuegos|villa clara|sancti spiritus|ciego|camaguey|las tunas|holguin|granma|santiago|guantanamo|isla de la juventud')
const PATTERN = B('siempre|otra vez|de nuevo|nuevamente|cada vez|todas las veces|dos veces|tres veces|varias veces|ya van|ya es la (segunda|tercera)|como siempre|una vez mas|no es la primera vez')
const CONTACTED = B('ya (les )?(escribi|llame|reclame|avise|comunique|mande)|les (escribi|escribo|llame|mande|reclame)|escribi al|llame al|contacte|he escrito|he llamado|al whatsapp|por whatsapp|por privado|al privado|nadie (me )?(responde|contesta|resuelve)|no (me )?(responden|contestan|resuelven|han resuelto|dan respuesta)|sin respuesta')

/** Si el comentario trae fotos o vídeos (prueba). */
const hasEvidence = (c: Pick<Comment, 'attachments'>) => (c.attachments || []).some((a) => /photo|image|foto|imagen|video|sticker/i.test(a.type || '') && !/sticker|gif/i.test(a.type || ''))

/** Impacto a partir del cual una queja se puede difundir (reacciones + 2 por respuesta). */
export const VIRAL_IMPACT = 15

export function classifyNegative(c: Pick<Comment, 'text' | 'attachments' | 'reactions' | 'repliesCount'>): NegTag {
  const raw = String(c.text || '')
  // «me hace falta» es necesitar algo, no un pedido incompleto
  const t = norm(raw.toLowerCase()).replace(/(hace|hacen|hacia|hacer|hasen|tanta|mucha|que|por|de|la) falta/g, ' ')
  const safety = safetyOf(raw)
  const topics = TOPIC.filter(([, rx]) => rx.test(t)).map(([k]) => k)
  if (safety && !topics.includes('producto')) topics.unshift('producto')

  const store = BY_STORE.test(t) || !!safety, platform = BY_PLATFORM.test(t), delivery = BY_DELIVERY.test(t)
  const n = [store, platform, delivery].filter(Boolean).length
  const attribution: Attribution = n > 1 ? 'mixta' : store ? 'tienda' : platform ? 'plataforma' : delivery ? 'reparto' : 'no clara'

  const letters = raw.replace(/[^\p{L}]/gu, '')
  const shouting = letters.length >= 12 && letters === letters.toUpperCase()
  const intensity: Intensity = HIGH.test(t) || ANGRY_E.test(raw) || shouting || /!{3,}/.test(raw) ? 'alta' : MEDIUM.test(t) || /!{2}/.test(raw) ? 'media' : 'baja'

  const evidence = hasEvidence(c), data = ORDER_DATA.test(t)
  const action: Actionability = data && evidence ? 'datos y pruebas' : data || evidence ? 'datos sin pruebas' : 'genérica'
  const pattern = PATTERN.test(t), contacted = CONTACTED.test(t)

  const impact = impactOf(c)
  let severity: Severity, why: string
  if (safety) { severity = 'S1'; why = `seguridad alimentaria: ${safety}` }
  else if (LEGAL.test(t)) { severity = 'S1'; why = 'menciona denuncias o acciones legales' }
  else if (SPREAD.test(t) || impact >= VIRAL_IMPACT) { severity = 'S1'; why = SPREAD.test(t) ? 'pide a otros que no compren o que lo difundan' : 'mucha repercusión: se puede difundir' }
  else if (MONEY.test(t) && topics.length) { severity = 'S2'; why = 'hay dinero de por medio (cobros, reembolsos)' }
  else if (topics.length && (evidence || data || pattern || contacted)) { severity = 'S2'; why = evidence ? 'trae fotos o vídeos' : pattern ? 'es un problema que se repite' : contacted ? 'ya reclamó y no se lo resolvieron' : 'da datos concretos del pedido' }
  else if (topics.length && !(PREFERENCE.test(t) && topics.length === 1 && topics[0] === 'producto')) { severity = 'S3'; why = 'queja con causa identificable' }
  else { severity = 'S4'; why = PREFERENCE.test(t) ? 'preferencia de gusto, sin datos' : 'emoción o información insuficiente' }

  return { topics, safety, severity, why, intensity, attribution, action, pattern, contacted }
}

/* ---------- Prioridad: seguridad → gravedad → atribución → accionabilidad (y, a igualdad, el impacto) ---------- */
const SEV_RANK: Record<Severity, number> = { S1: 0, S2: 1, S3: 2, S4: 3 }
/** Lo que es responsabilidad directa de la marca primero; lo que no está claro, al final. */
const ATTR_RANK: Record<Attribution, number> = { tienda: 0, reparto: 1, plataforma: 2, mixta: 3, 'no clara': 4 }
const ACT_RANK: Record<Actionability, number> = { 'datos y pruebas': 0, 'datos sin pruebas': 1, 'genérica': 2 }
export function comparePriority(a: { tag: NegTag; impact: number }, b: { tag: NegTag; impact: number }) {
  return Number(!a.tag.safety) - Number(!b.tag.safety)
    || SEV_RANK[a.tag.severity] - SEV_RANK[b.tag.severity]
    || ATTR_RANK[a.tag.attribution] - ATTR_RANK[b.tag.attribution]
    || ACT_RANK[a.tag.action] - ACT_RANK[b.tag.action]
    || b.impact - a.impact
}

/** Recuento de los negativos por seguridad, gravedad y tema. */
export function negativeSummary(list: Comment[]) {
  const neg = list.filter((c) => !c.isTeam && c.sentiment === 'negativo' && c.text?.trim())
  const tags = neg.map((c) => classifyNegative(c))
  const by = <K extends string>(f: (t: NegTag) => K[]) => tags.reduce((m, t) => { f(t).forEach((k) => { m[k] = (m[k] || 0) + 1 }); return m }, {} as Partial<Record<K, number>>)
  return {
    total: neg.length,
    safety: tags.filter((t) => t.safety).length,
    severity: by((t) => [t.severity]),
    topics: by((t) => (t.topics.length ? t.topics : [])),
    attribution: by((t) => [t.attribution]),
  }
}
