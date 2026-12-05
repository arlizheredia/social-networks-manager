/**
 * Catálogo completo de combos de cada competidor y su historial de precios.
 *
 * - Mapa del sitio (sitemap.xml): sus direcciones de combos (categorías y productos) sin adivinarlas. Una vez al mes.
 * - Página de cada combo: los que no traen contenido en el listado (o solo aparecen en el mapa del sitio) se leen de su
 *   propia página, unos pocos en cada actualización; lo leído se recuerda (no se vuelve a leer en 30 días).
 * - Historial: el precio de cada combo en cada lectura, para ver subidas, bajadas, combos nuevos y retirados.
 */
import { normL } from '@/features/comments/text'
import { extractCombos, isArticleUrl, MAX_COMBOS, perLbOf, structuredCombos, validCombo, type Combo, type StoreProduct } from './combos'
import type { Competitor } from './store'

const DAY = 864e5
/** Dirección sin lo que no la identifica (#, parámetros de campaña, barra final). */
export const urlKey = (u: string) => String(u || '').split('#')[0].replace(/[?&](srsltid|utm_[a-z]+|fbclid|gclid|add-to-cart)=[^&]*/gi, '').replace(/[?&]$/, '').replace(/\/$/, '').replace(/^https?:\/\/(www\.)?/i, '').toLowerCase()

/* ---------------- mapa del sitio ---------------- */
/** Direcciones donde suele estar el mapa del sitio (WordPress/Yoast/Rank Math, Shopify, genéricos). */
export const SITEMAP_PATHS = ['/sitemap.xml', '/sitemap_index.xml', '/product-sitemap.xml', '/wp-sitemap.xml']
const COMBO_URL = /(combo|jaba|cesta|canasta|modulo)/i
const PRODUCT_URL = /\/(products?|producto|p|item|articulo)\/[^/]+/i
const CATEGORY_URL = /\/(categor(y|ia)[^/]*|product-category|categoria-producto|collections?|shop\/category|tienda\/categoria)\//i
const ASSET = /\.(jpe?g|png|webp|gif|svg|pdf|mp4)(\?|$)/i
/**
 * Lo que da un mapa del sitio: otros mapas a leer (los de productos y categorías primero), páginas de categorías de
 * combos y páginas de cada combo, solo de su mismo sitio.
 */
