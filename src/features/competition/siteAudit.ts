/**
 * Comparativa del sitio oficial de la marca con los de la competencia: diseño, estilo, productos, confianza y lo que
 * influye en que un internauta compre. La extensión mide la portada de cada sitio (señales del HTML, sin datos
 * personales) y aquí se puntúa cada aspecto y se deduce qué mejorar, con lo que hace la competencia como referencia.
 */

/** Señales de la portada de un sitio (las calcula la extensión, versión 2.3.7 o superior). */
export interface SiteAudit {
  url: string
  /** Tiempo de descarga de la portada (ms) y su peso (KB). */
  ms: number; kb: number
  https: boolean; mobile: boolean; lang: string
  title: string; description: boolean; ogImage: boolean; themeColor: string; favicon: boolean
  h1: string; h2: number
  images: number; /** % de imágenes con texto alternativo */ imgAlt: number; lazy: number; video: number
  /** Botones o enlaces de compra («Comprar», «Añadir al carrito», «Pedir»…). */
  cta: number; cart: boolean; search: boolean
  whatsapp: boolean; phone: boolean; email: boolean; chat: boolean
  social: string[]
  reviews: boolean; /** señales de confianza: garantía, devoluciones, pago seguro, condiciones, privacidad, preguntas frecuentes */ trust: number
  promo: boolean; newsletter: boolean; tracking: string[]
  /** Precios visibles en la portada. */
  prices: number
  platform: string; fonts: string[]; colors: string[]; words: number
  /** Para el comprador de fuera (extensión 2.7.4+): otros idiomas, selector de moneda, monedas, prefijos de teléfono, compra sin registro y enlaces de inicio de sesión. */
  dia?: { langs: string[]; en: boolean; currencySel: boolean; eur: boolean; usd: boolean; tel: string[]; guest: boolean; login: boolean; /** tipos de datos estructurados (2.7.5+) */ ld?: string[] }
}

/** La extensión mide los sitios desde la versión 2.3.7. */
export const SITE_AUDIT_VERSION = '2.3.7'
export function versionAtLeast(v: string | null | undefined, min = SITE_AUDIT_VERSION) {
  const a = String(v || '').split('.').map((x) => parseInt(x, 10) || 0), b = min.split('.').map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0) }
  return true
}

export type SiteDim = 'design' | 'catalog' | 'conversion' | 'trust' | 'reach'
export const SITE_DIMS: { id: SiteDim; label: string; hint: string }[] = [
  { id: 'design', label: 'Diseño y experiencia', hint: 'móvil, imágenes, velocidad, estructura' },
  { id: 'catalog', label: 'Productos y precios', hint: 'combos, precios visibles, buscador, carrito' },
  { id: 'conversion', label: 'Facilidad para comprar', hint: 'carrito, WhatsApp, contacto, ofertas' },
  { id: 'trust', label: 'Confianza', hint: 'reseñas, garantía, pago seguro, condiciones' },
  { id: 'reach', label: 'Visibilidad y marketing', hint: 'redes, vista al compartir, medición, boletín' },
]

const cap = (n: number) => Math.max(0, Math.min(100, Math.round(n)))

/** Puntuación 0–100 de cada aspecto. `combos`: combos con precio leídos en su sitio. */
export function scoreSite(a: SiteAudit, combos = 0): Record<SiteDim, number> {
  const fast = a.ms ? a.ms < 1500 : a.kb > 0 && a.kb < 900
  return {
    design: cap((a.mobile ? 30 : 0) + (a.images >= 6 ? 15 : a.images >= 2 ? 8 : 0) + (a.imgAlt >= 60 ? 10 : a.imgAlt >= 30 ? 5 : 0) + (a.h1 ? 10 : 0)
      + (fast ? 15 : a.ms && a.ms < 3000 ? 8 : 0) + (a.video ? 5 : 0) + (a.lazy ? 5 : 0) + (a.favicon ? 5 : 0) + (a.fonts.length || a.themeColor ? 5 : 0)),
    catalog: cap((a.prices >= 5 ? 30 : a.prices >= 1 ? 15 : 0) + (combos >= 6 ? 30 : combos >= 1 ? 15 : 0) + (a.search ? 15 : 0) + (a.cart ? 25 : 0)),
    conversion: cap((a.cta >= 3 ? 30 : a.cta >= 1 ? 15 : 0) + (a.cart ? 20 : 0) + (a.whatsapp ? 20 : 0) + (a.phone || a.email ? 10 : 0) + (a.chat ? 10 : 0) + (a.promo ? 10 : 0)),
    trust: cap((a.https ? 25 : 0) + (a.reviews ? 30 : 0) + Math.min(45, a.trust * 9)),
    reach: cap((a.title ? 10 : 0) + (a.description ? 15 : 0) + (a.ogImage ? 15 : 0) + Math.min(30, a.social.length * 10) + Math.min(20, a.tracking.length * 10) + (a.newsletter ? 10 : 0)),
  }
}
export const totalOf = (s: Record<SiteDim, number>) => Math.round(SITE_DIMS.reduce((t, d) => t + s[d.id], 0) / SITE_DIMS.length)

