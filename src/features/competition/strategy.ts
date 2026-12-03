/**
 * Complementos estratégicos del informe de competencia, construidos solo con datos (sin texto libre de la IA):
 *  - comparativo de la competencia en terreno y en digital sobre ofertas, servicio y contenido, con las oportunidades
 *    que se deducen y la acción propuesta para cada una;
 *  - propuesta de contenidos para el posicionamiento regional en cada red social (por provincia y con calendario).
 */
import type { Province } from './data'
import type { BrandProfile, Competitor } from './store'
import type { CombosInfo, CompRow, ProvinceRow, Threat } from './analyze'
import type { SiteCompare } from './siteAudit'

const list = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1])
const hrs = (h: number) => (!h ? '' : h <= 48 ? `${h} h` : `${Math.round(h / 24)} días`)
const usd = (v: number) => `${v % 1 ? v.toFixed(2) : v} USD`
const normP = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
/** Ciudades principales de cada provincia (para dar color local cuando nadie preguntó por un lugar concreto). */
const MAIN: Partial<Record<Province, string[]>> = { 'Las Tunas': ['Las Tunas', 'Puerto Padre'], Granma: ['Bayamo', 'Manzanillo'], Holguín: ['Holguín', 'Moa'], 'Santiago de Cuba': ['Santiago de Cuba', 'Palma Soriano'], Guantánamo: ['Guantánamo', 'Baracoa'] }
const STRONG_PAY = /(zelle|paypal|tarjeta|visa|mastercard|american|tropipay|transferencia|criptomoneda|cashapp|wise)/i

/* ---------- Comparativo en terreno y digital ---------- */
export type Area = 'Ofertas' | 'Servicio' | 'Contenido'
export interface FieldDigitalRow {
  name: string; isBrand: boolean
  /** Cada celda: texto breve con el dato (o «—»). */
  cells: Record<`${Area}|${'Terreno' | 'Digital'}`, string>
}
export interface Opportunity { area: Area; canal: 'Terreno' | 'Digital'; prioridad: 'alta' | 'media'; hallazgo: string; accion: string }
export interface FieldDigital { rows: FieldDigitalRow[]; opportunities: Opportunity[] }

interface Input {
  brand: string; provs: Province[]; bp: BrandProfile; comps: Competitor[]; threats: Threat[]; comparison: CompRow[]
  combos?: CombosInfo | null; provinceRows: ProvinceRow[]; siteCompare?: SiteCompare | null
  coverageQs: { place: string; province: Province; answered: boolean }[]
  social: { total: number; posPct: number; negPct: number; improve: string[] }
}