export function fromSitemap(text: string, site: string) {
  const host = (() => { try { return new URL(site).hostname.replace(/^www\./, '') } catch { return '' } })()
  const urls = String(text || '').split('\n').map((x) => x.trim()).filter((u) => /^https?:\/\//.test(u) && (() => { try { return new URL(u).hostname.replace(/^www\./, '') === host } catch { return false } })())
  const xml = urls.filter((u) => /\.xml(\?|$)/i.test(u))
  const children = [...xml.filter((u) => /(product|producto|combo|categor|collection)/i.test(u)), ...xml.filter((u) => !/(product|producto|combo|categor|collection)/i.test(u) && !/(post|page|author|tag|attachment|blog)/i.test(u))].slice(0, 3)
  const pages = urls.filter((u) => !/\.xml(\?|$)/i.test(u) && !ASSET.test(u) && !isArticleUrl(u) && COMBO_URL.test(decodeURIComponent(u.replace(/^https?:\/\/[^/]+/, ''))))
  return { children, catalog: pages.filter((u) => CATEGORY_URL.test(u)).slice(0, 5), products: pages.filter((u) => !CATEGORY_URL.test(u)).slice(0, 300) }
}

/* ---------------- página de cada combo ---------------- */
export interface ComboPageMemo { at: number; c?: Combo; /** página con varios combos (listado): todos */ more?: Combo[] }
/**
 * Páginas de combos que conviene leer de un competidor: primero las de sus combos sin contenido, después las del mapa
 * del sitio que aún no están entre sus combos. Las ya leídas no se repiten en 30 días (las vacías, en 60).
 */
export function detailTargets(c: Pick<Competitor, 'url' | 'combos' | 'comboUrls' | 'comboPages'>, max: number, now = Date.now()) {
  const memo = c.comboPages || {}
  const host = (() => { try { return new URL(c.url || '').hostname.replace(/^www\./, '') } catch { return '' } })()
  const mine = (u: string) => { try { return !!host && new URL(u).hostname.replace(/^www\./, '') === host } catch { return false } }
  const fresh = (u: string) => { const m = memo[urlKey(u)]; return !!m && now - m.at < (m.c || m.more ? 30 : 60) * DAY }
  const known = new Set((c.combos || []).map((x) => urlKey(x.url)))
  const bare = (c.combos || []).filter((x) => x.food !== false && (x.items.length < 2 || !x.weightLb) && x.url && mine(x.url) && !CATEGORY_URL.test(x.url) && !fresh(x.url)).map((x) => x.url)
  const extra = (c.comboUrls || []).filter((u) => !known.has(urlKey(u)) && !fresh(u))
  // (las páginas de un producto antes que los listados)
  return [...new Set([...bare, ...extra.filter((u) => PRODUCT_URL.test(u)), ...extra])].filter((u) => !isArticleUrl(u)).slice(0, max)
}
/** El combo de su propia página: el de sus datos estructurados (JSON-LD) o, si no, el leído del texto con el nombre del título. */
export function comboFromPage(p: { url: string; title: string; text: string; ld?: StoreProduct[] }): Combo | null {
  const st = structuredCombos((p.ld || []).map((x) => ({ ...x, url: x.url || p.url })))
  const mine = st.find((x) => urlKey(x.url) === urlKey(p.url)) || st[0]
  const fromText = extractCombos(`${p.title}\n${p.text}`, p.url)
  const t = normL(p.title).split(/\s[-–|]\s/)[0]
  const txt = fromText.find((x) => t.includes(normL(x.name)) || normL(x.name).includes(t)) || (fromText.length === 1 ? fromText[0] : undefined)
  const best = mine || txt
  if (!best) return null
  // del texto, el contenido si los datos estructurados no lo traen (la descripción suele ser breve)
  const items = best.items.length >= 2 ? best.items : txt && txt.items.length > best.items.length ? txt.items : best.items
  const weightLb = Math.max(best.weightLb, txt && items === txt.items ? txt.weightLb : 0)
  const c = { ...best, url: p.url, items, weightLb, perLb: perLbOf(best.price, weightLb) }
  return validCombo(c) || c.food === false ? c : null
}
/** Lo que da una página: su combo, o todos los combos si es un listado (p. ej. «/combos-holguin»). */
export function readComboPage(p: { url: string; title: string; text: string; ld?: StoreProduct[] }): ComboPageMemo & { ok: true } {
  const one = comboFromPage(p)
  const st = structuredCombos((p.ld || []).map((x) => ({ ...x, url: x.url || p.url })))
  const listing = (st.length >= 2 ? st : extractCombos(`${p.title}\n${p.text}`, p.url)).filter((c) => validCombo(c))
  // (la página de un producto da su combo aunque muestre otros relacionados)
  if (listing.length >= 2 && !(one && PRODUCT_URL.test(p.url))) return { ok: true, at: 0, more: listing }
  return { ok: true, at: 0, ...(one ? { c: one } : {}) }
}
/**
 * Completa los combos con lo leído en sus propias páginas (contenido, peso, precio por libra) y añade los que solo se
 * encontraron allí (por el mapa del sitio). El precio del listado manda: es el más reciente.
 */
export function applyDetails(combos: Combo[], memo: Record<string, ComboPageMemo> | undefined, now = Date.now()): Combo[] {
  if (!memo) return combos
  const out = combos.map((c) => {
    const d = memo[urlKey(c.url)]?.c
    if (!d || (d.items.length <= c.items.length && d.weightLb <= c.weightLb)) return c
    const weightLb = Math.max(c.weightLb, d.weightLb)
    return { ...c, items: d.items.length > c.items.length ? d.items : c.items, weightLb, perLb: perLbOf(c.price, weightLb) }
  })
  const have = new Set(out.map((c) => urlKey(c.url))), names = new Set(out.map((c) => normL(c.name)))
  Object.entries(memo).forEach(([k, m]) => {
    if (now - m.at >= 60 * DAY) return
    if (m.c && !have.has(k) && !names.has(normL(m.c.name))) { out.push(m.c); names.add(normL(m.c.name)) }
    ;(m.more || []).forEach((c) => { if (!names.has(normL(c.name))) { out.push(c); names.add(normL(c.name)) } })
  })
  return out.slice(0, MAX_COMBOS)
}
/** Recuerda lo leído de cada página (las 400 más recientes). */
export function rememberPages(memo: Record<string, ComboPageMemo> | undefined, read: { url: string; c?: Combo | null; more?: Combo[] }[], now = Date.now()) {
  const all = { ...(memo || {}) }
  read.forEach((r) => { all[urlKey(r.url)] = { at: now, ...(r.c ? { c: r.c } : {}), ...(r.more?.length ? { more: r.more.slice(0, 40) } : {}) } })
  return Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 400))
}

