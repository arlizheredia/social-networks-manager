/**
 * El sitio de la marca visto por la diáspora (quien compra desde fuera para su familia en Cuba).
 *
 * Fase 1 · Señales del sitio para el comprador de fuera (acceso sin registro, moneda y pago de su país, si le habla a él,
 *          confianza a distancia, cobertura y plazos, recompra y regalo, la fecha próxima, redes y velocidad), puntuación
 *          por aspecto frente a la competencia y lista de mejoras priorizada con el ejemplo de quien lo hace bien.
 * Fase 2 · Mapa de la diáspora (de dónde compran: moneda y pagos de la competencia, ciudades en publicaciones y
 *          comentarios, influencers, Google Analytics) y visibilidad en Google para sus búsquedas.
 * Fase 3 · Seguimiento de cada mejora (se marca sola como hecha cuando el sitio cambia) e importación del informe de
 *          Google Analytics por país para medir el interés real y el efecto de las mejoras.
 */
import { normL } from '@/features/comments/text'
import type { SitePage } from './brandsite'
import type { SeasonEvent } from './calendar'
import type { SiteAudit } from './siteAudit'
import type { Competitor } from './store'

const DAY = 864e5
const list = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1])

/* ================= Fase 1 · señales del sitio ================= */
export interface DiaSignals {
  at: number
  loginWall: boolean; prices: boolean; pricesHome: boolean; guest: boolean
  currencies: string[]; currencySel: boolean; pays: string[]
  countries: string[]; english: boolean; telIntl: string[]; whatsapp: boolean
  reviews: boolean; proof: boolean; tracking: boolean; refund: boolean; legal: boolean; faq: boolean
  municipality: boolean; plazo: boolean
  recipients: boolean; gift: boolean; referral: boolean
  seasonal: string
  social: boolean; pixel: boolean
  ms: number | null; mobile: boolean | null
  /** datos estructurados (schema.org) del sitio y página «sobre nosotros»: para que la IA de Google lo entienda y lo cite */
  ldTypes?: string[]; about?: boolean
}
const COUNTRY_RE: [RegExp, string][] = [
  [/(estados unidos|ee\.? ?uu|\busa\b|miami|hialeah|florida|tampa|houston|texas|las vegas|kentucky|new jersey|nueva york|new york)/, 'EE. UU.'],
  [/(espana|madrid|barcelona|valencia|sevilla|malaga|canarias|tenerife|bizum)/, 'España'],
  [/(mexico|cancun|monterrey|guadalajara)/, 'México'],
  [/(canada|toronto|montreal|quebec)/, 'Canadá'],
  [/(italia|alemania|francia|suiza|portugal|europa)/, 'Resto de Europa'],
]
const SEASON_RE = /(nochebuena|navidad|fin de ano|ano nuevo|reyes|dia de las madres|dia del padre|dia de los padres|san valentin|dia de los ninos|regreso a clases|black friday|accion de gracias)/
/** Señales del sitio para el comprador de fuera, de sus páginas leídas (portada, combos, preguntas frecuentes) y de la portada medida. */
export function diaSignals(pages: Pick<SitePage, 'url' | 'title' | 'text' | 'products' | 'ld'>[], audit: SiteAudit | null | undefined, payments: string[], combos: number, now = Date.now()): DiaSignals {
  const all = normL(pages.map((p) => `${p.title}\n${p.text}`).join('\n'))
  const home = normL(`${audit?.title || ''} ${audit?.h1 || ''} ${pages[0] ? pages[0].title + ' ' + pages[0].text.slice(0, 3000) : ''}`)
  const d = audit?.dia
  // catálogo detrás del inicio de sesión: al ir a sus combos u ofertas, el sitio manda a la página de entrar
  const loginWall = pages.some((p) => /\/(web\/)?login|\/signin|\/mi-cuenta|\/my-account|\/account\/login/i.test(p.url) && /redirect|return|next=|shop|tienda|combo|categor/i.test(decodeURIComponent(p.url))) && !combos
  const currencies = [...new Set([...(d?.usd || /(\$|usd)\s?\d|\d\s?(usd|\$)/.test(all) || payments.some((p) => /pago en usd/i.test(p)) ? ['USD'] : []), ...(d?.eur || /€\s?\d|\d\s?€|\beur\b/.test(all) || payments.some((p) => /pago en eur/i.test(p)) ? ['EUR'] : [])])]
  return {
    at: now,
    loginWall, prices: combos > 0 || (audit?.prices || 0) > 0, pricesHome: (audit?.prices || 0) > 0, guest: !!d?.guest || /(comprar como invitado|compra como invitado|sin registr|sin crear (una )?cuenta)/.test(all),
    currencies, currencySel: !!d?.currencySel || /(moneda|currency)\W{0,6}(\$|usd)\W{0,6}(€|eur)/.test(all), pays: payments.filter((p) => !/^pago en /i.test(p)),
    countries: COUNTRY_RE.filter(([re]) => re.test(home) || /desde (espana|estados unidos|ee\.? ?uu|miami|mexico|canada|europa)/.test(all) && re.test((all.match(/desde (espana|estados unidos|ee\.? ?uu|miami|mexico|canada|europa)/g) || []).join(' '))).map(([, c]) => c),
    english: !!d?.en || (d?.langs || []).includes('en'), telIntl: d?.tel || [...new Set([...all.matchAll(/\+\s?(1|34|52)[\s(-]?\d{2,3}/g)].map((m) => m[1]))],
    whatsapp: !!audit?.whatsapp || /whatsapp/.test(all),
    reviews: !!audit?.reviews || /(trustpilot|resenas|opiniones de (nuestros )?clientes|testimonios)/.test(all),
    proof: /(foto(s)? de (la )?entrega|evidencia de (la )?entrega|te enviamos (una )?foto|prueba de entrega|confirmacion (con|y) foto)/.test(all),
    tracking: /(seguimiento (de(l)? )?(tu |su )?pedido|rastrea(r)? (tu |su )?pedido|estado de (tu |su )?pedido|track(ing)? (your )?order)/.test(all),
    refund: /(devolucion|reembolso|garantia de entrega|te devolvemos)/.test(all),
    legal: /(\bllc\b|\binc\b|\bs\.?\s?l\.?\b|\bcorp\b|aviso legal|razon social|registrada en|empresa registrada|cif|nif|ein\b)/.test(all),
    faq: /(preguntas frecuentes|faq)/.test(all),
    municipality: /(elige|selecciona|escoge|indica) (tu |el )?(municipio|provincia|ubicacion|destino)|(municipios|lugares) (a los que|donde) (llegamos|entregamos)|cobertura por municipio/.test(all),
    plazo: /(entrega en|llega en|plazo de entrega|entregamos en)\s*(\d+|un|una|dos|tres|24|48|72)/.test(all) || /\d+\s*(a|-)\s*\d+\s*dias/.test(all),
    recipients: /(mis destinatarios|libreta de (direcciones|destinatarios)|guarda(r)? (tus |los )?destinatarios|repetir (el )?pedido|volver a pedir)/.test(all),
    gift: /(dedicatoria|mensaje (personal|de regalo|para tu familia)|tarjeta de regalo|nota de regalo)/.test(all),
    referral: /(referid|invita a un amigo|recomienda y gana|programa de referidos)/.test(all),
    seasonal: (home.match(SEASON_RE) || [])[0] || '',
    social: (audit?.social || []).length > 0, pixel: (audit?.tracking || []).length > 0,
    ms: audit?.ms ?? null, mobile: audit?.mobile ?? null,
    ldTypes: [...new Set([...(d?.ld || []), ...(pages.some((p) => (p.ld || []).length) ? ['Product'] : [])])],
    about: /(sobre nosotros|quienes somos|nuestra historia|acerca de nosotros|about us|nuestra empresa)/.test(all),
  }
}

export type DiaArea = 'Acceso' | 'Pago y moneda' | 'Le habla al comprador' | 'Confianza a distancia' | 'Cobertura y plazos' | 'Recompra y regalo' | 'Temporada' | 'Redes y medición' | 'Velocidad y móvil' | 'Visible para la IA de Google'
export const DIA_AREAS: DiaArea[] = ['Acceso', 'Pago y moneda', 'Le habla al comprador', 'Confianza a distancia', 'Cobertura y plazos', 'Recompra y regalo', 'Temporada', 'Redes y medición', 'Velocidad y móvil', 'Visible para la IA de Google']
type Level = 'alta' | 'media' | 'baja'
interface ItemDef { id: string; area: DiaArea; label: string; has: (s: DiaSignals) => boolean; impact: Level; effort: Level; action: string; country?: string; when?: 'campaign'; /** solo se ve al pagar o en la cuenta: puede que ya lo tenga (compruébalo) */ verify?: true }
/** Qué se revisa del sitio para el comprador de fuera (cada punto con su impacto, su esfuerzo y la acción). */
export const DIA_ITEMS: ItemDef[] = [
  { id: 'sin-login', area: 'Acceso', label: 'Catálogo y precios sin iniciar sesión', has: (s) => !s.loginWall, impact: 'alta', effort: 'baja', action: 'Abre el catálogo y los precios a todo el mundo; pide la cuenta solo al pagar. Quien llega desde un anuncio se va si le piden registrarse para ver precios.' },
  { id: 'precios', area: 'Acceso', label: 'Combos con precio visibles', has: (s) => s.prices, impact: 'alta', effort: 'baja', action: 'Publica tus combos con su precio, contenido y peso.' },
  { id: 'precios-portada', area: 'Acceso', label: 'Precios en la portada', has: (s) => s.pricesHome, impact: 'media', effort: 'baja', action: 'Pon en la portada 3 combos con su precio (básico, familiar y de la fecha próxima).' },
  { id: 'invitado', area: 'Acceso', label: 'Compra como invitado', has: (s) => s.guest, impact: 'media', effort: 'media', action: 'Permite comprar sin crear una cuenta (solo correo y teléfono).', verify: true },
  { id: 'eur', area: 'Pago y moneda', label: 'Precios en euros o selector de moneda', has: (s) => s.currencies.includes('EUR') || s.currencySel, impact: 'alta', effort: 'media', action: 'Muestra los precios en euros (o un selector USD/EUR) para quien compra desde España y Europa.', country: 'España' },
  { id: 'zelle', area: 'Pago y moneda', label: 'Zelle', has: (s) => s.pays.some((p) => /zelle/i.test(p)), impact: 'alta', effort: 'media', action: 'Acepta Zelle: es el pago más usado por la diáspora en EE. UU.', country: 'EE. UU.' },
  { id: 'bizum', area: 'Pago y moneda', label: 'Bizum o transferencia en euros', has: (s) => s.pays.some((p) => /bizum|transferencia/i.test(p)), impact: 'media', effort: 'media', action: 'Acepta Bizum o transferencia en euros para quien compra desde España.', country: 'España' },
  { id: 'paypal', area: 'Pago y moneda', label: 'PayPal', has: (s) => s.pays.some((p) => /paypal/i.test(p)), impact: 'media', effort: 'baja', action: 'Añade PayPal: da confianza a quien compra por primera vez desde cualquier país.' },
  { id: 'pais', area: 'Le habla al comprador', label: 'Nombra desde dónde se compra', has: (s) => s.countries.length > 0, impact: 'media', effort: 'baja', action: 'Di en el título y en la portada desde dónde se compra («Envía combos a tu familia en el oriente desde EE. UU. y España»).' },
  { id: 'ingles', area: 'Le habla al comprador', label: 'Versión en inglés', has: (s) => s.english, impact: 'media', effort: 'alta', action: 'Ofrece una versión en inglés: los hijos y nietos de cubanos también compran para la familia.', country: 'EE. UU.' },
  { id: 'tel-intl', area: 'Le habla al comprador', label: 'Teléfono o WhatsApp con prefijo de fuera', has: (s) => s.telIntl.some((t) => t === '1' || t === '34' || t === '52'), impact: 'media', effort: 'baja', action: 'Muestra un número de EE. UU. (+1) o de España (+34) para dudas: genera confianza y evita llamadas internacionales.' },
  { id: 'whatsapp', area: 'Le habla al comprador', label: 'WhatsApp visible', has: (s) => s.whatsapp, impact: 'alta', effort: 'baja', action: 'Pon un botón de WhatsApp visible en todas las páginas.' },
  { id: 'resenas', area: 'Confianza a distancia', label: 'Reseñas de clientes', has: (s) => s.reviews, impact: 'alta', effort: 'media', action: 'Muestra reseñas reales (Google, Trustpilot o testimonios con foto y nombre, con permiso).' },
  { id: 'prueba', area: 'Confianza a distancia', label: 'Foto de la entrega al comprador', has: (s) => s.proof, impact: 'alta', effort: 'baja', action: 'Promete y cumple: «te enviamos una foto de la entrega». Es lo que más tranquiliza a quien paga desde lejos.', verify: true },
  { id: 'seguimiento', area: 'Confianza a distancia', label: 'Seguimiento del pedido', has: (s) => s.tracking, impact: 'alta', effort: 'media', action: 'Añade una página de seguimiento del pedido (preparado, en camino, entregado).', verify: true },
  { id: 'garantia', area: 'Confianza a distancia', label: 'Garantía o devolución si no llega', has: (s) => s.refund, impact: 'media', effort: 'baja', action: 'Explica qué pasa si el pedido no llega: reenvío o devolución.' },
  { id: 'empresa', area: 'Confianza a distancia', label: 'Empresa registrada y datos legales', has: (s) => s.legal, impact: 'media', effort: 'baja', action: 'Muestra la empresa (LLC, S. L.…), su dirección y sus condiciones: el comprador quiere saber a quién paga.' },
  { id: 'faq', area: 'Confianza a distancia', label: 'Preguntas frecuentes', has: (s) => s.faq, impact: 'media', effort: 'baja', action: 'Publica preguntas frecuentes para el comprador: cómo pago desde mi país, cuándo llega, cómo sé que llegó, a qué municipios.' },
  { id: 'municipio', area: 'Cobertura y plazos', label: 'Buscador de municipio', has: (s) => s.municipality, impact: 'alta', effort: 'media', action: 'Deja elegir el municipio antes de comprar y muestra si se llega y en cuánto tiempo.' },
  { id: 'plazo', area: 'Cobertura y plazos', label: 'Plazo de entrega visible', has: (s) => s.plazo, impact: 'alta', effort: 'baja', action: 'Muestra el plazo de entrega por provincia junto al precio.' },
  { id: 'destinatarios', area: 'Recompra y regalo', label: 'Destinatarios guardados o repetir pedido', has: (s) => s.recipients, impact: 'media', effort: 'alta', action: 'Guarda los destinatarios y permite repetir el pedido en un clic: la diáspora envía cada mes a la misma familia.', verify: true },
  { id: 'dedicatoria', area: 'Recompra y regalo', label: 'Dedicatoria o mensaje de regalo', has: (s) => s.gift, impact: 'baja', effort: 'baja', action: 'Permite añadir una dedicatoria que se entrega con el combo.', verify: true },
  { id: 'referidos', area: 'Recompra y regalo', label: 'Programa de referidos', has: (s) => s.referral, impact: 'baja', effort: 'media', action: 'Premia al cliente que recomienda (descuento para los dos).' },
  { id: 'temporada', area: 'Temporada', label: 'La fecha próxima en la portada', has: (s) => !!s.seasonal, impact: 'alta', effort: 'baja', action: 'Pon en la portada el combo de la fecha próxima y el último día para pedir.', when: 'campaign' },
  { id: 'redes', area: 'Redes y medición', label: 'Enlaces a sus redes', has: (s) => s.social, impact: 'media', effort: 'baja', action: 'Enlaza tus redes desde el sitio: quien duda va a ver tus publicaciones y entregas.' },
  { id: 'pixel', area: 'Redes y medición', label: 'Analítica y píxel de anuncios', has: (s) => s.pixel, impact: 'media', effort: 'baja', action: 'Instala Google Analytics y el píxel de Meta para medir de dónde llegan y qué compran.' },
  { id: 'velocidad', area: 'Velocidad y móvil', label: 'Carga rápida (3 s o menos)', has: (s) => s.ms != null && s.ms <= 3000, impact: 'media', effort: 'media', action: 'Aligera la portada (imágenes optimizadas, menos scripts): se compra desde el móvil.' },
  // (lo que ayuda a que el modo IA de Google entienda el sitio y lo cite en sus respuestas; también a la búsqueda normal)
  { id: 'ia-producto', area: 'Visible para la IA de Google', label: 'Datos de producto para buscadores (schema.org)', has: (s) => !!s.ldTypes?.some((t) => /^(Product|Offer|AggregateOffer|ItemList)$/.test(t)), impact: 'media', effort: 'media', action: 'Marca cada combo con datos de producto (nombre, precio, moneda, disponibilidad): la IA de Google y la búsqueda los leen sin adivinar. En WooCommerce o Shopify suele bastar con activarlo.' },
  { id: 'ia-faq', area: 'Visible para la IA de Google', label: 'Preguntas frecuentes marcadas (FAQPage)', has: (s) => !!s.ldTypes?.includes('FAQPage'), impact: 'media', effort: 'baja', action: 'Publica las preguntas frecuentes del comprador (pago, plazo, municipios, garantía) con su marcado FAQPage: son las respuestas que la IA cita.' },
  { id: 'ia-empresa', area: 'Visible para la IA de Google', label: 'Datos de la empresa (Organization)', has: (s) => !!s.ldTypes?.some((t) => /^(Organization|LocalBusiness|OnlineStore|Store)$/.test(t)), impact: 'media', effort: 'baja', action: 'Añade los datos de la empresa (nombre, logo, redes, contacto) con su marcado Organization.' },
  { id: 'ia-sobre', area: 'Visible para la IA de Google', label: 'Página «Sobre nosotros»', has: (s) => !!s.about, impact: 'media', effort: 'baja', action: 'Cuenta quién está detrás, desde cuándo y cómo entregáis: la IA recomienda a quien explica con claridad quién es.' },
  { id: 'movil', area: 'Velocidad y móvil', label: 'Adaptado al móvil', has: (s) => s.mobile !== false, impact: 'alta', effort: 'media', action: 'Adapta el sitio al móvil.' },
]
const LV: Record<Level, number> = { alta: 3, media: 2, baja: 1 }

/* ================= Fase 2 · mapa de la diáspora ================= */
export interface DiaCountry { country: string; weight: number; sources: { competencia: number; textos: number; influencers: number; analytics: number } }
const CITY_RE: [RegExp, string][] = [
  [/\b(miami|hialeah|tampa|orlando|florida|houston|texas|las vegas|kentucky|new jersey|nueva york|new york|estados unidos|ee\.? ?uu)\b/g, 'EE. UU.'],
  [/\b(espana|madrid|barcelona|valencia|sevilla|malaga|canarias|tenerife)\b/g, 'España'],
  [/\b(mexico|cancun|monterrey|guadalajara)\b/g, 'México'],
  [/\b(canada|toronto|montreal)\b/g, 'Canadá'],
  [/\b(italia|alemania|francia|suiza|portugal)\b/g, 'Resto de Europa'],
]
/** De dónde compra la diáspora: moneda y pagos de la competencia, ciudades en publicaciones y comentarios, influencers y Google Analytics (lo que más pesa). */
export function diasporaMap(I: { comps: Pick<Competitor, 'payments' | 'combos' | 'dia'>[]; texts: string[]; influencers: string[]; analytics?: GaRow[] }): DiaCountry[] {
  const C = new Map<string, DiaCountry>()
  const add = (c: string, k: keyof DiaCountry['sources'], v: number) => { const x = C.get(c) || { country: c, weight: 0, sources: { competencia: 0, textos: 0, influencers: 0, analytics: 0 } }; x.sources[k] += v; C.set(c, x) }
  I.comps.forEach((c) => {
    const pays = c.payments.join(' ').toLowerCase(), cur = new Set((c.combos || []).map((x) => x.currency))
    if (cur.has('EUR') || /bizum|pago en eur/.test(pays) || c.dia?.countries.includes('España')) add('España', 'competencia', 1)
    if (/zelle|cashapp|venmo/.test(pays) || c.dia?.countries.includes('EE. UU.')) add('EE. UU.', 'competencia', 1)
    if (c.dia?.countries.includes('México') || cur.has('MXN')) add('México', 'competencia', 1)
  })
  const count = (t: string, k: 'textos' | 'influencers') => CITY_RE.forEach(([re, c]) => { const n = (normL(t).match(re) || []).length; if (n) add(c, k, Math.min(n, 3)) })
  I.texts.forEach((t) => count(t, 'textos'))
  I.influencers.forEach((t) => count(t, 'influencers'))
  // Google Analytics: visitas reales por país (sin Cuba: ahí está quien recibe)
  const ga = (I.analytics || []).filter((r) => r.country !== 'Cuba')
  const gaTotal = ga.reduce((a, r) => a + r.sessions, 0)
  ga.forEach((r) => { const c = gaCountry(r.country); if (c && gaTotal) add(c, 'analytics', r.sessions / gaTotal) })
  // peso: analítica real ×100 (si hay), competencia ×5, influencers ×2, textos ×1
  const raw = [...C.values()].map((x) => ({ ...x, weight: x.sources.analytics * 100 + x.sources.competencia * 5 + x.sources.influencers * 2 + x.sources.textos }))
  const tot = raw.reduce((a, x) => a + x.weight, 0) || 1
  return raw.map((x) => ({ ...x, weight: Math.round((x.weight / tot) * 100) })).filter((x) => x.weight > 0).sort((a, b) => b.weight - a.weight)
}

/** Búsquedas de la diáspora en Google (para ver si aparece el sitio de la marca): por país del comprador y por provincia. */
export function diasporaQueries(countries: string[], provs: readonly string[]) {
  const from: Record<string, string> = { 'EE. UU.': 'Estados Unidos', España: 'España', México: 'México', Canadá: 'Canadá', 'Resto de Europa': 'Europa' }
  const top = (countries.length ? countries : ['EE. UU.', 'España']).filter((c) => from[c]).slice(0, 2)
  return [
    ...top.map((c) => ({ q: `enviar comida a Cuba desde ${from[c]}`, country: c })),
    ...top.map((c) => ({ q: `combos de comida a Cuba desde ${from[c]}`, country: c })),
    ...provs.slice(0, 2).map((p) => ({ q: `enviar combos a ${p} Cuba`, country: '' })),
  ].slice(0, 6)
}
export interface SerpRow { q: string; country: string; brand: number | null; rivals: { name: string; pos: number }[]; top: string[] }
const dom = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }
/** Posición del sitio de la marca y de la competencia en cada búsqueda (1 = primero). */
export function serpRows(qs: { q: string; country: string }[], hits: { query: string; pos: number; url: string }[], brandUrl: string, comps: Pick<Competitor, 'name' | 'url'>[]): SerpRow[] {
  const bd = dom(brandUrl)
  return qs.map(({ q, country }) => {
    const h = hits.filter((x) => x.query === q).sort((a, b) => a.pos - b.pos)
    const posOf = (d: string) => { const i = h.findIndex((x) => d && (dom(x.url) === d || dom(x.url).endsWith('.' + d))); return i < 0 ? null : i + 1 }
    return { q, country, brand: posOf(bd), rivals: comps.map((c) => ({ name: c.name, pos: posOf(dom(c.url || '')) })).filter((x): x is { name: string; pos: number } => x.pos != null).sort((a, b) => a.pos - b.pos).slice(0, 5), top: [...new Set(h.map((x) => dom(x.url)))].slice(0, 3) }
  })
}

