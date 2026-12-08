/** HTML del informe de competencia (pantalla, Word, PDF y web) y del informe consolidado de varios informes. */
import { isFoodCombo } from './combos'
import { esc } from '@/lib/util'
import type { CompModel, Threat } from './analyze'
import type { SavedCompReport } from './store'
import { brandSummary } from './brandsite'
import { TOPIC_LABEL } from './faqParse'
import { SITE_DIMS } from './siteAudit'
import { checkAI } from '@/features/ai/guard'
import { refRegistry } from '@/lib/refs'
import { badge, callout, cover, kpiRow, rep, yesNo } from '@/lib/reportUi'

/* Referencias del informe que se está generando: cada dato de Internet lleva su llamada [n] a la lista final. */
let R = refRegistry()
let RM: CompModel | null = null
/** Llamadas a las fuentes de un competidor (su sitio, combos, anuncios, Telegram…). */
const citeComp = (name: string) => R.citeAll(RM?.webRefs?.competitors.find((c) => c.name === name)?.urls.slice(0, 1))
/** Llamadas al sitio de la marca y las páginas leídas. */
const citeBrand = (n = 1) => R.citeAll(RM?.webRefs?.brand.slice(0, Math.min(n, 1)))
/** Nombre de un competidor (o la marca) con sus llamadas, para una celda de tabla. */
const nameCell = (name: string, extra = '') => ({ html: esc(name) + esc(extra) + (RM && name === RM.brand ? citeBrand(1) : citeComp(name)) })
/** Llamada a una referencia (para funciones donde «R» es otra cosa). */
const citeRef = (url: string, title: string) => R.cite(url, title)
/** Enlace visible a una publicación («tiktok.com/@kanasta24/video/…»). */
const postLink = (url: string) => `<a href="${esc(url)}">${esc(url.replace(/^https?:\/\/(www\.|m\.)?/, '').replace(/\?.*$/, '').slice(0, 60))}${url.replace(/^https?:\/\/(www\.|m\.)?/, '').length > 60 ? '…' : ''}</a>`
/** Lista con elementos que ya traen HTML (llamadas a las referencias). */
/** Recomendaciones que ya no se incluyen en el informe (también en los informes guardados antes). */
const dropped = (x: string) => /botones de compra/i.test(x)
const ulHtml = (a: string[]) => (a.length ? '<ul>' + a.map((x) => `<li>${x}</li>`).join('') + '</ul>' : '')

/**
 * Secciones y apartados del informe que se pueden elegir al exportar (por grupos). Las fijas van siempre: portada,
 * resumen y, desde las propuestas de contenido, el final (contenidos, conclusiones, anexos y referencias). Los anexos
 * de una sección quitada tampoco van.
 */
export interface ReportPart { id: string; title: string; fixed?: boolean; children?: { id: string; title: string }[] }
export const REPORT_PARTS: ReportPart[] = [
  { id: 'portada', title: 'Portada e indicadores', fixed: true },
  { id: 'resumen', title: 'Resumen ejecutivo', fixed: true },
  { id: 'panorama', title: 'Panorama competitivo', children: [{ id: 'panorama.principales', title: 'Competidores principales' }, { id: 'panorama.otros', title: 'Otros competidores' }, { id: 'panorama.comparativa', title: 'Comparativa con la competencia' }] },
  { id: 'oferta', title: 'Oferta y precios', children: [{ id: 'oferta.combos', title: 'Combos de comida' }, { id: 'oferta.precios', title: 'Rango de precios publicados' }, { id: 'oferta.contenido', title: 'Qué llevan los combos y qué se pide' }] },
  { id: 'digital', title: 'Presencia digital', children: [{ id: 'digital.sitio', title: 'Sitio oficial frente a la competencia' }, { id: 'digital.anuncios', title: 'Publicidad y canales de Telegram' }, { id: 'digital.dinamicas', title: 'Dinámicas en redes sociales con más alcance' }, { id: 'digital.competidores', title: 'Contenidos, ofertas y comunidad de cada competidor' }, { id: 'digital.influencers', title: 'Influencers y competencia' }, { id: 'digital.diaspora', title: 'Tu sitio para la diáspora' }, { id: 'digital.faq', title: 'Preguntas frecuentes frente a la competencia' }] },
  { id: 'provincias', title: 'Consolidación por provincia' },
  { id: 'voz', title: 'La voz del cliente', children: [{ id: 'voz.competencia', title: 'Referencias a la competencia' }, { id: 'voz.gusta', title: 'Lo que les gusta de la marca' }, { id: 'voz.amenazas', title: 'Amenazas para la marca' }, { id: 'voz.recomendacion', title: 'Índice de recomendación (opiniones de Facebook)' }] },
  { id: 'oportunidades', title: 'Oportunidades y recomendaciones', children: [{ id: 'oportunidades.priorizadas', title: 'Oportunidades priorizadas' }, { id: 'oportunidades.recomendaciones', title: 'Recomendaciones y próximos pasos' }] },
  { id: 'contenidos', title: 'Propuestas de contenido', fixed: true },
  { id: 'conclusiones', title: 'Conclusiones', fixed: true },
  { id: 'anexos', title: 'Anexos (los de las secciones elegidas)', fixed: true },
  { id: 'referencias', title: 'Referencias y firma', fixed: true },
]
/** Lo que se puede quitar: los apartados de cada grupo, o el grupo si no tiene apartados. */
/** Índice de recomendación de las opiniones (reseñas) de la página de Facebook de la marca. */
export function brandRecBody(m: Pick<CompModel, 'brandRec' | 'brand' | 'rivalRec'>) {
  return brandRecOwn(m) + rivalRecBody(m)
}
const fxIdx = (v: number | null | undefined) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}`)
/** La marca frente a cada competidor (opiniones de sus páginas de Facebook) y de qué se quejan los clientes de la competencia. */
function rivalRecBody(m: Pick<CompModel, 'brandRec' | 'brand' | 'rivalRec'>) {
  const rv = m.rivalRec || []
  if (!rv.length) return ''
  const b = m.brandRec?.n ? m.brandRec : null
  const day = (t: number) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
  const rows: Cell[][] = [
    ...(b ? [[{ html: `<b>${esc(m.brand)}</b>` }, String(b.n), `${Math.round((b.pro / b.n) * 100)} %`, `${Math.round((b.det / b.n) * 100)} %`, { html: `<b>${fxIdx(b.index)}</b>` }, '—', b.whyDet.map((x) => x.name).join(', ') || '—'] as Cell[]] : []),
    ...rv.map((r) => [{ html: `<a href="${esc(r.url)}">${esc(r.name)}</a>${citeRef(r.url, `Opiniones de ${r.name} en Facebook (${day(r.at)})`)}` }, String(r.n), `${Math.round((r.pro / r.n) * 100)} %`, `${Math.round((r.det / r.n) * 100)} %`, { html: `<b>${fxIdx(r.index)}</b>` }, r.recent.n ? `${fxIdx(r.recent.index)} (${r.recent.n})` : '—', r.whyDet.map((x) => x.name).join(', ') || '—'] as Cell[]),
  ]
  const idx = rv.filter((r) => r.index != null).map((r) => r.index!)
  const avg = idx.length ? Math.round(idx.reduce((a, x) => a + x, 0) / idx.length) : null
  const pos = b && b.index != null && avg != null ? `<p>${esc(m.brand)} tiene un índice de <b>${fxIdx(b.index)}</b> frente a <b>${fxIdx(avg)}</b> de media en la competencia con opiniones leídas: ${b.index > avg + 5 ? 'sus clientes la recomiendan más que a la competencia.' : b.index < avg - 5 ? 'sus clientes la recomiendan menos que a la competencia; conviene recuperar a los insatisfechos y pedir la recomendación a los satisfechos.' : 'está a la par de la competencia.'}</p>` : ''
  // quejas de los clientes de la competencia: oportunidades para la marca
  const opp = rv.filter((r) => r.det > 0 && r.complaint).slice(0, 4).map((r) => `<p><b>${esc(r.name)}</b>${r.whyDet.length ? `: sus clientes se quejan sobre todo de ${esc(r.whyDet.map((x) => x.name).join(', '))}` : ''}.</p><blockquote>«${esc(r.complaint!.text)}» — ${esc(r.complaint!.author)}${r.complaint!.date ? ` (${esc(r.complaint!.date)})` : ''}</blockquote>`)
  return `<p><b>Frente a la competencia</b> (opiniones de sus páginas de Facebook; los últimos 90 días, entre paréntesis las reseñas de ese periodo):</p>`
    + table(['Página', 'Reseñas', 'Recomiendan', 'No recomiendan', 'Índice', 'Últimos 90 días', 'Lo que más critican'], rows, (i) => !!b && i === 0)
    + pos
    + (opp.length ? callout(`<p><b>Oportunidad:</b> lo que no les gusta a los clientes de la competencia es lo que ${esc(m.brand)} puede destacar si lo hace mejor.</p>${opp.join('')}`) : '')
}
function brandRecOwn(m: Pick<CompModel, 'brandRec' | 'brand'>) {
  const b = m.brandRec
  if (!b) return ''
  const day = (t: number) => (t ? new Date(t).toLocaleDateString('es', { dateStyle: 'long' }) : '')
  const src = `<a href="${esc(b.url)}">pestaña Opiniones de su página de Facebook</a>${citeRef(b.url, `Opiniones de ${m.brand} en Facebook`)}`
  if (!b.n) return b.error ? `<p>No se pudieron leer las opiniones de la ${src}: ${esc(b.error)}</p>` : ''
  const P = (x: number) => `${Math.round((x / b.n) * 100)} %`
  const fx = (v: number | null) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v}`)
  const q = (l: { author: string; text: string }[]) => l.map((x) => `<blockquote>«${esc(x.text)}» — ${esc(x.author)}</blockquote>`).join('')
  return `<p class="big"><b>${fx(b.index)}</b> ${b.level ? badge(b.level.label, b.level.tone) : ''}</p>`
    + `<p>De ${b.n} reseña${b.n === 1 ? '' : 's'} en la ${src}, ${b.pro} recomiendan la marca (${P(b.pro)}) y ${b.det} no la recomiendan o se quejan (${P(b.det)}); ${b.pas} la recomiendan con reparos. Índice = % de promotores − % de detractores (de −100 a +100).${b.readAt ? ` Leídas el ${day(b.readAt)}.` : ''}</p>`
    + (b.error ? `<p class="muted">La última lectura no se pudo completar (${esc(b.error)}): se usan las opiniones leídas antes.</p>` : '')
    + (b.trend.length ? table(['Mes', 'Reseñas', 'Recomiendan', 'No recomiendan', 'Índice'], b.trend.map((x) => [x.label, String(x.n), String(x.pro), String(x.det), { html: `<b>${fx(x.index)}</b>` }])) : '')
    + (b.whyPro.length || b.whyDet.length ? `<p>${b.whyPro.length ? `Lo que más destacan quienes la recomiendan: <b>${esc(b.whyPro.map((x) => x.name).join(', '))}</b>. ` : ''}${b.whyDet.length ? `Lo que más critican quienes no la recomiendan: <b>${esc(b.whyDet.map((x) => x.name).join(', '))}</b>.` : ''}</p>` : '')
    + (b.quotes.pro.length ? callout(q(b.quotes.pro), 'good') : '') + (b.quotes.det.length ? callout(q(b.quotes.det), 'bad') : '')
    + (b.toThank || b.toRecover ? callout(`<p><b>Para subirlo:</b> ${[b.toRecover ? `responder y resolver por privado ${b.toRecover} reseña${b.toRecover === 1 ? '' : 's'} negativa${b.toRecover === 1 ? '' : 's'} sin respuesta` : '', b.toThank ? `agradecer ${b.toThank} ${b.toThank === 1 ? 'recomendación' : 'recomendaciones'} sin respuesta` : ''].filter(Boolean).join(' y ')} (Comentarios › Resumen › Índice de recomendación), y pedir a los clientes satisfechos que dejen su recomendación en la página.</p>`) : '')
}

export const optionalIds = () => REPORT_PARTS.filter((p) => !p.fixed).flatMap((p) => (p.children ? p.children.map((c) => c.id) : [p.id]))
/** Anexos y los apartados de los que dependen: el anexo va si queda alguno de ellos. */
const ANNEX_OF: Record<string, string[]> = {
  'Precios detectados': ['oferta.combos', 'oferta.precios', 'oferta.contenido'],
  'Comparativo en terreno y digital': ['oportunidades.priorizadas'],
  'Sitios: estilo y productos': ['digital.sitio'],
  'Preguntas frecuentes para tu sitio (código FAQPage)': ['digital.faq'],
  'Consultas de cobertura en los comentarios': ['voz.competencia', 'voz.gusta', 'voz.amenazas'],
}
/* apartados con contenido en el informe que se está generando (para no ofrecer los que no saldrían) */
let PRESENT: Set<string> | null = null

/** Apartados con contenido en un informe (los demás se muestran atenuados al elegir qué exportar). */
export function compParts(m: CompModel): Set<string> {
  PRESENT = new Set()
  try { compHtml(m); return PRESENT } finally { PRESENT = null }
}

/** Título de todos los informes de competencia: «Informe de la competencia y redes sociales - <cliente/marca>». */
export const compTitle = (m: Pick<CompModel, 'brand'>) => `Informe de la competencia y redes sociales - ${m.brand}`
const join = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1])
const hrs = (h: number) => (h <= 48 ? `${h} h` : `${Math.round(h / 24)} días`)


