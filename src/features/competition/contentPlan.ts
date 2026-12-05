/**
 * Plan de contenidos con datos (sin texto libre de la IA), siempre de acuerdo al momento en Cuba:
 * - Contexto del mes en Cuba y la campaña de la próxima fecha importante (Nochebuena, Día de las Madres…).
 * - Mensaje central con las ventajas reales de la marca frente a la competencia; lo que es peor, «a corregir».
 * - Qué funciona: dinámicas y formatos por su rendimiento real en el sector (frente a lo habitual de cada cuenta),
 *   con el ejemplo que mejor funcionó, y cómo le va a la marca (sus propias publicaciones).
 * - Mejor día y franja horaria (hora de Cuba) por red.
 * - Publicaciones listas con los datos de la marca (combos, pagos, plazo, provincias), sin huecos.
 * - Seguimiento: cada propuesta se registra; si la marca la publica (se detecta o se marca a mano) se mide su resultado.
 */
import { normL } from '@/features/comments/text'
import type { CombosInfo, CompRow } from './analyze'
import { fmtDay, type SeasonEvent } from './calendar'
import { isFoodCombo, validCombo, type Combo } from './combos'
import type { Province } from './data'
import { DYNAMICS, engagementOf, formatOf, isOnTopic, metricsTxt, notOffTopic, postKey, type DynamicKey, type SocialPost } from './social'
import type { BrandProfile } from './store'
import { monthTheme, RELIGIOUS } from './strategy'