/** Estilo del sitio en pocas palabras: plataforma, tipografías y colores principales. */
export function styleOf(a: SiteAudit) {
  return [a.platform && `Hecho con ${a.platform}`, a.fonts.length ? `tipografía ${a.fonts.slice(0, 2).join(' y ')}` : '', a.colors.length ? `colores ${a.colors.slice(0, 3).join(', ')}` : '',
    a.images ? `${a.images} ${a.images === 1 ? 'imagen' : 'imágenes'}` : 'sin imágenes', a.video ? 'con vídeo' : ''].filter(Boolean).join(' · ')
}

export interface SiteRow { name: string; url: string; isBrand: boolean; scores: Record<SiteDim, number>; total: number; style: string; products: string; audit: SiteAudit }
export interface SiteCompare {
  rows: SiteRow[]
  /** Qué mejorar en el sitio de la marca, de lo que más influye en la venta a lo que menos. */
  improve: string[]
  /** En qué el sitio de la marca supera a la mayoría de la competencia. */
  strengths: string[]
  /** Ideas para influir en el internauta y vender más, tomadas de lo que hace la competencia o que nadie hace aún. */
  ideas: string[]
  /** Sin sitio de la marca medido (solo competencia). */
  noBrand: boolean
}

interface SiteIn { name: string; url?: string; audit?: SiteAudit | null; combos?: number }

/**
 * Compara el sitio de la marca con los de la competencia. Sin ningún sitio medido devuelve null (el informe dice que
 * hace falta una actualización con la extensión 2.3.7).
 */
