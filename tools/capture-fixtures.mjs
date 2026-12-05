#!/usr/bin/env node
/**
 * Captura de datos reales para las pruebas (src/test/real-data.test.ts).
 *
 *   node tools/capture-fixtures.mjs <exportación de Competencia .json>
 *
 * - Guarda la exportación recortada (sin logos ni imágenes) en src/test/fixtures/competencia/export.json.gz.
 * - Lee las páginas públicas de cada competidor confirmado con sitio (portada, sus páginas de combos y de preguntas
 *   frecuentes, y el catálogo por la API pública de WooCommerce o Shopify) y las convierte en texto con las mismas
 *   funciones de la extensión (pageText, ldProducts, storeProducts de extension/publisher.js). Resultado en
 *   src/test/fixtures/competencia/sites.json.gz.
 * Las páginas que no se pueden leer (bloqueos, «No soy un robot») se omiten: no se intenta saltar ninguna protección.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const file = process.argv[2]
if (!file) { console.error('Uso: node tools/capture-fixtures.mjs <exportación .json>'); process.exit(1) }
const OUT = 'src/test/fixtures/competencia'
mkdirSync(OUT, { recursive: true })

/* funciones de la extensión, tal cual */
const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a, b) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
const ext = new Function(`${grab('const NAMED =', 'function b64')}\n${grab('const meta =', '/* Vista previa')}\n${grab('function pageText', '/* Señales')}\n${grab('function ldProducts', 'async function askSitePermission')}\n${grab('function auditHtml', 'const linksOf')}\nreturn { pageText, ldProducts, storeProducts, ent, auditHtml }`)()

const exp = JSON.parse(readFileSync(file, 'utf8'))
const comp = exp.competition
/* exportación recortada: solo la sección Competencia, sin imágenes */
const noImg = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'string' && /^data:image\//.test(v)) || k === 'logo' || k === 'thumb' || k === 'image' ? undefined : v))
writeFileSync(`${OUT}/export.json.gz`, gzipSync(JSON.stringify({ version: exp.version, exportedAt: exp.exportedAt, competition: noImg(comp) })))

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const BLOCK = /(captcha|cf-challenge|just a moment|attention required|no soy un robot|verify you are human)/i
async function xml(u) {
  try {
    const r = await fetch(u, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(15000) })
    const type = r.headers.get('content-type') || ''
    if (!r.ok || /html/i.test(type)) return null
    const x = await r.text()
    // igual que la extensión (crawl): las direcciones <loc>, una por línea
    return [...new Set([...x.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/gi)].map((m) => ext.ent(m[1])))].slice(0, 4000).join('\n')
  } catch { return null }
}
async function html(u) {
  try {
    const r = await fetch(u, { headers: { 'user-agent': UA, 'accept-language': 'es' }, redirect: 'follow', signal: AbortSignal.timeout(15000) })
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return null
    const h = await r.text()
    return BLOCK.test(h.slice(0, 5000)) ? null : { h, url: r.url }
  } catch { return null }
}
const ARTICLE = /\/(blog|blogs|revista|noticias?|news|articulos?|article|magazine|guias?|post|posts)\/|\/20\d\d\/\d\d\//i

const sites = []
// (la marca también: su sitio visto por la diáspora)
const brandSite = comp.brand?.urls?.[0] ? [{ id: 'brand', name: 'Marca', url: comp.brand.urls[0], catalogUrls: comp.brand.catalogUrls || [], infoUrls: [], status: 'confirmado' }] : []
for (const c of [...brandSite, ...comp.competitors.filter((x) => x.status === 'confirmado' && /^https?:/.test(x.url || ''))]) {
  const origin = new URL(c.url).origin
  const urls = [...new Set([c.url, ...(c.catalogUrls || []), ...(c.infoUrls || [])].filter((u) => !ARTICLE.test(new URL(u).pathname)))].slice(0, 8)
  const pages = []
  let audit = null
  for (const u of urls) {
    const t0 = Date.now()
    const r = await html(u)
    if (!r) { console.log('  ✗', u); continue }
    const { title, text } = ext.pageText(r.h)
    if (!audit) audit = ext.auditHtml(r.h, r.url, Date.now() - t0)
    pages.push({ url: r.url, title, text, ld: ext.ldProducts(r.h, r.url) })
    console.log('  ✓', u, text.length)
  }
  // fetch de Node sin credenciales: igual que la extensión (credentials: 'omit')
  const store = await ext.storeProducts(origin).catch(() => null)
  // mapa del sitio (y los mapas de productos y categorías que enlaza) y la página de unos pocos combos
  const sitemaps = []
  for (const path of ['/sitemap.xml', '/sitemap_index.xml', '/product-sitemap.xml', '/wp-sitemap.xml']) { const t = await xml(origin + path); if (t) sitemaps.push({ url: origin + path, text: t }) }
  const kids = [...new Set(sitemaps.flatMap((x) => x.text.split('\n')).filter((u) => /\.xml/i.test(u) && /(product|producto|combo|categor|collection)/i.test(u)))].slice(0, 3)
  for (const u of kids) { const t = await xml(u); if (t) sitemaps.push({ url: u, text: t }) }
  const comboLinks = [...new Set(sitemaps.flatMap((x) => x.text.split('\n')).filter((u) => !/\.xml/i.test(u) && /combo/i.test(u) && !/(categor|collection|\/blog\/)/i.test(u)))].slice(0, 4)
  const detail = []
  for (const u of comboLinks) { const r = await html(u); if (r) { const { title, text } = ext.pageText(r.h); detail.push({ url: r.url, title, text, ld: ext.ldProducts(r.h, r.url) }) } }
  console.log(c.name, '·', sitemaps.length, 'mapas ·', detail.length, 'páginas de combos')
  console.log(c.name, '·', pages.length, 'páginas ·', store ? `${store.store} ${store.products.length} productos` : 'sin API de tienda')
  if (pages.length || store) sites.push({ id: c.id, name: c.name, url: c.url, pages, store: store?.store || null, products: store?.products || [], sitemaps, detail, audit })
}
writeFileSync(`${OUT}/sites.json.gz`, gzipSync(JSON.stringify({ capturedAt: new Date().toISOString(), sites })))
console.log(`\n${sites.length} sitios guardados en ${OUT}/sites.json.gz`)