const DAY = 864e5
const list = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' y ' + a[a.length - 1])
const hrsTxt = (h: number) => (h <= 48 ? `${h} h` : `${Math.round(h / 24)} días`)
const money = (v: number, c = 'USD') => `${String(v % 1 ? v.toFixed(2) : v).replace('.', ',')} ${c}`
const median = (l: number[]) => { const s = l.filter((x) => isFinite(x)).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const r1 = (x: number) => Math.round(x * 10) / 10

/* ---------------- contexto del mes en Cuba ---------------- */
export interface MonthContext { name: string; themes: string[]; products: string[]; cautions: string[] }
/** Lo que vive Cuba (y la diáspora que envía) cada mes: temas, productos con sentido y lo que hay que cuidar. */
const MONTHS: Omit<MonthContext, 'name'>[] = [
  { themes: ['Día de Reyes (6 de enero) para los niños', 'vuelta a la rutina tras las fiestas: la familia necesita reponer la despensa'], products: ['dulces y golosinas', 'leche', 'arroz, aceite y pollo'], cautions: [] },
  { themes: ['San Valentín (14 de febrero): amor y amistad, también para la madre o los abuelos', 'mes corto antes de la subida del calor'], products: ['dulces', 'combo para la pareja o la madre'], cautions: [] },
  { themes: ['Día de la Mujer (8 de marzo)', 'empieza el calor: más consumo eléctrico y apagones más largos'], products: ['combo para las mujeres de la familia', 'alimentos que no necesitan refrigeración'], cautions: ['con apagones, evita prometer productos que necesiten frío'] },
  { themes: ['calor y apagones más frecuentes', 'preparación del Día de las Madres (mayo): se pide con antelación'], products: ['enlatados y alimentos que no necesitan refrigeración', 'agua y refrescos'], cautions: ['con apagones, evita prometer productos que necesiten frío'] },
  { themes: ['Día de las Madres (segundo domingo): la fecha de más envíos del año tras diciembre', 'Romerías de Mayo en Holguín'], products: ['combo Día de las Madres con un detalle dulce', 'cárnicos para la comida familiar'], cautions: [] },
  { themes: ['Día de los Padres (tercer domingo)', 'empieza la temporada ciclónica (1 de junio)', 'fin del curso escolar'], products: ['combo cárnico o con bebidas', 'combo de emergencia: agua, enlatados, velas, fósforos, pilas'], cautions: ['ante un ciclón, informa antes de vender: entregas, demoras y cómo ayudar'] },
  { themes: ['vacaciones de verano: los niños en casa', 'carnaval de Santiago de Cuba', 'calor intenso y apagones'], products: ['merienda y refrescos', 'combo infantil (Día de los Niños, tercer domingo)', 'alimentos que no necesitan refrigeración'], cautions: ['con apagones, evita prometer productos que necesiten frío'] },
  { themes: ['pleno verano y apagones', 'preparación del regreso a clases (septiembre)', 'temporada ciclónica activa'], products: ['agua, refrescos y enlatados', 'combo «Regreso a clases» (merienda y aseo)'], cautions: ['ante un ciclón, informa antes de vender: entregas, demoras y cómo ayudar'] },
  { themes: ['inicio del curso escolar', 'Virgen de la Caridad del Cobre (8 de septiembre), de gran arraigo en el oriente', 'pico de la temporada ciclónica'], products: ['merienda escolar y aseo', 'combo de emergencia'], cautions: ['sin uso comercial de símbolos religiosos', 'ante un ciclón, informa antes de vender: entregas, demoras y cómo ayudar'] },
  { themes: ['temporada ciclónica', 'la diáspora empieza a planear los envíos de fin de año'], products: ['combo de emergencia', 'reserva anticipada de combos de diciembre'], cautions: ['ante un ciclón, informa antes de vender: entregas, demoras y cómo ayudar'] },
  { themes: ['Acción de Gracias y Black Friday en la diáspora de EE. UU.', 'fin de la temporada ciclónica (30 de noviembre)', 'arranca la planificación de Nochebuena'], products: ['ofertas por tiempo limitado', 'reserva de combos navideños'], cautions: [] },
  { themes: ['San Lázaro (17 de diciembre), de gran arraigo', 'Nochebuena y Navidad: cerdo asado, congrí y yuca en la reunión familiar', 'Fin de año: el mes de más envíos'], products: ['cerdo y cárnicos', 'arroz, frijoles negros y yuca', 'bebidas y dulces (turrón)'], cautions: ['sin uso comercial de símbolos religiosos', 'avisa del último día para pedir: las entregas se saturan'] },
]
const MONTH_NAMES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const monthContext = (now = Date.now()): MonthContext => { const m = new Date(now).getMonth(); return { name: MONTH_NAMES[m], ...MONTHS[m] } }

/* ---------------- ventajas reales y lo que hay que corregir ---------------- */
export interface Advantage { claim: string; vs: string }
export interface Fix { issue: string; action: string }
/** Un combo de verdad (no un producto suelto en su paquete): lo dice su nombre o lleva 3 productos distintos o más. */
export const isRealCombo = (c: Combo) => !/^(paquete|bolsa|saco)s? de\b/i.test(c.name.trim()) && (/combo|jaba|cesta|canasta|caja|kit|modulo/i.test(normL(c.name)) || new Set(c.items.map((i) => i.product)).size >= 3)
const DISTINCT_PAY = /^(zelle|paypal|tropipay|bizum|pago contra entrega|efectivo|cashapp|wise|criptomoneda)/i
export function advantagesOf(brand: string, bp: BrandProfile, rows: CompRow[], combos: CombosInfo | null | undefined, provs: readonly Province[]) {
  const rivals = rows.filter((r) => r.kind !== 'marca')
  const adv: Advantage[] = [], fix: Fix[] = []
  // plazo de entrega
  const h = bp.deliveryHours || 0, mh = median(rivals.map((r) => r.hours).filter((x) => x > 0))
  if (h && mh) {
    if (h <= mh * 0.9) adv.push({ claim: `entrega en ${hrsTxt(h)}`, vs: `la competencia tarda ${hrsTxt(Math.round(mh))} de mediana` })
    else if (h > mh * 1.2) fix.push({ issue: `Tu plazo de entrega (${hrsTxt(h)}) es más largo que el de la competencia (${hrsTxt(Math.round(mh))} de mediana).`, action: 'No lo destaques en los anuncios; si puedes, ofrece una entrega exprés en las ciudades principales y comunícala.' })
  } else if (!h) fix.push({ issue: 'Tu plazo de entrega no está publicado.', action: 'Publícalo («entrega en X días») en el sitio y en una publicación fijada: es lo primero que pregunta quien envía.' })
  // precio de entrada (en dólares)
  // (el combo de entrada: el combo de verdad más barato, no un producto suelto como «Paquete de pollo 10 lb»)
  const mine = (bp.combos || []).filter((c) => validCombo(c) && isFoodCombo(c) && isRealCombo(c) && c.currency === 'USD' && c.price >= 5).sort((a, b) => a.price - b.price)[0] || combos?.cheapest.find((x) => x.kind === 'marca')?.combo
  const mm = combos?.medianMin ?? null
  if (mine && mine.currency === 'USD' && mm != null) {
    if (mine.price <= mm) adv.push({ claim: `combos desde ${money(mine.price)}`, vs: `el combo de entrada de la competencia está en ${money(mm)} de mediana` })
    else fix.push({ issue: `Tu combo de entrada (${money(mine.price)}) está por encima de la mediana de la competencia (${money(mm)}).`, action: 'Crea o destaca un combo básico más barato para atraer el primer pedido.' })
  } else if (!mine) fix.push({ issue: 'No hay combos de tu marca con precio publicados.', action: 'Publica 3 combos (básico, familiar y cárnico) con contenido, peso y precio.' })
  // formas de pago que distinguen (no las tarjetas, que acepta casi todo el mundo)
  const pays = bp.payments.filter((p) => DISTINCT_PAY.test(p))
  const share = (p: string) => rivals.filter((r) => r.payments.some((x) => normL(x) === normL(p))).length / Math.max(1, rivals.length)
  pays.filter((p) => share(p) < 0.5).slice(0, 2).forEach((p) => adv.push({ claim: `pago con ${p}`, vs: `solo ${Math.round(share(p) * 100)} % de la competencia lo ofrece` }))
  const zelleShare = rivals.filter((r) => r.zelle).length / Math.max(1, rivals.length)
  if (!bp.payments.some((p) => /zelle/i.test(p)) && zelleShare >= 0.3) fix.push({ issue: `No aceptas Zelle y ${Math.round(zelleShare * 100)} % de la competencia sí.`, action: 'Valora añadir Zelle: es el pago más usado por la diáspora en EE. UU.' })
  // cobertura
  const covered = provs.filter((p) => bp.coverage[p])
  const mp = median(rivals.map((r) => r.provinces))
  if (covered.length && mp != null && covered.length > mp) adv.push({ claim: covered.length === provs.length ? `en ${provs.length === 5 ? 'las 5 provincias del oriente' : list([...provs])}` : `en ${list(covered)}`, vs: `la competencia llega a ${mp} de mediana` })
  if (!bp.reviews) fix.push({ issue: 'No hay reseñas públicas de tu marca.', action: 'Pide a los clientes satisfechos una reseña (Google, Facebook) y publica fotos de entregas con permiso.' })
  return { advantages: adv, fixes: fix, message: `${brand}: ${adv.length ? adv.map((a) => a.claim).join(', ') : 'combos a domicilio en el oriente'}. Cercanía local y entregas reales.` }
}

/* ---------------- qué funciona (sector y marca) ---------------- */
export interface DynRank { key: DynamicKey; label: string; idea: string; posts: number; lift: number; brandPosts: number; brandLift: number | null; example?: { who: string; url: string; text: string; metrics: string } }
/** Rendimiento de cada publicación frente a lo habitual de su cuenta (mediana): compara cuentas grandes y pequeñas. */
function relative(posts: SocialPost[]) {
  const acc = (p: SocialPost) => p.account || p.who + '|' + p.network
  const med = new Map<string, number | null>()
  ;[...new Set(posts.map(acc))].forEach((a) => med.set(a, median(posts.filter((p) => acc(p) === a).map(engagementOf).filter((e) => e > 0))))
  return posts.map((p) => { const m = med.get(acc(p)); const e = engagementOf(p); return { p, r: m && e > 0 ? e / m : null } }).filter((x): x is { p: SocialPost; r: number } => x.r != null)
}
export function whatWorks(posts: SocialPost[], isBrand: (who: string) => boolean, minPosts = 3, now = Date.now()) {
  // (sin las de otros temas: recargas, viajes, tecnología… no son referencia para una marca de combos)
  const own = posts.filter((p) => p.source === 'perfil' && notOffTopic(p.text) && !(p.postedAt && p.at - p.postedAt > 60 * DAY))
  const sector = relative(own.filter((p) => !isBrand(p.who))), brand = relative(own.filter((p) => isBrand(p.who)))
  const dyn: DynRank[] = DYNAMICS.map((d) => {
    const s = sector.filter((x) => x.p.dynamics.includes(d.key)), b = brand.filter((x) => x.p.dynamics.includes(d.key))
    // el ejemplo: una publicación que trata del negocio (combos, envíos, ofertas…)
    const best = [...s].filter((x) => (x.p.postedAt ?? x.p.at) >= now - 120 * DAY && x.p.text && isOnTopic(x.p.text)).sort((a, z) => z.r - a.r)[0]
    return { key: d.key, label: d.label, idea: d.idea, posts: s.length, lift: s.length ? r1(s.reduce((a, x) => a + x.r, 0) / s.length) : 0, brandPosts: b.length, brandLift: b.length ? r1(b.reduce((a, x) => a + x.r, 0) / b.length) : null,
      ...(best ? { example: { who: best.p.who, url: best.p.url, text: best.p.text.slice(0, 110), metrics: metricsTxt(best.p) } } : {}), accounts: new Set(s.map((x) => x.p.who)).size }
  // (con 3 publicaciones o más y de 2 cuentas o más: una sola cuenta no dice qué funciona en el sector)
  }).filter((x) => x.posts >= minPosts && x.accounts >= 2).map(({ accounts: _a, ...x }) => x).sort((a, b) => b.lift - a.lift)
  const formats = (['reel', 'publicacion'] as const).map((f) => { const s = sector.filter((x) => formatOf(x.p.url) === f); return { format: f, posts: s.length, lift: s.length ? r1(s.reduce((a, x) => a + x.r, 0) / s.length) : 0 } }).filter((x) => x.posts >= minPosts)
  return { dynamics: dyn, formats }
}
/** Punto de partida de la marca en redes: cuánto publica, cómo le va frente al sector y qué formato le funciona. */
export function brandBaseline(posts: SocialPost[], isBrand: (who: string) => boolean, brandCadence: number | null, sectorPerWeek: number | null) {
  const mine = posts.filter((p) => p.source === 'perfil' && isBrand(p.who))
  if (!mine.length) return null
  const eng = median(mine.map(engagementOf).filter((e) => e > 0))
  const fmts = (['reel', 'publicacion'] as const).map((f) => ({ f, e: median(mine.filter((p) => formatOf(p.url) === f).map(engagementOf).filter((e) => e > 0)) })).filter((x) => x.e != null)
  const bestFormat = fmts.length > 1 ? fmts.sort((a, b) => b.e! - a.e!)[0].f : undefined
  const notes = [
    brandCadence != null && sectorPerWeek != null ? (brandCadence < sectorPerWeek * 0.7 ? `Publicas unas ${String(brandCadence).replace('.', ',')} veces por semana; la competencia, ${String(sectorPerWeek).replace('.', ',')}: sube el ritmo.` : `Tu ritmo (${String(brandCadence).replace('.', ',')} por semana) está a la altura de la competencia (${String(sectorPerWeek).replace('.', ',')}).`) : '',
    bestFormat ? `Te funcionan mejor ${bestFormat === 'reel' ? 'los reels y vídeos' : 'las publicaciones de foto o texto'}.` : '',
  ].filter(Boolean)
  return { posts: mine.length, perWeek: brandCadence, sectorPerWeek, median: eng, bestFormat, notes }
}

/* ---------------- mejor día y franja (hora de Cuba) ---------------- */
const WEEK = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const slotOf = (h: number) => (h < 6 ? 'madrugada (0–6 h)' : h < 12 ? 'mañana (6–12 h)' : h < 18 ? 'tarde (12–18 h)' : 'noche (18–24 h)')
/** Día de la semana y hora en Cuba de un instante. */
export function havana(t: number) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Havana', weekday: 'short', hour: 'numeric', hour12: false }).formatToParts(new Date(t))
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.find((p) => p.type === 'weekday')!.value)
  return { day: WEEK[wd], hour: +(parts.find((p) => p.type === 'hour')!.value) % 24 }
}
export interface BestTime { network: string; day?: string; slot?: string; dayLift?: number; slotLift?: number; n: number }
/** Por red: el día y la franja en que las publicaciones del sector rinden más que lo habitual de su cuenta (con 3 o más publicaciones). */
export function bestTimes(posts: SocialPost[], minPosts = 3): BestTime[] {
  // (solo las que traen la hora exacta: las fechadas por el texto quedan a medianoche)
  const timed = relative(posts.filter((p) => p.source === 'perfil' && p.postedAt && p.postedAt % DAY !== 0))
  const NET: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' }
  return (['facebook', 'instagram', 'tiktok'] as const).map((net) => {
    const l = timed.filter((x) => x.p.network === net).map((x) => ({ ...havana(x.p.postedAt!), r: x.r }))
    const best = <K extends 'day' | 'slot'>(key: K) => {
      const g = new Map<string, number[]>()
      l.forEach((x) => { const k = key === 'day' ? x.day : slotOf(x.hour); g.set(k, [...(g.get(k) || []), x.r]) })
      return [...g.entries()].filter(([, v]) => v.length >= minPosts).map(([k, v]) => ({ k, lift: r1(v.reduce((a, b) => a + b, 0) / v.length) })).sort((a, b) => b.lift - a.lift)[0]
    }
    const d = best('day'), s = best('slot')
    return { network: NET[net], n: l.length, ...(d && d.lift >= 1.1 ? { day: d.k, dayLift: d.lift } : {}), ...(s && s.lift >= 1.1 ? { slot: s.k, slotLift: s.lift } : {}) }
  }).filter((x) => x.day || x.slot)
}