/* ---------- ¿Te recomienda la IA de Google? ---------- */
/** Preguntas que haría la diáspora al modo IA de Google (por su país y tus provincias). */
export function diasporaAiQuestions(countries: string[], provs: readonly string[]) {
  const from: Record<string, string> = { 'EE. UU.': 'Estados Unidos', España: 'España', México: 'México', Canadá: 'Canadá', 'Resto de Europa': 'Europa' }
  const top = (countries.length ? countries : ['EE. UU.', 'España']).filter((c) => from[c]).slice(0, 2)
  return [
    ...top.map((c) => ({ q: `¿Dónde puedo comprar combos de comida para enviar a mi familia en ${provs[0] || 'Cuba'} desde ${from[c]}?`, country: c })),
    { q: '¿Cuál es la mejor tienda online para enviar combos de comida al oriente de Cuba?', country: '' },
    ...(provs[1] ? [{ q: `¿Qué tienda online envía combos de comida a ${provs[1]}, Cuba, con entrega rápida?`, country: '' }] : []),
  ]
}
export interface AiRow { q: string; country: string; mode: 'ai' | 'normal'; brand: 'citado' | 'nombrado' | null; rivals: string[]; sources: string[] }
/** En cada respuesta del modo IA: si cita el sitio de la marca o la nombra, a qué competidores nombra o cita y sus fuentes. */
export function aiRows(qs: { q: string; country: string }[], hits: { query: string; url: string; mode?: string }[], answers: Record<string, string>, brand: { url: string; keys: string[] }, comps: Pick<Competitor, 'name' | 'url' | 'aliases'>[]): AiRow[] {
  const flat = (x: string) => normL(x).replace(/[^a-z0-9]/g, '')
  const bd = dom(brand.url), keys = brand.keys.map(flat).filter((k) => k.length >= 4)
  return qs.map(({ q, country }) => {
    const hs = hits.filter((h) => h.query === q), ans = flat(answers[q] || '')
    const doms = [...new Set(hs.map((h) => dom(h.url)).filter(Boolean))]
    const cites = (d: string) => !!d && doms.some((x) => x === d || x.endsWith('.' + d))
    return { q, country, mode: hs.some((h) => h.mode === 'ai') ? 'ai' : 'normal',
      brand: cites(bd) ? 'citado' : keys.some((k) => ans.includes(k)) ? 'nombrado' : null,
      rivals: comps.filter((c) => cites(dom(c.url || '')) || [c.name, ...(c.aliases || [])].map(flat).some((k) => k.length >= 5 && ans.includes(k))).map((c) => c.name).slice(0, 6),
      sources: doms.slice(0, 4) }
  })
}