export function buildFieldDigital(I: Input): FieldDigital {
  const { brand, bp, comps, threats, comparison, combos, provs } = I
  const site = (name: string) => I.siteCompare?.rows.find((r) => r.name === name)
  const cheap = (name: string) => combos?.cheapest.find((x) => x.who === name)
  const rowOf = (name: string) => comparison.find((r) => r.name === name)
  const cell = (parts: (string | false | null | undefined | 0)[]) => parts.filter(Boolean).join(' · ') || '—'

  const brandRow: FieldDigitalRow = (() => {
    const r = rowOf(brand), c = cheap(brand), s = site(brand)?.audit
    return { name: brand, isBrand: true, cells: {
      'Ofertas|Terreno': cell([c ? `combo desde ${usd(c.combo.price)}` : 'sin combos con precio', c && `${c.combos} combo${c.combos === 1 ? '' : 's'}`]),
      'Ofertas|Digital': cell([bp.publicPrices ? 'precios publicados' : 'sin precios públicos', s?.promo && 'ofertas en su sitio', s && `${s.prices} precios en su portada`]),
      'Servicio|Terreno': cell([r?.provinces ? `${r.provinces} de ${provs.length} provincias` : 'cobertura sin registrar', bp.deliveryHours && `entrega en ${hrs(bp.deliveryHours)}`, bp.payments.includes('Pago contra entrega') && 'pago contra entrega']),
      'Servicio|Digital': cell([bp.payments.filter((p) => STRONG_PAY.test(p)).join(', ') || 'sin pago a distancia comunicado', s?.cart && 'compra en línea', s?.whatsapp && 'WhatsApp', I.coverageQs.some((q) => !q.answered) && `${I.coverageQs.filter((q) => !q.answered).length} consultas sin responder`]),
      'Contenido|Terreno': cell([bp.reviews ? `reseñas: ${bp.reviews}` : 'sin reseñas verificables', I.social.total && `${I.social.posPct} % de comentarios a favor`]),
      'Contenido|Digital': cell([s ? `sitio ${site(brand)!.total}/100` : 'sitio sin medir', s?.social.length && `redes: ${s.social.join(', ')}`, s?.video && 'vídeo', s?.reviews && 'reseñas en el sitio']),
    } }
  })()

  const rivals: FieldDigitalRow[] = threats.filter((t) => t.tier !== 'referencia').slice(0, 8).map((t) => {
    const c = comps.find((x) => x.name === t.name)!, r = rowOf(t.name), ch = cheap(t.name), s = site(t.name)?.audit
    return { name: t.name + (t.pending ? ' (sin confirmar)' : ''), isBrand: false, cells: {
      'Ofertas|Terreno': cell([ch ? `combo desde ${usd(ch.combo.price)}` : r?.minPrice ? `desde ${r.minPrice.value} ${r.minPrice.currency}` : '', ch && `${ch.combos} combo${ch.combos === 1 ? '' : 's'}`]),
      'Ofertas|Digital': cell([c.ads?.active && `${c.ads.active} anuncio${c.ads.active === 1 ? '' : 's'} activo${c.ads.active === 1 ? '' : 's'}`, c.ads?.prices[0] && `anuncia ${c.ads.prices[0].product} ${c.ads.prices[0].price} ${c.ads.prices[0].currency}`, c.telegram?.combos && `${c.telegram.combos} combos en Telegram`, s?.promo && 'ofertas en su sitio']),
      'Servicio|Terreno': cell([t.provinces.length ? `${t.provinces.length} de ${provs.length} provincias` : '', c.deliveryHours && `entrega en ${hrs(c.deliveryHours)}`, t.payments.includes('Pago contra entrega') && 'pago contra entrega', c.rating != null && `${c.rating}/5`]),
      'Servicio|Digital': cell([t.payments.filter((p) => STRONG_PAY.test(p)).join(', '), s?.cart && 'compra en línea', s?.whatsapp && 'WhatsApp', s?.chat && 'chat']),
      'Contenido|Terreno': cell([t.mentions && `${t.mentions} mención${t.mentions === 1 ? '' : 'es'} en comentarios`, t.favor && `${t.favor} lo prefieren frente a ${brand}`]),
      'Contenido|Digital': cell([s ? `sitio ${site(t.name)!.total}/100` : c.url ? 'sitio sin medir' : '', c.ads?.active && 'publicidad pagada', c.telegram && `canal ${c.telegram.title}`, c.page && 'página seguida', s?.video && 'vídeo']),
    } }
  })

  /* ---- oportunidades y acciones ---- */
  const O: Opportunity[] = []
  const add = (o: Opportunity) => O.push(o)
  const act = threats.filter((t) => t.tier !== 'referencia')
  // Ofertas
  const bCheap = cheap(brand)
  if (combos?.medianMin != null && bCheap && bCheap.combo.price > combos.medianMin * 1.1)
    add({ area: 'Ofertas', canal: 'Terreno', prioridad: 'alta', hallazgo: `El combo de entrada de ${brand} (${usd(bCheap.combo.price)}) está por encima de la mediana de la competencia (${usd(combos.medianMin)}).`, accion: `Crear un combo de entrada cercano a ${usd(combos.medianMin)} (menos peso, mismos básicos) y usarlo como gancho en todas las redes.` })
  if (!bCheap) add({ area: 'Ofertas', canal: 'Terreno', prioridad: 'alta', hallazgo: `No hay combos de ${brand} con precio registrados.`, accion: 'Definir 3 combos (básico, familiar, cárnico) con peso, contenido y precio, y publicarlos de forma fija.' })
  const demanded = (combos?.demanded || []).slice(0, 3).map((d) => d.product.toLowerCase())
  if (demanded.length) add({ area: 'Ofertas', canal: 'Terreno', prioridad: 'media', hallazgo: `Lo que más piden los clientes en los comentarios: ${list(demanded)}.`, accion: `Destacar ${list(demanded)} en los combos y en el nombre del combo («Combo con ${demanded[0]}»).` })
  const adsRivals = comps.filter((c) => c.ads?.active)
  if (adsRivals.length) add({ area: 'Ofertas', canal: 'Digital', prioridad: 'alta', hallazgo: `${list(adsRivals.slice(0, 3).map((c) => `${c.name} (${c.ads!.active})`))} ${adsRivals.length === 1 ? 'tiene' : 'tienen'} anuncios activos en Facebook e Instagram.`, accion: `Lanzar una campaña segmentada por provincia (${list(provs)}) con el combo de entrada y la entrega garantizada; medir con el píxel de Meta.` })
  const promoRivals = (I.siteCompare?.rows || []).filter((r) => !r.isBrand && r.audit.promo)
  if (promoRivals.length && !site(brand)?.audit.promo) add({ area: 'Ofertas', canal: 'Digital', prioridad: 'media', hallazgo: `${list(promoRivals.slice(0, 3).map((r) => r.name))} muestra${promoRivals.length === 1 ? '' : 'n'} ofertas en su sitio y ${brand} no.`, accion: 'Oferta semanal visible («combo de la semana», envío gratis desde cierto importe) en el sitio y fijada en las redes.' })
  // Servicio en terreno: provincias
  I.provinceRows.forEach((p) => {
    const covered = !!bp.coverage[p.name]
    if (covered && !p.present.length) add({ area: 'Servicio', canal: 'Terreno', prioridad: 'alta', hallazgo: `En ${p.name} ${brand} tiene cobertura y no se detecta competencia con presencia.`, accion: `Posicionarse como «la tienda que sí llega a ${p.name}»: contenido local y anuncios dirigidos a quien envía a esa provincia.` })
    else if (!covered && p.present.length) add({ area: 'Servicio', canal: 'Terreno', prioridad: 'media', hallazgo: `En ${p.name} hay competencia (${list(p.present.slice(0, 3))}) y ${brand} no registra cobertura.`, accion: `Confirmar si se puede entregar en ${p.name}; si sí, registrarlo y anunciarlo; si no, responder con una alternativa clara.` })
  })
  const fastest = Math.min(...comps.filter((c) => c.deliveryHours && act.some((t) => t.name === c.name)).map((c) => c.deliveryHours), Infinity)
  if (isFinite(fastest) && bp.deliveryHours && bp.deliveryHours > fastest) add({ area: 'Servicio', canal: 'Terreno', prioridad: 'alta', hallazgo: `La competencia más rápida entrega en ${hrs(fastest)}; ${brand}, en ${hrs(bp.deliveryHours)}.`, accion: `Ofrecer una entrega exprés (${hrs(fastest)} o menos) en las cabeceras provinciales, aunque tenga un costo extra.` })
  if (isFinite(fastest) && bp.deliveryHours && bp.deliveryHours <= fastest) add({ area: 'Servicio', canal: 'Terreno', prioridad: 'media', hallazgo: `${brand} entrega en ${hrs(bp.deliveryHours)}, tan rápido o más que la competencia (${hrs(fastest)}).`, accion: 'Convertir la rapidez en el mensaje central: plazo garantizado en cada publicación y prueba con fotos de entregas reales.' })
  const cod = act.filter((t) => t.payments.includes('Pago contra entrega'))
  if (cod.length && !bp.payments.includes('Pago contra entrega')) add({ area: 'Servicio', canal: 'Terreno', prioridad: 'media', hallazgo: `${list(cod.slice(0, 3).map((t) => t.name))} ofrece${cod.length === 1 ? '' : 'n'} pago contra entrega.`, accion: 'Valorar una garantía equivalente («si no llega, te devolvemos el dinero») y comunicarla.' })
  const zelle = act.filter((t) => t.payments.includes('Zelle'))
  if (zelle.length && !bp.payments.includes('Zelle')) add({ area: 'Servicio', canal: 'Digital', prioridad: 'alta', hallazgo: `${list(zelle.slice(0, 3).map((t) => t.name))} acepta${zelle.length === 1 ? '' : 'n'} Zelle; ${brand} no lo comunica.`, accion: 'Aceptar y comunicar Zelle (u otro pago sin fricción para la diáspora) en el sitio, la bio y cada publicación.' })
  const unanswered = I.coverageQs.filter((q) => !q.answered)
  if (unanswered.length) add({ area: 'Servicio', canal: 'Digital', prioridad: 'alta', hallazgo: `${unanswered.length} consulta${unanswered.length === 1 ? '' : 's'} de cobertura sin responder (${list([...new Set(unanswered.map((q) => q.place))].slice(0, 4))}).`, accion: 'Responder cada consulta de cobertura en menos de 2 horas y fijar una publicación con los municipios a los que se llega.' })
  ;(I.siteCompare?.improve || []).slice(0, 2).forEach((x) => add({ area: 'Servicio', canal: 'Digital', prioridad: 'media', hallazgo: 'Sitio web: ' + x.replace(/ \(lo tienen? .*\)$/, '') + '.', accion: 'Incluirlo en la próxima mejora del sitio.' }))
  // Contenido
  if (!bp.reviews) add({ area: 'Contenido', canal: 'Terreno', prioridad: 'alta', hallazgo: `${brand} no tiene reseñas verificables.`, accion: 'Pedir a cada cliente una foto de la entrega y una reseña; publicar una por semana por provincia.' })
  const preferred = act.filter((t) => t.favor)
  if (preferred.length) add({ area: 'Contenido', canal: 'Terreno', prioridad: 'alta', hallazgo: `En los comentarios hay clientes que prefieren a ${list(preferred.slice(0, 3).map((t) => t.name))} frente a ${brand}.`, accion: 'Responder con hechos (plazo, precio, garantía) sin nombrar a la competencia y seguir esas conversaciones.' })
  if (I.social.negPct > I.social.posPct && I.social.total) add({ area: 'Contenido', canal: 'Digital', prioridad: 'alta', hallazgo: `Predominan las críticas (${I.social.negPct} % en contra).`, accion: 'Publicar respuestas a las quejas más repetidas y las mejoras hechas («nos dijeron…, lo cambiamos»).' })
  const tg = comps.filter((c) => c.telegram)
  if (tg.length) add({ area: 'Contenido', canal: 'Digital', prioridad: 'media', hallazgo: `${list(tg.slice(0, 3).map((c) => c.name))} publica${tg.length === 1 ? '' : 'n'} su catálogo en Telegram.`, accion: `Abrir o reforzar un canal de Telegram de ${brand} con el catálogo y precios actualizados cada semana.` })
  const video = (I.siteCompare?.rows || []).filter((r) => !r.isBrand && r.audit.video)
  if (!video.length) add({ area: 'Contenido', canal: 'Digital', prioridad: 'media', hallazgo: 'Ningún competidor medido usa vídeo en su sitio.', accion: 'Vídeos cortos de entregas reales (Reels, TikTok, estados de WhatsApp): diferencian y generan confianza.' })
  const order = { alta: 0, media: 1 }
  return { rows: [brandRow, ...rivals], opportunities: O.sort((a, b) => order[a.prioridad] - order[b.prioridad]).slice(0, 14) }
}