/* ---------------- publicaciones listas con los datos de la marca ---------------- */
export interface ReadyPost { id: string; title: string; network: string; when: string; text: string; goal: string; basis: string; dynamic?: DynamicKey }
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 } return h.toString(36) }
const comboLine = (c0: Combo) => { const c = { ...c0, items: c0.items.filter((x, i, a) => a.findIndex((y) => y.product === x.product) === i) }; return `${c.name}${c.items.length ? ` (${c.items.slice(0, 5).map((i) => `${i.product.toLowerCase()}${i.qty ? ` ${String(i.qty).replace('.', ',')} ${i.unit}` : ''}`).join(', ')}${c.items.length > 5 ? '…' : ''})` : ''}${c.weightLb >= 3 ? `, ${String(c.weightLb).replace('.', ',')} lb` : ''}: ${money(c.price, c.currency)}` }
/** Combo de la marca que pega con una fecha (cerdo para Nochebuena, dulces para Reyes…); si no, el más barato. */
const EVENT_GOODS: Record<string, RegExp> = { nochebuena: /navid|nochebuena|cena|cerdo|carne|pierna|lomo|parrillada/, finano: /fin de ano|cena|fiesta|parrillada|cerdo|cerveza|refresco|bebida|dulce/, reyes: /dulce|galleta|leche|caramelo|chocolate/, ninos: /dulce|galleta|leche|merienda/, madres: /dulce|cafe|galleta/, padres: /cerdo|carne|cerveza/, curso: /galleta|leche|merienda|aseo|jabon/, ciclones: /enlatad|agua|atun|sardina|vela/ }
export function readyPosts(I: { brand: string; bp: BrandProfile; provs: readonly Province[]; events: SeasonEvent[]; month: MonthContext; works: DynRank[]; times: BestTime[]; advantages: Advantage[]; ambassadors: string[]; unanswered: string[]; now?: number }): ReadyPost[] {
  const now = I.now ?? Date.now(), ym = new Date(now).toISOString().slice(0, 7)
  const combos = (I.bp.combos || []).filter((c) => validCombo(c) && isFoodCombo(c) && c.price >= 5).sort((a, b) => a.price - b.price)
  // combos de verdad (varios productos) antes que un producto suelto en paquete
  const real = combos.filter(isRealCombo)
  const spread = (l: Combo[]) => (l.length <= 3 ? l : [l[0], l[l.length >> 1], [...l].sort((a, b) => b.weightLb - a.weightLb || b.price - a.price)[0]].filter((c, i, a) => a.indexOf(c) === i))
  const pick3 = real.length >= 2 ? spread(real) : combos.length <= 3 ? combos : [combos[0], combos[combos.length >> 1], [...combos].sort((a, b) => b.weightLb - a.weightLb)[0]].filter((c, i, a) => a.indexOf(c) === i)
  const pays = I.bp.payments.filter((p) => !/^pago en /i.test(p))
  const covered = I.provs.filter((p) => I.bp.coverage[p])
  const plazo = I.bp.deliveryHours ? `Entrega en ${hrsTxt(I.bp.deliveryHours)}` : ''
  const when = (net: string) => { const t = I.times.find((x) => net.includes(x.network)); return t ? [t.day && `el ${t.day}`, t.slot && `por la ${t.slot}`].filter(Boolean).join(' ') : 'según tu calendario' }
  const rankOf = (k: DynamicKey) => I.works.findIndex((w) => w.key === k)
  const basisOf = (k: DynamicKey) => { const w = I.works.find((x) => x.key === k); return w ? `${w.label}: rinde ×${String(w.lift).replace('.', ',')} lo habitual en el sector${w.example ? ` (p. ej. ${w.example.who})` : ''}` : '' }
  const out: ReadyPost[] = []
  const add = (x: Omit<ReadyPost, 'id' | 'when'> & { when?: string }) => out.push({ ...x, when: x.when || when(x.network), id: hash(x.title + '|' + ym) })
  // 1) la campaña de la próxima fecha (si se pide con antelación y falta poco)
  const ev = I.events.find((e) => e.orderBy && e.daysLeft <= 35 && !RELIGIOUS.test(e.key))
  if (ev) {
    const goods = EVENT_GOODS[ev.key]
    const c = (goods && [...real, ...combos].find((x) => goods.test(normL(x.name + ' ' + x.items.map((i) => i.product).join(' '))))) || real[0] || combos[0]
    add({ title: `Campaña ${ev.name}`, network: 'Facebook + Instagram', dynamic: 'fecha',
      text: `«${ev.name} con tu familia en ${covered.length ? list(covered) : 'Cuba'}: ${c ? comboLine(c) : '[elige un combo para la fecha]'}. Pide antes del ${fmtDay(ev.orderBy!)} para que llegue a tiempo.${pays.length ? ` Pago con ${list(pays.slice(0, 3))}.` : ''}»`,
      goal: `Llegar a tiempo a ${ev.name} (faltan ${ev.daysLeft} días; empieza a publicar ${ev.startAt <= now + DAY ? 'ya' : `el ${fmtDay(ev.startAt)}`}).`, basis: `Fecha importante en Cuba y en la diáspora${basisOf('fecha') ? ` · ${basisOf('fecha')}` : ''}` })
  }
  // 2) los combos de la marca con su contenido y precio
  if (pick3.length) add({ title: 'Nuestros combos con precio', network: 'Facebook + Instagram', dynamic: 'informativo',
    text: `«Combos ${I.brand} para ${covered.length ? list(covered) : 'el oriente'}:\n${pick3.map((c) => `· ${comboLine(c)}`).join('\n')}${plazo && I.advantages.some((a) => /^entrega/.test(a.claim)) ? `\n${plazo}.` : ''}${pays.length ? ` Pago con ${list(pays.slice(0, 3))}.` : ''}»`,
    goal: 'Que quien compara vea precio, contenido y peso sin escribir.', basis: basisOf('informativo') || 'Los precios visibles son lo que más se pregunta en los comentarios' })
  // 3) el contexto del mes en Cuba
  const mc = I.month
  const ctxCombo = combos.find((c) => mc.products.some((p) => p.split(/,| y /).some((w) => w.trim().length > 3 && normL(c.name + ' ' + c.items.map((i) => i.product).join(' ')).includes(normL(w.trim()).split(' ')[0]))))
  const theme = monthTheme(mc, ev)
  add({ title: `${mc.name[0].toUpperCase()}${mc.name.slice(1)} en Cuba: ${theme}`, network: 'Facebook', dynamic: 'familia',
    text: `«En ${mc.name}, ${theme}. ${ctxCombo ? `Para eso: ${comboLine(ctxCombo)}.` : `Lo que más ayuda ahora: ${list(mc.products.slice(0, 2))}.`} Tu familia lo recibe en casa.»`,
    goal: 'Hablar de lo que vive la familia este mes, no solo del producto.', basis: [`Contexto de ${mc.name} en Cuba`, basisOf('familia')].filter(Boolean).join(' · ') + (mc.cautions.length ? ` · Cuidado: ${mc.cautions[0]}` : '') })
  // 4) pagos y cobertura (con la ventaja real, si la hay)
  if (pays.length || covered.length) add({ title: 'Cómo pedir: pagos, cobertura y plazo', network: 'Facebook', dynamic: 'informativo',
    text: `«Pide desde donde estés${pays.length ? ` con ${list(pays.slice(0, 4))}` : ''}. Entregamos en ${covered.length ? list(covered) : '[provincias]'}${plazo ? `. ${plazo}` : ''}.${I.advantages.length ? ` ${I.advantages[0].claim[0].toUpperCase()}${I.advantages[0].claim.slice(1)}.` : ''} Escríbenos por WhatsApp.»`,
    goal: 'Fijarla en la página: responde las dudas de pago y cobertura.', basis: basisOf('informativo') || 'Las dudas de pago y cobertura frenan la compra' })
  // 5) testimonio y embajadores; respuestas de cobertura pendientes
  if (I.ambassadors.length) add({ title: 'Gracias a quienes nos recomiendan', network: 'Facebook', dynamic: 'testimonio', text: `«${list(I.ambassadors.slice(0, 2))} ya lo dijeron: ${I.brand} llega a su familia en el oriente. ¡Gracias por recomendarnos!»`, goal: 'Aprovechar la prueba social que ya existe (con su permiso).', basis: basisOf('testimonio') || 'Prueba social real' })
  else if (!I.bp.reviews) add({ title: 'Foto de una entrega real', network: 'Facebook + Instagram', dynamic: 'testimonio', text: `«Así recibió una familia de ${covered[0] || 'Holguín'} su combo${combos[0] ? ` (${combos[0].name})` : ''}. Si ya compraste con nosotros, cuéntanos cómo te fue.»`, goal: 'Empezar un historial de reseñas y fotos de entregas (con permiso).', basis: basisOf('testimonio') || 'Sin reseñas públicas todavía' })
  if (I.unanswered.length) add({ title: 'Respuesta pública de cobertura', network: 'Facebook', dynamic: 'informativo', text: `«¿Llegamos a ${list(I.unanswered.slice(0, 3))}? ${covered.length ? `Entregamos en ${list(covered)}` : '[respuesta]'}${plazo ? `; ${plazo.toLowerCase()}` : ''}. Escríbenos tu municipio por WhatsApp.»`, goal: 'No dejar consultas de cobertura sin respuesta.', basis: 'Preguntas reales de tus comentarios' })
  // (las de las dinámicas que mejor funcionan primero)
  return out.sort((a, b) => (a.dynamic === 'fecha' ? -1 : 0) - (b.dynamic === 'fecha' ? -1 : 0) || (rankOf(a.dynamic!) < 0 ? 99 : rankOf(a.dynamic!)) - (rankOf(b.dynamic!) < 0 ? 99 : rankOf(b.dynamic!)))
}