const ul = (a: string[]) => (a.length ? '<ul>' + a.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : '')
type Cell = string | { html: string }
/** Precio mínimo y máximo de cada competidor (y moneda: no se comparan USD con CUP). */
export function priceRange(prices: CompModel['prices']) {
  const g = new Map<string, { competitor: string; n: number; min: CompModel['prices'][number]; max: CompModel['prices'][number] }>()
  const val = (p: CompModel['prices'][number]) => parseFloat(p.price.replace(',', '.')) || 0
  prices.forEach((p) => {
    const k = p.competitor + '|' + (p.price.split(' ').pop() || '')
    const x = g.get(k)
    if (!x) g.set(k, { competitor: p.competitor, n: 1, min: p, max: p })
    else { x.n++; if (val(p) < val(x.min)) x.min = p; if (val(p) > val(x.max)) x.max = p }
  })
  return [...g.values()]
}
/** Tabla del informe; «hl» marca las filas a destacar (la de la marca). */
const table = (head: string[], rows: Cell[][], hl?: (i: number) => boolean) => `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr${hl?.(i) ? ' class="hl"' : ''}>${r.map((c) => `<td>${typeof c === 'string' ? esc(c) : c.html}</td>`).join('')}</tr>`).join('')}</tbody></table>`
/** De dónde salió un combo: la página del sitio (enlace) o un precio guardado en la ficha. */
const comboSource = (url: string) => (/^https?:\/\//.test(url || '') ? { html: R.cite(url, 'Página de combos') + ` <a href="${esc(url)}">${esc(url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</a>` } : 'Precio guardado en la ficha')
const NET: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' }
const pendTag = (p?: boolean) => (p ? ' <i>(sin confirmar)</i>' : '')

/* ----------------------------------------------------------------------------------------------------------------
 * Cada apartado devuelve solo su contenido (sin título): el informe los numera según los que tengan datos, así no
 * quedan huecos en la numeración. Lo que es detalle (listas completas, tablas por competidor) va a los anexos.
 * ---------------------------------------------------------------------------------------------------------------- */

/** Comparativa de la marca con cada competidor (una fila por cada uno) y lo que dice el ecosistema de pago. */
function comparisonBody(m: CompModel) {
  const rows = m.comparison || []
  if (rows.length < 2) return ''
  const H = [`<p>${esc(m.brand)} frente a cada competidor, con los datos de su sitio, de Google y de los comentarios. «—»: dato no encontrado.</p>`,
    table(['', 'Provincias', 'Pagos', 'Zelle', 'Entrega', 'Combo desde', 'Reseñas', 'Combos leídos'], rows.map((r) => [
      nameCell(r.kind === 'marca' ? `${r.name} (marca)` : r.name, r.kind === 'por confirmar' ? ' (sin confirmar)' : ''), r.provinces ? `${r.provinces} de ${m.provinces.length}` : '—', r.payments.length ? r.payments.join(', ') : '—', yesNo(r.zelle), r.hours ? hrs(r.hours) : '—',
      r.minPrice ? `${r.minPrice.value} ${r.minPrice.currency}` : '—', r.rating != null ? `${r.rating}/5` : '—',
      // cuántos combos con precio se leyeron (antes solo «Sí/No»); los informes anteriores sin el dato, como antes
      r.combosRead != null ? (r.combosRead ? String(r.combosRead) : { html: '<span class="neg">0</span>' }) : yesNo(r.publicPrices),
    ]), (i) => rows[i].kind === 'marca')]
  if (m.payEco.zelle.length) H.push(`<p><b>Pagos:</b> ${m.payEco.zelle.length > 1 ? 'operar con Zelle es el estándar del mercado, no una ventaja' : 'Zelle aparece en la competencia directa'} (${esc(join(m.payEco.zelle))}).${m.payEco.brandHasZelle ? '' : ` ${esc(m.brand)} no lo comunica: queda fuera del primer filtro de decisión.`}</p>`)
  return H.join('\n')
}

/** Combos: el de entrada de la marca, el más barato de cada uno y su lectura. */
function combosBody(m: CompModel) {
  const C = m.combos
  if (!C) return ''
  const H: string[] = [C.total ? `<p>${C.total} combo${C.total === 1 ? '' : 's'} con precio publicados en los sitios de ${esc(m.brand)} y de la competencia que entrega en el oriente${C.scope ? ` (${esc(join(C.scope.provinces))})` : ''}.${C.avgWeight ? ` Peso medio de los que lo indican: <b>${C.avgWeight} lb</b>.` : ''}</p>`
    : '<p>No se encontraron combos con precio en los sitios leídos (algunos los muestran en imágenes o solo al pagar). Activa «Buscar en Internet» al actualizar el análisis y confirma los competidores principales para leer sus páginas de combos.</p>']
  const bEntry = C.cheapest.find((x) => x.kind === 'marca')
  if (bEntry) H.push(`<p>${badge('Combo de entrada de ' + m.brand, 'info')} «${esc(bEntry.combo.name)}», ${bEntry.combo.price} ${esc(bEntry.combo.currency)} · fuente: ${((s) => (typeof s === 'string' ? esc(s) : s.html))(comboSource(bEntry.combo.url))}</p>`)
  if (C.cheapest.length) H.push('<p><b>Combo más barato de cada uno</b></p>', table(['', 'Combo', 'Precio', 'Peso', 'Precio por libra', 'Contenido', 'Fuente'], C.cheapest.map((x) => [
    x.who + (x.kind === 'por confirmar' ? ' (sin confirmar)' : '') + (x.combos > 1 ? ` · ${x.combos} combos` : ''), x.combo.name + (isFoodCombo(x.combo) ? '' : ' (no es de comida)'), `${x.combo.price} ${x.combo.currency}`, x.combo.weightLb ? `${x.combo.weightLb} lb` : '—',
    x.combo.perLb != null ? `${x.combo.perLb} ${x.combo.currency}/lb` : '—', x.combo.items.length ? x.combo.items.map((i) => `${i.product}${i.qty ? ` ${i.qty} ${i.unit}` : ''}${i.brand ? ` (${i.brand})` : ''}`).join(', ') : '—',
    comboSource(x.combo.url),
  ]), (i) => C.cheapest[i].kind === 'marca'))
  // cambios de precio, combos nuevos y retirados (historial de cada lectura de su sitio)
  if (C.changes?.length) {
    const KIND = { sube: 'Sube', baja: 'Baja', nuevo: 'Nuevo', retirado: 'Retirado' } as const
    const rows = C.changes.flatMap((g) => g.list.slice(0, 8).map((x) => [g.who, x.name, KIND[x.kind],
      x.kind === 'sube' || x.kind === 'baja' ? `${x.from} → ${x.to} ${x.currency} (${x.to! > x.from! ? '+' : ''}${Math.round(((x.to! - x.from!) / x.from!) * 100)}%)` : `${x.to ?? x.from} ${x.currency}`, comboSource(x.url)]))
    H.push('<p><b>Cambios en los combos</b> <span class="muted">(últimos 30 días)</span></p>', table(['Competidor', 'Combo', 'Cambio', 'Precio', 'Fuente'], rows))
  }
  if (C.reading.length) H.push(callout('<b>Lectura</b>' + ul(C.reading)))
  return H.join('\n')
}
/** Precio más bajo y más alto que publica cada competidor (la lista completa va en los anexos). */
function pricesBody(m: CompModel) {
  if (!m.prices.length) return ''
  return [table(['Competidor', 'Precios', 'Mínimo', 'Máximo'], priceRange(m.prices).map((g) => [nameCell(g.competitor), String(g.n), `${g.min.price} (${g.min.product})`, g.n > 1 ? `${g.max.price} (${g.max.product})` : '—'])),
    `<p class="muted">${new Set(m.prices.map((p) => p.price.split(' ').pop())).size > 1 ? 'Por moneda. ' : ''}Lista completa (${m.prices.length} precio${m.prices.length === 1 ? '' : 's'}) en el anexo «Precios detectados».</p>`].join('\n')
}
/** Qué llevan los combos, qué se vende más y qué piden los clientes. */
function contentBody(m: CompModel) {
  const C = m.combos
  if (!C?.top.length && !C?.bestSellers.length && !C?.demanded.length) return ''
  const H: string[] = []
  if (C.top.length) H.push(table(['Producto', 'Combos que lo incluyen'], C.top.slice(0, 10).map((t) => [t.product, `${t.count} de ${C.total}`])))
  if (C.brands.length) H.push(`<p><b>Marcas más presentes:</b> ${esc(join(C.brands.slice(0, 8).map((b) => `${b.brand}${b.count > 1 ? ` (${b.count} combos)` : ''}`)))}.</p>`)
  if (C.bestSellers.length) H.push(`<p><b>Más vendidos o destacados:</b> ${esc(C.bestSellers.slice(0, 6).map((x) => `${x.who}, «${x.combo.name}» (${x.combo.price} ${x.combo.currency})`).join('; '))}.</p>`)
  if (C.demanded.length) H.push(`<p><b>Lo que más piden los clientes en los comentarios:</b> ${esc(join(C.demanded.slice(0, 8).map((d) => `${d.product.toLowerCase()} (${d.count})`)))}.</p>`)
  return H.join('\n')
}

/** Sitio oficial de la marca frente a los de la competencia: puntuación, puntos fuertes y qué mejorar. */
function sitesBody(m: CompModel) {
  const S = m.siteCompare
  if (!S) return m.brandSite?.urls?.length || (m.comparison || []).length
    ? `<p class="muted">Este informe no tiene la medición de los sitios: se hace al pulsar <b>Actualizar</b> con la búsqueda en Internet activada y la extensión de Chrome (versión 2.3.7 o superior).</p>` : ''
  const H = [`<p>Portada de cada sitio puntuada de 0 a 100 en lo que influye en que un internauta compre (${esc(SITE_DIMS.map((d) => d.label.toLowerCase()).join(', '))}).${S.noBrand ? ` No se pudo medir el sitio de ${esc(m.brand)}: solo se compara la competencia.` : ''} Estilo y productos de cada sitio, en los anexos.</p>`,
    table(['Sitio', ...SITE_DIMS.map((d) => d.label), 'Total'], S.rows.map((r) => [{ html: esc(r.isBrand ? `${r.name} (marca)` : r.name) + R.cite(r.url, `Sitio de ${r.name}`) }, ...SITE_DIMS.map((d) => String(r.scores[d.id])), String(r.total)]))]
  if (S.strengths.length) H.push(`<p><b>Puntos fuertes del sitio de ${esc(m.brand)}:</b> ${esc(S.strengths.join('; '))}.</p>`)
  const imp = S.improve.filter((x) => !dropped(x))
  if (imp.length) H.push(`<p><b>Qué mejorar para vender más</b> (de más a menos influyente)</p>`, '<ol>' + imp.map((x) => `<li>${esc(x)}.</li>`).join('') + '</ol>')
  else if (!S.noBrand) H.push(`<p>El sitio de ${esc(m.brand)} cubre todo lo que se mide; mantenerlo actualizado con combos, precios y reseñas recientes.</p>`)
  if (S.ideas.length) H.push('<p><b>Ideas para influir en el internauta</b></p>', ul(S.ideas))
  return H.join('\n')
}
function sitesAnnex(m: CompModel) {
  const S = m.siteCompare
  if (!S) return ''
  return table(['Sitio', 'Estilo', 'Productos', 'Lo que tiene'], S.rows.map((r) => {
    const a = r.audit
    const has = [a.mobile && 'versión móvil', a.cart && 'carrito', a.whatsapp && 'WhatsApp', a.chat && 'chat', a.reviews && 'reseñas', a.promo && 'ofertas', a.search && 'buscador', a.social.length ? `redes: ${a.social.join(', ')}` : '', a.tracking.length ? a.tracking.join(', ') : ''].filter(Boolean).join(' · ')
    return [r.name, r.style || '—', r.products, has || '—']
  }))
}
/** Publicidad activa (Biblioteca de anuncios de Meta) y canales de Telegram. */
function adsBody(m: CompModel) {
  if (!m.adsTg?.ads.length && !m.adsTg?.telegram.length) return ''
  const H: string[] = []
  if (m.adsTg.ads.length) H.push('<p>Anuncios activos en Facebook e Instagram (Biblioteca de anuncios de Meta): quién invierte ahora en captar clientes y con qué ofertas.</p>',
    table(['Competidor', 'Anuncios activos', 'Circulando desde', 'Oferta anunciada'], m.adsTg.ads.map((a) => [{ html: esc(a.name) + R.citeAll(m.webRefs?.competitors.find((c) => c.name === a.name)?.urls.filter((u) => /facebook\.com\/ads/.test(u.url))) }, String(a.active), a.since || '—', a.prices || a.sample.slice(0, 140) || '—'])))
  if (m.adsTg.telegram.length) H.push('<p>Canales públicos de Telegram con catálogo y precios.</p>',
    table(['Competidor', 'Canal', 'Combos publicados', 'Precios'], m.adsTg.telegram.map((t) => [t.name, { html: esc(t.channel) + R.cite(t.url, `Canal de Telegram de ${t.name}: ${t.channel}`) }, String(t.combos || '—'), t.prices || '—'])))
  return H.join('\n')
}
/** Dinámicas de la competencia en redes con más alcance y sus publicaciones con más impacto. */
function dynamicsBody(m: CompModel) {
  const S = m.socialStudy
  if (!S) return ''
  const H = [`<p>Publicaciones (fotos, textos y álbumes) y reels recientes de las cuentas de cada competidor y de otros negocios parecidos a ${esc(m.brand)} en Facebook, Instagram y TikTok (${S.sources.accounts ?? 0} publicaciones leídas), clasificadas por su dinámica. Solo cuentan las del enfoque de ${esc(m.brand)}: combos, comida, ayuda a la familia, envíos de alimentos y compra y venta de artículos${S.sources.offTopic ? ` (se dejaron fuera ${S.sources.offTopic} de otros temas, como recargas, viajes o trámites)` : ''}. Se ordenan por <b>interacción visible</b>: reacciones + 2 × comentarios + 3 × compartidos, el dato público que tienen todos los formatos (el alcance real solo lo ve cada página).</p>`]
  if (!S.dynamics.length) {
    H.push(`<p class="muted">No se pudieron leer publicaciones de la competencia${S.error ? `: ${esc(S.error)}` : ''}. Se leen al actualizar el análisis con la búsqueda en Internet (extensión de Chrome y sesiones de Facebook, Instagram y TikTok abiertas en el navegador).</p>`)
    return H.join('\n')
  }
  H.push(table(['Dinámica', 'Publicaciones', 'Interacción media', 'Máxima'], S.dynamics.map((d) => [d.label, String(d.posts), String(d.avgReach), String(d.maxReach)])))
  if (S.formats && S.formats.length > 1) H.push(`<p><b>Por formato:</b> ${esc(S.formats.map((f) => `${f.label.toLowerCase()}, ${f.avg} de interacción media (${f.n})`).join('; '))}.</p>`)
  if (S.takeaways.length) H.push('<p><b>Lectura</b></p>', ul(S.takeaways))
  if (S.referents?.length) H.push('<p><b>Referentes del sector</b> (negocios parecidos que venden solo por redes; no son competidores con ficha)</p>',
    table(['Negocio', 'Red', 'Publicaciones leídas', 'Interacción media', 'Lo que mejor le funciona'], S.referents.map((r) => [{ html: esc(r.name) + R.cite(r.url, `${r.name} en ${NET[r.network]}`) }, NET[r.network], String(r.posts), String(r.avgEng), r.bestDynamic || '—'])))
  // publicaciones con más impacto: por competidor, las de los últimos 30 días que más superan la media de su cuenta
  const hl = S.byCompetitor.filter((c) => c.content.highlights?.length)
  if (hl.length) {
    const day = (t: number | null) => (t ? new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '—')
    const x = (r: number | null) => (r == null ? '—' : `×${String(r).replace('.', ',')}`)
    // primero los competidores con la publicación que más supera lo habitual
    const sorted = [...hl].sort((a, b) => (b.content.highlights![0].ratio ?? -1) - (a.content.highlights![0].ratio ?? -1) || b.content.highlights![0].engagement - a.content.highlights![0].engagement)
    H.push('<p><b>Publicaciones y reels con más impacto por competidor</b> (últimos 30 días)</p>',
      '<p class="muted">Impacto relativo: cuántas veces supera la interacción habitual de su propia cuenta en esa red (la mediana; ×2 = el doble de lo habitual), así se comparan negocios grandes y pequeños; y su interacción por cada 1 000 seguidores. «Destacada»: dos o más veces lo habitual.</p>')
    sorted.forEach((c) => {
      const r = c.content.recent
      H.push(`<p class="lead"><b>${esc(c.name)}</b>${pendTag(c.pending)}${citeComp(c.name)}${r?.n ? ` <span class="muted">· ${r.n} publicaci${r.n === 1 ? 'ón analizada' : 'ones analizadas'}${r.since ? ` desde el ${esc(day(r.since))}` : ''}</span>` : ''}</p>`,
        c.content.lesson ? `<p>${esc(c.content.lesson)}</p>` : '',
        table(['Publicación', 'Interacción', 'Frente a lo habitual', 'Por qué funcionó', 'Texto'], c.content.highlights!.map((h) => [
          `${day(h.postedAt)} · ${NET[h.network]} · ${h.format === 'reel' ? 'reel o vídeo' : 'publicación'}`,
          h.metrics || String(h.engagement),
          { html: `${esc(x(h.ratio))}${(h.ratio ?? 0) >= 2 ? ' ' + badge('Destacada', 'good') : ''}${h.per1k != null ? `<br><span class="muted">${esc(String(h.per1k).replace('.', ','))} por cada 1 000 seguidores</span>` : ''}` },
          h.why.join(', ') || '—',
          { html: `${h.text ? `«${esc(h.text.slice(0, 90))}${h.text.length > 90 ? '…' : ''}»` : '<span class="muted">Sin texto (no se pudo leer su descripción)</span>'}<br>${postLink(h.url)}` },
        ])))
    })
  } else {
    if (S.top.length) {
      // por competidor (primero el de la publicación con más impacto) y, dentro de cada uno, por red: Facebook,
      // Instagram y TikTok, de más a menos actividad
      const ORDER = ['facebook', 'instagram', 'tiktok'], best = new Map<string, number>()
      // las con más actividad de cada competidor (con su fecha) y las del sector (hasta 10 por red)
      const all = [...S.byCompetitor.flatMap((c) => (c.content.top || []).map((p) => ({ ...p, who: c.name }))), ...S.top.map((p) => ({ ...p, postedAt: null as number | null }))]
      const seen = new Set<string>()
      const pool = all.filter((p) => !seen.has(p.url) && !!seen.add(p.url))
      // impacto: interacción (reacciones + comentarios + compartidos); los informes guardados antes, por alcance
      const eng = (p: { engagement?: number; reach: number }) => p.engagement ?? p.reach
      pool.forEach((p) => best.set(p.who, Math.max(best.get(p.who) || 0, eng(p))))
      const rows = pool.sort((a, b) => (best.get(b.who)! - best.get(a.who)!) || a.who.localeCompare(b.who) || ORDER.indexOf(a.network) - ORDER.indexOf(b.network) || eng(b) - eng(a))
      H.push('<p><b>Publicaciones y reels con más impacto por competidor</b> ordenadas por red: primero las que combinan más reacciones y comentarios</p>', table(['Competidor', 'Red', 'Fecha', 'Actividad', 'Dinámica', 'Publicación'], rows.map((p, i) => [
        i && rows[i - 1].who === p.who ? '' : { html: `${esc(p.who)}${pendTag((m.socialStudy?.byCompetitor || []).some((c) => c.name === p.who && c.pending))}` },
        i && rows[i - 1].who === p.who && rows[i - 1].network === p.network ? '' : NET[p.network], p.postedAt ? new Date(p.postedAt).toLocaleDateString('es', { timeZone: 'UTC' }) : '—', p.metrics, p.dynamics.join(', ') || '—',
        { html: `${esc(p.text.slice(0, 100) || 'Sin texto')}<br>${postLink(p.url)}` }])))
    }
  }
  return H.join('\n')
}
/** Contenidos, ofertas y comunidad: una fila por competidor (sus publicaciones, en los anexos). */
function byCompetitorBody(m: CompModel) {
  const S = m.socialStudy
  if (!S?.byCompetitor.length) return ''
  const n = (x: number) => x.toLocaleString('es')
  return [table(['Competidor', 'Redes y seguidores', 'Contenidos', 'Ofertas', 'Comunidad'], S.byCompetitor.map((c) => {
    const k = c.content, o = c.offers, cm = c.community
    return [
      { html: esc(c.name) + pendTag(c.pending) + citeComp(c.name) },
      { html: c.profiles.length ? c.profiles.map((p) => `${esc(NET[p.network])}${p.followers != null ? ': ' + esc(n(p.followers)) : ''}`).join('<br>') : 'Sin perfiles encontrados' },
      { html: (k.read?.all || k.posts) ? [
        k.read ? `${k.read.all} publicaci${k.read.all === 1 ? 'ón leída' : 'ones leídas'}${k.perWeek ? ` · unas ${String(k.perWeek).replace('.', ',')} por semana` : ''}<br><span class="muted">${k.read.onTopic} sobre combos, envíos o venta de artículos${k.read.noText ? ` · ${k.read.noText} sin texto` : ''}${k.read.all - k.read.onTopic - k.read.noText > 0 ? ` · ${k.read.all - k.read.onTopic - k.read.noText} de otros temas` : ''}</span>`
          : `${k.posts} publicaci${k.posts === 1 ? 'ón leída' : 'ones leídas'}${k.perWeek ? ` · unas ${String(k.perWeek).replace('.', ',')} por semana` : ''}`,
        k.formats?.length ? esc(k.formats.map((f) => `${f.label.toLowerCase().replace(/ \(.*\)/, '')}: ${f.n}`).join(', ')) + (k.bestFormat ? `; rinden más los ${esc(k.bestFormat.toLowerCase().replace(/ \(.*\)/, ''))}` : '') : '',
        k.bestDynamic ? `le funciona mejor: ${esc(k.bestDynamic.label.toLowerCase())}` : k.dynamics.length ? esc(k.dynamics.slice(0, 2).map((x) => x.label.toLowerCase()).join(', ')) : '',
        
      ].filter(Boolean).join('<br>') : c.profiles.length ? 'Sin publicaciones leídas' : '—' },
      { html: [
        o.social ? (o.social.n ? `${o.social.n} de ${o.social.of} publicaciones con oferta${o.social.types.length ? ` (${esc(o.social.types.join(', '))})` : ''}${o.social.prices.length ? `<br>precios anunciados: ${esc(o.social.prices.join(', '))}` : ''}` : `sin ofertas en sus ${o.social.of} publicaciones leídas`) : '',
        o.combos ? `${o.combos} combos en su sitio` : '', o.ads ? `${o.ads} anuncio${o.ads === 1 ? '' : 's'} activo${o.ads === 1 ? '' : 's'}` : '', o.telegram ? 'Telegram' : '',
      ].filter(Boolean).join('<br>') || '—' },
      { html: [
        cm.avgEng != null ? `${n(cm.avgEng)} de interacción media` : '', cm.avgComments != null ? `${n(cm.avgComments)} comentarios por publicación` : '',
        cm.per1k != null ? `${String(cm.per1k).replace('.', ',')} interacciones por cada 1 000 seguidores` : '',
        cm.comments ? `en tus seguimientos: ${cm.comments} comentarios (${cm.pos} a favor, ${cm.neg} en contra, ${cm.questions} preguntas); ${cm.replies ? `la página responde (${cm.replies})` : 'la página no responde'}` : '',
      ].filter(Boolean).join('<br>') || '—' },
    ]
  })), '<p class="muted">Contenidos y ofertas: de sus publicaciones y reels recientes en Facebook, Instagram y TikTok (la frecuencia es aproximada, por las fechas de lo leído). Ofertas: publicaciones con precio, descuento, envío gratis, sorteo o combo nuevo. Comunidad: interacción en sus propias publicaciones y, si sigues publicaciones suyas en Seguimientos, el tono de los comentarios y si la página responde.</p>'].join('\n')
}
/** Comparativo en terreno y digital (detalle, en los anexos). */
function fieldDigitalAnnex(m: CompModel) {
  const F = m.fieldDigital
  if (!F || F.rows.length < 2) return ''
  const H = [`<p><b>En terreno</b>: lo que se entrega y cómo (combos y precios, cobertura, plazo, pago contra entrega, reputación). <b>Digital</b>: cómo se vende y se comunica en Internet (anuncios, Telegram, sitio web, pagos a distancia, canales de compra).</p>`]
  ;(['Ofertas', 'Servicio', 'Contenido'] as const).forEach((a) => H.push(`<p><b>${a}</b></p>`, table(['', 'En terreno', 'Digital'], F.rows.map((r) => [r.isBrand ? `${r.name} (marca)` : r.name, r.cells[`${a}|Terreno`], r.cells[`${a}|Digital`]]))))
  return H.join('\n')
}
/** Notas sobre el alcance de los datos (qué quedó fuera y por qué). */
function dataNotes(m: CompModel) {
  const L: string[] = [...m.annexes.map(esc)]
  if (m.webInfo?.found.length || m.webInfo?.refreshed.length) L.push(esc(`Búsqueda en Internet: ${m.webInfo.found.length} sitio${m.webInfo.found.length === 1 ? '' : 's'} nuevo${m.webInfo.found.length === 1 ? '' : 's'}${m.webInfo.refreshed.length ? `; fichas actualizadas desde su sitio: ${join(m.webInfo.refreshed)}` : ''}.`))
  if (m.webPending?.length) L.push('Competidores sin confirmar (incluidos en el informe con esa marca): ' + m.webPending.map((w) => `${esc(w.name)}${R.cite(w.url, `Sitio de ${w.name}`) || citeComp(w.name)}${w.why ? ` (${esc(w.why.replace(/\.$/, ''))})` : ''}`).join('; ') + '.')
  if (m.noPresence?.length) L.push(esc(`Fuera del informe por no tener presencia identificada en ninguna provincia: ${join(m.noPresence.slice(0, 10))}${m.noPresence.length > 10 ? '…' : ''}. Si entregan en alguna, indícalo en su ficha.`))
  if (m.detected.length) L.push(esc(`Mencionados en comentarios sin ficha: ${m.detected.map((d) => `${d.name} (${d.n})`).join(', ')}.`))
  const g = m.siteGaps
  if (g) {
    if (!g.brandUrl) L.push(esc(`No se conoce el sitio de ${m.brand}: indícalo en Competidores › Tu marca.`))
    else if (!g.brandMeasured) L.push(esc(`El sitio de ${m.brand} aún no se ha medido.`))
    if (g.noUrl.length) L.push(esc(`Sin dirección web en su ficha (sitio no comparado): ${join(g.noUrl)}.`))
    if (g.notMeasured.length) L.push(esc(`Con sitio pero aún sin medir: ${join(g.notMeasured)}.`))
  }
  if (m.socialStudy?.dynamics.length) L.push('Alcance de una publicación: reproducciones o, si no las hay, me gusta y reacciones + 2 × comentarios + 3 × compartidos.')
  return ulHtml(L)
}

/** Propuesta de contenidos para el posicionamiento regional por red social (con las publicaciones listas para Facebook). */
/** Publicaciones listas (con su red, el mejor momento y en qué se basa). */
const readyHtml = (m: CompModel) => m.proposals.map((p, i) => `<p><b>${i + 1}. ${esc(p.title)}.</b>${p.network ? ` <span class="muted">${esc(p.network)}${p.when ? ` · ${esc(p.when)}` : ''}</span>` : ''}<br>Texto sugerido: ${esc(p.text).replace(/\n/g, '<br>')}</p><p class="muted">Objetivo: ${esc(p.goal)}${p.basis ? ` · Por qué: ${esc(p.basis)}` : ''}</p>`)
function regionalBody(m: CompModel, h4: (t: string) => string) {
  const G = m.regional, K = m.contentPlan
  if (!G) return readyHtml(m).join('\n')
  const H: string[] = [`<p>Estrategia semanal por red social para posicionar a ${esc(m.brand)} en ${esc(join(m.provinces))}, de acuerdo al momento en Cuba, a las fechas próximas y a lo que de verdad funciona en el sector.</p>`]
  // el contexto del mes en Cuba va primero: todo lo demás se adapta a él
  if (K?.month) H.push(h4(`Contexto de ${K.month.name} en Cuba`), callout(`<p>${esc(K.month.themes.map((t) => t[0].toUpperCase() + t.slice(1)).join('. '))}.</p>${K.month.products.length ? `<p><b>Lo que más ayuda a las familias ahora:</b> ${esc(join(K.month.products))}.</p>` : ''}${K.month.cautions.length ? `<p class="muted">Cuidado: ${esc(K.month.cautions.join('; '))}.</p>` : ''}`))
  H.push(h4('Mensaje central'), callout(`<p>${esc(G.message)}</p>`))
  if (K?.advantages.length || K?.fixes.length) H.push(table(['', 'Qué', 'Frente a la competencia / qué hacer'], [
    ...(K?.advantages || []).map((a) => ['Destacar', a.claim[0].toUpperCase() + a.claim.slice(1), a.vs]),
    ...(K?.fixes || []).map((f) => [{ html: '<b>A corregir</b>' }, f.issue, f.action]),
  ]))
  if (K?.works.length) H.push(h4('Qué funciona en el sector'), `<p>Cada dinámica, por su interacción frente a lo habitual de cada cuenta (×1 = lo normal de esa cuenta; con 3 publicaciones o más).</p>`,
    table(['Dinámica', 'Publicaciones', 'Rendimiento', `${m.brand}`, 'Mejor ejemplo'], K.works.map((w) => [w.label, String(w.posts), `×${String(w.lift).replace('.', ',')}`,
      w.brandPosts ? `${w.brandPosts} (×${String(w.brandLift).replace('.', ',')})` : 'no lo hace',
      w.example ? { html: `${esc(w.example.who)}${w.example.metrics ? ` · ${esc(w.example.metrics)}` : ''}${citeRef(w.example.url, `Publicación de ${w.example.who}`)}<br>«${esc(w.example.text)}»` } : '—'])))
  if (K?.works.length && K.works.every((w) => w.lift >= 0.9 && w.lift <= 1.1)) H.push(`<p class="muted">Con las publicaciones leídas hasta ahora ninguna dinámica destaca sobre las demás: el orden se afinará a medida que se lean más (de la competencia y de ${esc(m.brand)}).</p>`)
  if (!K?.works.length) H.push(h4('Qué funciona en el sector'), '<p class="muted">Aún no hay suficientes publicaciones del sector sobre combos y envíos (3 o más por dinámica, de 2 cuentas o más) para saber qué funciona: las ideas siguen el contexto del mes y las fechas próximas.</p>')
  if (K?.formats.length) H.push(`<p class="muted">Formatos: ${K.formats.map((f) => `${f.format === 'reel' ? 'reels y vídeos' : 'fotos y textos'} ×${String(f.lift).replace('.', ',')} (${f.posts})`).join(' · ')}.</p>`)
  if (K?.baseline) H.push(h4(`${m.brand} en redes`), `<p>${K.baseline.posts} publicaci${K.baseline.posts === 1 ? 'ón leída' : 'ones leídas'}${K.baseline.median != null ? ` · interacción típica: ${K.baseline.median}` : ''}. ${esc(K.baseline.notes.join(' '))}</p>`)
  else H.push(`<p class="muted">Aún no se leen las redes de ${esc(m.brand)}: añade sus cuentas en Competencia › Tu marca › Sus redes para comparar su contenido con el de la competencia y medir estas propuestas.</p>`)
  if (K?.times.length) H.push(h4('Mejor momento para publicar (hora de Cuba)'), table(['Red', 'Mejor día', 'Mejor franja'], K.times.map((t) => [t.network, t.day ? `${t.day} (×${String(t.dayLift).replace('.', ',')})` : '—', t.slot ? `${t.slot} (×${String(t.slotLift).replace('.', ',')})` : '—'])))
  // fechas y eventos próximos: las dinámicas van con el momento (Navidad, Fin de año, Día de las Madres…)
  const SE = m.seasonal || []
  if (SE.length) {
    const day = (t: number) => new Date(t).toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })
    H.push(h4('Fechas y eventos próximos'), `<p>Fechas de los próximos 60 días en Cuba y en la diáspora, con el último día para pedir (según el plazo de entrega de ${esc(m.brand)}) e ideas con las dinámicas que mejor funcionan. Empieza a publicar desde la fecha indicada.</p>`,
      table(['Fecha', 'Faltan', 'Publicar desde', 'Último día para pedir', 'Ideas', 'Lo que ya publica el sector'], SE.map((e) => [
        { html: `<b>${esc(e.name)}</b><br>${esc(day(e.date))}` }, `${e.daysLeft} día${e.daysLeft === 1 ? '' : 's'}`, e.startAt <= Date.now() + 864e5 ? 'Ya' : day(e.startAt), e.orderBy ? day(e.orderBy) : '—',
        { html: '<ul>' + e.ideas.map((x) => `<li>${esc(x)}</li>`).join('') + `</ul><span class="muted">Dinámicas: ${esc(e.dynamics.join(', ').toLowerCase())}</span>` },
        { html: e.examples.length ? e.examples.map((x) => `${esc(x.who)} (${esc(NET[x.network] || x.network)})${x.metrics ? ` · ${esc(x.metrics)}` : ''}${citeRef(x.url, `Publicación de ${x.who}`)}<br>«${esc(x.text.slice(0, 90))}»`).join('<br>') : '<span class="muted">Aún no hay publicaciones sobre esta fecha</span>' },
      ])))
    const next = SE.find((e) => e.orderBy && e.daysLeft <= 35)
    if (next) H.push(callout(`<p class="kicker">Próxima campaña</p><p class="big">${esc(next.name)} en ${next.daysLeft} días: último día para pedir el ${esc(day(next.orderBy!))}.</p>`))
  }
  // cada red en una línea (objetivo, formatos, frecuencia) y después, por provincia, las ideas de cada red
  H.push(h4('Por red social'), table(['Red', 'Objetivo', 'Formatos', 'Frecuencia'], G.networks.map((n) => [{ html: `<b>${esc(n.network)}</b>` }, n.goal, n.formats.join('; '), n.frequency])))
  const provs = [...new Set(G.networks.flatMap((n) => n.ideas.map((x) => x.province)))]
  provs.forEach((p) => {
    H.push(h4(p), table(['Red', 'Ideas de publicaciones y reels'], G.networks.map((n) => {
      const x = n.ideas.find((i) => i.province === p)
      return [{ html: `<b>${esc(n.network)}</b>` }, !x ? '—' : x.examples?.length
        ? { html: '<ul>' + x.examples.slice(0, 5).map((e) => `<li><b>${esc(e.format)}</b> · ${esc(e.title)}. <span class="muted">${esc(e.copy)}</span></li>`).join('') + '</ul>' }
        : x.text]
    })))
  })
  H.push(h4('Calendario de la semana'), table(['Día', 'Red', 'Contenido'], G.calendar.map((c) => [c.day, c.network, c.content])))
  if (m.proposals.length) H.push(h4('Publicaciones listas'), ...readyHtml(m))
  // seguimiento: cómo funcionaron las propuestas que la marca publicó
  if (K?.results.length) H.push(h4('Cómo funcionaron las propuestas anteriores'), table(['Propuesta', 'Resultado', 'Frente a lo habitual de la marca'], K.results.map((r) => [
    { html: esc(r.title) + (r.url ? citeRef(r.url, r.title) : '') }, r.metrics || '—', r.lift != null ? `×${String(r.lift).replace('.', ',')}${r.lift >= 1.2 ? ' (funcionó: repetir)' : r.lift < 0.8 ? ' (por debajo: cambiar el enfoque)' : ''}` : 'sin datos aún'])))
  return H.join('\n')
}
/** El sitio de la marca visto por la diáspora: de dónde compran, qué le falta al sitio, textos, Google y Google Analytics. */
/** Preguntas frecuentes frente a la competencia: temas que responde cada uno, sus políticas, lo que preguntan los clientes y las que se proponen. */
function faqBody(m: CompModel) {
  const F = m.faq
  if (!F) return ''
  const H: string[] = []
  const b = F.rows[0], others = F.rows.slice(1)
  const link = (r: { url: string; name: string }) => (r.url ? R.cite(r.url, `Preguntas frecuentes de ${r.name}`) : '')
  H.push(`<p>${b.n ? `El sitio de ${esc(m.brand)} responde ${b.n} preguntas frecuentes${link(b)}.` : `No se encontró una página de preguntas frecuentes en el sitio de ${esc(m.brand)}.`} ${others.length ? `Se leyeron las de ${others.length} competidor${others.length === 1 ? '' : 'es'}.` : 'Aún no se han leído las de la competencia.'}</p>`)
  if (F.topics.length && others.length) {
    const cols = F.rows.slice(0, 7)
    H.push('<p class="muted">Temas que responde cada sitio en sus preguntas frecuentes (✓) y temas que no responde (—).</p>' + table(['Tema', ...cols.map((r) => r.name)], F.topics.map((t) => [TOPIC_LABEL[t], ...cols.map((r) => (r.topics[t] ? '✓' : '—'))]), (i) => !b.topics[F.topics[i]] && cols.slice(1).some((r) => r.topics[F.topics[i]])))
  }
  if (F.missing.length) H.push(`<p><b>Lo que la competencia responde y tu sitio no:</b></p>` + ul(F.missing.map((x) => `${TOPIC_LABEL[x.topic]}: ${x.by.join(', ')}`)))
  const pol = others.filter((r) => r.facts.length)
  if (pol.length) H.push('<p><b>Lo que dicen sus respuestas</b> (datos y políticas):</p>' + ulHtml(pol.map((r) => `<b>${esc(r.name)}</b>${link(r)}: ${esc(r.facts.slice(0, 6).join(' · '))}`)))
  if (F.demand.length) H.push('<p><b>Lo que preguntan los clientes</b> (comentarios con pregunta y «Más preguntas» de Google):</p>' + table(['Tema', 'Comentarios', 'Google', 'Ejemplo'], F.demand.slice(0, 8).map((d) => [TOPIC_LABEL[d.topic], String(d.comments || '—'), String(d.google || '—'), d.examples[0] ? `«${d.examples[0]}»` : '—'])))
  if (F.recommended.length) H.push(`<p><b>Preguntas frecuentes que se proponen para tu sitio</b> (las que preguntan los clientes o responde la competencia y tu sitio no; «[Completar]» si falta el dato):</p><ol>` + F.recommended.map((r) => `<li><b>${esc(r.q)}</b> ${esc(r.a)} <span class="muted">(${esc(r.why)})</span></li>`).join('') + '</ol>')
  if (F.jsonLd) H.push(`<p class="muted">El código FAQPage para que Google y su IA entiendan tus preguntas frecuentes está en los anexos.</p>`)
  return H.join('')
}

function diasporaBody(m: CompModel) {
  const D = m.diaspora
  if (!D) return ''
  const H: string[] = [`<p>Quien compra un combo suele vivir fuera de Cuba y decide en el sitio de ${esc(m.brand)}: si puede ver precios sin registrarse, pagar como en su país, confiar en que llegará y sentir que el sitio le habla a él. Esta sección mide el sitio con sus ojos, frente a la competencia.</p>`]
  if (D.map.length) H.push('<p><b>De dónde compra la diáspora</b></p>', table(['País', 'Peso', 'De dónde sale el dato'], D.map.map((x) => [x.country, `${x.weight} %`,
    [x.sources.analytics ? `Google Analytics (${Math.round(x.sources.analytics * 100)} % de las visitas de fuera)` : '', x.sources.competencia ? `${x.sources.competencia} competidor${x.sources.competencia === 1 ? '' : 'es'} vende${x.sources.competencia === 1 ? '' : 'n'} para ese país (moneda o pago)` : '', x.sources.influencers ? 'influencers de la diáspora' : '', x.sources.textos ? 'publicaciones y comentarios que lo nombran' : ''].filter(Boolean).join(' · ')])))
  if (!D.brandRead) H.push(`<p class="muted">Aún no se ha medido el sitio de ${esc(m.brand)} para el comprador de fuera: indica tu sitio en Competencia › Tu marca y actualiza con búsqueda en Internet.</p>`)
  else {
    H.push(`<p><b>Puntuación para la diáspora:</b> ${esc(m.brand)} ${D.score.brand}/100 · mediana de la competencia ${D.score.median}/100.</p>`,
      table(['Aspecto', m.brand, 'Mediana de la competencia', 'Lo hace mejor'], D.areas.map((a) => [a.area, String(a.brand), String(a.median), a.best ? { html: `<a href="${esc(a.best.url)}">${esc(a.best.name)}</a> (${a.best.score})` } : '—']), (i) => D.areas[i].brand < D.areas[i].median))
    if (D.checklist.length) {
      H.push(callout('<b>Lo primero que conviene cambiar</b>' + ulHtml(D.checklist.slice(0, 3).map((x) => `<b>${esc(x.label)}</b>: ${esc(x.action)}${x.examples.length ? ` <span class="muted">(lo hace${x.examples.length > 1 ? 'n' : ''} ${x.examples.map((e) => `<a href="${esc(e.url)}">${esc(e.name)}</a>`).join(', ')})</span>` : ''}`))))
      H.push('<p><b>Todas las mejoras, por prioridad</b> <span class="muted">(impacto para la diáspora, peso de su país y esfuerzo)</span></p>', table(['Mejora', 'Impacto / esfuerzo', 'Para', 'En la competencia', 'Qué hacer'], D.checklist.map((x) => [
        x.verify ? { html: `${esc(x.label)}<br><span class="muted">no se ve en las páginas leídas: compruébalo</span>` } : x.label, `${x.impact} / ${x.effort}`, x.country || 'todos', x.share ? { html: `${x.share} %${x.examples.length ? `<br>${x.examples.map((e) => `<a href="${esc(e.url)}">${esc(e.name)}</a>`).join(', ')}` : ''}` } : 'nadie', x.action])))
    } else H.push('<p>El sitio cumple todo lo que se revisa para el comprador de fuera.</p>')
  }
  H.push('<p><b>Textos propuestos para el sitio</b></p>', `<p>Título principal: «${esc(D.texts.h1)}».${D.texts.banner ? `<br>Banner de la portada: «${esc(D.texts.banner)}».` : ''}</p>`,
    '<p>Preguntas frecuentes para el comprador:</p>' + ulHtml(D.texts.faq.map((f) => `<b>${esc(f.q)}</b> ${esc(f.a)}`)))
  if (D.serp?.rows.length) H.push(`<p><b>¿Te encuentra en Google?</b> <span class="muted">(búsquedas de la diáspora, ${new Date(D.serp.at).toLocaleDateString('es')})</span></p>`, table(['Búsqueda', m.brand, 'Competencia', 'Primeros resultados'], D.serp.rows.map((r) => [
    `«${r.q}»`, r.brand ? `${r.brand}.º` : { html: '<span class="neg">no aparece</span>' }, r.rivals.length ? r.rivals.map((x) => `${x.name} (${x.pos}.º)`).join(', ') : '—', r.top.join(', ')])))
  // ¿te recomienda el modo IA de Google? (cada vez más compradores preguntan a la IA en vez de buscar)
  const AI = D.ai?.rows.filter((r) => r.mode === 'ai') || []
  if (AI.length) {
    const cited = AI.filter((r) => r.brand).length
    H.push(`<p><b>¿Te recomienda la IA de Google?</b> <span class="muted">(modo IA, ${new Date(D.ai!.at).toLocaleDateString('es')})</span> ${esc(m.brand)} aparece en ${cited} de ${AI.length} respuesta${AI.length === 1 ? '' : 's'}.</p>`, table(['Pregunta', m.brand, 'Competencia que nombra o cita', 'Fuentes'], AI.map((r) => [
      `«${r.q}»`, r.brand === 'citado' ? 'citado (su sitio)' : r.brand === 'nombrado' ? 'nombrado' : { html: '<span class="neg">no aparece</span>' }, r.rivals.length ? r.rivals.join(', ') : '—', r.sources.join(', ') || '—'])))
    if (cited < AI.length) H.push('<p class="muted">Para que la IA te cite: datos de producto y preguntas frecuentes marcadas en el sitio, precios y plazos en texto, una página «Sobre nosotros» y reseñas en sitios externos (ver «Visible para la IA de Google» en las mejoras).</p>')
  }
  if (D.analytics) {
    const A = D.analytics
    H.push(`<p><b>Visitas de tu sitio por país (Google Analytics${A.latest.from ? `, ${A.latest.from} a ${A.latest.to}` : ''})</b></p>`, table(['País', 'Sesiones', '% del total', 'Conversión', A.prev ? 'Cambio frente a la importación anterior' : ''].filter(Boolean), A.byCountry.map((r) => [
      r.country, r.sessions.toLocaleString('es'), `${r.share} %`, r.conv != null ? `${String(r.conv).replace('.', ',')} %` : '—', ...(A.prev ? [r.change != null ? `${r.change > 0 ? '+' : ''}${r.change} %` : 'nuevo'] : [])])))
  } else H.push('<p class="muted">Para medir el interés real por país y el efecto de cada mejora, importa el informe de Google Analytics por país (Informes › Competencia › Mejoras del sitio para la diáspora).</p>')
  if (D.tasks.done.length) H.push(`<p><b>Mejoras aplicadas en los últimos 90 días:</b> ${esc(join(D.tasks.done.map((t) => `${t.label} (${new Date(t.doneAt!).toLocaleDateString('es')})`)))}.${D.tasks.pending ? ` Quedan ${D.tasks.pending} pendientes.` : ''}</p>`)
  return H.join('\n')
}

/** Influencers que colaboran con la competencia (si se detectan). */
function collabsBody(m: CompModel) {
  const L = m.influencerCollabs || [], F = m.influence
  const H: string[] = []
  const fmtN = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} M` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(n))
  const date = (t: number | null) => (t ? new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short' }) : '—')
  if (F?.alerts.length) H.push(callout('<b>Avisos</b>' + ulHtml(F.alerts.map((x) => `${esc(x.influencer)} (${x.status === 'colaborando' ? 'colabora con la marca' : 'contactado'}): ${esc(x.how)}${R.cite(x.url, `${x.influencer} y ${x.competitor}`)}`)), 'bad'))
  if (F?.byCompetitor.length) {
    H.push('<p><b>Colaboraciones de la competencia</b> <span class="muted">(cuentas que mencionan o etiquetan en sus publicaciones)</span></p>', table(['Competidor', 'Creadores', 'Últimos 30 días', 'Audiencia (90 días)', 'Rendimiento', 'Con quién'], F.byCompetitor.map((b) => [
      { html: esc(b.who) + pendTag(b.pending) }, String(b.creators.filter((x) => (x.last || 0) >= F.since).length || b.creators.length), b.posts30 ? `${b.posts30} publicaci${b.posts30 === 1 ? 'ón' : 'ones'}` : '—', b.audience ? `${fmtN(b.audience)} seguidores` : '—',
      b.ratio != null ? `×${String(b.ratio).replace('.', ',')} lo habitual` : '—',
      { html: b.creators.slice(0, 4).map((x) => `<a href="${esc(x.url)}">@${esc(x.handle)}</a>${x.followers ? ` (${fmtN(x.followers)})` : ''} · ${date(x.last)}${R.cite(x.postUrl, `${b.who} menciona a @${x.handle}`)}`).join('<br>') }])))
  }
  if (F?.provinces.some((p) => p.brand || p.rivals.length || p.free)) H.push('<p><b>Creadores por provincia</b> <span class="muted">(los que colaboran con la marca, con cada competidor en los últimos 90 días y los disponibles de tu lista)</span></p>',
    table(['Provincia', 'Con la marca', 'Con la competencia', 'Disponibles'], F.provinces.map((p) => [p.province, String(p.brand), p.rivals.length ? p.rivals.map((r) => `${r.who} (${r.n})`).join(', ') : '—', String(p.free)])))
  if (F?.free.length) H.push(`<p><b>Influencers libres para proponer</b>: ${F.free.map((x) => `<a href="${esc(x.url)}">${esc(x.name)}</a> (${esc(x.provinces.join(', '))}${x.followers ? `, ${fmtN(x.followers)} seguidores` : ''}${x.why ? ` · ${esc(x.why)}` : ''})`).join('; ')}. No trabajan con la competencia.</p>`)
  if (F?.talk.length) H.push('<p><b>Lo que dicen los influencers</b> <span class="muted">(en sus publicaciones recientes)</span></p>', table(['Influencer', 'Nombra a', 'Tono', 'Texto'], F.talk.map((x) => [x.influencer, x.brand ? `${x.about} (tu marca)` : x.about, x.tone, { html: esc(x.text) + R.cite(x.url, `${x.influencer} sobre ${x.about}`) }])))
  if (F?.risky.length) H.push(`<p class="muted">De tu lista ya trabajan con la competencia: ${F.risky.map((x) => `${esc(x.name)} (${esc(x.competitors.join(', '))})`).join('; ')}. Conviene saberlo antes de proponerles una colaboración.</p>`)
  if (!L.length) return H.join('\n')
  return [...H, `<p>Perfiles de Competencia › Influencers que ya trabajan con la competencia: los nombra una publicación del competidor o aparecen junto a él en Internet. Conviene saberlo antes de proponerles una colaboración.</p>`,
    table(['Competidor', 'Influencer', 'Red', 'Seguidores', 'Provincias', 'Cómo se detectó'], L.map((x) => [
      { html: esc(x.competitor) + pendTag(x.pending) }, { html: `<a href="${esc(x.url)}">${esc(x.name)}</a>` }, x.network, x.followers != null ? x.followers.toLocaleString('es') : '—', x.provinces.join(', ') || '—',
      { html: esc(x.how) + (x.evidenceUrl ? R.cite(x.evidenceUrl, `${x.name} y ${x.competitor}`) : '') }]))].join('\n')
}

/** Cifras clave de la portada: lo primero que se lee. */
function kpisOf(m: CompModel) {
  const C = m.combos, k: { v: string; l: string; tone?: 'good' | 'bad' }[] = []
  const rivals = (m.comparison || []).filter((r) => r.kind !== 'marca').length || m.threats.length
  if (rivals) k.push({ v: String(rivals), l: 'competidores analizados' })
  const alta = m.threats.filter((t) => t.tier === 'alta').length
  if (m.threats.length) k.push({ v: String(alta), l: `con amenaza alta`, tone: alta ? 'bad' : 'good' })
  if (C?.floor) k.push({ v: `${C.floor.combo.price} ${C.floor.combo.currency}`, l: `combo más barato (${C.floor.who})` })
  const b = C?.cheapest.find((x) => x.kind === 'marca')?.combo
  if (b && b.currency === 'USD' && C?.medianMin) { const d = Math.round(((b.price - C.medianMin) / C.medianMin) * 100); k.push({ v: `${d > 0 ? '+' : ''}${d} %`, l: `combo de entrada de ${m.brand} frente a la mediana`, tone: d > 0 ? 'bad' : 'good' }) }
  if (m.social.total) k.push({ v: `${m.social.posPct} %`, l: `opinión a favor (${m.social.total} comentarios)`, tone: m.social.posPct >= m.social.negPct * 2 ? 'good' : m.social.negPct > m.social.posPct ? 'bad' : undefined })
  const pref = m.voice?.rivals.reduce((a, r) => a + r.favor, 0) || 0
  if (pref) k.push({ v: String(pref), l: 'clientes que prefieren a la competencia', tone: 'bad' })
  const posts = (m.socialStudy?.byCompetitor || []).reduce((a, c) => a + c.content.posts, 0)
  if (posts && k.length < 6) k.push({ v: String(posts), l: 'publicaciones de la competencia estudiadas' })
  return k.slice(0, 6)
}

/** Lista de competidores (o de modelo) en una línea cada uno. */
const threatLine = (t: Threat) => `<b>${esc(t.name)}</b>${pendTag(t.pending)}${citeComp(t.name)}: ${esc(t.bullets.join(' '))}`
const threat = (t: Threat, i: number) => `<p class="lead"><b>${i + 1}. ${esc(t.name)}</b>${pendTag(t.pending)}${citeComp(t.name)} ${badge(`amenaza: ${t.score} puntos`, 'bad')}</p><p>${esc(t.headline)}</p>${ul(t.bullets)}`

/**
 * Informe de la competencia. Orden: resumen → quiénes son (panorama) → qué venden y a qué precio (oferta) → cómo
 * venden y comunican (presencia digital) → dónde (provincias) → qué dicen los clientes → qué hacer (oportunidades,
 * recomendaciones y contenidos) → conclusiones. Los detalles (listas completas, tablas por competidor, notas sobre
 * los datos) van en los anexos para que el cuerpo se lea rápido.
 */
export function compHtml(m: CompModel, omit: readonly string[] = []) {
  R = refRegistry(); RM = m
  const off = new Set(omit.filter((x) => optionalIds().includes(x)))
  const H: string[] = []
  let sec = 0, sub = 0
  const h2 = (t: string) => { sec++; sub = 0; return `<h2>${sec}. ${esc(t)}</h2>` }
  const h3 = (t: string) => `<h3>${sec}.${++sub} ${esc(t)}</h3>`
  const h4 = (t: string) => `<h4>${esc(t)}</h4>`
  /**
   * Sección con sus apartados: solo los elegidos y con contenido. Cada apartado se escribe solo si va (así sus fuentes
   * no entran en las referencias); si se quitan todos, la sección no va.
   */
  const section = (title: string, parts: [string, string, () => string][], intro: string | (() => string) = '') => {
    const kept = parts.filter(([id]) => !off.has(id))
    if (!kept.length) return
    const ok = kept.map(([id, t, body]) => [id, t, body()] as const).filter(([, , b]) => b)
    ok.forEach(([id]) => PRESENT?.add(id))
    const iv = typeof intro === 'function' ? intro() : intro
    if (!ok.length && !iv) return
    H.push(h2(title)); if (iv) H.push(iv)
    ok.forEach(([, t, body]) => H.push(h3(t), body))
  }

  H.push(cover(compTitle(m), [`${m.period} · ${join(m.provinces)} · ${m.network}${m.author ? ` · ${m.author}` : ''}`,
    `Generado el ${new Date(m.generatedAt).toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' })}${m.aiUsed ? ' · resumen redactado con la IA de la app' : ''}`]))
  H.push(kpiRow(kpisOf(m)))

  // 1. resumen (informes guardados antes del control de calidad: un resumen de la IA que no lo pasa no se muestra)
  const summary = m.aiUsed && m.summary.length > 1 && !checkAI(m.summary[0], { min: 80, mustInclude: [m.brand] }) ? m.summary.slice(1) : m.summary
  H.push(h2('Resumen ejecutivo'), ...summary.map((s) => `<p>${esc(s)}</p>`), callout(`<p class="kicker">Recomendación principal</p><p class="big">${esc(m.mainRec)}</p>`))

  // 2. quiénes compiten
  const alta = m.threats.filter((t) => t.tier === 'alta'), media = m.threats.filter((t) => t.tier === 'media'), ref = m.threats.filter((t) => t.tier === 'referencia')
  const others = [media.length ? `<p><b>Segundo anillo</b></p>${ulHtml(media.map(threatLine))}` : '', ref.length ? `<p><b>Referencias de modelo</b></p>${ulHtml(ref.map(threatLine))}` : ''].join('')
  section('Panorama competitivo', [
    ['panorama.principales', 'Competidores principales', () => alta.length ? `<p class="muted">Por nivel de amenaza en ${esc(join(m.provinces))}: presencia, pago, rapidez, confianza, reputación y menciones en los comentarios.</p>` + alta.map(threat).join('') : ''],
    ['panorama.otros', 'Otros competidores', () => others],
    ['panorama.comparativa', 'Comparativa con la competencia', () => comparisonBody(m)],
  ], m.threats.length ? '' : '<p>No hay competidores con presencia identificada en alguna provincia. Créalos o complétalos en Competencia › Competidores.</p>')

  // 3. qué venden y a qué precio
  section('Oferta y precios', [
    ['oferta.combos', 'Combos de comida', () => combosBody(m)],
    ['oferta.precios', 'Rango de precios publicados', () => pricesBody(m)],
    ['oferta.contenido', 'Qué llevan los combos y qué se pide', () => contentBody(m)],
  ])

  // 4. cómo venden y comunican
  section('Presencia digital', [
    ['digital.sitio', 'Sitio oficial frente a la competencia', () => sitesBody(m)],
    ['digital.anuncios', 'Publicidad y canales de Telegram', () => adsBody(m)],
    ['digital.dinamicas', 'Dinámicas en redes sociales con más alcance', () => dynamicsBody(m)],
    ['digital.competidores', 'Contenidos, ofertas y comunidad de cada competidor', () => byCompetitorBody(m)],
    ['digital.influencers', 'Influencers y competencia', () => collabsBody(m)],
    ['digital.diaspora', 'Tu sitio para la diáspora', () => diasporaBody(m)],
    ['digital.faq', 'Preguntas frecuentes frente a la competencia', () => faqBody(m)],
  ])

  // 5. dónde
  if (!off.has('provincias')) {
  PRESENT?.add('provincias')
  H.push(h2('Consolidación por provincia'))
  if (brandSummary(m.brandSite?.summary)) H.push(`<p><b>${esc(m.brand)} según su sitio:</b> ${esc(m.brandSite!.summary)}${citeBrand(3)}</p>`)
  H.push(table(['', ...m.provinceRows.map((r) => r.name)], [
    ['Competidores con presencia', ...m.provinceRows.map((r) => r.present.join(', ') || '—')],
    ['Con Zelle o PayPal', ...m.provinceRows.map((r) => r.strongPay.join(', ') || '—')],
    [`Ventaja de ${m.brand}`, ...m.provinceRows.map((r) => r.advantage)],
    ['Debilidad frente a la competencia', ...m.provinceRows.map((r) => r.weakness)],
    ['Oportunidad concreta', ...m.provinceRows.map((r) => r.opportunity)],
  ]))
  }

  // 6. qué dicen los clientes (solo con comentarios analizados): la competencia, lo que gusta y lo que amenaza a la marca
  if (m.social.total > 0 || m.coverageQs.length > 0 || m.brandRec || m.rivalRec?.length) {
    const V = m.voice
    // cada cita se muestra una sola vez en el apartado
    const shown = new Set<string>()
    const quotes = (qs: { author: string; text: string }[]) => qs.filter((x) => !shown.has(x.text) && !!shown.add(x.text)).map((x) => `<blockquote>«${esc(x.text)}» — ${esc(x.author)}</blockquote>`).join('')
    const base = () => `<p>Base: ${m.sources.tracks.length ? esc(m.sources.tracks.map((t) => `«${t.name}»`).join(', ')) + ` (${m.social.total} comentarios en publicaciones de ${esc(m.brand)})` + R.citeAll(m.webRefs?.posts) : 'sin seguimientos en el periodo'}.${m.social.reading[0] ? ' ' + esc(m.social.reading[0]) : ''}</p>`
    section(`La voz del cliente en ${m.network}`, [
      ['voz.competencia', 'Referencias a la competencia', () => V?.rivals.length ? table(['Competidor', 'Menciones', 'La prefieren', 'Lo que dicen'], V.rivals.map((r) => [
        { html: esc(r.name) + pendTag(r.pending) + citeComp(r.name) }, String(r.n), r.favor ? String(r.favor) : '—', { html: r.quotes.map((x) => (shown.add(x.text), `«${esc(x.text)}» — ${esc(x.author)}`)).join('<br>') || '—' }]))
        : V ? `<p>Los clientes no mencionan a la competencia en los comentarios del periodo.</p>` : ''],
      ['voz.gusta', `Lo que les gusta de ${m.brand}`, () => V?.likes.length ? V.likes.map((l) => callout(`<p><b>${esc(l.topic)}</b> · ${l.n} comentario${l.n === 1 ? '' : 's'} a favor</p>${quotes(l.quotes)}`, 'good')).join('') : ''],
      ['voz.amenazas', `Amenazas para ${m.brand}`, () => V?.threats.length ? V.threats.map((t) => callout(`<p><b>${esc(t.topic)}.</b> ${esc(t.detail)}</p>${quotes(t.quotes)}`, 'bad')).join('')
        : V ? `<p>No se detectan amenazas en los comentarios del periodo: nadie prefiere a la competencia ni hay puntos débiles marcados.</p>` : ''],
      // informes guardados antes de este apartado
      ['voz.gusta', 'Temas recurrentes', () => (V ? '' : ul(m.social.themes))],
      ['voz.recomendacion', m.rivalRec?.length ? `Índice de recomendación: ${m.brand} y la competencia` : `Índice de recomendación de ${m.brand}`, () => brandRecBody(m)],
    ], base)
  }

  // 7. qué hacer: oportunidades priorizadas (comparativo en terreno y digital) y recomendaciones
  const opps = m.fieldDigital && m.fieldDigital.rows.length >= 2 ? m.fieldDigital.opportunities : []
  const recs = m.recommendations.filter((r) => !dropped(r))
  section('Oportunidades y recomendaciones', [
    ['oportunidades.priorizadas', 'Oportunidades priorizadas', () => opps.length ? '<p class="muted">Del comparativo en terreno y digital con la competencia (detalle en los anexos).</p>' + table(['Prioridad', 'Ámbito', 'Oportunidad', 'Acción propuesta'], opps.map((o) => [{ html: o.prioridad === 'alta' ? badge('Alta', 'bad') : badge('Media', 'warn') }, `${o.area} · ${o.canal.toLowerCase()}`, o.hallazgo, o.accion])) : ''],
    ['oportunidades.recomendaciones', 'Recomendaciones y próximos pasos', () => recs.length ? '<ol>' + recs.map((r) => `<li>${esc(r)}</li>`).join('') + '</ol>' : ''],
  ])

  // 8. contenidos
  const reg = regionalBody(m, h4)
  if (reg) H.push(h2(m.regional ? 'Propuesta de contenidos para el posicionamiento regional' : 'Propuestas de contenido para Facebook'), reg)

  H.push(h2('Conclusiones'), ...m.conclusions.map((c) => `<p>${esc(c)}</p>`))

  // anexos: el detalle
  const priceRow = (p: CompModel['prices'][number]): Cell[] => [/comentario/i.test(p.note) ? { html: esc(p.competitor) + R.citeAll(m.webRefs?.posts.slice(0, 1)) } : nameCell(p.competitor), p.product, p.price, p.note]
  const annexes = ([
    ['Precios detectados', () => m.prices.length ? table(['Competidor', 'Producto / combo', 'Precio', 'Observación'], m.prices.map(priceRow)) : ''],
    ['Comparativo en terreno y digital', () => fieldDigitalAnnex(m)],
    ['Sitios: estilo y productos', () => sitesAnnex(m)],
    ['Consultas de cobertura en los comentarios', () => m.coverageQs.length ? table(['Lugar', 'Provincia', 'Quién', 'Respondida'], m.coverageQs.map((c) => [c.place, c.province, c.author, c.answered ? 'Sí' : 'No'])) : ''],
    ['Preguntas frecuentes para tu sitio (código FAQPage)', () => (m.faq?.jsonLd ? '<p class="muted">Tus preguntas frecuentes actuales y las propuestas que ya tienen respuesta. Pégalo en tu página de preguntas frecuentes, dentro de &lt;script type="application/ld+json"&gt;; las propuestas «[Completar]» se añaden cuando tengan respuesta.</p><pre>' + esc(m.faq.jsonLd) + '</pre>' : '')],
    ['Notas sobre los datos', () => dataNotes(m)],
  ] as const).filter(([t]) => !ANNEX_OF[t] || ANNEX_OF[t].some((id) => !off.has(id))).map(([t, b]) => [t, b()] as const).filter(([, b]) => b)
  if (annexes.length) H.push(h2('Anexos'), ...annexes.flatMap(([t, b], i) => [`<h3>Anexo ${String.fromCharCode(65 + i)}. ${esc(t)}</h3>`, b]))
  // las fuentes guardadas que no se citaron en el texto (p. ej. páginas de la marca) también se listan
  // (solo las fuentes citadas en el texto: antes se añadían también todas las guardadas)
  H.push(R.section(`${sec + 1}. Referencias`, m.generatedAt))
  if (m.author) H.push(`<p><b>Firma:</b><br>${esc(m.author)}</p>`)
  RM = null
  // (todo dentro de «rep»: los estilos propios de este informe no cambian los demás informes de la app)
  return rep(H.join('\n'))
}


/** Valor y cambio entre paréntesis (verde si favorece a la marca, rojo si no, gris si es neutro). */
function withChange(now: number | null | undefined, before: number | null | undefined, unit: string, good: 'up' | 'down' | 'none') {
  if (now == null) return '—'
  const v = esc(`${Math.round(now * 100) / 100}${unit}`)
  if (before == null) return v
  const d = Math.round((now - before) * 100) / 100
  if (!d) return `${v} <span class="muted">(=)</span>`
  const cls = good === 'none' ? 'muted' : (d > 0) === (good === 'up') ? 'pos' : 'neg'
  return `${v} <span class="${cls}">(${d > 0 ? '▲ +' : '▼ '}${d}${unit})</span>`
}

/** Sección del consolidado sobre combos, alimentos y precios: evolución del mercado, de cada competidor y de la marca. */
function combosEvolution(M: CompModel[], base: CompModel, prev: CompModel | null, label: (m: CompModel, i: number) => string) {
  const H: string[] = ['<h2>4. Combos, alimentos y precios</h2>']
  const has = M.filter((m) => m.combos && (m.combos.total || m.combos.cheapest.length))
  if (!has.length) { H.push('<p>Ninguno de los informes tiene combos con precio: activa la búsqueda en Internet al generarlos para analizar los combos de la competencia.</p>'); return H }
  const brand = base.brand
  const entryOf = (m: CompModel) => m.combos?.cheapest.find((x) => x.kind === 'marca')?.combo.price ?? null
  const short = (m: CompModel) => (m.from === m.to ? new Date(m.from + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short' }) : `${new Date(m.from + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short' })} – ${new Date(m.to + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short' })}`)

  /* 4.1 el mercado en cada informe */
  H.push('<h3>4.1 El mercado de combos en cada informe</h3>', '<p class="muted">Del más antiguo al más reciente. Entre paréntesis, el cambio frente al informe anterior.</p>')
  H.push(`<table><thead><tr><th>Informe</th><th>Combo más barato</th><th>Mediana de entrada</th><th>Mejor USD/lb</th><th>Peso medio</th><th>Combos</th><th>Combo de entrada de ${esc(brand)}</th></tr></thead><tbody>${M.map((m, i) => {
    const p = i ? M[i - 1] : null, C = m.combos, P = p?.combos
    return `<tr><td>${esc(short(m))}${i === M.length - 1 ? ' <b>(referencia)</b>' : ''}</td><td>${withChange(C?.floor?.combo.price, P?.floor?.combo.price, ' USD', 'none')}${C?.floor ? `<br><span class="muted">${esc(C.floor.who)}</span>` : ''}</td><td>${withChange(C?.medianMin, P?.medianMin, ' USD', 'none')}</td><td>${withChange(C?.bestPerLb?.combo.perLb, P?.bestPerLb?.combo.perLb, '', 'none')}</td><td>${withChange(C?.avgWeight, P?.avgWeight, ' lb', 'none')}</td><td>${withChange(C?.total, P?.total, '', 'none')}</td><td>${withChange(entryOf(m), p ? entryOf(p) : null, ' USD', 'down')}</td></tr>`
  }).join('')}</tbody></table>`)

  /* 4.2 combo de entrada de cada uno a lo largo de los informes (como mucho los 5 últimos) */
  const cols = M.slice(-5)
  const who = [...new Set(cols.flatMap((m) => (m.combos?.cheapest || []).map((x) => x.who)))]
  const priceAt = (m: CompModel, w: string) => m.combos?.cheapest.find((x) => x.who === w)?.combo.price ?? null
  if (who.length) {
    H.push('<h3>4.2 Combo de entrada de cada uno</h3>', `<p class="muted">El combo más barato de cada uno en cada informe. Para la competencia, en rojo si lo abarata (compite mejor) y en verde si lo encarece; para ${esc(brand)}, al revés.</p>`)
    H.push(`<table><thead><tr><th></th>${cols.map((m) => `<th>${esc(short(m))}</th>`).join('')}</tr></thead><tbody>${who.sort((a, b) => Number(b === brand) - Number(a === brand) || (priceAt(cols[cols.length - 1], a) ?? 1e9) - (priceAt(cols[cols.length - 1], b) ?? 1e9)).map((w) =>
      `<tr><td>${w === brand ? `<b>${esc(w)}</b>` : esc(w)}</td>${cols.map((m, i) => `<td>${withChange(priceAt(m, w), i ? priceAt(cols[i - 1], w) : null, ' USD', w === brand ? 'down' : 'up')}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
  }

  /* 4.3 combos nuevos, retirados y cambios de precio (referencia frente al anterior) */
  if (prev?.combos?.ladder && base.combos?.ladder) {
    const key = (w: string, n: string) => w + '|' + n.toLowerCase()
    const now = new Map(base.combos.ladder.flatMap((l) => l.combos.map((c) => [key(l.who, c.name), { who: l.who, ...c }] as const)))
    const was = new Map(prev.combos.ladder.flatMap((l) => l.combos.map((c) => [key(l.who, c.name), { who: l.who, ...c }] as const)))
    const nuevos = [...now].filter(([k]) => !was.has(k)).map(([, c]) => c), fuera = [...was].filter(([k]) => !now.has(k)).map(([, c]) => c)
    const cambios = [...now].filter(([k, c]) => was.has(k) && Math.abs(was.get(k)!.price - c.price) >= 0.01).map(([k, c]) => ({ ...c, before: was.get(k)!.price }))
    const line = (c: { who: string; name: string; price: number; weightLb: number; perLb: number | null }) => `${c.who}: «${c.name}» · ${c.price} USD${c.weightLb ? ` · ${c.weightLb} lb` : ''}${c.perLb != null ? ` · ${c.perLb} USD/lb` : ''}`
    if (nuevos.length || fuera.length || cambios.length) {
      H.push('<h3>4.3 Cambios en los combos frente al informe anterior</h3>')
      if (cambios.length) H.push('<p><b>Cambian de precio</b></p>', `<table><thead><tr><th>Quién</th><th>Combo</th><th>Precio</th></tr></thead><tbody>${cambios.map((c) => `<tr><td>${esc(c.who)}</td><td>${esc(c.name)}</td><td>${withChange(c.price, c.before, ' USD', c.who === brand ? 'down' : 'up')}</td></tr>`).join('')}</tbody></table>`)
      if (nuevos.length) H.push('<p><b>Combos nuevos</b></p>', ul(nuevos.slice(0, 12).map(line)))
      if (fuera.length) H.push('<p><b>Ya no aparecen</b></p>', ul(fuera.slice(0, 12).map(line)))
    } else H.push('<h3>4.3 Cambios en los combos frente al informe anterior</h3>', '<p>Los combos y sus precios no cambian frente al informe anterior.</p>')
  }

  /* 4.4 alimentos en los combos */
  const B = base.combos, P = prev?.combos
  if (B?.top.length) {
    const share = (C: CompModel['combos'], p: string) => { const t = C?.top.find((x) => x.product === p); return C && C.total && t ? Math.round((t.count / C.total) * 100) : C ? 0 : null }
    const prods = [...new Set([...B.top.map((t) => t.product), ...(P?.top || []).map((t) => t.product)])].sort((a, b) => (share(B, b) || 0) - (share(B, a) || 0)).slice(0, 12)
    H.push('<h3>4.4 Alimentos en los combos</h3>', '<p class="muted">Porcentaje de combos que incluyen cada producto; entre paréntesis, el cambio en puntos frente al informe anterior.</p>')
    H.push(`<table><thead><tr><th>Producto</th><th>Combos que lo incluyen</th></tr></thead><tbody>${prods.map((p) => `<tr><td>${esc(p)}</td><td>${withChange(share(B, p), P ? share(P, p) : null, ' %', 'none').replace(/ %\)/, ' pp)')}</td></tr>`).join('')}</tbody></table>`)
    if (P) {
      const entran = B.top.filter((t) => !P.top.some((x) => x.product === t.product)).map((t) => t.product), salen = P.top.filter((t) => !B.top.some((x) => x.product === t.product)).map((t) => t.product)
      if (entran.length) H.push(`<p>Entran en los combos: ${esc(join(entran.map((x) => x.toLowerCase())))}.</p>`)
      if (salen.length) H.push(`<p>Dejan de aparecer: ${esc(join(salen.map((x) => x.toLowerCase())))}.</p>`)
      const mNew = B.brands.filter((b) => !P.brands.some((x) => x.brand.toLowerCase() === b.brand.toLowerCase()))
      if (mNew.length) H.push(`<p>Marcas nuevas en los combos: ${esc(join(mNew.map((b) => `${b.brand} (${b.products.join(', ').toLowerCase()})`)))}.</p>`)
    }
    if (B.brands.length) H.push(`<p>Marcas presentes ahora: ${esc(join(B.brands.slice(0, 10).map((b) => b.brand)))}.</p>`)
  }

  /* 4.5 lo que piden los clientes */
  if (B?.demanded.length || P?.demanded.length) {
    const prods = [...new Set([...(B?.demanded || []).map((d) => d.product), ...(P?.demanded || []).map((d) => d.product)])]
    const cnt = (C: CompModel['combos'] | undefined, p: string) => C?.demanded.find((d) => d.product === p)?.count ?? (C ? 0 : null)
    H.push('<h3>4.5 Lo que piden los clientes en los comentarios</h3>', `<table><thead><tr><th>Producto</th><th>Comentarios</th></tr></thead><tbody>${prods.sort((a, b) => (cnt(B, b) || 0) - (cnt(B, a) || 0)).slice(0, 10).map((p) => `<tr><td>${esc(p)}</td><td>${withChange(cnt(B, p), P ? cnt(P, p) : null, '', 'none')}</td></tr>`).join('')}</tbody></table>`)
  }

  /* 4.6 posición de la marca frente a la mediana */
  const pos = M.map((m) => ({ e: entryOf(m), med: m.combos?.medianMin ?? null })).filter((x) => x.e != null && x.med != null)
  if (pos.length) {
    const above = pos.filter((x) => x.e! > x.med!).length
    const last = pos[pos.length - 1], gap = Math.round((last.e! - last.med!) * 100) / 100
    H.push('<h3>4.6 Posición de ' + esc(brand) + '</h3>', `<p>El combo de entrada de ${esc(brand)} estuvo por encima de la mediana de la competencia en ${above} de ${pos.length} informe${pos.length === 1 ? '' : 's'}. En el más reciente está ${gap > 0 ? `${gap} USD por encima` : gap < 0 ? `${-gap} USD por debajo` : 'justo en la mediana'} (${last.e} USD frente a ${last.med} USD).</p>`)
  }
  void label
  return H
}

/**
 * Consolidado de varios informes: el más reciente es la referencia y se compara con el anterior y con el primero.
 * Evolución de indicadores, cambios en la competencia (nuevos, desaparecidos, quién sube o baja), precios y combos,
 * debilidades que persisten o se resuelven y recomendaciones vigentes, nuevas o atendidas.
 */
export function consolidatedHtml(reps: SavedCompReport[]) {
  const R = [...reps].sort((a, b) => a.to.localeCompare(b.to) || a.createdAt - b.createdAt)
  const M = R.map((r) => r.model as CompModel)
  const base = M[M.length - 1], prev = M.length > 1 ? M[M.length - 2] : null, first = M.length > 2 ? M[0] : null
  if (!base) return '<p>No hay informes.</p>'
  const day = (d: string) => new Date(d + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
  const when = (m: CompModel) => new Date(m.generatedAt).toLocaleString('es', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  const label = (m: CompModel, i: number) => `${m.from === m.to ? day(m.from) : `${day(m.from)} – ${day(m.to)}`} (generado el ${when(m)})${i === M.length - 1 ? ' · referencia' : ''}`
  const n2 = (v: number | null | undefined) => (v == null ? '—' : String(Math.round(v * 100) / 100))
  const rivalsOf = (m: CompModel) => (m.comparison || []).filter((r) => r.kind !== 'marca')
  const entry = (m: CompModel) => m.combos?.cheapest.find((x) => x.kind === 'marca')?.combo.price ?? null
  // indicadores: valor, y si «más» es bueno o malo
  const IND: { k: string; v: (m: CompModel) => number | null; unit?: string; good: 'up' | 'down' | 'none' }[] = [
    { k: 'Comentarios analizados', v: (m) => m.social.total, good: 'up' },
    { k: 'Opinión a favor', v: (m) => (m.social.total ? m.social.posPct : null), unit: ' %', good: 'up' },
    { k: 'Opinión en contra', v: (m) => (m.social.total ? m.social.negPct : null), unit: ' %', good: 'down' },
    { k: 'Competidores analizados', v: (m) => rivalsOf(m).length || m.threats.length, good: 'none' },
    { k: 'Competidores de amenaza alta', v: (m) => m.threats.filter((t) => t.tier === 'alta').length, good: 'down' },
    { k: 'Comparaciones a favor de la competencia', v: (m) => m.threats.reduce((a, t) => a + t.favor, 0), good: 'down' },
    { k: 'Combo más barato del mercado', v: (m) => m.combos?.floor?.combo.price ?? null, unit: ' USD', good: 'none' },
    { k: 'Mediana del combo de entrada', v: (m) => m.combos?.medianMin ?? null, unit: ' USD', good: 'none' },
    { k: `Combo de entrada de ${base.brand}`, v: entry, unit: ' USD', good: 'down' },
    { k: 'Consultas de cobertura sin respuesta', v: (m) => m.coverageQs.filter((x) => !x.answered).length, good: 'down' },
  ]
  const delta = (a: number | null, b: number | null, unit = '', good: 'up' | 'down' | 'none' = 'none') => {
    if (a == null || b == null) return { txt: '—', cls: '' }
    const d = Math.round((a - b) * 100) / 100
    if (!d) return { txt: '=', cls: '' }
    const better = good === 'none' ? null : (d > 0) === (good === 'up')
    return { txt: `${d > 0 ? '▲ +' : '▼ '}${d}${unit.trim() === '%' ? ' pp' : unit}`, cls: better == null ? '' : better ? 'pos' : 'neg' }
  }
  const H: string[] = []
  H.push(cover(`Informe consolidado de la competencia y redes sociales - ${base.brand}`, [
    `Informe de referencia (el más reciente): ${base.period}, generado el ${when(base)}`,
    `Comparado con ${prev ? `el informe anterior (${prev.period}, generado el ${when(prev)})` : 'ningún informe anterior'}${first ? ` y con el primero del conjunto (${first.period})` : ''} · ${M.length} informe${M.length === 1 ? '' : 's'}`,
    `Provincias: ${join([...new Set(M.flatMap((m) => m.provinces))])}`]))
  // cifras clave del informe más reciente (con el cambio frente al anterior)
  const chg = (a: number, b: number | undefined, u = '') => (b == null || a === b ? '' : ` (${a > b ? '+' : ''}${Math.round((a - b) * 10) / 10}${u})`)
  const altaOf = (m: CompModel) => m.threats.filter((t) => t.tier === 'alta').length
  H.push(kpiRow([
    { v: String(M.length), l: 'informes comparados' },
    ...(base.social.total ? [{ v: `${base.social.posPct} %`, l: `opinión a favor${chg(base.social.posPct, prev?.social.total ? prev.social.posPct : undefined, ' pp')}`, tone: prev?.social.total ? (base.social.posPct >= prev.social.posPct ? 'good' as const : 'bad' as const) : undefined }] : []),
    { v: String(altaOf(base)), l: `competidores con amenaza alta${chg(altaOf(base), prev ? altaOf(prev) : undefined)}`, tone: prev ? (altaOf(base) <= altaOf(prev) ? 'good' as const : 'bad' as const) : undefined },
    ...(base.combos?.floor ? [{ v: `${base.combos.floor.combo.price} ${base.combos.floor.combo.currency}`, l: `combo más barato (${base.combos.floor.who})` }] : []),
  ]))

  /* ---- 1. resumen de la evolución ---- */
  const S: string[] = []
  if (prev) {
    if (base.social.total && prev.social.total) {
      const dp = base.social.posPct - prev.social.posPct, dn = base.social.negPct - prev.social.negPct
      S.push(`La opinión sobre ${base.brand} ${Math.abs(dp) < 3 && Math.abs(dn) < 3 ? 'se mantiene estable' : dp > 0 && dn <= 0 ? 'mejora' : dn > 0 && dp <= 0 ? 'empeora' : 'cambia'}: ${base.social.posPct} % a favor (${dp >= 0 ? '+' : ''}${dp} pp) y ${base.social.negPct} % en contra (${dn >= 0 ? '+' : ''}${dn} pp) frente al informe anterior, con ${base.social.total} comentarios (${base.social.total - prev.social.total >= 0 ? '+' : ''}${base.social.total - prev.social.total}).`)
    }
    const now = new Set(rivalsOf(base).map((r) => r.name)), was = new Set(rivalsOf(prev).map((r) => r.name))
    const nuevos = [...now].filter((x) => !was.has(x)), fuera = [...was].filter((x) => !now.has(x))
    if (nuevos.length) S.push(`${nuevos.length === 1 ? 'Aparece un competidor nuevo' : `Aparecen ${nuevos.length} competidores nuevos`}: ${join(nuevos)}.`)
    if (fuera.length) S.push(`Dejan de aparecer: ${join(fuera)}.`)
    const thr = (m: CompModel) => new Map(rivalsOf(m).map((r) => [r.name, r.threat || 0]))
    const tb = thr(base), tp = thr(prev)
    const ups = [...tb].filter(([k, v]) => tp.has(k) && v - (tp.get(k) || 0) >= 3).map(([k, v]) => `${k} (${tp.get(k)} → ${v})`)
    const downs = [...tb].filter(([k, v]) => tp.has(k) && (tp.get(k) || 0) - v >= 3).map(([k, v]) => `${k} (${tp.get(k)} → ${v})`)
    if (ups.length) S.push(`Suben en nivel de amenaza: ${join(ups)}.`)
    if (downs.length) S.push(`Bajan en nivel de amenaza: ${join(downs)}.`)
    const fb = base.combos?.floor, fp = prev.combos?.floor
    if (fb && fp && Math.abs(fb.combo.price - fp.combo.price) >= 0.01) S.push(`El combo más barato del mercado pasa de ${fp.combo.price} USD (${fp.who}) a ${fb.combo.price} USD (${fb.who}).`)
    const eb = entry(base), ep = entry(prev)
    if (eb != null && ep != null && Math.abs(eb - ep) >= 0.01) S.push(`El combo de entrada de ${base.brand} pasa de ${ep} a ${eb} USD${base.combos?.medianMin != null ? ` (mediana de la competencia: ${base.combos.medianMin} USD)` : ''}.`)
    const mb = base.combos?.medianMin, mp = prev.combos?.medianMin
    if (mb != null && mp != null && Math.abs(mb - mp) >= 0.01) S.push(`La mediana del combo de entrada de la competencia ${mb < mp ? 'baja' : 'sube'} de ${mp} a ${mb} USD: el mercado se vuelve ${mb < mp ? 'más barato' : 'más caro'}.`)
    const pb = base.combos?.bestPerLb?.combo.perLb, pp = prev.combos?.bestPerLb?.combo.perLb
    if (pb != null && pp != null && Math.abs(pb - pp) >= 0.01) S.push(`El mejor precio por libra pasa de ${pp} a ${pb} USD/lb (${base.combos!.bestPerLb!.who}).`)
    const zNow = new Set(base.payEco.zelle), zWas = new Set(prev.payEco.zelle)
    const zNew = [...zNow].filter((x) => !zWas.has(x))
    if (zNew.length) S.push(`Empiezan a comunicar Zelle: ${join(zNew)}.`)
    if (!S.length) S.push('No hay cambios relevantes frente al informe anterior: la situación se mantiene.')
  } else S.push('Solo hay un informe en el conjunto: no hay con qué compararlo. Selecciona varios informes o un rango de fechas más amplio.')
  H.push('<h2>1. Resumen de la evolución</h2>', ...S.map((x) => `<p>${esc(x)}</p>`))

  /* ---- 2. indicadores ---- */
  H.push('<h2>2. Indicadores</h2>')
  // valor y, entre paréntesis, el cambio (verde si favorece a la marca, rojo si no, gris si es neutro)
  const inl = (a: number | null, b: number | null, u: string, good: 'up' | 'down' | 'none') => {
    if (a == null) return '—'
    const v = esc(n2(a) + u)
    if (b == null) return v
    const dd = delta(a, b, u, good)
    return dd.txt === '=' ? `${v} <span class="muted">(=)</span>` : `${v} <span class="${dd.cls || 'muted'}">(${esc(dd.txt)})</span>`
  }
  if (prev) H.push(`<p class="muted">Entre paréntesis, el cambio frente al informe anterior${first ? ' (y, en la última columna, desde el primero)' : ''}: en verde si favorece a ${esc(base.brand)}, en rojo si no.</p>`)
  H.push(`<table><thead><tr><th>Indicador</th><th>Más reciente</th>${first ? '<th>Desde el primero</th>' : ''}</tr></thead><tbody>` +
    IND.map((d) => {
      const a = d.v(base), b = prev ? d.v(prev) : null, c = first ? d.v(first) : null, u = d.unit || ''
      return `<tr><td>${esc(d.k)}</td><td>${inl(a, b, u, d.good)}</td>${first ? `<td>${inl(a, c, u, d.good)}</td>` : ''}</tr>`
    }).join('') + '</tbody></table>')

  /* ---- 3. competencia: ahora frente a antes ---- */
  if (prev) {
    const rb = new Map(rivalsOf(base).map((r) => [r.name, r])), rp = new Map(rivalsOf(prev).map((r) => [r.name, r]))
    const names = [...new Set([...rb.keys(), ...rp.keys()])].sort((a, b) => (rb.get(b)?.threat || 0) - (rb.get(a)?.threat || 0))
    // valor actual y, entre paréntesis, el cambio frente al anterior (verde si favorece a la marca, rojo si no)
    const chg = (now: number | null | undefined, before: number | null | undefined, unit: string, upIsBad: boolean) => {
      if (now == null) return '—'
      if (before == null) return `${esc(String(now))}${unit}`
      const d = Math.round((now - before) * 100) / 100
      if (!d) return `${esc(String(now))}${unit} <span class="muted">(=)</span>`
      return `${esc(String(now))}${unit} <span class="${(d > 0) === upIsBad ? 'neg' : 'pos'}">(${d > 0 ? '▲ +' : '▼ '}${d}${unit})</span>`
    }
    if (names.length) H.push('<h2>3. Cambios en la competencia</h2>', '<p class="muted">Entre paréntesis, el cambio frente al informe anterior: en verde si favorece a ' + esc(base.brand) + ', en rojo si no (más amenaza o combos más baratos de la competencia).</p>',
      `<table><thead><tr><th>Competidor</th><th>Estado</th><th>Amenaza</th><th>Combo desde</th><th>Pagos</th></tr></thead><tbody>${names.map((nm) => {
        const a = rb.get(nm), b = rp.get(nm)
        const st = a && !b ? 'Nuevo' : !a && b ? 'Ya no aparece' : a?.kind === 'por confirmar' ? 'Sin confirmar' : 'Sigue'
        const pays = a && b ? [...a.payments.filter((x) => !b.payments.includes(x)).map((x) => `+${x}`), ...b.payments.filter((x) => !a.payments.includes(x)).map((x) => `−${x}`)] : []
        const payTxt = a && !b ? a.payments.join(', ') || '—' : !a ? '—' : pays.length ? pays.join(', ') : 'sin cambios'
        const priceNow = a?.minPrice?.currency === 'USD' ? a.minPrice.value : null, priceBefore = b?.minPrice?.currency === 'USD' ? b.minPrice.value : null
        return `<tr><td>${esc(nm)}</td><td>${st}</td><td>${a ? chg(a.threat, b?.threat, '', true) : esc(b?.threat != null ? `${b.threat} antes` : '—')}</td><td>${a ? chg(priceNow, priceBefore, ' USD', false) : esc(priceBefore != null ? `${priceBefore} USD antes` : '—')}</td><td>${esc(payTxt)}</td></tr>`
      }).join('')}</tbody></table>`)
  }

  /* ---- 4. combos, alimentos y precios ---- */
  H.push(...combosEvolution(M, base, prev, label))

  /* ---- 5. debilidades ---- */
  const weakOf = (m: CompModel) => new Set(m.provinceRows.flatMap((r) => r.weakness.split('; ').filter((w) => w && w !== '—')))
  const wb = weakOf(base), wp = prev ? weakOf(prev) : new Set<string>()
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
  const persist = [...wb].filter((x) => wp.has(x)), nuevas = prev ? [...wb].filter((x) => !wp.has(x)) : [...wb], resueltas = [...wp].filter((x) => !wb.has(x))
  if (wb.size || resueltas.length) {
    H.push('<h2>5. Debilidades de la marca</h2>')
    if (persist.length) H.push('<p><b>Persisten</b></p>', ul(persist.map((x) => `${cap(x)} (en ${M.filter((m) => weakOf(m).has(x)).length} de ${M.length} informes)`)))
    if (prev && nuevas.length) H.push('<p><b>Nuevas</b></p>', ul(nuevas.map(cap)))
    if (!prev && nuevas.length) H.push(ul(nuevas.map(cap)))
    if (resueltas.length) H.push('<p><b>Resueltas desde el informe anterior</b></p>', ul(resueltas.map(cap)))
  }

  /* ---- 5. recomendaciones ---- */
  const rpSet = new Set(prev?.recommendations || [])
  const since = (r: string) => { let k = 0; for (let i = M.length - 1; i >= 0 && M[i].recommendations.includes(r); i--) k++; return k }
  const vigentes = base.recommendations.filter((r) => rpSet.has(r)), nuevasR = base.recommendations.filter((r) => !rpSet.has(r)), atendidas = [...rpSet].filter((r) => !base.recommendations.includes(r))
  H.push('<h2>6. Recomendaciones</h2>')
  if (vigentes.length) H.push('<p><b>Siguen vigentes</b></p>', '<ol>' + vigentes.map((r) => `<li>${esc(r)} <span class="muted">(desde hace ${since(r)} informe${since(r) === 1 ? '' : 's'})</span></li>`).join('') + '</ol>')
  if (nuevasR.length) H.push(`<p><b>${prev ? 'Nuevas' : 'Del informe de referencia'}</b></p>`, '<ol>' + nuevasR.map((r) => `<li>${esc(r)}</li>`).join('') + '</ol>')
  if (atendidas.length) H.push('<p><b>Ya no aparecen (posiblemente atendidas)</b></p>', ul(atendidas))

  /* ---- 6. historial y conclusión ---- */
  H.push('<h2>7. Informes incluidos</h2>', table(['Informe', 'Comentarios', 'A favor', 'En contra', 'Amenaza alta', 'Combo más barato'],
    [...M].reverse().map((m, i) => [label(m, M.length - 1 - i), String(m.social.total), m.social.total ? `${m.social.posPct} %` : '—', m.social.total ? `${m.social.negPct} %` : '—', m.threats.filter((t) => t.tier === 'alta').map((t) => t.name).join(', ') || '—', m.combos?.floor ? `${m.combos.floor.combo.price} USD (${m.combos.floor.who})` : '—'])))
  H.push('<h2>8. Conclusión</h2>')
  if (prev) H.push(`<p>${esc(S[0])}</p>`)
  H.push(...base.conclusions.map((c) => `<p>${esc(c)}</p>`))
  if (base.author) H.push(`<p><b>Firma:</b><br>${esc(base.author)}</p>`)
  return rep(H.join('\n'))
}