/* ================= Fase 3 · Google Analytics y seguimiento ================= */
export interface GaRow { country: string; users: number; sessions: number; conversions: number; revenue: number }
export interface GaImport { at: number; from?: string; to?: string; file?: string; rows: GaRow[] }
const GA_COUNTRY: Record<string, string> = { 'united states': 'EE. UU.', 'estados unidos': 'EE. UU.', spain: 'España', espana: 'España', mexico: 'México', canada: 'Canadá', cuba: 'Cuba', italy: 'Resto de Europa', italia: 'Resto de Europa', germany: 'Resto de Europa', alemania: 'Resto de Europa', france: 'Resto de Europa', francia: 'Resto de Europa', switzerland: 'Resto de Europa', suiza: 'Resto de Europa', portugal: 'Resto de Europa', 'united kingdom': 'Resto de Europa', 'reino unido': 'Resto de Europa' }
export const gaCountry = (c: string) => GA_COUNTRY[normL(c)] || (/^(EE\. UU\.|España|México|Canadá|Cuba|Resto de Europa)$/.test(c) ? c : '')
const cells = (line: string, sep: string) => { const out: string[] = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur); cur = '' } else cur += ch } out.push(cur); return out.map((x) => x.trim()) }
const num = (x: string) => { const t = String(x || '').replace(/[^\d.,-]/g, ''); if (!t) return 0; if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) return +t.replace(/\./g, ''); const n = /,\d{1,2}$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, ''); return parseFloat(n) || 0 }
/**
 * Informe de Google Analytics 4 exportado en CSV (Informes › Usuario › Datos demográficos › País › Compartir › Descargar
 * CSV), en español o inglés. Devuelve las filas por país (usuarios, sesiones, conversiones o eventos clave, ingresos).
 */