/* ---------- Contenidos para el posicionamiento regional por red social ---------- */
/** Ejemplo listo para publicar: formato, gancho o título y texto o guion. */
export interface PostExample { format: string; title: string; copy: string }
/** Reel o publicación real de la competencia que sirve de ejemplo, con cómo adaptarlo a la marca en esa provincia. */
export interface RivalExample { who: string; url: string; network: string; metrics: string; dynamics: string[]; text: string; adapt: string }
export interface NetworkPlan { network: string; goal: string; formats: string[]; frequency: string; ideas: { province: string; text: string; examples?: PostExample[]; fromRivals?: RivalExample[] }[] }
export interface RegionalContent { message: string; networks: NetworkPlan[]; calendar: { day: string; network: string; content: string }[] }

export function buildRegionalContent(I: Input & { fieldDigital: FieldDigital }): RegionalContent {
  const { brand, bp, provs, provinceRows, combos } = I
  const covered = provs.filter((p) => bp.coverage[p])
  const target = covered.length ? covered : provs
  const demanded = (combos?.demanded || []).slice(0, 3).map((d) => d.product.toLowerCase())
  const prod = demanded[0] || 'los básicos'
  const hours = bp.deliveryHours ? hrs(bp.deliveryHours) : ''
  const pays = bp.payments.filter((p) => STRONG_PAY.test(p))
  const rivalsIn = (p: Province) => provinceRows.find((r) => r.name === p)?.present || []
  const entry = combos?.cheapest.find((x) => x.who === brand)?.combo
  // mensaje central del posicionamiento: lo que distingue a la marca en la región
  const claims = [hours && `entrega en ${hours}`, pays.length ? `pago con ${list(pays.slice(0, 2))}` : '', entry && `combos desde ${usd(entry.price)}`, covered.length && `en ${list(covered)}`].filter(Boolean)
  const message = `${brand}: ${claims.length ? claims.join(', ') : 'combos a domicilio en el oriente'}. Cercanía local, entregas reales y respuesta rápida.`
  /* contexto de cada provincia: lugares por los que preguntan (o sus ciudades principales), competencia y cobertura */
  const ctx = (p: Province, i: number) => {
    const asked = [...new Set(I.coverageQs.filter((q) => q.province === p && normP(q.place) !== normP(p)).map((q) => q.place))].slice(0, 2)
    const towns = asked.length ? asked : (MAIN[p] || [p]).slice(0, 2)
    const rivals = rivalsIn(p)
    const edge = hours ? `entrega en ${hours}` : pays.length ? `pago con ${pays[0]}` : entry ? `combo desde ${usd(entry.price)}` : 'fotos de entregas reales'
    const angle = rivals.length ? `frente a ${list(rivals.slice(0, 2))}, destaca ${edge}` : `nadie más se anuncia aquí: «${brand} sí llega a ${p}»`
    const note = bp.coverage[p] ? '' : ' (confirma la cobertura antes de publicarlo)'
    return { p, i, towns: list(towns), asked: asked.length > 0, rivals, angle, note }
  }
  const per = (fn: (c: ReturnType<typeof ctx>) => string) => target.map((p, i) => ({ province: p, text: fn(ctx(p, i)) }))
  const pick = <T,>(arr: T[], i: number) => arr[i % arr.length]
  const networks: NetworkPlan[] = [
    { network: 'Facebook', goal: 'Confianza y alcance en los grupos y comunidades de cada provincia; captar consultas por Messenger y WhatsApp.', formats: ['Foto de entrega real con municipio', 'Publicación del combo con precio y peso', 'Respuesta pública a consultas de cobertura', 'Anuncio segmentado por provincia'], frequency: '4 publicaciones por semana + difusión en grupos de cada provincia',
      ideas: per((c) => pick([
        `Foto de una entrega en ${c.towns} con el combo y su precio; difúndela en los grupos de ${c.p}. Ángulo: ${c.angle}.`,
        `${c.asked ? `Respuesta pública a quienes preguntan por ${c.towns}` : `Publicación «¿Envías a ${c.towns}?»`}: municipios a los que se llega, plazo y cómo pedir. Ángulo: ${c.angle}.`,
        `Anuncio segmentado a quienes envían a ${c.p} (intereses: Cuba, ${c.towns}) con el combo de entrada. Ángulo: ${c.angle}.`,
      ], c.i) + c.note) },
    { network: 'Instagram', goal: 'Imagen de marca cuidada y prueba social visual para la diáspora que envía a la región.', formats: ['Reel de 15–30 s de una entrega', 'Carrusel «qué trae el combo»', 'Historias con encuestas («¿a qué municipio envías?»)', 'Destacados por provincia'], frequency: '3 publicaciones + historias diarias',
      ideas: per((c) => pick([
        `Reel «De Miami a ${c.towns}»: pedido, preparación y entrega; guárdalo en el destacado «${c.p}».`,
        `Carrusel «Lo que llega a ${c.p}»: contenido del combo (${demanded.length ? list(demanded) : prod}), peso y precio.`,
        `Historia con encuesta «¿Envías a ${c.towns}?» y respuesta con el plazo; guárdala en el destacado «${c.p}».`,
      ], c.i + 1) + (c.rivals.length ? ` Competencia en la zona: ${list(c.rivals.slice(0, 2))}.` : '') + c.note) },
    { network: 'TikTok', goal: 'Alcance orgánico entre los cubanos de fuera con vídeo auténtico y cercano.', formats: ['Vídeo de entrega con la reacción (con permiso)', '«Precio real de un combo»', 'Tendencias con humor local'], frequency: '3 vídeos por semana',
      ideas: per((c) => pick([
        `«Lo que trae un combo a ${c.towns}»: abrirlo (${demanded.length ? list(demanded) : 'arroz, aceite, pollo'}) y decir precio y plazo.`,
        `La reacción de una familia de ${c.towns} al recibir el combo (con permiso), con el texto «enviado desde fuera».`,
        `«Precio real de un combo en ${c.p}»: comparar lo que trae con lo que cuesta, sin nombrar a la competencia.`,
      ], c.i) + c.note) },
  ]
  // hasta 5 ejemplos de publicaciones y reels por provincia y red, listos para adaptar y publicar
  const E = (format: string, title: string, copy: string): PostExample => ({ format, title, copy })
  const price = entry ? usd(entry.price) : ''
  const payTxt = pays.length ? list(pays.slice(0, 2)) : 'tarjeta'
  const what = demanded.length ? list(demanded) : 'arroz, aceite y pollo'
  const EX: Record<string, (c: ReturnType<typeof ctx>) => PostExample[]> = {
    Facebook: (c) => [
      E('Reel 20–30 s', `Así llega un combo a ${c.towns}`, `Del pedido a la puerta: preparación, camino y entrega en ${c.towns}. Texto: «Tu familia en ${c.p} lo recibe${hours ? ` en ${hours}` : ''}. Pide por WhatsApp.» Difúndelo en los grupos de ${c.p}.`),
      E('Foto + texto', `Entregado hoy en ${c.towns} ✅`, `Foto de la entrega (con permiso) y el combo con su precio${price ? ` (desde ${price})` : ''}. Texto: «Otra familia feliz en ${c.p}. ¿Envías a ${c.p}? Escríbenos.»`),
      E('Publicación informativa', `¿Llegamos a tu municipio en ${c.p}?`, `Lista de municipios con entrega en ${c.p}, plazo y formas de pago (${payTxt}). Fíjala en la página y respóndela en los grupos donde pregunten.`),
      E('Sorteo', `Sorteo: un combo para tu familia en ${c.p}`, `«Comenta a qué municipio de ${c.p} enviarías y etiqueta a quien lo recibiría.» Bases claras, fecha del sorteo y ganador público.`),
      E('Anuncio segmentado', `Combos a ${c.p}${price ? ` desde ${price}` : ''}`, `Público: cubanos fuera de Cuba con familia en ${c.p}. Imagen del combo con precio y plazo. Ángulo: ${c.angle}.`),
    ],
    Instagram: (c) => [
      E('Reel 15–20 s', `De Miami a ${c.towns}`, `Tres planos: pedido en el móvil, combo preparado y entrega en ${c.towns}. Texto en pantalla: «${hours ? `En ${hours}` : 'Rápido'} y con foto de la entrega». Guárdalo en el destacado «${c.p}».`),
      E('Carrusel', `Lo que llega a ${c.p} en un combo`, `Una diapositiva por producto (${what}), peso y precio final; la última con «Pide por WhatsApp».`),
      E('Historias con encuesta', `¿Envías a ${c.towns}?`, `Encuesta «Sí / Aún no»; a quien responda «Sí», mensaje con el combo de la semana y el plazo.`),
      E('Reel testimonio', `Lo que dijo una familia de ${c.p}`, `Mensaje o audio de agradecimiento de un cliente (con permiso) sobre imágenes de la entrega.`),
      E('Publicación de oferta', `Oferta de la semana para ${c.p}`, `Combo con precio especial y fecha límite («pide antes del jueves para que llegue el fin de semana»).`),
    ],
    TikTok: (c) => [
      E('Vídeo 20–30 s', `Lo que trae un combo a ${c.towns}`, `Abrir el combo (${what}) y decir precio y plazo, con voz cercana. Texto: «enviado desde fuera».`),
      E('Vídeo reacción', `La reacción de una familia de ${c.p}`, `Entrega y reacción (con permiso). Texto en pantalla: «Lo mandó su hija desde Miami».`),
      E('Tendencia', `Cuando tu mamá en ${c.p} recibe el combo`, `Audio en tendencia con humor cercano, sin burlas; termina con el combo y el plazo.`),
      E('Comparación', `Precio real de un combo en ${c.p}`, `Lo que trae y lo que cuesta, sin nombrar a la competencia${c.rivals.length ? ` (aquí están ${list(c.rivals.slice(0, 2))})` : ''}.`),
      E('Directo', `Respondemos dudas de ${c.p}`, `Directo de 15 minutos: cobertura, pagos y plazos, mostrando los combos.`),
    ],
  }
  networks.forEach((n) => { const ex = EX[n.network]; if (ex) n.ideas = n.ideas.map((x, i) => { const c = ctx(target[i], i); return { ...x, examples: ex(c).slice(0, 5).map((e) => ({ ...e, copy: e.copy + (c.note && !e.copy.includes(c.note) ? c.note : '') })) } }) })
  const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
  const calendar = [
    { network: 'Facebook + Instagram', content: 'Catálogo y precios de la semana (publicación fijada)' },
    { network: 'Facebook', content: `Combo con precio y peso${entry ? ` (desde ${usd(entry.price)})` : ''}, difundido en grupos de ${target[0] || 'la región'}` },
    { network: 'Instagram + TikTok', content: `Vídeo de una entrega en ${target[1 % Math.max(1, target.length)] || target[0] || 'la región'}` },
    { network: 'Facebook', content: 'Respuesta pública a las consultas de cobertura de la semana' },
    { network: 'Instagram + TikTok', content: `Oferta de fin de semana con ${prod}` },
    { network: 'Facebook + Instagram', content: `Testimonio con foto de un cliente de ${target[2 % Math.max(1, target.length)] || target[0] || 'la región'}` },
    { network: 'TikTok', content: '«Lo que trae un combo»: contenido ligero y cercano' },
  ].map((x, i) => ({ day: days[i], ...x }))
  return { message, networks, calendar }
}