export function compareSites(brand: SiteIn, rivals: SiteIn[]): SiteCompare | null {
  const toRow = (x: SiteIn, isBrand: boolean): SiteRow | null => {
    if (!x.audit) return null
    const scores = scoreSite(x.audit, x.combos || 0)
    return { name: x.name, url: x.audit.url || x.url || '', isBrand, scores, total: totalOf(scores), style: styleOf(x.audit), audit: x.audit,
      products: [x.combos ? `${x.combos} combo${x.combos === 1 ? '' : 's'} con precio` : '', x.audit.prices ? `${x.audit.prices} precio${x.audit.prices === 1 ? '' : 's'} en la portada` : 'sin precios en la portada'].filter(Boolean).join(' · ') }
  }
  const b = toRow(brand, true)
  const rs = rivals.map((x) => toRow(x, false)).filter((x): x is SiteRow => !!x).sort((x, y) => y.total - x.total)
  if (!b && !rs.length) return null
  const rows = b ? [b, ...rs] : rs
  const improve: string[] = [], strengths: string[] = [], ideas: string[] = []
  if (b) {
    const a = b.audit, n = rs.length
    const has = (f: (x: SiteAudit) => boolean) => rs.filter((r) => f(r.audit))
    const who = (list: SiteRow[]) => (n ? ` (lo ${list.length === 1 ? 'tiene' : 'tienen'} ${list.length} de ${n} competidores${list.length ? `: ${list.slice(0, 3).map((r) => r.name).join(', ')}` : ''})` : '')
    const gap = (cond: boolean, f: (x: SiteAudit) => boolean, txt: string, after = '') => { if (cond) improve.push(txt + who(has(f)) + after) }
    // de lo que más pesa en la compra a lo que menos
    gap(!a.mobile, (x) => x.mobile, 'Adaptar el sitio al teléfono: la mayoría de quienes envían combos compra desde el móvil y un sitio que no se adapta se abandona')
    // (los botones de compra no se recomiendan en el informe: la medición aún no es fiable)
    gap(!a.cart, (x) => x.cart, 'Carrito y pago en línea para comprar sin escribir a nadie (el internauta que tiene que preguntar a menudo no vuelve)')
    gap(a.prices < 3, (x) => x.prices >= 3, 'Mostrar los precios de los combos en la portada: el que compara precios se va al competidor que los enseña')
    gap(!a.whatsapp, (x) => x.whatsapp, 'Botón de WhatsApp siempre visible para resolver dudas antes de pagar')
    gap(!a.reviews, (x) => x.reviews, 'Reseñas y testimonios de clientes (mejor con foto de la entrega): son la prueba que más convence a quien compra a distancia')
    gap(a.trust < 3, (x) => x.trust >= 3, 'Hacer visible la confianza: garantía de entrega, qué pasa si no llega (devolución), pago seguro, condiciones y preguntas frecuentes')
    gap(!a.promo, (x) => x.promo, 'Ofertas a la vista (combo de la semana, envío gratis desde cierto importe, fechas señaladas) para dar un motivo para comprar hoy')
    const med = (xs: number[]) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : 0 }
    const rc = med(rivals.filter((r) => r.audit).map((r) => r.combos || 0))
    if ((brand.combos || 0) < rc) improve.push(`Ampliar el catálogo de combos con precio en el sitio: ${brand.combos || 0} frente a ${rc} de mediana en la competencia`)
    gap(!a.search && (brand.combos || 0) > 8, (x) => x.search, 'Buscador de productos para encontrar rápido un combo o un alimento')
    gap(!!a.ms && a.ms > 2500, (x) => !!x.ms && x.ms < 2500, `Acelerar la carga de la portada (tarda ${(a.ms / 1000).toFixed(1)} s): cada segundo de espera pierde compradores; comprimir imágenes y cargarlas al desplazarse`)
    gap(!a.ogImage || !a.description, (x) => x.ogImage && x.description, 'Imagen y descripción para cuando el enlace se comparte en Facebook o WhatsApp (hoy se ve sin foto o sin texto)')
    gap(!a.tracking.length, (x) => x.tracking.length > 0, 'Instalar el píxel de Meta y Google Analytics: medir qué se vende y volver a mostrar anuncios a quien visitó el sitio sin comprar')
    gap(a.social.length < 2, (x) => x.social.length >= 2, 'Enlazar las redes (Facebook, Instagram, Telegram) desde el sitio para que el visitante vea actividad reciente')
    gap(a.images > 0 && a.imgAlt < 50, (x) => x.imgAlt >= 50, 'Describir las imágenes (texto alternativo): ayuda a aparecer en Google Imágenes y a la accesibilidad')
    gap(!a.newsletter, (x) => x.newsletter, 'Captar correos o contactos (boletín, aviso de ofertas) para volver a vender a quien ya visitó el sitio')
    // fortalezas: lo que la marca tiene y la mayoría de la competencia no
    const most = (f: (x: SiteAudit) => boolean) => n > 0 && has(f).length < n / 2
    if (a.mobile && most((x) => x.mobile)) strengths.push('El sitio se adapta al teléfono y la mayoría de la competencia no')
    if (a.cart && most((x) => x.cart)) strengths.push('Se puede comprar en línea con carrito; la mayoría de la competencia no lo permite')
    if (a.reviews && most((x) => x.reviews)) strengths.push('Muestra reseñas o testimonios; la mayoría de la competencia no')
    if (a.whatsapp && most((x) => x.whatsapp)) strengths.push('Tiene WhatsApp a un toque; la mayoría de la competencia no')
    if (a.prices >= 3 && most((x) => x.prices >= 3)) strengths.push('Enseña los precios en la portada; la mayoría de la competencia no')
    if (a.trust >= 3 && most((x) => x.trust >= 3)) strengths.push('Da más señales de confianza (garantía, condiciones, pago seguro) que la mayoría')
    SITE_DIMS.forEach((d) => { const best = Math.max(0, ...rs.map((r) => r.scores[d.id])); if (n && b.scores[d.id] > best) strengths.push(`Mejor puntuación en ${d.label.toLowerCase()} (${b.scores[d.id]} frente a ${best} del mejor competidor)`) })
    // ideas: lo que funciona en la competencia o que nadie hace aún
    const leader = rs[0]
    if (leader && leader.total > b.total) ideas.push(`Tomar como referencia el sitio de ${leader.name} (${leader.total} puntos frente a ${b.total}): ${SITE_DIMS.filter((d) => leader.scores[d.id] - b.scores[d.id] >= 20).map((d) => d.label.toLowerCase()).join(', ') || 'es mejor en varios aspectos a la vez'}`)
    if (!a.video && !has((x) => x.video > 0).length) ideas.push('Nadie usa vídeo: un vídeo corto de una entrega real en la portada diferenciaría a la marca y genera confianza')
    if (!rs.some((r) => r.audit.reviews)) ideas.push('Nadie en la competencia muestra reseñas: ser el primero en enseñar opiniones y fotos de entregas es una ventaja clara')
    ideas.push('Destacar en la parte de arriba lo que decide la compra: plazo de entrega, provincias a las que llega y formas de pago, en una sola línea')
    ideas.push('Prueba social visible: número de pedidos entregados, fotos de familias recibiendo el combo, valoración media')
    if (!a.promo) ideas.push('Crear urgencia con honestidad: «combo de la semana», existencias limitadas o precio especial hasta una fecha')
  }
  return { rows, improve, strengths, ideas: ideas.slice(0, 5), noBrand: !b }
}