/* ---------------- historial de precios ---------------- */
export interface ComboLog {
  /** nombre + moneda + página */
  k: string; name: string; currency: string; url: string
  /** [fecha, precio] cada vez que cambió (el primero, cuando se vio por primera vez) */
  pts: [number, number][]
  /** última vez que se vio */
  seen: number
  /** desde cuándo no aparece (se da por retirado si sigue sin aparecer en una lectura posterior) */
  missAt?: number
  /** retirado: no apareció en dos lecturas seguidas */
  gone?: number
}
const logKey = (c: Pick<Combo, 'name' | 'currency' | 'url'>) => `${normL(c.name)}|${c.currency}|${urlKey(c.url)}`
/**
 * Anota los combos leídos: el precio si cambió, cuándo se vio y los que dejaron de aparecer (retirados si siguen sin
 * aparecer en una lectura al menos 12 h después). Sin combos leídos no se anota nada (la lectura pudo fallar).
 */
export function logCombos(log: ComboLog[] | undefined, combos: Combo[], now = Date.now()): ComboLog[] {
  const list = combos.filter((c) => c.price > 0 && (validCombo(c) || c.food === false))
  if (!list.length) return log || []
  const byK = new Map((log || []).map((e) => [e.k, { ...e, pts: [...e.pts] }]))
  const seenNow = new Set<string>()
  list.forEach((c) => {
    const k = logKey(c)
    if (seenNow.has(k)) return
    seenNow.add(k)
    const e = byK.get(k)
    if (!e) { byK.set(k, { k, name: c.name, currency: c.currency, url: c.url, pts: [[now, c.price]], seen: now }); return }
    const last = e.pts[e.pts.length - 1]
    if (e.gone || Math.abs(last[1] - c.price) >= 0.01) e.pts = [...e.pts, [now, c.price] as [number, number]].slice(-24)
    e.seen = now; delete e.missAt; delete e.gone
  })
  byK.forEach((e) => {
    if (seenNow.has(e.k) || e.gone) return
    if (!e.missAt) e.missAt = now
    else if (now - e.missAt >= 12 * 3600_000) e.gone = now
  })
  // (lo retirado hace más de 6 meses ya no se guarda)
  return [...byK.values()].filter((e) => !e.gone || now - e.gone < 180 * DAY).sort((a, b) => b.seen - a.seen).slice(0, 300)
}
export interface ComboChange { kind: 'sube' | 'baja' | 'nuevo' | 'retirado'; name: string; currency: string; url: string; from?: number; to?: number }
/** Cambios desde una fecha: subidas y bajadas de precio, combos nuevos (si ya se leía antes) y retirados. */
export function comboChanges(log: ComboLog[] | undefined, since: number): ComboChange[] {
  const L = log || []
  const before = L.some((e) => e.pts[0][0] < since)
  const out: ComboChange[] = []
  L.forEach((e) => {
    if (e.gone) { if (e.gone >= since && e.pts[0][0] < since) out.push({ kind: 'retirado', name: e.name, currency: e.currency, url: e.url, from: e.pts[e.pts.length - 1][1] }); return }
    if (e.pts[0][0] >= since) { if (before) out.push({ kind: 'nuevo', name: e.name, currency: e.currency, url: e.url, to: e.pts[e.pts.length - 1][1] }); return }
    const old = [...e.pts].reverse().find((p) => p[0] < since)!, now = e.pts[e.pts.length - 1]
    if (Math.abs(now[1] - old[1]) >= 0.01) out.push({ kind: now[1] > old[1] ? 'sube' : 'baja', name: e.name, currency: e.currency, url: e.url, from: old[1], to: now[1] })
  })
  const order = { sube: 0, baja: 1, nuevo: 2, retirado: 3 }
  return out.sort((a, b) => order[a.kind] - order[b.kind] || Math.abs((b.to ?? 0) - (b.from ?? 0)) - Math.abs((a.to ?? 0) - (a.from ?? 0)))
}

/* ---------------- combos de sus redes (sitio bloqueado) ---------------- */
/** Combos con precio en sus propias publicaciones (cuando su sitio no se puede leer). */
export function socialCombos(posts: { url: string; text: string; who: string; source: string }[], name: string): Combo[] {
  const out: Combo[] = []
  posts.filter((p) => p.source === 'perfil' && p.who === name && p.text).forEach((p) => extractCombos(p.text, p.url).filter(validCombo).forEach((c) => {
    if (!out.some((x) => normL(x.name) === normL(c.name))) out.push({ ...c, src: 'redes' })
  }))
  return out.slice(0, 20)
}