/* ---------------- seguimiento de las propuestas ---------------- */
export interface ProposalRec { id: string; title: string; text: string; network: string; createdAt: number; status: 'pendiente' | 'publicada' | 'descartada'; url?: string; publishedAt?: number; auto?: boolean }
const words = (t: string) => new Set(normL(t).replace(/[^a-z0-9ñ ]/g, ' ').split(/\s+/).filter((w) => w.length >= 5 && !/^(combo|combos|familia|nuestros|entrega|pedido|precio)$/.test(w)))
/** Registra las propuestas nuevas y detecta las publicadas en las redes de la marca (por las palabras que comparten). */
export function trackProposals(prev: ProposalRec[], ready: ReadyPost[], posts: SocialPost[], isBrand: (who: string) => boolean, now = Date.now()): ProposalRec[] {
  const out = [...prev]
  ready.forEach((r) => { if (!out.some((x) => x.id === r.id)) out.push({ id: r.id, title: r.title, text: r.text, network: r.network, createdAt: now, status: 'pendiente' }) })
  const mine = posts.filter((p) => p.source === 'perfil' && isBrand(p.who) && p.text)
  return out.map((x) => {
    if (x.status !== 'pendiente') return x
    const w = words(x.title + ' ' + x.text)
    const hit = mine.filter((p) => (p.postedAt ?? p.at) >= x.createdAt - DAY).map((p) => { const pw = words(p.text); const shared = [...w].filter((y) => pw.has(y)).length; return { p, s: shared / Math.max(1, Math.min(w.size, pw.size)) } }).sort((a, b) => b.s - a.s)[0]
    return hit && hit.s >= 0.4 ? { ...x, status: 'publicada' as const, url: hit.p.url, publishedAt: hit.p.postedAt ?? hit.p.at, auto: true } : x
  }).filter((x) => x.status !== 'pendiente' || now - x.createdAt < 90 * DAY).slice(-80)
}
export interface ProposalResult { title: string; status: ProposalRec['status']; url?: string; metrics?: string; lift: number | null }
/** Cómo funcionó cada propuesta publicada: su interacción frente a la mediana de la marca. */
export function proposalResults(recs: ProposalRec[], posts: SocialPost[], isBrand: (who: string) => boolean): ProposalResult[] {
  const mine = posts.filter((p) => p.source === 'perfil' && isBrand(p.who))
  const med = median(mine.map(engagementOf).filter((e) => e > 0))
  return recs.filter((x) => x.status === 'publicada').map((x) => {
    const p = x.url ? mine.find((y) => postKey(y.url) === postKey(x.url!)) : undefined
    return { title: x.title, status: x.status, url: x.url, ...(p ? { metrics: metricsTxt(p) } : {}), lift: p && med ? r1(engagementOf(p) / med) : null }
  })
}