export function parseGaCsv(text: string, file = ''): GaImport | null {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/)
  const meta = lines.filter((l) => l.startsWith('#')).join('\n')
  const ymd = (re: RegExp) => { const m = meta.match(re); return m ? `${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6, 8)}` : undefined }
  const rows = lines.filter((l) => l.trim() && !l.startsWith('#'))
  const hi = rows.findIndex((l) => /(^|[,;"\t])\s*"?(pa[ií]s|country)"?\s*([,;\t]|$)/i.test(l))
  if (hi < 0) return null
  const sep = [',', ';', '\t'].sort((a, b) => rows[hi].split(b).length - rows[hi].split(a).length)[0]
  const head = cells(rows[hi], sep).map((h) => normL(h.replace(/"/g, '')))
  const col = (re: RegExp) => head.findIndex((h) => re.test(h))
  const ci = col(/^(pais|country)$/), ui = col(/(usuarios|users)/), si = col(/(sesiones|sessions)/), ki = col(/(conversiones|conversions|eventos clave|key events|transacciones|transactions|compras|purchases)/), ri = col(/(ingresos|revenue)/)
  if (ci < 0 || (si < 0 && ui < 0)) return null
  const out: GaRow[] = []
  for (const l of rows.slice(hi + 1)) {
    const c = cells(l, sep)
    const name = (c[ci] || '').replace(/"/g, '').trim()
    if (!name || /^(total|totales|\(not set\)|grand total)$/i.test(name)) continue
    const country = gaCountry(name) || name
    const r = { country, users: ui >= 0 ? num(c[ui]) : 0, sessions: si >= 0 ? num(c[si]) : num(c[ui]), conversions: ki >= 0 ? num(c[ki]) : 0, revenue: ri >= 0 ? num(c[ri]) : 0 }
    const prev = out.find((x) => x.country === country)
    if (prev) { prev.users += r.users; prev.sessions += r.sessions; prev.conversions += r.conversions; prev.revenue += r.revenue } else out.push(r)
  }
  return out.length ? { at: Date.now(), from: ymd(/(?:start date|fecha de inicio)\s*:\s*(\d{8})/i), to: ymd(/(?:end date|fecha de finalizaci[oó]n|fecha de fin)\s*:\s*(\d{8})/i), file, rows: out.sort((a, b) => b.sessions - a.sessions) } : null
}

export interface SiteTask { id: string; label: string; area: DiaArea; action: string; createdAt: number; status: 'pendiente' | 'hecha' | 'descartada'; doneAt?: number; auto?: boolean }
/** Registra las mejoras pendientes como tareas y marca solas como hechas las que el sitio ya cumple (en la última lectura). */
export function trackSiteTasks(prev: SiteTask[], missing: { id: string; label: string; area: DiaArea; action: string }[], present: string[], now = Date.now()): SiteTask[] {
  const out = prev.map((t) => (t.status === 'pendiente' && present.includes(t.id) ? { ...t, status: 'hecha' as const, doneAt: now, auto: true } : t))
  missing.forEach((m) => { if (!out.some((t) => t.id === m.id && t.status !== 'hecha')) { const i = out.findIndex((t) => t.id === m.id); if (i < 0) out.push({ ...m, createdAt: now, status: 'pendiente' }); else if (out[i].status === 'hecha' && !present.includes(m.id)) out[i] = { ...out[i], status: 'pendiente', doneAt: undefined, auto: undefined } } })
  return out.slice(-60)
}

/* ================= el análisis completo para el informe ================= */
export interface DiasporaInfo {
  map: DiaCountry[]
  areas: { area: DiaArea; brand: number; median: number; best: { name: string; score: number; url: string } | null }[]
  score: { brand: number; median: number }
  checklist: { id: string; area: DiaArea; label: string; impact: Level; effort: Level; action: string; country?: string; verify?: true; share: number; examples: { name: string; url: string }[]; priority: number }[]
  texts: { h1: string; banner: string | null; faq: { q: string; a: string }[] }
  serp: { at: number; rows: SerpRow[] } | null
  /** ¿Te recomienda la IA de Google? (respuestas del modo IA a las preguntas de la diáspora) */
  ai: { at: number; rows: AiRow[] } | null
  analytics: { latest: GaImport; prev: GaImport | null; byCountry: { country: string; sessions: number; share: number; conv: number | null; change: number | null }[] } | null
  tasks: { done: SiteTask[]; pending: number }
  brandRead: boolean
}
const median = (l: number[]) => { const s = [...l].sort((a, b) => a - b); if (!s.length) return 0; const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2) }
export function buildDiaspora(I: {
  brand: string; brandUrl: string; brandDia: DiaSignals | null | undefined; brandPays: string[]; deliveryHours: number; provs: readonly string[]
  comps: Pick<Competitor, 'name' | 'url' | 'payments' | 'combos' | 'dia'>[]; texts: string[]; influencers: string[]
  events: SeasonEvent[]; serp?: { at: number; rows: SerpRow[] } | null; ai?: { at: number; rows: AiRow[] } | null; analytics?: GaImport[]; tasks?: SiteTask[]; now?: number
}): DiasporaInfo {
  const now = I.now ?? Date.now()
  const camp = I.events.find((e) => e.orderBy && e.daysLeft <= 35)
  const items = DIA_ITEMS.filter((x) => x.when !== 'campaign' || camp)
  const rivals = I.comps.filter((c) => c.dia)
  const ga = (I.analytics || []).slice().sort((a, b) => b.at - a.at)
  const map = diasporaMap({ comps: I.comps, texts: I.texts, influencers: I.influencers, analytics: ga[0]?.rows })
  const weightOf = (c?: string) => (c ? (map.find((x) => x.country === c)?.weight ?? 0) / 100 : 0.5)
  const areaScore = (s: DiaSignals, a: DiaArea) => { const l = items.filter((x) => x.area === a); const tot = l.reduce((k, x) => k + LV[x.impact], 0); return tot ? Math.round((100 * l.filter((x) => x.has(s)).reduce((k, x) => k + LV[x.impact], 0)) / tot) : 0 }
  const total = (s: DiaSignals) => { const tot = items.reduce((k, x) => k + LV[x.impact], 0); return Math.round((100 * items.filter((x) => x.has(s)).reduce((k, x) => k + LV[x.impact], 0)) / tot) }
  const B = I.brandDia
  const areas = DIA_AREAS.filter((a) => items.some((x) => x.area === a)).map((a) => {
    const rs = rivals.map((c) => ({ name: c.name, url: c.url || '', score: areaScore(c.dia!, a) })).sort((x, y) => y.score - x.score)
    return { area: a, brand: B ? areaScore(B, a) : 0, median: median(rs.map((x) => x.score)), best: rs[0] ? { name: rs[0].name, score: rs[0].score, url: rs[0].url } : null }
  })
  const checklist = items.filter((x) => !B || !x.has(B)).map((x) => {
    const have = rivals.filter((c) => x.has(c.dia!))
    const share = rivals.length ? Math.round((100 * have.length) / rivals.length) : 0
    return { id: x.id, area: x.area, label: x.label, impact: x.impact, effort: x.effort, action: x.action, ...(x.country ? { country: x.country } : {}), ...(x.verify ? { verify: true as const } : {}), share, examples: have.slice(0, 3).map((c) => ({ name: c.name, url: c.url || '' })),
      priority: Math.round(((LV[x.impact] * (x.country ? 0.5 + weightOf(x.country) * 1.5 : 1) * (1 + share / 100) * (x.verify ? 0.6 : 1)) / LV[x.effort]) * 100) / 100 }
  }).sort((a, b) => b.priority - a.priority)
  // textos para el sitio: título principal, banner de la fecha y preguntas frecuentes del comprador
  const from = map.filter((x) => x.weight >= 15).map((x) => x.country).slice(0, 2)
  const fromTxt = from.length ? list(from.map((c) => (c === 'EE. UU.' ? 'Estados Unidos' : c))) : 'donde estés'
  const pays = I.brandPays.filter((p) => !/^pago en /i.test(p))
  const h1 = `Envía combos de comida a tu familia en ${I.provs.length ? list([...I.provs]) : 'Cuba'} desde ${fromTxt}`
  const banner = camp ? `${camp.name}: pide antes del ${new Date(camp.orderBy!).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })} para que llegue a tiempo a tu familia.` : null
  const faq = [
    { q: `¿Cómo pago desde ${fromTxt}?`, a: pays.length ? `Con ${list(pays.slice(0, 5))}${from.includes('España') && !pays.some((p) => /bizum|transferencia/i.test(p)) ? '. (Aún sin Bizum ni transferencia en euros para España.)' : ''}.` : '[tus formas de pago]' },
    { q: '¿Cuándo llega?', a: I.deliveryHours ? `En ${I.deliveryHours <= 48 ? I.deliveryHours + ' horas' : Math.round(I.deliveryHours / 24) + ' días'} desde que confirmas el pedido.` : '[tu plazo de entrega por provincia]' },
    { q: '¿Cómo sé que llegó?', a: 'Te enviamos una foto de la entrega a tu familia (con su permiso) y el aviso por WhatsApp.' },
    { q: '¿A qué municipios llegan?', a: `A ${I.provs.length ? list([...I.provs]) : '[provincias]'}: elige el municipio antes de pagar y te decimos el plazo.` },
    { q: '¿Qué pasa si no llega?', a: '[tu garantía: reenvío o devolución]' },
  ]
  // Google Analytics: interés por país y cambio frente a la importación anterior
  const byCountry = ga[0] ? (() => {
    const tot = ga[0].rows.reduce((a, r) => a + r.sessions, 0) || 1
    return ga[0].rows.slice(0, 8).map((r) => { const p = ga[1]?.rows.find((x) => x.country === r.country); return { country: r.country, sessions: r.sessions, share: Math.round((100 * r.sessions) / tot), conv: r.sessions && r.conversions ? Math.round((1000 * r.conversions) / r.sessions) / 10 : null, change: p && p.sessions ? Math.round((100 * (r.sessions - p.sessions)) / p.sessions) : null } })
  })() : []
  const tasks = I.tasks || []
  return {
    map, areas, score: { brand: B ? total(B) : 0, median: median(rivals.map((c) => total(c.dia!))) }, checklist, texts: { h1, banner, faq },
    serp: I.serp || null, ai: I.ai || null, analytics: ga[0] ? { latest: ga[0], prev: ga[1] || null, byCountry } : null,
    tasks: { done: tasks.filter((t) => t.status === 'hecha' && t.doneAt && t.doneAt >= now - 90 * DAY), pending: tasks.filter((t) => t.status === 'pendiente').length },
    brandRead: !!B,
  }
}

/* ================= búsqueda en Google (una vez por semana) ================= */
/**
 * Busca en Google lo que busca la diáspora (por país y provincia) y anota la posición del sitio de la marca y de la
 * competencia. Una vez por semana (en modo pruebas, siempre); con unas pocas búsquedas para que Google no pida verificación.
 */
export async function runDiasporaSerp(onStep?: (s: string) => void, force = false) {
  const [{ useCompetition }, { useExtension, publisherCommand, publisherCommandRetry }, { usePlanOff }, { useInfluencers }, { aiReady }, { brandKeys }, { getPrefs }] = await Promise.all([import('./store'), import('@/features/extension/bridge'), import('./plan'), import('./influencers'), import('./googleMode'), import('@/features/comments/normalize'), import('@/features/comments/prefs')])
  const st = useCompetition.getState()
  const brandUrl = st.brand.urls?.[0] || ''
  if (!useExtension.getState().publisher || !brandUrl) return null
  if (!force && !usePlanOff.getState().off && st.diaSerp && Date.now() - st.diaSerp.at < 7 * DAY) return st.diaSerp
  const comps = st.competitors.filter((c) => c.status !== 'pendiente' && /^https?:/.test(c.url || ''))
  const map = diasporaMap({ comps, texts: (st.socialPosts?.posts || []).map((p) => p.text), influencers: useInfluencers.getState().list.filter((x) => x.diaspora).map((x) => `${x.bio || ''} ${x.evidence.map((e) => e.text).join(' ')}`), analytics: (st.analytics || []).slice().sort((a, b) => b.at - a.at)[0]?.rows })
  const qs = diasporaQueries(map.map((x) => x.country), st.provinces)
  // y las preguntas que haría al modo IA de Google (¿te recomienda?), si se puede usar
  const aq = aiReady() ? diasporaAiQuestions(map.map((x) => x.country), st.provinces) : []
  onStep?.(`Buscando en Google lo que busca la diáspora (${qs.length + aq.length} búsquedas${aq.length ? `, ${aq.length} en el modo IA` : ''})…`)
  const r = await publisherCommandRetry('search', { queries: [...qs.map((x) => x.q), ...aq.map((x) => x.q)], parallel: 1, pages: 1, max: 12, delay: [3000, 6000] }, 12 * 60_000, (m: string) => onStep?.(m), publisherCommand).catch(() => null)
  const hits = ((r?.results as { query: string; pos: number; url: string; mode?: string }[]) || [])
  if (!hits.length) return st.diaSerp || null
  // (las posiciones, solo de la búsqueda normal)
  const res = { at: Date.now(), rows: serpRows(qs, hits.filter((h) => h.mode !== 'ai'), brandUrl, comps) }
  const pr = getPrefs().report
  const ai = aq.length ? { at: Date.now(), rows: aiRows(aq, hits, (r?.answers as Record<string, string>) || {}, { url: brandUrl, keys: [pr.client || '', ...brandKeys()].filter(Boolean) }, comps) } : st.diaAi || null
  useCompetition.setState({ diaSerp: res, ...(ai ? { diaAi: ai } : {}) })
  return res
}
