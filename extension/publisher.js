/* Publicación automática en grupos (de Facebook Publisher). Se ejecuta en su propio ámbito. */
(() => {
/* Social Networks Manager · publicación en grupos (service worker)
 * Recibe de la app (vía bridge.js) una publicación para un grupo, abre el grupo en una
 * ventana dedicada con la sesión del usuario y pide a fb.js que la publique.
 * Los límites de ritmo (pausas, máximos por hora y día) los aplica la app antes de cada envío. */
const APP_URL = [
  /^https:\/\/arlizheredia\.github\.io\/social-networks-manager\//,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
];
const GROUP_URL = /^https:\/\/www\.facebook\.com\/groups\/[\w.\-]+\/$/;
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* «Detener» desde la app: las búsquedas y lecturas que empezaron antes dejan de abrir pestañas nuevas. */
let STOP = 0;
const stopped = (t0) => STOP > t0;
/* Pausa que termina antes si se detiene el proceso. */
/* Pestañas de la app con búsquedas o lecturas en curso: si se cierran o se recargan, esas búsquedas se detienen
 * (nadie recibiría su resultado; al recargar, la app reanuda lo pendiente por su cuenta). */
const jobTabs = new Map();
const trackJob = (sender, p) => {
  const id = sender && sender.tab && sender.tab.id;
  if (id == null) return p;
  jobTabs.set(id, (jobTabs.get(id) || 0) + 1);
  const done = () => { const n = (jobTabs.get(id) || 1) - 1; if (n > 0) jobTabs.set(id, n); else jobTabs.delete(id); };
  p.then(done, done);
  return p;
};
/* (al recargar, el puente de la página avisa con «pageLoad»: los cambios de sección de la app no cuentan) */
const appGone = (id) => { if (jobTabs.has(id)) { jobTabs.delete(id); STOP = Date.now(); progress(''); } };
chrome.tabs.onRemoved.addListener((id) => appGone(id));
/* ¿Hay conexión a Internet? Sin ella no se abren pestañas: se devuelve el fallo de conexión y la app espera a que vuelva. */
const netOk = async () => {
  if (!navigator.onLine) return false;
  try { await fetch('https://www.google.com/generate_204', {mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000)}); return true; } catch { return false; }
};
const OFFLINE = 'Sin conexión a Internet: no se abren más pestañas hasta que vuelva la conexión.';
const sleepStop = async (ms, t0) => { const end = Date.now() + ms; while (Date.now() < end && !stopped(t0)) await sleep(Math.max(1, Math.min(500, end - Date.now()))); };

let fbTabId = null, fbWinId = null, appTabId = null, busy = false, wins = [], ownTabs = [];
/* El service worker se apaga tras unos segundos sin actividad (p. ej. durante la pausa entre grupos).
   Las ventanas abiertas se guardan en storage.session para reutilizarlas y cerrarlas tras un reinicio. */
const ST = chrome.storage.session;
const ready = ST.get(['fbWinId', 'fbTabId', 'appTabId', 'wins', 'ownTabs']).then(v => {
  ownTabs = Array.isArray(v.ownTabs) ? v.ownTabs : [];
  fbWinId = v.fbWinId ?? null; fbTabId = v.fbTabId ?? null; appTabId = v.appTabId ?? null; wins = Array.isArray(v.wins) ? v.wins : [];
}).catch(() => {});
const saveState = () => ST.set({fbWinId, fbTabId, appTabId, wins, ownTabs}).catch(() => {});
chrome.tabs.onRemoved.addListener(id => { ready.then(() => { if (!ownTabs.includes(id) && id !== fbTabId) return; ownTabs = ownTabs.filter(t => t !== id); if (id === fbTabId) { fbTabId = null; fbWinId = null; } saveState(); }); });
chrome.windows.onRemoved.addListener(id => { ready.then(() => { if (!wins.includes(id) && id !== fbWinId) return; wins = wins.filter(w => w !== id); if (id === fbWinId) { fbWinId = null; fbTabId = null; } saveState(); }); });
async function closeAll() {
  await ready;
  const ids = [...new Set([...wins, fbWinId].filter(x => x != null))];
  await Promise.all(ids.map(id => chrome.windows.remove(id).catch(() => {})));
  await Promise.all(ownTabs.map(id => chrome.tabs.remove(id).catch(() => {})));
  wins = []; ownTabs = []; fbWinId = null; fbTabId = null; saveState(); setBadge('');
}

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  if (sender.id !== chrome.runtime.id || !msg) return;
  if (msg.from === 'fb' && msg.type === 'progress') { progress(msg.step); return; }
  if (msg.from !== 'bridge') return;
  if (!APP_URL.some(r => r.test(sender.url || ''))) { send({ok: false, step: 'ext', error: 'Origen no permitido'}); return; }
  if (sender.tab && sender.tab.id !== appTabId) { appTabId = sender.tab.id; ready.then(saveState); }
  if (msg.cmd === 'post') {
    if (busy) { send({ok: false, step: 'ext', error: 'Ya hay una publicación en curso'}); return; }
    busy = true;
    handlePost(msg.job).then(r => { notifyResult(msg.job, r); return r; }).then(send, e => send({ok: false, step: 'ext', error: String((e && e.message) || e)})).finally(() => { busy = false; });
    return true;
  }
  if (msg.cmd === 'reply') {
    if (busy) { send({ok: false, step: 'ext', error: 'Ya hay una publicación en curso'}); return; }
    busy = true;
    handleReply(msg.job).then(send, e => send({ok: false, step: 'ext', error: String((e && e.message) || e)})).finally(() => { busy = false; });
    return true;
  }
  if (msg.cmd === 'checkUpdate') { checkUpdate().then(send, e => send({ok: false, error: String(e && e.message || e)})); return true; }
  if (msg.cmd === 'update') { openUpdater(!!(msg.job && msg.job.auto)).then(() => send({ok: true}), e => send({ok: false, error: String(e && e.message || e)})); return true; }
  if (msg.cmd === 'badge') { setBadge(typeof msg.job?.text === 'string' ? msg.job.text.slice(0, 4) : ''); send({ok: true}); return; }
  if (msg.cmd === 'notify') {
    const j = msg.job || {};
    if (chrome.notifications && typeof j.title === 'string' && typeof j.message === 'string')
      osNotify({title: j.title.slice(0, 120), message: j.message.slice(0, 300)});
    send({ok: true}); return;
  }
  if (msg.cmd === 'pageLoad') { if (sender.tab) appGone(sender.tab.id); send({ok: true}); return; }
  if (msg.cmd === 'stop') { STOP = Date.now(); progress(''); send({ok: true}); return; }
  if (msg.cmd === 'search') { trackJob(sender, webSearch(msg.job)).then(send, e => send({ok: false, error: String((e && e.message) || e)})); return true; }
  if (msg.cmd === 'backupSave' || msg.cmd === 'backupList' || msg.cmd === 'backupGet') { ({backupSave, backupList, backupGet})[msg.cmd](msg.job || {}).then(send, e => send({ok: false, error: String((e && e.message) || e)})); return true; }
  if (msg.cmd === 'aistatus') { aiState().then((st) => send({ok: true, ...st, state: st.offUntil > Date.now() ? 'off' : 'ok'}), () => send({ok: false})); return true; }
  if (msg.cmd === 'sites') { trackJob(sender, readSites(msg.job)).then(send, e => send({ok: false, error: String((e && e.message) || e)})); return true; }
  if (msg.cmd === 'reviews') { trackJob(sender, readReviews(msg.job)).then(send, e => send({ok: false, error: String((e && e.message) || e)})); return true; }
  if (msg.cmd === 'site') { trackJob(sender, readSite(msg.job)).then(send, e => send({ok: false, error: String((e && e.message) || e)})); return true; }
  if (msg.cmd === 'preview') { preview(msg.job && msg.job.url).then(send, () => send({ok: false})); return true; }
  if (msg.cmd === 'postinfo') { postinfo(msg.job && msg.job.url, !!(msg.job && msg.job.deep), !(msg.job && msg.job.image === false)).then(send, e => send({ok: false, error: String((e && e.message) || e)})); return true; }
  if (msg.cmd === 'closeFb') { closeAll().then(() => send({ok: true})); return true; }
  if (msg.cmd === 'status') { checkStatus(!!(msg.job && msg.job.details)).then(send); return true; }
  if (msg.cmd === 'focusApp') { if (appTabId != null) chrome.tabs.update(appTabId, {active: true}).catch(() => {}); send({ok: true}); return; }
  send({ok: false, step: 'ext', error: 'Orden desconocida'});
});

/* Conexión con Facebook y sesión iniciada.
 * Solo se lee la cookie c_user (identificador numérico del usuario), nunca el token de sesión (xs).
 * Con details, se consulta facebook.com/me para mostrar el nombre y la foto del perfil propio.
 * Nada se envía fuera del navegador. */
let who = {id: null, at: 0, data: null};
const NAMED = {nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', uuml: 'ü', iexcl: '¡', iquest: '¿', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…', euro: '€', middot: '·', bull: '•'};
const ent = s => s.replace(/&([a-z]+);/gi, (m, k) => NAMED[k] ?? NAMED[k.toLowerCase()] ?? m).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function b64(buf) { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
async function imgData(u, max) {
  if (!/^https:\/\/[a-z0-9.-]+\.(fbcdn\.net|facebook\.com)\//i.test(u)) return null;
  const ir = await fetch(u, {credentials: 'omit'});
  const type = (ir.headers.get('content-type') || 'image/jpeg').split(';')[0];
  const buf = await ir.arrayBuffer();
  return /^image\/(jpeg|png|webp|gif)$/.test(type) && buf.byteLength < max ? `data:${type};base64,${b64(buf)}` : null;
}
/* Imagen de la publicación reducida y guardada como datos: así se puede mostrar en la vista previa aunque la red no
 * permita cargarla desde la app (máximo ~400 KB: suficiente para la vista previa, que es pequeña). */
async function shrinkImage(u, max = 400000) {
  if (!u || /^data:/.test(u)) return u || '';
  try {
    const r = await fetch(u, {credentials: 'omit'});
    const blob = await r.blob();
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 800 / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * scale)), Math.max(1, Math.round(bmp.height * scale)));
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    let out = await c.convertToBlob({type: 'image/jpeg', quality: 0.72});
    if (out.size > max) out = await c.convertToBlob({type: 'image/jpeg', quality: 0.45});
    const buf = await out.arrayBuffer();
    return `data:${out.type};base64,${b64(buf)}`;
  } catch { return u; }
}
const meta = (html, k) => {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]+content=["']([^"']*)["']`, 'i')) ||
            html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${k}["']`, 'i'));
  return m ? ent(m[1]) : '';
};
/* Vista previa de la publicación de origen: miniatura, título y descripción (etiquetas og:) */
/* ---------- Sitio web de la marca ----------
 * Lee las páginas públicas que indica el usuario (y unas pocas internas relevantes) para completar la ficha
 * de su marca. Antes pide permiso solo para esos dominios (optional_host_permissions). */
const SITE_KEYS = /(envio|envios|entrega|domicilio|cobertura|municipio|provincia|pago|pagar|zelle|combo|combos|tienda|catalogo|catálogo|productos?|product|categoria|category|coleccion|collection|precio|ofertas?|mas-vendidos|best|faq|preguntas|ayuda|nosotros|about|contacto|terminos|condiciones|shop|store|delivery|shipping|payment)/i;
function pageText(html) {
  const title = ent((html.match(/<title[^>]*>([^<]{1,300})<\/title>/i) || [])[1] || '').trim();
  const desc = meta(html, 'description') || meta(html, 'og:description');
  const body = html.replace(/<(script|style|noscript|svg|template|title)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n').replace(/<[^>]+>/g, ' ');
  const text = ent(body).replace(/[ \t\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{2,}/g, '\n').trim();
  // hasta 80 000 caracteres: en tiendas con muchos productos los combos del final quedaban fuera
  return {title, text: ((desc ? desc + '\n' : '') + text).slice(0, 80000)};
}
/* Preguntas frecuentes de una página: su texto con los títulos marcados («§H§Envíos y entregas») y, si las publica como
   datos estructurados (FAQPage), cada pregunta marcada («§Q§¿…?») con su respuesta. Se lee del HTML, así que también
   entran las respuestas de los acordeones cerrados. Solo si la página tiene al menos 3 preguntas. */
function faqText(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let d; try { d = JSON.parse(m[1].trim()); } catch { continue; }
    const walk = (x) => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(walk);
      const t = [].concat(x['@type'] || []);
      if (t.includes('Question') && x.name) { const a = x.acceptedAnswer && (Array.isArray(x.acceptedAnswer) ? x.acceptedAnswer[0] : x.acceptedAnswer); const at = a && a.text ? ent(String(a.text).replace(/<br\s*\/?>|<\/(p|li|div)>/gi, '\n').replace(/<[^>]+>/g, ' ')) : ''; if (at) out.push('§Q§' + ent(String(x.name)).trim(), at.trim()); }
      Object.values(x).forEach(walk); };
    walk(d);
  }
  if (out.length >= 6) return out.join('\n').slice(0, 40000);
  // el contenido principal (sin cabecera ni pie, si la página los marca)
  const main = (html.match(/<main[\s\S]*?<\/main>/i) || [html])[0];
  const body = main.replace(/<(script|style|noscript|svg|template|title|header|footer|nav)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(h[1-6]|summary|dt)\b[^>]*>/gi, '\n§H§').replace(/<\/(h[1-6]|summary|dt)>/gi, '\n')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|section|article|dd|a|button)>/gi, '\n').replace(/<[^>]+>/g, ' ');
  const text = ent(body).replace(/[ \t\u00a0\u200b]+/g, ' ').replace(/§H§\s*\n\s*/g, '§H§').replace(/\s*\n\s*/g, '\n').replace(/\n{2,}/g, '\n').replace(/^§H§$/gm, '').trim();
  const qs = text.split('\n').filter((l) => /^(§H§)?\s*¿.{6,200}\?\s*$/.test(l)).length;
  return qs >= 3 ? text.slice(0, 40000) : '';
}
/* Señales de diseño, confianza y venta de la portada de un sitio (para comparar el sitio de la marca con los de la
   competencia): se calculan del HTML, sin datos personales. */
function auditHtml(html, url, ms) {
  const low = html.toLowerCase();
  const body = low.replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/g, ' ');
  const text = ent(body.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  const count = (re) => (body.match(re) || []).length;
  const imgs = [...body.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
  const hrefs = [...low.matchAll(/href=["']([^"']+)["']/g)].map((m) => m[1]);
  const anchors = [...body.matchAll(/<(a|button)\b[^>]*>([\s\S]{0,160}?)<\/\1>/g)].map((m) => m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
  const social = ['facebook', 'instagram', 'telegram', 'tiktok', 'twitter', 'x.com', 'linkedin'].filter((k) => hrefs.some((h) => h.includes(k === 'telegram' ? 't.me/' : k === 'x.com' ? '//x.com' : k + '.')));
  const fonts = [...new Set([...html.matchAll(/fonts\.googleapis\.com\/css2?\?family=([^"'&]+)/gi)].flatMap((m) => decodeURIComponent(m[1]).split('|').map((f) => f.split(':')[0].replace(/\+/g, ' '))))].slice(0, 4);
  const colors = {};
  for (const m of low.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/g)) { let c = m[1]; if (c.length === 3) c = c.split('').map((x) => x + x).join(''); if (!/^(f{6}|0{6}|e{6}|d{6}|c{6}|3{6}|6{6}|9{6})$/.test(c)) colors[c] = (colors[c] || 0) + 1; }
  const platform = /cdn\.shopify|shopify\.com/.test(low) ? 'Shopify' : /woocommerce/.test(low) ? 'WooCommerce' : /wix\.com|wixstatic/.test(low) ? 'Wix' : /prestashop/.test(low) ? 'PrestaShop' : /magento/.test(low) ? 'Magento' : /vtex/.test(low) ? 'VTEX' : /wp-content|wordpress/.test(low) ? 'WordPress' : /_next\/|__next/.test(low) ? 'Next.js' : '';
  const h1 = ent((html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').match(/<h1\b[^>]*>([\s\S]{0,300}?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const cta = anchors.filter((a) => /(comprar|compra ya|añadir|anadir|agregar al carrito|al carrito|pedir|haz tu pedido|ordenar|encargar|enviar a cuba|ver combos|ver productos|ver ofertas|comprar ahora|shop now|buy|add to cart)/.test(a) || /^(add|agregar|añadir|anadir)$/.test(a)).length;
  return {
    url, ms: Math.round(ms || 0), kb: Math.round(html.length / 1024), https: /^https:/.test(url),
    mobile: /<meta[^>]+name=["']viewport["']/.test(low), lang: ((low.match(/<html[^>]*\blang=["']([a-z-]+)/) || [])[1] || ''),
    title: ent(((html.match(/<title[^>]*>([^<]{1,300})<\/title>/i) || [])[1] || '').trim()).slice(0, 120),
    description: !!(meta(html, 'description') || meta(html, 'og:description')), ogImage: !!meta(html, 'og:image'), themeColor: meta(html, 'theme-color') || '',
    favicon: /<link[^>]+rel=["'][^"']*icon/.test(low), h1: h1.slice(0, 120), h2: count(/<h2\b/g),
    images: imgs.length, imgAlt: imgs.length ? Math.round((100 * imgs.filter((i) => /\balt=["'][^"']+["']/.test(i)).length) / imgs.length) : 0,
    lazy: imgs.filter((i) => /loading=["']lazy|data-src|lazyload/.test(i)).length, video: count(/<video\b|youtube\.com\/embed|player\.vimeo/g),
    cta, cart: /(carrito|\/cart|checkout|add-to-cart|añadir al carrito|mini-cart)/.test(low), search: /<input[^>]+(type=["']search["']|name=["'](s|q|search)["'])/.test(low),
    whatsapp: hrefs.some((h) => /wa\.me|api\.whatsapp|whatsapp\.com\/send/.test(h)), phone: hrefs.some((h) => h.startsWith('tel:')), email: hrefs.some((h) => h.startsWith('mailto:')),
    chat: /(tawk\.to|crisp\.chat|intercom|tidio|livechat|zendesk|jivosite|messenger.*plugin|smartsupp)/.test(low), social,
    reviews: /(reseñas|resenas|opiniones|testimonios|valoraciones|lo que dicen|clientes satisfechos|★|trustpilot|estrellas)/.test(text),
    trust: ['garantía|garantia', 'devoluci|reembols', 'pago seguro|compra segura|ssl', 'términos|terminos|condiciones', 'privacidad', 'preguntas frecuentes|faq'].filter((k) => new RegExp(k).test(text)).length,
    promo: /(descuento|oferta|promoci|rebaja|% off|envío gratis|envio gratis|cupón|cupon|black friday|2x1)/.test(text),
    newsletter: /(suscríbete|suscribete|newsletter|boletín|boletin)/.test(text),
    tracking: [/googletagmanager|gtag\(|google-analytics/.test(low) && 'Google Analytics', /fbq\(|connect\.facebook\.net/.test(low) && 'Píxel de Meta', /tiktok\.com\/i18n\/pixel|ttq\./.test(low) && 'Píxel de TikTok'].filter(Boolean),
    prices: (text.match(/(\$|usd|us\$|€|eur)\s?\d{1,4}([.,]\d{2})?|\d{1,4}([.,]\d{2})?\s?(\$|usd|€)/g) || []).length,
    platform, fonts, colors: Object.entries(colors).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => '#' + c),
    words: text.split(' ').length,
    // para el comprador de fuera (diáspora): otros idiomas, selector de moneda, teléfonos con prefijo y compra sin registro
    dia: {
      langs: [...new Set([...html.matchAll(/<link[^>]+hreflang=["']([a-z]{2})/gi)].map((m) => m[1].toLowerCase()))],
      en: /<link[^>]+hreflang=["']en/i.test(html) || hrefs.some((h) => /^\/en(\/|$)|\/en\/|[?&]lang=en\b/.test(h)) || anchors.some((a) => /^(english|en)$/i.test(a)),
      currencySel: /(moneda|currency)[^<]{0,80}(usd|eur)/.test(text) || /<select[^>]*>[\s\S]{0,800}?(usd|eur)[\s\S]{0,200}?(usd|eur)/.test(low),
      eur: /€\s?\d|\d\s?€|\beur\b/.test(text), usd: /(\$|us\$|usd)\s?\d|\d\s?(usd|\$)/.test(text),
      tel: [...new Set(hrefs.filter((h) => /^(tel:|https:\/\/wa\.me\/|https:\/\/api\.whatsapp\.com\/send\?phone=)/.test(h)).map((h) => (decodeURIComponent(h).replace(/[^\d+]/g, '').match(/^\+?(1|34|52|53|593|57|58|51|39|49|33|44)/) || [])[1]).filter(Boolean))],
      guest: /(comprar como invitado|compra como invitado|sin registr|guest checkout|checkout as guest)/.test(text),
      login: hrefs.some((h) => /\/(web\/)?login|\/mi-cuenta|\/my-account|\/account\/login|\/signin|\/registro/.test(h)),
      // datos estructurados (schema.org): ayudan a que la IA de Google entienda el sitio y lo cite
      ld: [...new Set([...html.matchAll(/"@type"\s*:\s*\[?\s*"([A-Za-z]+)"/g)].map((m) => m[1]).filter((t) => /^(Product|Offer|AggregateOffer|FAQPage|Organization|LocalBusiness|OnlineStore|Store|WebSite|Review|AggregateRating|BreadcrumbList|ItemList)$/.test(t)))],
    },
  };
}
const linksOf = (html, base) => [...html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)].map((m) => { try { return {url: new URL(ent(m[1]), base).href.split('#')[0], label: m[2].replace(/<[^>]+>/g, ' ')}; } catch { return null; } }).filter(Boolean);
/* Icono del sitio (su logo pequeño): el «apple-touch-icon» (cuadrado y grande) o el mayor «icon»; si no, /favicon.ico. */
function iconOf(html, base) {
  const tags = [...String(html || '').matchAll(/<link\b[^>]*rel=["']([^"']*icon[^"']*)["'][^>]*>/gi)].map((m) => {
    const href = (m[0].match(/href=["']([^"']+)["']/i) || [])[1] || '';
    const size = +((m[0].match(/sizes=["'](\d+)x\d+["']/i) || [])[1] || 0);
    return {href, size: /apple-touch/i.test(m[1]) ? 1000 + size : size, rel: m[1]};
  }).filter((x) => x.href && !/mask-icon/i.test(x.rel));
  tags.sort((a, b) => b.size - a.size);
  try { return new URL(ent(tags[0] ? tags[0].href : '/favicon.ico'), base).href; } catch { return ''; }
}
/* Productos que la página declara en sus datos estructurados (JSON-LD de schema.org: Product con Offer): nombre, precio,
   moneda, dirección y descripción. Más fiables que el texto: se leen antes. */
function ldProducts(html, base) {
  const out = [];
  const strip = (x) => ent(String(x || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  const walk = (o, d = 0) => {
    if (!o || typeof o !== 'object' || d > 6 || out.length >= 60) return;
    if (Array.isArray(o)) { o.forEach((x) => walk(x, d + 1)); return; }
    const types = [].concat(o['@type'] || []).map(String);
    if (types.some((t) => /^Product$/i.test(t))) {
      const offers = [].concat(o.offers || []).flatMap((f) => (f && f['@type'] === 'AggregateOffer' ? [{price: f.lowPrice, priceCurrency: f.priceCurrency}] : [f])).filter(Boolean);
      const f = offers.find((x) => x.price != null || (x.priceSpecification && x.priceSpecification.price != null)) || {};
      const price = parseFloat(String(f.price != null ? f.price : (f.priceSpecification || {}).price || '').replace(',', '.'));
      let url = ''; try { url = new URL(String(o.url || f.url || base), base).href; } catch {}
      if (o.name && price > 0) out.push({name: strip(o.name).slice(0, 120), price, currency: String(f.priceCurrency || (f.priceSpecification || {}).priceCurrency || '').toUpperCase(), url, desc: strip(o.description).slice(0, 1500), cats: [].concat(o.category || []).map(strip).slice(0, 4), src: 'ld'});
    }
    if (o['@graph']) walk(o['@graph'], d + 1);
    if (o.itemListElement) walk([].concat(o.itemListElement).map((x) => (x && x.item) || x), d + 1);
  };
  for (const m of String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) { try { walk(JSON.parse(m[1].trim())); } catch {} }
  return out;
}
/* Catálogo de la tienda por su API pública: WooCommerce (Store API, sin claves) o Shopify (products.json). Da los
   productos con su precio y descripción sin depender de cómo se pinte la página. */
async function storeProducts(origin) {
  const get = async (u) => { try { const r = await fetch(u, {credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(8000)}); return r.ok && /json/i.test(r.headers.get('content-type') || '') ? await r.json() : null; } catch { return null; } };
  const strip = (x) => ent(String(x || '').replace(/<(br|\/p|\/li|li)\b[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim();
  // WooCommerce: primero lo que se llama «combo», si no hay nada, todo el catálogo (hasta 100)
  for (const path of ['/wp-json/wc/store/v1/products', '/wp-json/wc/store/products']) {
    let q = '&search=combo', list = await get(origin + path + '?per_page=100' + q);
    if (Array.isArray(list) && !list.length) { q = ''; list = await get(origin + path + '?per_page=100'); }
    // catálogos de más de 100: hasta 3 páginas (300 productos)
    for (let pg = 2; Array.isArray(list) && list.length === (pg - 1) * 100 && pg <= 3; pg++) { const more = await get(origin + path + '?per_page=100&page=' + pg + q); if (!Array.isArray(more) || !more.length) break; list = list.concat(more); }
    if (Array.isArray(list)) {
      return {store: 'woocommerce', products: list.slice(0, 300).map((x) => {
        const pr = x.prices || {}, k = Math.pow(10, +pr.currency_minor_unit || 0);
        return {name: strip(x.name).slice(0, 120), price: (+pr.price || 0) / k, currency: String(pr.currency_code || '').toUpperCase(), url: String(x.permalink || ''), desc: strip(x.short_description || x.description).slice(0, 1500), cats: (x.categories || []).map((c) => strip(c.name)).slice(0, 4), stock: x.is_in_stock !== false, src: 'woocommerce'};
      }).filter((x) => x.name && x.price > 0)};
    }
  }
  // Shopify: su moneda sale del carrito
  const sp = await get(origin + '/products.json?limit=250');
  if (sp && Array.isArray(sp.products)) {
    const cart = await get(origin + '/cart.js');
    const cur = String((cart && cart.currency) || '').toUpperCase();
    return {store: 'shopify', products: sp.products.slice(0, 250).map((x) => {
      const v = (x.variants || [])[0] || {};
      return {name: strip(x.title).slice(0, 120), price: parseFloat(v.price) || 0, currency: cur, url: origin + '/products/' + x.handle, desc: strip(x.body_html).slice(0, 1500), cats: [x.product_type, ...[].concat(x.tags || []).slice(0, 3)].filter(Boolean).map(String), stock: (x.variants || []).some((y) => y.available !== false), src: 'shopify'};
    }).filter((x) => x.name && x.price > 0)};
  }
  return null;
}
async function askSitePermission(origins) {
  if (await chrome.permissions.contains({origins})) return true;
  progress('Pidiendo permiso para leer el sitio de tu marca…');
  const tab = await chrome.tabs.create({url: chrome.runtime.getURL('permiso.html?o=' + encodeURIComponent(origins.join(','))), active: true});
  return new Promise((res) => {
    const t = setTimeout(() => { chrome.runtime.onMessage.removeListener(l); res(false); }, 180000);
    const l = (m) => { if (m && m.from === 'perm') { clearTimeout(t); chrome.runtime.onMessage.removeListener(l); res(!!m.granted); } };
    chrome.runtime.onMessage.addListener(l);
    chrome.tabs.onRemoved.addListener(function gone(id) { if (id === tab.id) { chrome.tabs.onRemoved.removeListener(gone); setTimeout(async () => res(await chrome.permissions.contains({origins})), 300); } });
  });
}
/* Páginas que se generan con JavaScript: se abren en segundo plano y se lee el texto ya cargado. */
/* Tiendas que piden elegir provincia y municipio antes de mostrar productos («Selecciona tu ubicación»): se elige la
   provincia del análisis y un municipio (el de su mismo nombre o el primero) y se guarda. Devuelve true si lo hizo. */
function chooseLocation(prov, step) {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const fire = (el) => { ['input', 'change'].forEach((t) => el.dispatchEvent(new Event(t, {bubbles: true}))); try { if (window.jQuery) window.jQuery(el).trigger('change'); } catch (e) {} };
  const sels = [...document.querySelectorAll('select')];
  const ps = sels.find((s) => [...s.options].some((o) => norm(o.text) === norm(prov)));
  if (!ps) return false;
  if (step === 1) { const o = [...ps.options].find((x) => norm(x.text) === norm(prov)); if (ps.value !== o.value) { ps.value = o.value; fire(ps); } return true; }
  if (step === 2) {
    // municipio: el select siguiente con opciones (tras elegir provincia)
    const ms = sels.slice(sels.indexOf(ps) + 1).find((s) => [...s.options].filter((o) => o.value).length > 0 && s !== ps);
    if (ms) { const opts = [...ms.options].filter((o) => o.value); const o = opts.find((x) => norm(x.text) === norm(prov)) || opts[0]; if (o && ms.value !== o.value) { ms.value = o.value; fire(ms); } }
    return true;
  }
  // guardar: el botón del mismo formulario o ventana
  // (textContent y no innerText: la ventana de ubicación puede estar oculta y entonces innerText viene vacío)
  const label = (b) => String(b.textContent || b.value || '').replace(/\s+/g, ' ').trim();
  const box = ps.closest('form, [role=dialog], [class*=modal], [class*=popup]') || document.body;
  const btn = [...box.querySelectorAll('button, input[type=submit], a')].find((b) => /^(guardar|aplicar|confirmar|continuar|aceptar|ver productos|save|apply|ok)$/i.test(label(b)))
    || [...document.querySelectorAll('button, input[type=submit]')].find((b) => /^(guardar|aplicar|confirmar|continuar|aceptar)\b/i.test(label(b)));
  if (btn) { btn.click(); return true; }
  const f = ps.closest('form'); if (f) { f.requestSubmit ? f.requestSubmit() : f.submit(); return true; }
  return false;
}
async function renderedText(url, wait = 1200, province = '') {
  let tab;
  try {
    tab = await chrome.tabs.create({url, active: false});
    const loaded = () => new Promise((res) => { const t = setTimeout(res, 12000); const l = (id, info) => { if (id === tab.id && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); res(); } }; chrome.tabs.onUpdated.addListener(l); });
    await loaded();
    await sleep(wait);
    // la tienda pide la ubicación para mostrar productos: provincia, municipio y guardar (la página suele recargarse)
    if (province) {
      const run = async (step) => { try { const [r] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: chooseLocation, args: [province, step]}); return !!(r && r.result); } catch { return false; } };
      if (await run(1)) { await sleep(2000); await run(2); await sleep(1500); if (await run(3)) { await Promise.race([loaded(), sleep(6000)]); await sleep(Math.max(2500, wait)); } }
    }
    // páginas que cargan más al desplazarse (p. ej. la Biblioteca de anuncios): dos desplazamientos antes de leer
    if (wait > 1200) for (let i = 0; i < 2; i++) { await chrome.scripting.executeScript({target: {tabId: tab.id}, func: () => window.scrollTo(0, document.body ? document.body.scrollHeight : 0)}).catch(() => {}); await sleep(1500); }
    const [r] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: () => ({title: document.title, text: (document.body ? document.body.innerText : '').slice(0, 80000), links: (() => {
        // primero todos los enlaces a publicaciones y reels (con la sesión abierta, la red pone antes cientos de enlaces de
        // menú, contactos y grupos, y quedaban fuera); después, los demás hasta 400
        const all = [...document.querySelectorAll('a[href]')];
        // publicaciones (fotos, textos, álbumes) y reels de la cuenta
        const POSTS = /(facebook\.com\/.+\/(posts|videos|reel|photos)\/|facebook\.com\/(reel|watch)\/|facebook\.com\/(photo|permalink|story)(\.php)?\/?\?(fbid|story_fbid)=|instagram\.com\/(?:[\w.]+\/)?(p|reel|reels)\/[\w-]+|tiktok\.com\/@[^/]+\/(video|photo)\/\d+)/i;
        const isPost = (a) => POSTS.test(a.href);
        // en las páginas de búsqueda de las redes (cuentas por lugar), cada perfil con el texto de su tarjeta (nombre, usuario y seguidores)
        const search = /\/(search|explore)\b/.test(location.pathname);
        const PROF = /^https:\/\/(www\.)?(tiktok\.com\/@[\w.]+\/?(\?|$)|instagram\.com\/[\w.]+\/?(\?|$)|facebook\.com\/(?!search|groups|events|watch|reel|photo|hashtag|marketplace|stories|notifications|messages|friends|profile\.php\?id=\d+&)[\w.-]+\/?(\?|$)|facebook\.com\/profile\.php\?id=\d+$)/i;
        const ctx = (a) => { let e = a; for (let k = 0; k < 4 && e && String(e.innerText || '').length < 40; k++) e = e.parentElement; return e ? String(e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 240) : ''; };
        return [...all.filter(isPost).slice(0, 60), ...all.filter((a) => !isPost(a)).slice(0, 400)].map((a) => ({url: a.href, label: a.textContent || '', ...(search && PROF.test(a.href) ? {ctx: ctx(a)} : {})}));
      })(), html: document.documentElement.outerHTML.slice(0, 3e6),
      // texto visible de la publicación (cuando no viene en los datos de la página): el mensaje en Facebook, la leyenda
      // en Instagram y la descripción en TikTok
      caption: (() => { const el = document.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-e2e="browse-video-desc"], [data-e2e="video-desc"], article h1, [role="dialog"] h1, div[role="main"] h1 + div [dir="auto"]'); return el ? String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400) : ''; })(),
      // datos del perfil (nombre, descripción e imagen) para las fichas de influencers
      meta: (() => {
        const m = (k) => (document.querySelector(`meta[property="${k}"], meta[name="${k}"]`) || {}).content || '';
        // el título del perfil, no los de los paneles de la red con la sesión abierta («Chats», «Notificaciones»…)
        const UI = /^(chats?|notificaciones|notifications|mensajes|messages|messenger|inicio|home|men[uú]|menu|marketplace|amigos|friends|grupos|groups|watch|video|reels|crear|create|buscar.*|search.*|configuraci[oó]n.*|settings.*|contactos|contacts|tu perfil|accesos directos|shortcuts)$/i;
        const h1s = [...document.querySelectorAll('[role="main"] h1'), ...document.querySelectorAll('h1')]
          .filter((h) => !h.closest('nav, aside, [role="navigation"], [role="banner"], [role="complementary"], [role="dialog"]'))
          .map((h) => h.innerText.trim()).filter((t) => t && t.length <= 120 && !UI.test(t));
        const h1 = h1s[0] || '';
        // foto del perfil: la imagen cuadrada más grande cerca de la parte de arriba (la de la cuenta conectada, en la
        // barra superior, es pequeña y queda fuera)
        // usuario del perfil que se lee (no el de la cuenta conectada): de la dirección de la página
        const who = (location.pathname.split('/').filter(Boolean)[0] || '').replace(/^@/, '').toLowerCase();
        // fotos de la cuenta conectada (barra superior, menús, «Tu perfil», cajas para escribir): nunca son las del perfil leído
        const picKey = (u) => { try { return new URL(u, location.href).pathname.split('/').pop() || u; } catch { return u; } };
        const mine = new Set([...document.querySelectorAll('nav img, nav svg image, aside img, aside svg image, [role="navigation"] img, [role="navigation"] svg image, [role="banner"] img, [role="banner"] svg image, [aria-label*="perfil" i] img, [aria-label*="perfil" i] svg image, [aria-label*="profile" i] img, [aria-label*="profile" i] svg image, [role="textbox"] ~ * img, form img, form svg image')]
          .filter((el) => !(who && (el.getAttribute('alt') || '').toLowerCase().includes(who)))
          .map((el) => el.getAttribute('xlink:href') || el.getAttribute('href') || el.currentSrc || el.src || '').filter(Boolean).map(picKey));
        const notMine = (u) => !!u && !mine.has(picKey(u));
        const pics = [...document.querySelectorAll('svg image, img')].filter((el) => !el.closest('nav, aside, [role="navigation"], [role="banner"]')).map((el) => {
          const box = (el.tagName.toLowerCase() === 'image' ? el.closest('svg') : el) || el;
          const r = box.getBoundingClientRect();
          const src = el.getAttribute('xlink:href') || el.getAttribute('href') || el.currentSrc || el.src || '';
          return {src, w: r.width, h: r.height, top: r.top + scrollY};
        }).filter((x) => /^https:/.test(x.src) && notMine(x.src) && x.w >= 64 && Math.abs(x.w - x.h) <= 8 && x.top < 700 && !/emoji|static\.xx|rsrc\.php/.test(x.src));
        pics.sort((a, b) => b.w - a.w);
        // TikTok e Instagram guardan la foto del perfil en sus datos internos (más fiable que buscarla en la página)
        // en los datos internos, la foto que va junto al usuario del perfil (la primera puede ser la de la cuenta conectada)
        const raw = [...document.querySelectorAll('script#__UNIVERSAL_DATA_FOR_REHYDRATION__, script#SIGI_STATE, script[type="application/json"]')].map((x) => x.textContent || '').join(' ');
        let dataPic = '';
        if (who) {
          const at = [...raw.matchAll(new RegExp('"(?:username|uniqueId)"\\s*:\\s*"' + who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"', 'gi'))].map((m) => m.index);
          // el bloque {…} de datos que contiene ese usuario: su foto está dentro del mismo bloque
          const block = (i) => {
            let d = 0, st = -1;
            for (let k = i; k >= 0 && k > i - 20000; k--) { const c = raw[k]; if (c === '}') d++; else if (c === '{') { if (d === 0) { st = k; break; } d--; } }
            if (st < 0) return '';
            d = 0;
            for (let k = st; k < raw.length && k < st + 40000; k++) { const c = raw[k]; if (c === '{') d++; else if (c === '}') { d--; if (d === 0) return raw.slice(st, k + 1); } }
            return '';
          };
          for (const a of at) {
            const b = block(a), pm = b.match(/"(?:avatarLarger|avatarMedium|profile_pic_url_hd|profile_pic_url)"\s*:\s*"([^"]+)"/);
            if (pm) { try { dataPic = JSON.parse('"' + pm[1] + '"'); } catch { dataPic = pm[1].replace(/\\u002F/gi, '/'); } break; }
          }
        }
        const ttPic = (document.querySelector('[data-e2e="user-avatar"] img') || {}).src || '';
        // Instagram: la foto del encabezado nombra al usuario del perfil en su texto alternativo
        const igImg = who ? [...document.querySelectorAll('img[alt]')].find((i) => i.getAttribute('alt').toLowerCase().includes(who) && !i.closest('nav, aside, [role="navigation"]') && i.getBoundingClientRect().width >= 64) : null;
        const igPic = igImg ? (igImg.getAttribute('src') || igImg.currentSrc || '') : '';
        const fbPic = [dataPic, ttPic, igPic, pics[0] && pics[0].src].find(notMine) || '';
        // enlaces de contacto del encabezado del perfil (los de Facebook llegan como l.facebook.com/l.php?u=…)
        const real = (h) => { try { const x = new URL(h); return x.hostname.startsWith('l.') && x.searchParams.get('u') ? decodeURIComponent(x.searchParams.get('u')) : h; } catch { return h; } };
        const here = location.hostname.replace(/^www\./, '');
        const contacts = [...new Set([...document.querySelectorAll('a[href]')].map((a) => real(a.href))
          .filter((h) => /^(mailto:|tel:)|wa\.me|api\.whatsapp|instagram\.com\/|tiktok\.com\/@|t\.me\/|facebook\.com\/|^https?:\/\//.test(h))
          .filter((h) => { try { if (/^(mailto|tel):/.test(h)) return true; const x = new URL(h); if (x.hostname.replace(/^www\./, '').endsWith(here)) return false;
            return /wa\.me|whatsapp|t\.me\/|instagram\.com\/[\w.]+\/?$|tiktok\.com\/@[\w.]+\/?$|facebook\.com\/[\w.]+\/?$/.test(h) || !/(facebook|fbcdn|fbsbx|instagram|cdninstagram|tiktok|tiktokcdn|google|gstatic|youtube|meta\.com|apple\.com|microsoft|whatsapp\.com\/(legal|download))/.test(x.hostname); } catch { return false; } }))].slice(0, 12);
        return {ogTitle: m('og:title'), ogDesc: m('og:description') || m('description'), ogImage: m('og:image'), h1, avatar: fbPic, contacts};
      })()})});
    return r && r.result;
  } catch { return null; } finally { if (tab) chrome.tabs.remove(tab.id).catch(() => {}); }
}
/* Lee hasta `limit` páginas a partir de `seeds`, siguiendo solo enlaces internos relevantes de los orígenes permitidos. */
async function crawl(seeds, allowed, limit, label, render = true, force = false, wait = 1200, province = '') {
  const queue = [...seeds], seen = new Set(), pages = [], t0 = Date.now();
  let dynamic = 0;
  // la misma página en otro idioma (/en/shop… y /es/shop…) cuenta una sola vez
  const pkey = (u) => { try { const x = new URL(u); return x.host.replace(/^www\./, '') + x.pathname.replace(/^\/(en|es|en_US|es_ES|fr|pt)(?=\/|$)/i, '').replace(/\/$/, '') + x.search; } catch { return u; } };
  while (queue.length && pages.length < limit && !stopped(t0) && navigator.onLine !== false) {
    const url = queue.shift();
    if (seen.has(url) || seen.has(pkey(url))) continue;
    seen.add(pkey(url));
    seen.add(url);
    progress(`Leyendo ${label || new URL(url).hostname}${new URL(url).pathname} (${pages.length + 1})…`);
    let title = '', text = '', links = [], html = '', ms = 0, finalUrl = url, pmeta = null, caption = '';
    try {
      if (force) throw 0; // se lee directamente en una pestaña (páginas generadas con JavaScript)
      const t0 = Date.now();
      const r = await fetch(url, {credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: AbortSignal.timeout(7000)});
      const type = r.headers.get('content-type') || '';
      // mapa del sitio (sitemap.xml): sus direcciones, una por línea (para encontrar las páginas de combos sin adivinarlas)
      if (r.ok && (/xml/i.test(type) || /\.xml(\?|$)/i.test(url)) && !/html/i.test(type)) { const x = (await r.text()).slice(0, 6e6); finalUrl = r.url || url; title = 'Mapa del sitio'; text = [...new Set([...x.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)/gi)].map((m) => ent(m[1])))].slice(0, 4000).join('\n'); }
      else if (r.ok && /html/i.test(type)) { html = (await r.text()).slice(0, 3e6); ms = Date.now() - t0; finalUrl = r.url || url; ({title, text} = pageText(html)); links = linksOf(html, finalUrl); pmeta = {icon: iconOf(html, finalUrl), ogTitle: meta(html, 'og:title'), ogDesc: meta(html, 'og:description') || meta(html, 'description'), ogImage: meta(html, 'og:image'), h1: ent(((html.match(/<h1\b[^>]*>([\s\S]{0,200}?)<\/h1>/i) || [])[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()),
        // foto del perfil en los datos de la página (TikTok: avatarLarger/avatarMedium; Instagram: profile_pic_url_hd)
        avatar: (((html.match(/"(?:avatarLarger|avatarMedium|profile_pic_url_hd|profile_pic_url)"\s*:\s*"([^"]+)"/) || [])[1] || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/').replace(/\\u0026/gi, '&'))}; }
    } catch {}
    // página de combos sin ningún precio (los productos se cargan después o piden la ubicación): se abre en una pestaña
    const PRICE = /(\$|€|usd|eur)\s?[1-9]\d*[.,]?\d*|[1-9]\d*[.,]\d{2}\s?(\$|€|usd|eur)/i;
    const dyn = !!province && dynamic < 2 && /combo/i.test(url) && !!text && !PRICE.test(text);
    if (dyn) dynamic++;
    if ((render && (force || text.length < 150) && (!pages.length || seeds.includes(url))) || dyn) { const got = await renderedText(url, dyn ? Math.max(wait, 3000) : wait, province); if (got) { title = got.title || title; text = got.text || text; links = got.links || links; html = got.html || html; caption = got.caption || caption; if (got.meta) pmeta = {...(pmeta || {}), ...Object.fromEntries(Object.entries(got.meta).filter(([, v]) => v))}; } }
    // la portada de cada sitio lleva sus señales de diseño y venta (para la comparativa con la competencia)
    let audit;
    if (html && !pages.length) { try { audit = auditHtml(html, finalUrl, ms); } catch {} }
    // enlaces a perfiles de redes que hay en la página (directorios de influencers como Modash o Heepsy)
    // (también Facebook: la página, «profile.php?id=…» o «people/Nombre/123…»)
    const hrefs = html ? [...html.matchAll(/href=["'](https?:\/\/(?:[\w-]+\.)?(?:instagram\.com|tiktok\.com|t\.me|facebook\.com|fb\.com)\/[^"'#\s]+)/gi)].map((m) => ({url: ent(m[1])})) : [];
    // iconos de redes que el sitio pinta con JavaScript o declara en sus datos («sameAs» de schema.org): las direcciones
    // están en el código de la página, a veces con «\/» en lugar de «/»
    if (html) {
      const flat = html.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
      for (const m of flat.matchAll(/https?:\/\/(?:www\.|m\.)?(?:instagram\.com\/[\w.]{2,30}|tiktok\.com\/@[\w.]{2,30}|(?:facebook|fb)\.com\/(?:p\/[^/"'\s?#]+-\d{8,}|[\w.-]{3,60}))\/?(?=["'\s,\]<?])/gi)) hrefs.push({url: m[0]});
      // enlaces cortos de TikTok (vm.tiktok.com/…): se sigue la redirección hasta el perfil
      for (const m of [...new Set([...flat.matchAll(/https?:\/\/v[mt]\.tiktok\.com\/[\w]+\/?/gi)].map((x) => x[0]))].slice(0, 2)) {
        try { const r = await fetch(m, {credentials: 'omit', redirect: 'follow', signal: AbortSignal.timeout(5000)}); const u = (r.url || '').split('?')[0]; const h = u.match(/tiktok\.com\/@[\w.]{2,30}/); if (h) hrefs.push({url: 'https://www.' + h[0]}); } catch {}
      }
    }
    const FB_PAGE = /^https?:\/\/(?:[\w-]+\.)?(?:facebook|fb)\.com\/(?:profile\.php\?id=\d+|people\/[^/]+\/\d+\/?|p\/[^/?#]+-\d{8,}\/?|(?!sharer|share|dialog|plugins|groups|events|watch|login|tr\b|policies|help|privacy|business|ads|pages\/create|hashtag|photo|story)[\w.-]{3,60}\/?)$/i;
    const social = [...new Set([...(links || []), ...hrefs].map((l) => l.url).filter((h) => FB_PAGE.test(h.replace(/[?&](ref|__tn__|mibextid|locale|_rdr)=[^&]*/g, '').replace(/\?$/, '')) || /^https?:\/\/(www\.|m\.)?(instagram\.com\/[\w.]{2,30}\/?$|tiktok\.com\/@[\w.]{2,30}\/?$|t\.me\/[\w]{3,40}\/?$)/i.test(h.split('?')[0])))].slice(0, 150);
    // logotipos de formas de pago (imágenes sin texto): se leen de su nombre de archivo, texto alternativo o clase
    if (text && html) {
      // cada marca como palabra (no «visa» dentro de «revisar»): vale con guiones, guiones bajos o números alrededor
      const w = (r) => new RegExp('(?<![a-z])(' + r + ')(?![a-z])');
      const PAY = [['Visa', w('visa')], ['Mastercard', w('master[-_ ]?card')], ['Maestro', w('maestro')], ['American Express', w('amex|american[-_ ]?express')], ['JCB', w('jcb')], ['Discover', w('discover')], ['PayPal', w('pay[-_ ]?pal')], ['Zelle', w('zelle')], ['Tropipay', w('tropi[-_ ]?pay')], ['Bizum', w('bizum')]];
      const marks = [...html.matchAll(/<(?:img|svg|i|span|li|div|a)\b[^>]*>/gi)].map((m) => m[0].toLowerCase()).filter((t) => /(visa|master[-_ ]?card|maestro|amex|american[-_ ]?express|jcb|discover|pay[-_ ]?pal|zelle|tropi[-_ ]?pay|bizum)/.test(t))
        .map((t) => [...t.matchAll(/(?:alt|title|src|class|aria-label|data-[\w-]+)=["']([^"']*)["']/g)].map((m) => m[1]).join(' ')).join(' ');
      const found = PAY.filter(([, re]) => re.test(marks)).map(([n]) => n);
      if (found.length) text += '\nFormas de pago aceptadas: ' + found.join(', ') + '.';
    }
    // enlaces a publicaciones y reels de la página (perfiles de redes), en su orden y con su texto (en TikTok, las
    // reproducciones de cada vídeo): para elegir las últimas con más actividad
    const POST_RE = /(facebook\.com\/.+\/(posts|videos|reel|photos)\/|facebook\.com\/(reel|watch)\/|facebook\.com\/(photo|permalink|story)(\.php)?\/?\?(fbid|story_fbid)=|instagram\.com\/(?:[\w.]+\/)?(p|reel|reels)\/[\w-]+|tiktok\.com\/@[^/]+\/(video|photo)\/\d+)/i;
    const postMap = new Map();
    (links || []).forEach((l) => { const u = String(l.url || '').split('#')[0].replace(/[?&](__cft__|__tn__|igsh|is_from_webapp|sender_device|set|type|ref)=[^&]*/g, '').replace(/\?&/, '?').replace(/[?&]$/, ''); if (POST_RE.test(u) && !postMap.has(u)) postMap.set(u, {url: u, label: String(l.label || '').replace(/\s+/g, ' ').trim().slice(0, 80)}); });
    const posts = [...postMap.values()].slice(0, 30);
    // página de una publicación o reel: su actividad sale de los datos de la página (TikTok, Instagram y Facebook
    // los incluyen aunque no los muestren como texto): me gusta, comentarios, compartidos, reproducciones, texto y fecha
    let stats;
    if (html && POST_RE.test(url)) {
      // con la sesión iniciada, la página trae también datos de otras publicaciones (sugerencias, comentarios…): primero
      // se buscan junto al identificador de esta publicación (su número en la dirección) y, si no, en toda la página
      const pid = (url.match(/\/(?:reel|videos|posts|video|p|reels|tv)\/(?:[^/?#]+\/)?([\w-]{5,})|[?&](?:story_)?fbid=([\w]+)|[?&]v=(\d+)/i) || []).slice(1).find(Boolean) || '';
      const near = (() => { if (!pid) return ''; const i = html.indexOf('"' + pid + '"'); return i < 0 ? '' : html.slice(Math.max(0, i - 15000), i + 45000); })();
      const scopes = near ? [near, html] : [html];
      const num = (res) => { for (const h of scopes) for (const re of res) { const m = h.match(re); if (m) { const v = String(m[1]).replace(/[.,\s]/g, ''); if (/^\d+$/.test(v)) return +v; } } return null; };
      const str = (re) => { for (const h of scopes) { const m = h.match(re); if (m) { try { return JSON.parse('"' + m[1] + '"'); } catch { return m[1]; } } } return ''; };
      stats = {
        likes: num([/"diggCount"\s*:\s*"?(\d+)/, /"like_count"\s*:\s*(\d+)/, /"unified_reactors"\s*:\s*\{\s*"count"\s*:\s*(\d+)/, /"reaction_count"\s*:\s*\{\s*"count"\s*:\s*(\d+)/, /"reactors"\s*:\s*\{\s*"count"\s*:\s*(\d+)/, /"likeCount"\s*:\s*"?(\d+)/]),
        comments: num([/"commentCount"\s*:\s*"?(\d+)/, /"comment_count"\s*:\s*\{\s*"total_count"\s*:\s*(\d+)/, /"comment_count"\s*:\s*(\d+)/, /"total_comment_count"\s*:\s*(\d+)/]),
        shares: num([/"shareCount"\s*:\s*"?(\d+)/, /"share_count"\s*:\s*\{\s*"count"\s*:\s*(\d+)/, /"reshare_count"\s*:\s*(\d+)/]),
        views: num([/"playCount"\s*:\s*"?(\d+)/, /"play_count"\s*:\s*(\d+)/, /"video_view_count"\s*:\s*(\d+)/, /"ig_play_count"\s*:\s*(\d+)/, /"viewCount"\s*:\s*"(\d+)"/, /"play_count_reduced"\s*:\s*"([\d.,]+)"/]),
        desc: str(/"desc"\s*:\s*"((?:[^"\\]|\\.){0,400})"/) || str(/"caption"\s*:\s*\{[^{}]*?"text"\s*:\s*"((?:[^"\\]|\\.){0,400})"/) || str(/"message"\s*:\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.){0,400})"/) || str(/"title"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.){0,300})"/),
        time: num([/"createTime"\s*:\s*"?(\d{10})/, /"taken_at"\s*:\s*(\d{10})/, /"creation_time"\s*:\s*(\d{10})/]) || (((html.match(/"publishDate"\s*:\s*"(\d{4}-\d{2}-\d{2})/) || [])[1]) ? Math.round(Date.parse(html.match(/"publishDate"\s*:\s*"(\d{4}-\d{2}-\d{2})/)[1]) / 1000) : null),
      };
      if (!stats.desc && caption) stats.desc = caption;
      // autor de la publicación (para descartar las que la red recomienda dentro de la página de otra cuenta): primero
      // junto a su identificador; su usuario, su nombre y su número de página
      const own = (res) => { for (const h of (near ? [near] : [html])) for (const re of res) { const m = h.match(re); if (m) { try { return JSON.parse('"' + m[1] + '"'); } catch { return m[1]; } } } return ''; };
      const owner = {
        handle: own([/"uniqueId"\s*:\s*"([\w.]{2,40})"/, /"owner"\s*:\s*\{[^{}]*?"username"\s*:\s*"([\w.]{2,40})"/, /"user"\s*:\s*\{[^{}]*?"username"\s*:\s*"([\w.]{2,40})"/]),
        name: own([/"(?:video_owner|owning_profile|owner)"\s*:\s*\{[^{}]*?"name"\s*:\s*"((?:[^"\\]|\\.){1,120})"/, /"actors"\s*:\s*\[\s*\{[^{}]*?"name"\s*:\s*"((?:[^"\\]|\\.){1,120})"/]),
        id: own([/"(?:video_owner|owning_profile|owner)"\s*:\s*\{[^{}]*?"id"\s*:\s*"(\d{5,})"/]),
      };
      if (owner.handle || owner.name || owner.id) stats.owner = owner;
      if (!Object.values(stats).some((v) => v)) stats = undefined;
    }
    let ld = [];
    if (html) { try { ld = ldProducts(html, finalUrl); } catch {} }
    let faq = '';
    if (html) { try { faq = faqText(html); } catch {} }
    // páginas de búsqueda de cuentas (TikTok, Facebook, Instagram): los perfiles encontrados con su tarjeta
    const profiles = (links || []).filter((l) => l.ctx).filter((l, i, a) => a.findIndex((y) => y.url === l.url) === i).slice(0, 60).map((l) => ({url: l.url, label: String(l.label || '').trim().slice(0, 120), ctx: l.ctx}));
    if (text) pages.push({url, title: title.slice(0, 200), text, ...(profiles.length ? {profiles} : {}), ...(ld.length ? {ld} : {}), ...(faq ? {faq} : {}), ...(audit ? {audit} : {}), ...(pmeta && !pages.length ? {meta: pmeta} : {}), ...(social.length ? {social} : {}), ...(posts.length ? {posts} : {}), ...(stats ? {stats} : {})});
    // primero los combos y las ofertas (donde están los precios), luego el catálogo y por último lo demás
    // primero combos y ofertas; luego preguntas frecuentes, envíos y cobertura (provincias, plazos, pagos); luego el catálogo
    const rank = (l) => { const t = (l.url + ' ' + l.label).toLowerCase(); return /combo|oferta|precio|jaba|canasta|paquete/.test(t) ? 0 : /pregunta|faq|frecuente|envio|envío|entrega|cobertura|shipping|delivery|ayuda|help/.test(t) ? 1 : /categor|category|catalog|shop|tienda|product|coleccion|collection|mas-vendidos|best/.test(t) ? 2 : 3; };
    links.filter((l) => { try { return allowed.has(new URL(l.url).origin) && SITE_KEYS.test(l.url + ' ' + l.label); } catch { return false; } })
      .filter((l) => !seen.has(l.url) && !seen.has(pkey(l.url)) && !/\.(jpe?g|png|gif|webp|pdf|zip|mp4)(\?|$)/i.test(l.url))
      // por interés antes de recortar: con menús de cientos de categorías, las preguntas frecuentes (al pie) quedaban fuera
      .sort((a, b) => rank(a) - rank(b)).filter((l, i, a) => a.findIndex((y) => pkey(y.url) === pkey(l.url)) === i).slice(0, 12).forEach((l) => { if (!queue.includes(l.url) && !queue.some((q) => pkey(q) === pkey(l.url))) queue.push(l.url); });
    // las direcciones indicadas, en su orden (la portada primero: es la que se mide); después lo encontrado, por interés
    const ord = (u) => (seeds.includes(u) ? seeds.indexOf(u) : 100 + rank({url: u, label: ''}));
    queue.sort((a, b) => ord(a) - ord(b));
    // la página de preguntas frecuentes o de formas de pago (pagos, monedas, envíos, plazos) va justo después de las
    // direcciones indicadas: con pocas páginas por sitio, antes quedaba detrás de las de combos y no se leía
    const FAQ = /pregunta|faq|frecuente|formas?-de-pago|metodos?-de-pago|como-comprar|como-pagar|ayuda|help/i;
    if (!pages.some((pg) => FAQ.test(pg.url))) {
      const fi = queue.findIndex((u) => !seeds.includes(u) && FAQ.test(u));
      if (fi > 0) { const [f] = queue.splice(fi, 1); queue.splice(queue.filter((u) => seeds.includes(u)).length, 0, f); }
    }
  }
  return pages;
}
const cleanUrls = (list, max) => (list || []).map((u) => { try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) ? x.href : null; } catch { return null; } }).filter(Boolean).slice(0, max);

async function readSite(job) {
  const seeds = cleanUrls(job && job.urls, 5);
  if (!seeds.length) return {ok: false, error: 'Indica la dirección del sitio de tu marca (https://…)'};
  const origins = [...new Set(seeds.map((u) => new URL(u).origin + '/*'))];
  if (!(await askSitePermission(origins))) return {ok: false, step: 'perm', error: 'No se concedió permiso para leer el sitio.'};
  if (!(await netOk())) return {ok: false, step: 'net', error: OFFLINE};
  const pages = await crawl(seeds, new Set(origins.map((o) => o.replace(/\/\*$/, ''))), 10);
  progress('');
  return pages.length ? {ok: true, pages} : {ok: false, error: 'No se pudo leer el sitio (¿está en línea?).'};
}

/* Varios sitios a la vez (competidores encontrados): un solo permiso para todos y pocas páginas por sitio. */
/* Servidores de imágenes de las redes (fotos de perfil): se piden una vez junto con los perfiles. */
const AVATAR_CDNS = ['https://*.cdninstagram.com/*', 'https://*.tiktokcdn.com/*', 'https://*.tiktokcdn-us.com/*', 'https://*.ggpht.com/*', 'https://*.googleusercontent.com/*', 'https://*.telesco.pe/*', 'https://*.telegram-cdn.org/*'];
/* Foto de perfil en miniatura (96 px, JPEG) como data: URL. */
async function avatarData(u) {
  if (!/^https:\/\//.test(u || '')) return '';
  try {
    const r = await fetch(u, {credentials: 'omit', signal: AbortSignal.timeout(8000)});
    if (!r.ok) return '';
    const blob = await r.blob();
    if (!/^image\//.test(blob.type) || blob.size > 5e6) return '';
    const bmp = await createImageBitmap(blob);
    const S = 96, k = Math.min(bmp.width, bmp.height), c = new OffscreenCanvas(S, S), g = c.getContext('2d');
    g.drawImage(bmp, (bmp.width - k) / 2, (bmp.height - k) / 2, k, k, 0, 0, S, S);
    const out = await c.convertToBlob({type: 'image/jpeg', quality: 0.82});
    return `data:image/jpeg;base64,${b64(await out.arrayBuffer())}`;
  } catch { return ''; }
}
async function readSites(job) {
  const sites = ((job && job.sites) || []).map((s) => ({key: String(s.key || ''), urls: cleanUrls(s.urls, 6), per: +s.per || 0, store: !!s.store, render: !!s.render, force: s.render === 'force', wait: Math.max(1200, Math.min(9000, +s.wait || 1200))})).filter((s) => s.key && s.urls.length).slice(0, 24);
  const per = Math.max(1, Math.min(4, +(job && job.perSite) || 2));
  if (!sites.length) return {ok: true, sites: []};
  const origins = [...new Set([...sites.flatMap((s) => s.urls.map((u) => new URL(u).origin + '/*')), ...(job && job.avatars ? AVATAR_CDNS : [])])];
  const granted = await askSitePermission(origins);
  if (!granted) return {ok: false, step: 'perm', error: 'No se concedió permiso para leer los sitios encontrados.'};
  const out = [], t0 = Date.now();
  let next = 0, offline = false;
  const worker = async () => {
    while (next < sites.length && !stopped(t0) && !offline) {
      if (!(await netOk())) { offline = true; break; }
      const s = sites[next++];
      const allowed = new Set(s.urls.map((u) => new URL(u).origin));
      const pages = await crawl(s.urls, allowed, Math.max(1, Math.min(8, s.per || per)), s.key, s.key === 'brand' || s.render, s.force, s.wait, String((job && job.province) || ''));
      // perfiles de influencers: la foto se descarga en miniatura
      if (job && job.avatars && pages[0] && pages[0].meta) { const m = pages[0].meta; m.avatarData = await avatarData(m.avatar || m.ogImage); }
      // catálogo de la tienda por su API (WooCommerce o Shopify), si se pide
      let shop = null;
      if (s.store) { progress(`Leyendo el catálogo de ${new URL(s.urls[0]).hostname}…`); try { shop = await storeProducts(new URL(s.urls[0]).origin); } catch {} }
      out.push({key: s.key, pages, ...(shop ? {store: shop.store, products: shop.products} : {})});
    }
  };
  // pestañas a la vez: 3 (1 en modo ligero, para equipos de pocas prestaciones)
  await Promise.all(Array.from({length: Math.min(job && job.lite ? 1 : 3, sites.length)}, worker));
  progress('');
  return offline ? {ok: false, step: 'net', error: OFFLINE, sites: out} : {ok: true, sites: out};
}

/* ---------- Búsqueda en Google ----------
 * Se abre en una pestaña en segundo plano (como una búsqueda normal del usuario, con su navegador) y se leen los
 * resultados ya cargados. Si Google pide verificar que no es un robot o aceptar cookies, la pestaña se muestra para
 * resolverlo y la búsqueda sigue sola. */
function readResults() {
  const txt = document.body ? (document.body.innerText || document.body.textContent || '') : '';
  const challenge = location.pathname.startsWith('/sorry') || /^consent\./.test(location.hostname) || !!document.querySelector('#captcha-form, form[action*="sorry"], iframe[src*="recaptcha"]') || /tráfico inusual|unusual traffic|no soy un robot|not a robot/i.test(txt);
  const real = (h) => { try { const u = new URL(h, location.href); if (u.pathname === '/url' && (u.hostname.endsWith('google.com') || /^\/url\?/.test(h))) return u.searchParams.get('q') || u.searchParams.get('url') || h; return u.href; } catch { return h; } };
  const out = [], seen = new Set();
  document.querySelectorAll('#search a h3, #rso a h3').forEach((h3) => {
    const a = h3.closest('a'); if (!a || a.closest('#tads, #bottomads, [data-text-ad]')) return;
    const url = real(a.getAttribute('href') || a.href);
    if (!/^https?:/.test(url) || /(^|\.)google\./.test(new URL(url).hostname) || seen.has(url)) return;
    seen.add(url);
    const box = a.closest('div.g, div[data-hveid], div[data-sokoban-container], div.MjjYud') || a.parentElement;
    const sn = box && (box.querySelector('.VwiC3b, [data-sncf="1"], div[style*="-webkit-line-clamp"], .lEBKkf') || null);
    out.push({title: h3.textContent.trim(), url, snippet: sn ? (sn.innerText || sn.textContent || '') : ''});
  });
  const empty = /no se han encontrado resultados|did not match any documents|no ha obtenido ningún resultado/i.test(txt);
  // «Más preguntas» (lo que la gente pregunta en Google sobre la búsqueda)
  const questions = [...new Set([...document.querySelectorAll('[data-q]')].map((e) => String(e.getAttribute('data-q') || '').replace(/\s+/g, ' ').trim()).filter((x) => x.length > 8 && x.length < 200))].slice(0, 10);
  return {challenge, results: out.slice(0, 20), empty, questions};
}
/* Respuesta del modo IA de Google (pestaña «Modo IA», udm=50): el texto de la respuesta y las fuentes que cita (los
   enlaces externos de la respuesta y de su panel de fuentes, en su orden). El texto es solo contexto: los datos salen
   de las fuentes, que la app abre y lee. «unavailable»: no está disponible (país, idioma o cuenta) o Google mandó a los
   resultados normales. */
function readAi() {
  const txt = document.body ? (document.body.innerText || document.body.textContent || '') : '';
  const challenge = location.pathname.startsWith('/sorry') || /^consent\./.test(location.hostname) || !!document.querySelector('#captcha-form, form[action*="sorry"], iframe[src*="recaptcha"]') || /tráfico inusual|unusual traffic|no soy un robot|not a robot/i.test(txt);
  const notAvail = /(modo ia no est[aá] disponible|ai mode (is )?(not|isn.t) available|no est[aá] disponible en tu (pa[ií]s|regi[oó]n|idioma)|inicia sesi[oó]n para (usar|probar) el modo ia|sign in to (use|try) ai mode)/i.test(txt);
  const organic = !!document.querySelector('#rso a h3') && !/[?&]udm=50\b/.test(location.search);
  const real = (h) => { try { const u = new URL(h, location.href); if (u.pathname === '/url' && (/google\./.test(u.hostname) || u.origin === location.origin)) return u.searchParams.get('q') || u.searchParams.get('url') || h; return u.href; } catch { return h; } };
  const own = (host) => /(^|\.)(google\.[a-z.]+|gstatic\.com|googleusercontent\.com|googleadservices\.com|doubleclick\.net|googlesyndication\.com|withgoogle\.com|blog\.google)$/.test(host);
  const skip = (el) => !!el.closest('header, footer, [role="navigation"], [role="banner"], #searchform, #gb, form');
  const root = document.querySelector('[data-subtree="aimc"]') || document.querySelector('[data-container-id="main-col"]') || document.querySelector('[role="main"]') || document.querySelector('#rcnt') || document.body;
  // el texto de la respuesta, sin las marcas y botones de la página («[Inicio del resaltado]», «+4», «Mostrar todo») ni la
  // lista de fuentes repetida al final (empieza en «Probar sin personalización» o «Mostrar todo»)
  const lines = String((root && root.innerText) || '').replace(/\[(inicio|fin) del resaltado\]|\[(start|end) of highlight\]/gi, '').split('\n').map((l) => l.trim());
  const end = lines.findIndex((l) => /^(probar sin personalizaci[oó]n|mostrar todo|show all|try without personali[sz]ation)$/i.test(l));
  const answer = (end > 0 ? lines.slice(0, end) : lines)
    .filter((l) => l && !/^\[(inicio|fin) del resaltado\]$|^\[(start|end) of highlight\]$|^\+\d+$|^·|^(instagram|facebook|tiktok|youtube|telegram|whatsapp)$|^respuesta del modo ia para |^ai mode response for /i.test(l))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const out = [];
  const add = (el, href) => {
    if (skip(el)) return;
    let u; try { u = new URL(real(href), location.href); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || own(u.hostname.replace(/^www\./, ''))) return;
    // (sin el seguimiento de Google ni de campañas: la misma fuente no se repite)
    u.hash = ''; ['srsltid', 'gclid', 'fbclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach((k) => u.searchParams.delete(k));
    const url = u.href;
    const dup = out.find((x) => x.url === url);
    if (dup && /^[^:]{3,40}:\s/.test(dup.snippet)) return;
    const label = String(el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || '').replace(/\s+/g, ' ').trim();
    const box = el.closest('li, p, td, tr, [role="listitem"], [role="article"]') || el.parentElement;
    const txt = (n) => (n ? String(n.innerText || '').replace(/\s+/g, ' ').trim() : '');
    let ctx = txt(box);
    // un enlace suelto que cita una frase («Instagram · usuario» tras «Torres Nexus: Ofrece combos…»): el párrafo de antes
    for (let n = box, k = 0; ctx.replace(label, '').trim().length < 40 && n && k < 4; k++) { const prev = n.previousElementSibling; if (prev && txt(prev).length >= 40) { ctx = txt(prev) + ' ' + ctx; break; } n = n.parentElement; }
    // la misma fuente citada otra vez: se queda con la frase que la nombra («Torres Nexus: Ofrece…»), si la primera no lo hacía
    if (dup) { if (/(^|\s)[A-ZÁÉÍÓÚÑ0-9][^\s:]*( [^\s:]+){0,3}:\s/.test(ctx)) dup.snippet = ctx.slice(0, 300); return; }
    out.push({title: (label || u.hostname.replace(/^www\./, '')).slice(0, 200), url, snippet: ctx.slice(0, 300)});
  };
  document.querySelectorAll('a[href]').forEach((a) => add(a, a.getAttribute('href') || a.href));
  document.querySelectorAll('[data-url], [data-href]').forEach((el) => add(el, el.getAttribute('data-url') || el.getAttribute('data-href')));
  return {challenge, unavailable: notAvail || organic, answer: answer.slice(0, 8000), len: answer.length, results: out.slice(0, 30)};
}
/* ---------- Copias de los datos de la app ----------
 * Chrome puede borrar los datos de una página (por ejemplo, con el disco casi lleno), pero no los de la extensión: aquí
 * se guarda una copia de todos los datos de la app cada vez que la app hace la suya. Se conservan las 6 más recientes
 * y, además, siempre la que tiene más datos (una copia de un estado casi vacío nunca deja sin la buena). */
const BK_KEEP = 6;
const bkTotal = (m) => Object.values((m && m.counts) || {}).reduce((s, n) => s + (+n || 0), 0);
async function backupList() {
  const idx = (await chrome.storage.local.get('bkIndex')).bkIndex || [];
  return {ok: true, list: idx};
}
async function backupSave(job) {
  if (!job.data || typeof job.data !== 'object') return {ok: false, error: 'Sin datos que copiar.'};
  const at = +job.at || Date.now();
  const json = JSON.stringify(job.data);
  const meta = {at, counts: job.counts || {}, origin: String(job.origin || '').slice(0, 100), size: json.length};
  await chrome.storage.local.set({['bk:' + at]: json});
  const idx = [meta, ...((await chrome.storage.local.get('bkIndex')).bkIndex || []).filter((m) => m.at !== at)].sort((a, b) => b.at - a.at);
  const richest = idx.reduce((b, m) => (bkTotal(m) > bkTotal(b) ? m : b), idx[0]);
  const keep = idx.filter((m, i) => i < BK_KEEP || m === richest);
  await chrome.storage.local.set({bkIndex: keep});
  const gone = idx.filter((m) => !keep.includes(m)).map((m) => 'bk:' + m.at);
  if (gone.length) await chrome.storage.local.remove(gone);
  return {ok: true, meta, kept: keep.length};
}
async function backupGet(job) {
  const k = 'bk:' + (+job.at || 0);
  const raw = (await chrome.storage.local.get(k))[k];
  if (!raw) return {ok: false, error: 'No se encontró esa copia.'};
  try { return {ok: true, data: JSON.parse(raw)}; } catch { return {ok: false, error: 'La copia está dañada.'}; }
}
/* Estado del modo IA (para decidir solo): fallos seguidos, hasta cuándo se deja de usar y por qué. */
const aiState = async () => { try { return (await chrome.storage.local.get('aiMode')).aiMode || {fails: 0, offUntil: 0, reason: '', ok: 0}; } catch { return {fails: 0, offUntil: 0, reason: '', ok: 0}; } };
const aiSave = async (st) => { try { await chrome.storage.local.set({aiMode: st}); } catch {} };
/* Resultados de Bing (alternativa cuando Google pide verificar que no eres un robot). */
function readBing() {
  const txt = document.body ? (document.body.innerText || '') : '';
  const challenge = !!document.querySelector('#b_captcha, iframe[src*="captcha"], #challenge-form') || /verify you are a human|comprueba que eres un humano|unusual traffic|tráfico inusual/i.test(txt);
  // los enlaces de Bing pasan por bing.com/ck/a?…&u=a1<base64 de la dirección real>
  const real = (h) => { try { const u = new URL(h, location.href); if (u.hostname.endsWith('bing.com') && u.pathname.startsWith('/ck/')) { const p = u.searchParams.get('u') || ''; if (p.startsWith('a1')) { const b = p.slice(2).replace(/-/g, '+').replace(/_/g, '/'); return atob(b + '==='.slice((b.length + 3) % 4)); } } return u.href; } catch { return h; } };
  const out = [], seen = new Set();
  document.querySelectorAll('#b_results > li.b_algo').forEach((li) => {
    const a = li.querySelector('h2 a'); if (!a) return;
    const url = real(a.getAttribute('href') || a.href);
    if (!/^https?:/.test(url) || /(^|\.)bing\.com$/.test(new URL(url).hostname) || seen.has(url)) return;
    seen.add(url);
    const sn = li.querySelector('.b_caption p, p.b_lineclamp2, p.b_lineclamp3, p.b_lineclamp4, .b_algoSlug');
    out.push({title: a.textContent.trim(), url, snippet: sn ? (sn.innerText || sn.textContent || '') : ''});
  });
  const empty = !!document.querySelector('.b_no') || /no hay resultados|there are no results/i.test(txt);
  return {challenge, results: out.slice(0, 20), empty};
}
/* Resultados sin el seguimiento de Google ni de campañas (srsltid, utm_*…) y sin repetir la misma dirección en una
   consulta (también los guardados antes de esta versión). */
function cleanHits(list) {
  const seen = new Set();
  return list.map((r) => { try { const u = new URL(r.url); ['srsltid', 'gclid', 'fbclid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach((k) => u.searchParams.delete(k)); return {...r, url: u.href}; } catch { return r; } })
    .filter((r) => { const k = r.query + '|' + r.url; if (seen.has(k)) return false; seen.add(k); return true; });
}
async function webSearch(job) {
  // `pages`: páginas de resultados por consulta (1–3); `max`: consultas como máximo (16 por defecto, hasta 48)
  // `cacheDays`: días que se reutilizan los resultados de una misma consulta (7 por defecto; 0 = no reutilizar)
  const pages = Math.max(1, Math.min(3, +(job && job.pages) || 1));
  // sin consultas repetidas (mismo texto, sin distinguir mayúsculas ni espacios)
  const seenQ = new Set();
  // cada consulta en modo normal o en modo IA ({q, mode: 'ai'}); con job.ai === false, todas en modo normal
  const useAi = !(job && job.ai === false);
  const base = ((job && job.queries) || []).map((x) => (x && typeof x === 'object' ? {q: String(x.q || ''), mode: x.mode === 'ai' && useAi ? 'ai' : 'normal'} : {q: String(x), mode: 'normal'}))
    .map((x) => ({...x, q: x.q.trim().replace(/\s+/g, ' ')})).filter((x) => x.q && !seenQ.has(x.mode + '|' + x.q.toLowerCase()) && seenQ.add(x.mode + '|' + x.q.toLowerCase())).slice(0, Math.max(1, Math.min(48, +(job && job.max) || 16)));
  const all = base.flatMap(({q, mode}) => Array.from({length: mode === 'ai' ? 1 : pages}, (_, i) => ({q, start: i * 10, mode})));
  if (!all.length) return {ok: true, results: []};
  // memoria de búsquedas: una consulta hecha en los últimos días no se repite (menos búsquedas = menos verificaciones)
  const cacheDays = job && job.cacheDays != null ? Math.max(0, +job.cacheDays) : 7;
  const ckey = (x) => (x.mode === 'ai' ? 'ai|' : '') + x.q.toLowerCase() + '|' + x.start;
  let cache = {};
  try { cache = (await chrome.storage.local.get('searchCache')).searchCache || {}; } catch {}
  const fresh = (x) => cacheDays > 0 && cache[ckey(x)] && Date.now() - cache[ckey(x)].at < cacheDays * 864e5;
  const cachedResults = all.filter(fresh).flatMap((x) => cache[ckey(x)].results);
  const answers = {}, questions = {};
  all.filter(fresh).forEach((x) => { if (cache[ckey(x)].answer) answers[x.q] = cache[ckey(x)].answer; if (cache[ckey(x)].questions) questions[x.q] = cache[ckey(x)].questions; });
  const queries = all.filter((x) => !fresh(x));
  if (cachedResults.length) progress(`Reutilizando ${all.length - queries.length} búsqueda${all.length - queries.length === 1 ? '' : 's'} de los últimos ${cacheDays} días…`);
  if (!queries.length) return {ok: true, blocked: false, results: cleanHits(cachedResults), engine: 'google', cached: all.length, answers, questions, ai: {state: 'cache'}};
  let ai = await aiState(); const fallbacks = []; let aiUsed = 0, sample = null;
  // Google, de una en una y con pausas como las de una persona (8–15 s, y 30–60 s cada 5 búsquedas) para no provocar
  // la verificación; si aun así aparece, la pestaña se pone al frente y se avisa: el usuario la resuelve y la búsqueda sigue
  const parallel = 1;
  const [dMin, dMax] = Array.isArray(job && job.delay) ? job.delay.map((x) => Math.max(0, +x || 0)) : [8000, 15000];
  const engine = 'google';
  const results = [], tabs = [], t0 = Date.now(); let offline = false, blocked = false, next = 0, done = 0, shownOnce = false, slow = 1;
  const urlOf = (q, start, eng = engine) => eng === 'bing' ? 'https://www.bing.com/search?setlang=es&q=' + encodeURIComponent(q) + (start ? '&first=' + (start + 1) : '') : 'https://www.google.com/search?hl=es&q=' + encodeURIComponent(q) + (start ? '&start=' + start : '');
  const worker = async () => {
    let tab = null;
    // abre la consulta en el buscador actual y lee los resultados (null si pide verificación y no se resolvió)
    const runOne = async (q, start, eng = engine) => {
      const url = urlOf(q, start, eng);
      if (!tab) { tab = await chrome.tabs.create({url, active: false}); tabs.push(tab.id); } else await chrome.tabs.update(tab.id, {url});
      await sleep(400);
      let got = null, shown = false;
      for (let k = 0; k < 600; k++) {
        try { const [r] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: eng === 'bing' ? readBing : readResults}); got = r && r.result; } catch { got = null; }
        if (got && got.challenge) {
          if (!shown) {
            shown = true; shownOnce = true; slow = 2; // tras una verificación, más pausa entre búsquedas para no provocar otra
            await chrome.tabs.update(tab.id, {active: true}); const w = await chrome.tabs.get(tab.id); chrome.windows.update(w.windowId, {focused: true}).catch(() => {});
            osNotify({title: 'Google pide verificar que eres una persona', message: 'Marca la casilla «No soy un robot» en la pestaña de Google que se ha abierto. La búsqueda seguirá sola.', requireInteraction: true});
          }
          progress('Google pide una verificación: resuélvela en la pestaña abierta (casilla «No soy un robot») y la búsqueda seguirá sola.');
          if (stopped(t0)) break;
          await sleep(1000); continue;
        }
        if (got && (got.results.length >= 5 || got.empty || (got.results.length && k > 10) || k > 40)) break;
        await sleep(200);
      }
      return got && got.challenge ? null : got;
    };
    // una pregunta al modo IA: espera a que la respuesta termine (el texto deja de cambiar) y lee sus fuentes;
    // null si pide verificación y no se resolvió; {fail} si no está disponible, no termina o no cita fuentes
    const runAi = async (q) => {
      const url = 'https://www.google.com/search?hl=es&udm=50&q=' + encodeURIComponent(q);
      if (!tab) { tab = await chrome.tabs.create({url, active: false}); tabs.push(tab.id); } else await chrome.tabs.update(tab.id, {url});
      await sleep(1500);
      let got = null, shown = false, last = -1, stable = 0;
      for (let k = 0; k < 600; k++) {
        try { const [r] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: readAi}); got = r && r.result; } catch { got = null; }
        if (got && got.challenge) {
          if (!shown) {
            shown = true; shownOnce = true; slow = 2;
            await chrome.tabs.update(tab.id, {active: true}); const w = await chrome.tabs.get(tab.id); chrome.windows.update(w.windowId, {focused: true}).catch(() => {});
            osNotify({title: 'Google pide verificar que eres una persona', message: 'Marca la casilla «No soy un robot» en la pestaña de Google que se ha abierto. La búsqueda seguirá sola.', requireInteraction: true});
          }
          progress('Google pide una verificación: resuélvela en la pestaña abierta (casilla «No soy un robot») y la búsqueda seguirá sola.');
          if (stopped(t0)) break;
          await sleep(1000); continue;
        }
        if (got && got.unavailable) return {fail: 'unavailable'};
        if (got && got.len > 200) { stable = got.len === last ? stable + 1 : 0; last = got.len; if (stable >= 4 && got.results.length) break; }
        if (k > 90) break; // ~45 s
        await sleep(500);
      }
      if (got && got.challenge) return null;
      if (job && job.debug && !sample) { try { const [h] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: () => { const r = document.querySelector('[data-subtree="aimc"]') || document.querySelector('[data-container-id="main-col"]') || document.querySelector('[role="main"]') || document.body; const clean = (el) => { const c = el.cloneNode(true); c.querySelectorAll('style, script, svg, img, noscript').forEach((x) => x.remove()); return c.outerHTML; }; return {url: location.href, html: clean(r).slice(0, 600000), body: String(document.body.innerText || '').slice(0, 20000)}; }}); sample = {...(h && h.result), text: got && got.answer, results: got && got.results}; } catch {} }
      if (!got) return {fail: 'error'};
      if (!got.results.length) return {fail: got.len > 200 ? 'nosources' : 'timeout'};
      return {ok: true, answer: got.answer, results: got.results};
    };
    try {
      while (next < queries.length && !blocked && !stopped(t0)) {
        if (!(await netOk())) { offline = true; break; }
        const qi = next++, {q, start, mode} = queries[qi];
        let found = null, got = null, answer = '';
        // modo IA si toca y está disponible; si falla, la misma consulta en modo normal
        if (mode === 'ai' && !(ai.offUntil > Date.now())) {
          progress(`Preguntando al modo IA de Google (${done + 1} de ${queries.length}): «${q}»…`);
          const a = await runAi(q);
          if (a === null) { blocked = true; break; }
          if (a.ok) {
            aiUsed++; answer = a.answer; ai = {...ai, fails: 0, ok: Date.now(), reason: ''};
            found = a.results.map((r, pos) => ({query: q, pos, title: r.title.slice(0, 200), url: r.url, snippet: r.snippet.replace(/\s+/g, ' ').trim().slice(0, 300), mode: 'ai'}));
            answers[q] = answer.slice(0, 4000);
          } else {
            // no disponible: un día sin probar; otros fallos: tras 3 seguidos, 6 horas
            const fails = a.fail === 'unavailable' ? 0 : (ai.fails || 0) + 1;
            ai = {...ai, fails: fails >= 3 ? 0 : fails, reason: a.fail, offUntil: a.fail === 'unavailable' ? Date.now() + 864e5 : fails >= 3 ? Date.now() + 6 * 3600e3 : ai.offUntil || 0};
            fallbacks.push({q, reason: a.fail});
          }
          await aiSave(ai);
        }
        if (!found) {
          progress(`Buscando en Google (${done + 1} de ${queries.length}): «${q}»${start ? ` (página ${start / 10 + 1})` : ''}…`);
          got = await runOne(q, start);
          if (!got) { blocked = true; break; }
          if (got.questions && got.questions.length) questions[q] = got.questions;
          found = (got.results || []).map((r, pos) => ({query: q, pos: start + pos, title: r.title.slice(0, 200), url: r.url, snippet: r.snippet.replace(/\s+/g, ' ').trim().slice(0, 300), mode: 'normal'}));
        }
        results.push(...found);
        // a la memoria de búsquedas (si dio resultados o dijo que no los hay); la del modo IA, con su respuesta
        if (found.length || (got && got.empty)) cache[ckey({q, start, mode: found[0] && found[0].mode === 'ai' ? 'ai' : 'normal'})] = {at: Date.now(), results: found, ...(answer ? {answer: answer.slice(0, 4000)} : {}), ...(questions[q] && !answer ? {questions: questions[q]} : {})};
        done++;
        // pausa entre búsquedas: 8–15 s (más larga cada 5 y el doble tras una verificación)
        if (next < queries.length) await sleepStop(((done % 5 === 0 ? 30000 + Math.random() * 30000 : 0) + Math.max(dMin, 8000) + Math.random() * Math.max(0, Math.max(dMax, 15000) - Math.max(dMin, 8000))) * slow, t0);
      }
    } finally { if (tab) chrome.tabs.remove(tab.id).catch(() => {}); }
  };
  try { await Promise.all(Array.from({length: Math.min(parallel, queries.length)}, worker)); }
  finally { progress(''); if (shownOnce && appTabId != null) chrome.tabs.update(appTabId, {active: true}).catch(() => {}); }
  // se guarda la memoria (las de más de 30 días se olvidan; como mucho 600 consultas)
  try {
    const keep = Object.entries(cache).filter(([, v]) => v && Date.now() - v.at < 30 * 864e5).sort((a, b) => b[1].at - a[1].at).slice(0, 600);
    await chrome.storage.local.set({searchCache: Object.fromEntries(keep)});
  } catch {}
  const outAll = cleanHits([...cachedResults, ...results]);
  if (offline) return {ok: false, step: 'net', blocked: false, results: outAll, engine, error: OFFLINE, answers, questions};
  return {ok: outAll.length > 0 || !blocked, blocked, results: outAll, engine, cached: all.length - queries.length, error: blocked ? 'El buscador pidió una verificación que no se completó.' : '', answers, questions,
    ai: {state: ai.offUntil > Date.now() ? 'off' : 'ok', reason: ai.reason || '', offUntil: ai.offUntil || 0, used: aiUsed, fallbacks}, ...(sample ? {sample} : {})};
}

/* ---------- Opiniones (reseñas) de una página de Facebook ----------
 * Se abren en una ventana aparte (detrás de la del usuario, con su sesión), se baja hasta que no cargan más y se lee
 * cada reseña: quién, si recomienda o no la página, su texto, fecha, reacciones y las respuestas visibles. Facebook no
 * da ids estables en la página: el enlace de cada reseña (si lo hay) o su autor y texto la identifican. */
/* (en la página) Baja un paso, abre los «Ver más» de los textos y cuenta las reseñas cargadas. */
function fbReviewsStep() {
  const tops = [...document.querySelectorAll('[role="article"]')].filter((a) => !a.parentElement || !a.parentElement.closest('[role="article"]'));
  const RX = /(^|\n)[^\n]{1,160}?\s(no\s+)?recomienda\b|(^|\n)[^\n]{1,160}?\s(recommends|doesn['’]t recommend|does not recommend)\b/i;
  const revs = tops.filter((a) => RX.test(a.innerText || ''));
  let clicked = 0;
  for (const a of revs) for (const b of a.querySelectorAll('[role="button"]')) {
    if (b.closest('[role="article"]') !== a) continue;
    if (/^(ver más|see more)$/i.test((b.innerText || '').trim()) && clicked < 30) { try { b.click(); clicked++; } catch {} }
  }
  window.scrollTo(0, document.documentElement.scrollHeight);
  const body = document.body ? document.body.innerText || '' : '';
  const login = /\/login|checkpoint/.test(location.href) || (!!document.querySelector('form[action*="login"], input[name="pass"]') && !revs.length);
  const none = /no tiene (ninguna )?(opini|recomendaci|reseñ)|no (hay|tiene) (opiniones|recomendaciones|reseñas)|(isn['’]t receiving|hasn['’]t received any|no) (reviews|recommendations)/i.test(body);
  return {n: revs.length, tops: tops.length, clicked, login, none, h: document.documentElement.scrollHeight};
}
/* (en la página) Lee las reseñas cargadas. */
function fbReviewsRead() {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const H1 = /^(.{1,120}?)\s+(no\s+)?recomienda(?:\s+a)?\s+(.{1,120}?)\.?$/i, H2 = /^(.{1,120}?)\s+(recommends|doesn['’]t recommend|does not recommend)\s+(.{1,120}?)\.?$/i;
  const head = (t) => { let m = t.match(H1); if (m) return {author: m[1], rec: !m[2], page: m[3]}; m = t.match(H2); if (m) return {author: m[1], rec: !/n['’]t|not/i.test(m[2]), page: m[3]}; return null; };
  const FOOT = /^(me gusta|comentar|compartir|responder|like|comment|share|reply|enviar|send|seguir|follow|público|public|·|ver traducción|see translation|calificar esta traducción|todas las reacciones:?|all reactions:?|\d+([.,]\d+)?\s*(mil|k)?|\d+ (comentarios?|comments?|veces compartido|shares?))$/i;
  const num = (v) => { const m = String(v || '').match(/([\d.,]+)\s*(mil|k)?/i); if (!m) return 0; const x = parseFloat(m[1].replace(/\.(?=\d{3})/g, '').replace(',', '.')); return Math.round(m[2] ? x * 1000 : x) || 0; };
  const linkOf = (h) => { try { const u = new URL(h, location.href); if (u.pathname === '/profile.php') return u.origin + '/profile.php?id=' + (u.searchParams.get('id') || ''); return u.origin + u.pathname.replace(/\/$/, ''); } catch { return ''; } };
  const tops = [...document.querySelectorAll('[role="article"]')].filter((a) => !a.parentElement || !a.parentElement.closest('[role="article"]'));
  const out = []; let pageName = '';
  for (const a of tops) {
    const nested = [...a.querySelectorAll('[role="article"]')];
    const skip = new Set(nested.flatMap((x) => (x.innerText || '').split('\n').map(clean)));
    const lines = (a.innerText || '').split('\n').map(clean).filter(Boolean);
    // encabezado «Ana López recomienda Kanasta24.» (en un título, en una línea o partido en varias)
    let h = null, hi = -1;
    for (const el of a.querySelectorAll('h2, h3, h4, strong')) { if (el.closest('[role="article"]') !== a) continue; h = head(clean(el.innerText)); if (h) break; }
    for (let i = 0; i < Math.min(lines.length, 10); i++) { const x = head(lines[i]) || head(lines.slice(i, i + 3).join(' ')); if (x) { h = h || x; hi = i; break; } }
    if (!h) continue;
    if (!pageName) pageName = clean(h.page);
    const author = clean(h.author).replace(/^[^\p{L}\p{N}@]+/u, '');
    let authorUrl = '';
    for (const l of a.querySelectorAll('a[href]')) { if (l.closest('[role="article"]') !== a) continue; if (clean(l.innerText) === author) { authorUrl = linkOf(l.href); break; } }
    // enlace y fecha de la reseña
    let permalink = '', dateText = '';
    for (const l of a.querySelectorAll('a[href]')) {
      if (l.closest('[role="article"]') !== a) continue;
      if (/\/(posts|permalink|reviews?|story\.php)\b|story_fbid|\/p\//.test(l.href) && !/\/reviews\/?$/.test(l.href.split('?')[0])) {
        permalink = l.href.split('&__')[0].split('?__')[0];
        const t = clean(l.getAttribute('aria-label') || l.innerText);
        if (t && t.length <= 60) dateText = t;
        break;
      }
    }
    // texto: el mensaje de la reseña o, si no, las líneas tras el encabezado (sin la fecha, botones ni comentarios)
    const msg = a.querySelector('[data-ad-preview="message"], [data-ad-comet-preview="message"]');
    let text = msg && msg.closest('[role="article"]') === a ? (msg.innerText || '').trim() : '';
    if (!text) {
      const body = [];
      for (const l of lines.slice(hi + 1)) {
        if (skip.has(l)) break;
        if (/^(me gusta|like|comentar|comment|todas las reacciones|all reactions)/i.test(l)) break;
        if (FOOT.test(l) || l === dateText || head(l)) continue;
        body.push(l);
      }
      text = body.join('\n');
    }
    if (!dateText && hi >= 0 && lines[hi + 1] && lines[hi + 1].length <= 40 && !FOOT.test(lines[hi + 1])) { dateText = lines[hi + 1]; text = text.replace(dateText, '').trim(); }
    const flat = lines.filter((l) => !skip.has(l)).join('\n');
    const reactions = num((flat.match(/(?:todas las reacciones|all reactions):?\s*\n?\s*([\d.,]+\s*(?:mil|k)?)/i) || [])[1]);
    const comments = num((flat.match(/([\d.,]+)\s+(?:comentarios?|comments?)\b/i) || [])[1]);
    // respuestas visibles (la de la página, si la hay)
    const replies = [];
    for (const n of nested) {
      const lab = clean(n.getAttribute('aria-label'));
      const m = lab.match(/^(?:comentario|respuesta|comment|reply)\s+(?:de|by|from)\s+(.+?)(?:\s+hace\s.*|\s+\d.*)?$/i);
      const nl = (n.innerText || '').split('\n').map(clean).filter(Boolean);
      const who = m ? m[1] : nl[0] || '';
      const t = nl.filter((l, i) => !(i === 0 && l === who) && !FOOT.test(l) && !/^(hace|\d+\s*(min|h|d|sem|a)\b)/i.test(l)).join('\n');
      if (who && t) replies.push({author: who, text: t.slice(0, 3000)});
    }
    out.push({author, authorUrl, recommends: h.rec, text: text.slice(0, 5000), dateText, permalink, reactions, comments, replies: replies.slice(0, 20)});
  }
  const sample = out.length ? [] : tops.slice(0, 3).map((a) => (a.innerText || '').slice(0, 400));
  return {pageName, reviews: out, sample, url: location.href, title: document.title};
}
async function readReviews(job) {
  const url = String((job && job.url) || '');
  if (!/^https:\/\/([a-z]+\.)?facebook\.com\//i.test(url)) return {ok: false, error: 'Enlace no admitido: indica la pestaña Opiniones de una página de Facebook.'};
  if (!(await netOk())) return {ok: false, step: 'net', error: OFFLINE};
  const t0 = Date.now(), max = Math.max(20, Math.min(3000, +(job && job.max) || 1500));
  let prev = null, win = null;
  try { prev = await chrome.windows.getLastFocused(); } catch {}
  try {
    // ventana aparte con ancho de escritorio (en una estrecha, Facebook muestra la versión móvil), detrás de la del usuario
    win = await chrome.windows.create({url: url.replace(/^https:\/\/(m|web|mbasic)\./, 'https://www.'), type: 'normal', focused: false, width: 1280, height: 900});
    const tabId = win.tabs[0].id;
    if (prev && prev.id !== win.id) chrome.windows.update(prev.id, {focused: true}).catch(() => {});
    for (let i = 0; i < 60; i++) { const t = await chrome.tabs.get(tabId); if (t.status === 'complete') break; await sleep(500); }
    await sleepStop(2500, t0);
    let last = -1, same = 0, st = null;
    for (let round = 0; round < 500 && !stopped(t0); round++) {
      const [r] = await chrome.scripting.executeScript({target: {tabId}, func: fbReviewsStep});
      st = r && r.result;
      if (!st) break;
      if (st.login) return {ok: false, step: 'login', error: 'Inicia sesión en Facebook en este navegador y vuelve a intentarlo.'};
      progress(`Leyendo las opiniones de la página: ${st.n} reseña${st.n === 1 ? '' : 's'}…`);
      if (st.n >= max) break;
      // sin reseñas nuevas en varias vueltas seguidas: ya están todas
      if (st.n === last) { if (++same >= (st.n ? 6 : 4)) break; } else { same = 0; last = st.n; }
      if (!navigator.onLine) return {ok: false, step: 'net', error: OFFLINE};
      await sleepStop(1500 + Math.random() * 1000, t0);
    }
    if (stopped(t0)) return {ok: false, step: 'stopped', error: 'Detenido por el usuario'};
    const [r] = await chrome.scripting.executeScript({target: {tabId}, func: fbReviewsRead});
    const res = (r && r.result) || {reviews: []};
    return {ok: true, ...res, reviews: (res.reviews || []).slice(0, max), none: !!(st && st.none)};
  } catch (e) {
    if (!(await netOk())) return {ok: false, step: 'net', error: OFFLINE};
    return {ok: false, error: 'No se pudieron leer las opiniones: ' + String((e && e.message) || e)};
  } finally {
    progress('');
    if (win) chrome.windows.remove(win.id).catch(() => {});
  }
}

async function preview(url) {
  if (typeof url !== 'string' || !/^https:\/\/(www\.|m\.)?((facebook|fb)\.com|fb\.watch)\//.test(url)) return {ok: false};
  // primero la lectura rápida del HTML y, si falta el título o la imagen (Facebook suele esconderlos), la profunda
  let got = await postinfo(url, false);
  if (!got.ok || !got.title || !got.image) got = await postinfo(url, true);
  const title = String(got.title || '').slice(0, 200);
  const description = String(got.description || '').slice(0, 300);
  let image = null;
  // (postinfo devuelve la imagen ya como datos; para otros casos se convierte a datos)
  if (got.image) {
    image = /^data:/.test(got.image) ? got.image : await imgData(got.image, 1500000);
  }
  return {ok: !!(title || image), title, description, image, error: got.error};
}
/* Datos de una publicación (texto, autor, fecha e imagen) para la lista de publicaciones y su vista previa.
 * Primero se leen del HTML (og: y los datos que incrusta la red); con «deep», si faltan, se abre la publicación
 * en una pestaña en segundo plano y se leen del contenido ya pintado (como la vista previa de Publicar). */
const POSTINFO_HOST = /^https:\/\/(www\.|m\.|mbasic\.)?((facebook|fb)\.com|fb\.watch|fb\.me|instagram\.com|tiktok\.com)\//i;
const postPlat = (url) => /instagram\.com/i.test(url) ? 'instagram' : /tiktok\.com/i.test(url) ? 'tiktok' : 'facebook';
const cleanTitle = (t) => String(t || '').replace(/^\(\d+\)\s*/, '').replace(/\s*[|\-–]\s*Facebook\s*$/i, '').trim();
/* Identificadores de la publicación en su enlace (pfbid, número, código de Instagram o de TikTok): los datos incrustados
 * en la página traen también los de otras publicaciones (sugeridas, el muro, otros reels), así que solo se toma lo que
 * está junto a uno de estos identificadores. */
function postIdsOf(...urls) {
  const out = new Set();
  for (const u of urls) {
    const s = String(u || '');
    for (const m of s.matchAll(/pfbid\w{20,}/g)) out.add(m[0]);
    for (const m of s.matchAll(/(?:\/(?:posts|permalink|videos|reel|reels|photos\/[^/?#]+)\/(?:[^/?#\d][^/?#]*\/)?|[?&](?:story_fbid|fbid|v)=)(\d{6,})/g)) out.add(m[1]);
    for (const m of s.matchAll(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]{5,})/g)) out.add(m[1]);
    for (const m of s.matchAll(/tiktok\.com\/@[^/]+\/(?:video|photo)\/(\d{8,})/g)) out.add(m[1]);
  }
  return [...out];
}
/** ¿Están en el mismo objeto de datos? (entre los dos no se cierra el objeto en el que empieza el primero) */
function sameObj(t, a, b) {
  let d = 0;
  for (let i = a; i < b; i++) { const c = t.charCodeAt(i); if (c === 123) d++; else if (c === 125 && --d < 0) return false; }
  return true;
}
/** El dato que más cerca está de un identificador de la publicación y dentro de sus mismos datos (no de otra). */
function nearIds(html, ids, re, span = 4000) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  let best = null, bestD = Infinity;
  for (const id of ids) {
    let i = html.indexOf(id), n = 0;
    while (i >= 0 && n++ < 80) {
      const a = Math.max(0, i - span), seg = html.slice(a, i + span);
      for (const m of seg.matchAll(g)) {
        const p = a + m.index, d = Math.abs(p - i);
        if (d < bestD && (p < i ? sameObj(html, p, i) : sameObj(html, i, p))) { bestD = d; best = m; }
      }
      i = html.indexOf(id, i + id.length);
    }
  }
  return best;
}
function jsonDate(html, res, ids) {
  if (!ids || !ids.length) return 0;   // sin identificador no se sabe de qué publicación es la fecha
  for (const re of res) {
    const m = nearIds(html, ids, re);
    if (!m) continue;
    let n = +m[1];
    if (n < 1e12) n *= 1000;
    if (n >= 1072915200000 && n < Date.now() + 864e5) return n;   // desde 2004 (no antes de estas redes)
  }
  return 0;
}
/* «img» = false: sin imagen (la lista de Comentarios no la muestra): no se abre la publicación ni se captura el vídeo solo por ella. */
async function postinfo(url, deep, img = true) {
  if (typeof url !== 'string' || !POSTINFO_HOST.test(url)) return {ok: false, error: 'Enlace no admitido'};
  const plat = postPlat(url);
  let title = '', description = '', image = '', author = '', date = '', login = false, ids = [];
  try {
    const r = await fetch(url, {credentials: 'include', cache: 'no-store'});
    // (con «deep» se sigue igualmente: una pestaña normal sí carga la publicación aunque la petición reciba el muro)
    if (/\/login|checkpoint/i.test(r.url)) { login = true; throw 0; }
    const html = (await r.text()).slice(0, 8e6);
    // (también el identificador numérico de og:url y del enlace canónico: los datos incrustados usan ese)
    const canon = (html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) || [])[1] || '';
    ids = postIdsOf(url, r.url, ent(meta(html, 'og:url')), ent(canon));
    title = cleanTitle(meta(html, 'og:title'));
    description = meta(html, 'og:description') || meta(html, 'description');
    image = meta(html, 'og:image');
    date = meta(html, 'article:published_time') || '';
    const ts = jsonDate(html, [
      /\\?"creation_time\\?"\s*:\s*(\d{9,13})/, /\\?"creation_timestamp\\?"\s*:\s*(\d{9,13})/,
      /\\?"publish_time\\?"\s*:\s*(\d{9,13})/, /\\?"publish_timestamp\\?"\s*:\s*(\d{9,13})/,
      /\\?"created_time\\?"\s*:\s*(\d{9,13})/, /\\?"taken_at_timestamp\\?"\s*:\s*(\d{9,13})/,
      /\\?"taken_at\\?"\s*:\s*(\d{9,13})/, /\\?"createTime\\?"\s*:\s*"?(\d{9,13})"?/,
      /\\?"create_time\\?"\s*:\s*"?(\d{9,13})"?/,
      /data-utime=["'](\d{9,13})["']/i
    ], ids);
    if (!date && ts) date = new Date(ts).toISOString();
    // (la fecha de modificación es menos fiable que la de creación: solo si no hay otra)
    if (!date) date = meta(html, 'article:modified_time') || meta(html, 'og:updated_time') || '';
    // datos estructurados (JSON-LD) de la publicación
    if (!date) {
      const dp = html.match(/"datePublished"\s*:\s*"([^"]+)"/) || html.match(/"uploadDate"\s*:\s*"([^"]+)"/);
      if (dp) date = ent(dp[1]);
    }
    if (plat === 'instagram') {
      const m = url.match(/instagram\.com\/([^/?#]+)/i);
      if (m && !/^(p|reel|reels|tv|explore|stories)$/i.test(m[1])) author = decodeURIComponent(m[1]);
      if (!author) { const m2 = title.match(/^(.*?)\s+(?:on Instagram|en Instagram)/i); if (m2) author = m2[1]; }
    } else if (plat === 'tiktok') {
      const m = url.match(/tiktok\.com\/@([^/?#]+)/i);
      if (m) author = decodeURIComponent(m[1]);
    } else {
      const m = nearIds(html, ids, /"(?:owning_profile|owner)"\s*:\s*\{[^{}]*?"name"\s*:\s*"([^"]{1,120})"/) || nearIds(html, ids, /"page_actor_name"\s*:\s*"([^"]{1,120})"/);
      if (m) author = ent(m[1]);
    }
    // (el muro de inicio de sesión no es la publicación: no se guardan su título, su texto ni el logotipo)
    if (!login && (/^facebook$/i.test(title) || /iniciar sesi[oó]n|log into facebook/i.test(description))) {
      login = true; title = ''; description = ''; image = ''; author = ''; date = '';
    }
  } catch {}
  if (deep && (login || !author || !date || !description || (img && !image))) {
    const got = await readPostTab(url, plat, img);
    if (got) {
      author = author || got.author || '';
      date = date || got.date || '';
      // la descripción que pinta la página manda cuando la del HTML falta o es solo un resumen
      // (solo si es la misma descripción completa: un texto distinto puede ser de otra publicación de la página)
      if (got.text && (!description || got.text.includes(description.replace(/(\.\.\.|…)\s*$/, '').slice(0, 40)))) description = got.text;
      title = title || got.title || '';
      image = image || got.image || '';
    }
  }
  // si lo que se abrió también era el muro, no se toma por publicación
  if (login) {
    if (/^facebook$/i.test(title) || /iniciar sesi[oó]n|log into facebook/i.test(description)) { title = ''; description = ''; image = ''; }
    if (!title && !description && !author && !date) image = '';
  }
  if (!title && !description && !author && !date && !image) return {ok: false, step: login ? 'login' : 'empty', error: login ? 'Inicia sesión en la red en este navegador.' : 'No se pudieron leer los datos de la publicación.'};
  // la imagen se guarda ya reducida como datos: así siempre se puede ver en la vista previa
  image = img ? await shrinkImage(image, 400000) : '';
  return {ok: true, platform: plat,
    title: String(title || '').slice(0, 200), description: String(description || '').replace(/\s+/g, ' ').trim().slice(0, 1200),
    image: String(image || ''), author: String(author || '').replace(/\s+/g, ' ').trim().slice(0, 120), date: String(date || '')};
}
async function readPostTab(url, plat, img = true) {
  let tab, win = null, prev = null;
  try {
    /* Con imagen (vista previa de Publicar), en una ventana aparte detrás de la del usuario: en una pestaña en segundo
       plano Chrome no carga los vídeos (no habría fotograma que capturar en los reels) ni se le puede hacer una captura.
       Sin imagen (lista de Comentarios) basta una pestaña en segundo plano. */
    if (img) {
      try { prev = await chrome.windows.getLastFocused(); } catch { /* sin ventana anterior */ }
      try {
        win = await chrome.windows.create({url, type: 'normal', focused: false, width: 1100, height: 900});
        tab = win.tabs[0];
        wins = [...new Set([...wins, win.id])];
        if (prev && prev.id !== win.id) chrome.windows.update(prev.id, {focused: true}).catch(() => {});
      } catch { win = null; }
    }
    if (!tab) tab = await chrome.tabs.create({url, active: false});
    // espera a que termine de cargar (consultando su estado: si ya estaba cargada, el aviso no llega)
    for (let i = 0; i < 50; i++) {
      try { const t = await chrome.tabs.get(tab.id); if (t.status === 'complete') break; } catch { return null; }
      await sleep(300);
    }
    // la publicación se pinta por partes: se reintenta hasta que traiga lo que falta (texto o imagen),
    // guardando siempre la lectura más completa (la fecha puede aparecer antes que la descripción)
    let best = null;
    const score = x => [x.author, x.date, x.text, img && x.image].filter(Boolean).length;
    for (let i = 0; i < 7; i++) {
      await sleep(i ? 1200 : 1400);
      const r = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: readPostDom, args: [plat, img]});
      const cur = (r && r[0] && r[0].result) || null;
      if (cur) {
        if (!best || score(cur) > score(best) || (!best.shot && cur.shot && score(cur) === score(best))) best = cur;
        if (score(cur) >= (img ? 4 : 3) || (img && score(cur) >= 3 && i >= 3)) break;   // ya trae lo esencial: no se espera más
      }
    }
    // vídeo sin fotograma copiable: captura de pantalla de la ventana, recortada a la zona del vídeo
    if (img && best && !best.image && best.shot && win) {
      try { best.image = await shotCrop(win.id, best.shot); } catch { /* sin captura */ }
    }
    if (best) delete best.shot;
    return best;
  } catch { return null; } finally {
    if (win) { chrome.windows.remove(win.id).catch(() => {}); wins = wins.filter(x => x !== win.id); }
    else if (tab) chrome.tabs.remove(tab.id).catch(() => {});
  }
}
/** Captura de la ventana recortada al rectángulo indicado (en píxeles CSS de la página), como imagen JPEG en datos. */
async function shotCrop(winId, r) {
  const url = await chrome.tabs.captureVisibleTab(winId, {format: 'jpeg', quality: 85});
  const bmp = await createImageBitmap(await (await fetch(url)).blob());
  const k = bmp.width / (r.vw || bmp.width);        // escala real de la captura (pantallas de alta densidad)
  const sx = Math.max(0, Math.round(r.x * k)), sy = Math.max(0, Math.round(r.y * k));
  const sw = Math.min(bmp.width - sx, Math.round(r.w * k)), sh = Math.min(bmp.height - sy, Math.round(r.h * k));
  if (sw < 40 || sh < 40) return '';
  const scale = Math.min(1, 800 / Math.max(sw, sh));
  const c = new OffscreenCanvas(Math.round(sw * scale), Math.round(sh * scale));
  c.getContext('2d').drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const out = await c.convertToBlob({type: 'image/jpeg', quality: 0.75});
  return `data:image/jpeg;base64,${b64(await out.arrayBuffer())}`;
}
/* Se ejecuta dentro de la publicación abierta: autor, fecha, texto e imagen ya pintados. */
async function readPostDom(plat, img = true) {
  if (/\/login|checkpoint/i.test(location.pathname)) return null;
  const txt = el => ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim();
  const m = k => { const e = document.querySelector(`meta[property="${k}"],meta[name="${k}"]`); return e ? (e.getAttribute('content') || '') : ''; };
  // ¿el texto parece una fecha? («Hace 5 días», «5 de diciembre a las 10:30», «5 dic 2025», «2025-12-05»…)
  const m1 = /\b\d{1,2}\s*(de\s+)?(ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic|jan|apr|aug|dec)[a-z]*\.?\b/i;
  const m2 = /\b(ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic|jan|apr|aug|dec)[a-z]*\.?\s+\d{1,2}\b/i;
  const rel = /\b(hace|ayer|hoy|just now|yesterday|today)\b/i;
  const iso = /\b\d{4}-\d{2}-\d{2}([t ]\d{2}:\d{2})?/i;
  const num = /\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/;
  const unit = /^\s*\d{1,3}\s*(s|m|h|d|sem|mes|año|min|hr|w|y)\.?\s*$/i;
  const isDate = s => { const v = String(s || '').trim(); return !!v && v.length < 120 && (m1.test(v) || m2.test(v) || rel.test(v) || iso.test(v) || num.test(v) || unit.test(v)); };
  const dateOf = v => { const t = +v; if (!t) return ''; return new Date(t * (String(v).length <= 10 ? 1000 : 1)).toISOString(); };
  /* La página trae también otras publicaciones (reels siguientes, sugeridas, comentarios): solo vale lo que es de esta.
   * Identificadores de la publicación (del enlace al que se llegó tras la redirección de /share/) */
  const ids = (() => {
    const out = new Set(), u = [location.href, m('og:url'), (document.querySelector('link[rel=canonical]') || {}).href || ''].join(' ');
    for (const x of u.matchAll(/pfbid\w{20,}/g)) out.add(x[0]);
    for (const x of u.matchAll(/(?:\/(?:posts|permalink|videos|reel|reels|photos\/[^/?#]+)\/(?:[^/?#\d][^/?#]*\/)?|[?&](?:story_fbid|fbid|v)=)(\d{6,})/g)) out.add(x[1]);
    for (const x of u.matchAll(/\/(?:p|reel|reels|tv)\/([\w-]{5,})/g)) out.add(x[1]);
    for (const x of u.matchAll(/\/(?:video|photo)\/(\d{8,})/g)) out.add(x[1]);
    return [...out];
  })();
  /** Busca en los datos incrustados solo junto a un identificador de esta publicación. */
  const same = (t, a, b) => { let d = 0; for (let i = a; i < b; i++) { const c = t.charCodeAt(i); if (c === 123) d++; else if (c === 125 && --d < 0) return false; } return true; };
  const nearJs = (re, src) => {
    const js = src || [...document.scripts].map(s => s.textContent || '').join('\n').slice(0, 8e6);
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    let best = null, bestD = Infinity;
    for (const id of ids) {
      let i = js.indexOf(id), n = 0;
      while (i >= 0 && n++ < 80) {
        const a = Math.max(0, i - 4000);
        for (const mm of js.slice(a, i + 4000).matchAll(g)) {
          const p = a + mm.index, d = Math.abs(p - i);
          if (d < bestD && (p < i ? same(js, p, i) : same(js, i, p))) { bestD = d; best = mm; }
        }
        i = js.indexOf(id, i + id.length);
      }
    }
    return best;
  };
  /** Superficie visible en pantalla: la publicación abierta es la que se ve, no las precargadas. */
  const shown = el => {
    const r = el.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const bestVideo = root => [...root.querySelectorAll('video')].map(v => ({v, a: shown(v)})).filter(x => x.a > 0).sort((a, b) => b.a - a.a).map(x => x.v)[0] || null;
  /** Fotograma del vídeo ya cargado (los vídeos no traen miniatura y la app solo puede mostrar imágenes). */
  const videoFrame = async root => {
    const v = bestVideo(root);
    if (!v) return '';
    if (v.readyState < 2 || !v.videoWidth) {
      // se reproduce en silencio para que cargue un fotograma (en pausa y sin reproducir, no hay imagen)
      try { v.muted = true; const pl = v.play(); if (pl && pl.catch) pl.catch(() => {}); } catch { /* sin reproducir */ }
      await new Promise(res => {
        let t = 0;
        const done = () => { clearTimeout(t); v.removeEventListener('timeupdate', tu); res(); };
        const tu = () => { if (v.readyState >= 2 && v.currentTime > 0.2) done(); };
        t = setTimeout(done, 6000);
        v.addEventListener('timeupdate', tu);
        v.addEventListener('error', done, {once: true});
      });
      try { v.pause(); } catch { /* ya en pausa */ }
    }
    if (!v.videoWidth) return '';
    try {
      const scale = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext('2d');
      ctx.drawImage(v, 0, 0, c.width, c.height);
      // (un fotograma negro: el vídeo aún no se había pintado; mejor la captura de pantalla)
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      let lit = 0;
      for (let i = 0; i < px.length; i += 4 * 97) if (px[i] + px[i + 1] + px[i + 2] > 60) lit++;
      if (lit < 8) return '';
      return c.toDataURL('image/jpeg', 0.72);
    } catch { return ''; }   // (vídeo de otro origen: el lienzo queda bloqueado y no se puede copiar)
  };
  /** Miniatura que la red guarda en sus datos incrustados (vista previa del vídeo o de la publicación). */
  const jsonPreview = () => {
    const pats = [
      /"preview_image"\s*:\s*\{\s*"uri"\s*:\s*"(https:[^"]+)"/,
      /"preferred_thumbnail"[\s\S]{0,600}?"uri"\s*:\s*"(https:[^"]+)"/,
      /"video_preview_image"\s*:\s*\{\s*"uri"\s*:\s*"(https:[^"]+)"/,
      /"thumbnail_image"\s*:\s*\{\s*"uri"\s*:\s*"(https:[^"]+)"/
    ];
    for (const re of pats) {
      const mm = nearJs(re);
      if (mm && /fbcdn\.net|facebook\.com/i.test(mm[1])) return mm[1].replace(/\\u002F/g, '/');
    }
    return '';
  };
  const main = document.querySelector('[role=main]') || document.body;
  /* Bloque de la publicación: su artículo o, en el visor de reels/vídeos, el contenedor del vídeo que se ve */
  const root = (() => {
    const v = bestVideo(main);
    const arts = [...main.querySelectorAll('[role=article]')].filter(a => !a.parentElement.closest('[role=article]'));
    if (v) { const a = v.closest('[role=article]'); if (a) return a; }
    if (arts.length) return arts.map(a => ({a, s: shown(a)})).sort((x, y) => y.s - x.s)[0].a;
    if (v) {
      // se sube desde el vídeo hasta un bloque que tenga el autor y el texto (sin llegar a abarcar otros vídeos)
      let el = v.parentElement;
      for (let i = 0; el && el !== main && i < 14; i++, el = el.parentElement) {
        if (el.querySelectorAll('video').length > 1) break;
        if (el.querySelector('h2 a, h3 a, strong a') && el.querySelector('[dir=auto]')) return el;
      }
    }
    return main;
  })();
  let author = '', date = '', text = m('og:description'), title = m('og:title'), image = m('og:image');
  if (plat === 'facebook') {
    const h = root.querySelector('h2 a, h3 a, strong a');
    if (h) author = txt(h);
    date = m('article:published_time') || '';
    // fecha exacta que deja Facebook en el contenido
    const ut = main.querySelector('[data-utime]') || document.querySelector('[data-utime]');
    if (!date && ut) date = dateOf(ut.getAttribute('data-utime'));
    if (!date) { const t = main.querySelector('time[datetime]'); if (t) date = t.getAttribute('datetime') || txt(t); }
    // el enlace de la fecha del encabezado (su texto, título o aria-label trae la fecha)
    if (!date) {
      const area = root;
      const links = [...area.querySelectorAll('a[href]')].map(a => ({href: a.href || '', s: [a.getAttribute('aria-label'), a.getAttribute('title'), txt(a)].find(isDate)})).filter(x => x.s);
      const own = /\/posts\/|story_fbid=|\/reel\/|\/videos\/|\/permalink\/|fbid=/i;
      const best = links.find(x => own.test(x.href)) || links[0];
      if (best) date = best.s;
    }
    if (!date) date = m('article:modified_time') || m('og:updated_time') || '';
    // los datos incrustados en la página también traen la fecha de creación
    if (!date) {
      const mm = nearJs(/\\?"creation_time\\?"\s*:\s*"?(\d{9,13})"?/) || nearJs(/\\?"publish_time\\?"\s*:\s*"?(\d{9,13})"?/) || nearJs(/\\?"created_time\\?"\s*:\s*"?(\d{9,13})"?/) || nearJs(/\\?"taken_at\\?"\s*:\s*"?(\d{9,13})"?/);
      if (mm) date = dateOf(mm[1]);
    }
    if (!date) {
      const h = document.documentElement.innerHTML;
      const mm = nearJs(/\\?"creation_time\\?"\s*:\s*"?(\d{9,13})"?/, h) || nearJs(/\\?"publish_time\\?"\s*:\s*"?(\d{9,13})"?/, h) || nearJs(/\\?"taken_at\\?"\s*:\s*"?(\d{9,13})"?/, h);
      if (mm) date = dateOf(mm[1]);
    }
    if (!date) { const mi = document.querySelector('meta[itemprop="datePublished"]'); if (mi) date = mi.getAttribute('content') || ''; }
    if (!date) {
      for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const j = JSON.parse(s.textContent || '');
          const list = Array.isArray(j) ? j : (j['@graph'] || [j]);
          const d = list.map(x => x && x.datePublished).find(Boolean);
          if (d) { date = d; break; }
        } catch { /* JSON-LD ajeno */ }
      }
    }
    if (!date) {
      const cand = [...root.querySelectorAll('[aria-label], [title]')]
        .map(e => e.getAttribute('aria-label') || e.getAttribute('title') || '')
        .find(isDate);
      if (cand) date = cand;
    }
    // el texto de la publicación (su descripción): en los vídeos suele estar en el bloque del artículo
    const art = root;
    const msgSel = '[data-ad-preview="message"], [data-ad-comet-preview="message"], [data-testid="post_message"], [data-text="true"]';
    const msg = art.querySelector(msgSel);
    if (msg) text = txt(msg);
    else {
      // (el texto largo de su bloque: nunca el de otra parte de la página, que puede ser de otra publicación)
      const pick = root => {
        const c = [...root.querySelectorAll('[dir=auto]')].map(txt).filter(t => t.length > 12 && t.length < 4000 && t !== author);
        return c.length ? c.sort((a, b) => b.length - a.length)[0] : '';
      };
      text = pick(art);
    }
  } else if (plat === 'instagram') {
    const t = document.querySelector('time[datetime]');
    if (t) date = t.getAttribute('datetime') || txt(t);
    const h = document.querySelector('article header a[href^="/"], header a[href^="/"], h2 a');
    if (h) author = txt(h);
  } else if (plat === 'tiktok') {
    const t = document.querySelector('time[datetime]');
    if (t) date = t.getAttribute('datetime') || txt(t);
    const a = document.querySelector('[data-e2e="browse-username"], a[href^="/@"], h2 a');
    if (a) author = txt(a).replace(/^@/, '');
    const d = document.querySelector('[data-e2e="browse-video-desc"],[data-e2e="video-desc"]');
    if (d) text = txt(d);
  }
  // (sin imagen pedida: no se reproduce el vídeo ni se busca miniatura)
  if (!img) return {author, date, text, title, image: ''};
  // si no hay og:image, la miniatura que ya está pintada (póster del vídeo o imagen grande de la red)
  if (!image) {
    const v = bestVideo(root);
    if (v && v.poster) image = v.poster;
  }
  // los vídeos no traen miniatura: se captura un fotograma del vídeo ya cargado (la captura del video)
  if (!image) image = await videoFrame(root);
  if (!image) {
    const imgs = [...root.querySelectorAll('img')].filter(i => /fbcdn\.net|cdninstagram|tiktokcdn/.test(i.currentSrc || i.src) && i.naturalWidth >= 200 && shown(i) > 0);
    imgs.sort((a, b) => b.naturalWidth * b.naturalHeight - a.naturalWidth * a.naturalHeight);
    if (imgs[0]) image = imgs[0].currentSrc || imgs[0].src;
  }
  // (o la vista previa que la red guarda en los datos incrustados en la página)
  if (!image) image = jsonPreview();
  // una miniatura que es un enlace a un objeto (blob) no se podrá ver desde la app: se convierte a datos
  if (image && /^blob:/.test(image)) {
    try {
      const r = await fetch(image);
      const b = await r.blob();
      image = await new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(b); });
    } catch { /* se queda el enlace */ }
  }
  // sin imagen y con un vídeo a la vista: su rectángulo, para hacerle una captura de pantalla desde la extensión
  let shot = null;
  if (!image) {
    const v = bestVideo(root);
    if (v) {
      const r = v.getBoundingClientRect();
      const x = Math.max(0, r.left), y = Math.max(0, r.top);
      const w = Math.min(innerWidth, r.right) - x, h = Math.min(innerHeight, r.bottom) - y;
      if (w > 60 && h > 60) {
        try { v.muted = true; const pl = v.play(); if (pl && pl.catch) pl.catch(() => {}); } catch { /* sin reproducir */ }
        shot = {x, y, w, h, vw: innerWidth};
      }
    }
  }
  return {author, date, text, title, image, ...(shot ? {shot} : {})};
}
async function whoAmI(id) {
  if (who.id === id && who.data && Date.now() - who.at < 10 * 60e3) return who.data;
  const data = {name: '', avatar: null, profileUrl: null};
  try {
    const r = await fetch('https://www.facebook.com/me', {credentials: 'include', cache: 'no-store'});
    const html = (await r.text()).slice(0, 2e6);
    const t = (html.match(/<title[^>]*>([^<]{1,200})<\/title>/i) || [])[1] || '';
    const name = ent(t).replace(/^\(\d+\)\s*/, '').replace(/\s*[|\-–]\s*Facebook\s*$/i, '').trim();
    if (name && !/^facebook$/i.test(name) && !/inicia sesi[oó]n|log in/i.test(name) && name.length <= 80) data.name = name;
    if (/^https:\/\/www\.facebook\.com\/[^?#]+/.test(r.url) && !/\/login/.test(r.url)) data.profileUrl = r.url.split('?')[0];
    const og = (html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i) || [])[1];
    if (og) data.avatar = await imgData(ent(og), 300000);
  } catch { /* sin detalles: se muestra solo el identificador */ }
  who = {id, at: Date.now(), data};
  return data;
}
async function checkStatus(details) {
  let online = true;
  try {
    /* Con conexiones lentas la prueba puede tardar: se espera hasta 20 s y se reintenta una vez antes de darla por fallida */
    const probe = async (ms) => { const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms); try { await fetch('https://www.facebook.com/favicon.ico', {cache: 'no-store', credentials: 'omit', signal: ctl.signal}); } finally { clearTimeout(t); } };
    try { await probe(20000); } catch { await probe(20000); }
  } catch { online = false; }
  let loggedIn = null, userId = null;
  try { const c = await chrome.cookies.get({url: 'https://www.facebook.com/', name: 'c_user'}); loggedIn = !!(c && c.value); if (loggedIn && /^\d{1,20}$/.test(c.value)) userId = c.value; } catch { loggedIn = null; }
  const res = {ok: true, online, loggedIn, userId};
  if (details && online && loggedIn) Object.assign(res, await whoAmI(userId));
  return res;
}

/* Notificación del sistema cuando Facebook muestra un mensaje */
function notifyResult(job, r) {
  if (!r || job.test || !job.notify || !chrome.notifications) return;
  const msgs = Array.isArray(r.messages) ? r.messages : [];
  if (!msgs.length && !r.blocked) return;
  const group = typeof job.groupName === 'string' ? job.groupName.slice(0, 80) : 'un grupo';
  const title = r.blocked ? `Facebook mostró un aviso en «${group}»` : `Facebook mostró un mensaje en «${group}»`;
  const text = (r.blocked ? r.error : msgs[0]) || '';
  osNotify({title, message: String(text).slice(0, 250) + (r.blocked ? '\nSe ha detenido la publicación para proteger tu cuenta.' : ''), requireInteraction: !!r.blocked});
}
if (chrome.notifications) chrome.notifications.onClicked.addListener(async id => {
  await ready;
  if (appTabId != null) chrome.tabs.get(appTabId).then(t => { chrome.windows.update(t.windowId, {focused: true}); chrome.tabs.update(appTabId, {active: true}); }).catch(() => {});
  chrome.notifications.clear(id);
});

/* ---- Autoactualización (extensión instalada «descomprimida») ---- */
const REMOTE = 'https://arlizheredia.github.io/social-networks-manager/extension/';
const verGt = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate() {
  const r = await fetch(REMOTE + 'manifest.json?t=' + Date.now(), {cache: 'no-store'});
  const m = await r.json();
  const current = chrome.runtime.getManifest().version, latest = String(m.version || '');
  return {ok: true, current, latest, available: /^\d+\.\d+\.\d+$/.test(latest) && verGt(latest, current)};
}
async function openUpdater(auto) {
  await ready;
  const url = chrome.runtime.getURL('update.html') + (auto ? '?auto=1' : '');
  const open = (await chrome.tabs.query({})).find(t => (t.url || '').startsWith(chrome.runtime.getURL('update.html')));
  if (open) { await chrome.tabs.update(open.id, {url, active: !auto}); return; }
  let windowId; try { if (appTabId != null) windowId = (await chrome.tabs.get(appTabId)).windowId; } catch {}
  await chrome.tabs.create({url, active: !auto, ...(windowId != null ? {windowId} : {})});
}
/* Tras actualizarse: recarga las pestañas de la app para que se conecten a la versión nueva */
chrome.runtime.onInstalled.addListener(async d => {
  if (d.reason !== 'update') return;
  const {updatedTo} = await chrome.storage.local.get('updatedTo').catch(() => ({}));
  if (!updatedTo || updatedTo !== chrome.runtime.getManifest().version) return;
  await chrome.storage.local.remove(['updatedTo']).catch(() => {});
  for (const t of await chrome.tabs.query({})) if (APP_URL.some(r => r.test(t.url || ''))) chrome.tabs.reload(t.id).catch(() => {});
});

/* Porcentaje en el icono de la extensión: se ve aunque trabajes en otra cosa. Al pulsarlo vuelves a la app. */
/* Notificación del sistema. Con storage.session.dryNotify (lo activan los tests) se registra sin mostrarse. */
async function osNotify(opts) {
  if (!chrome.notifications) return;
  const v = await ST.get(['dryNotify', 'dryLog']).catch(() => ({}));
  if (v.dryNotify) { await ST.set({dryLog: [...(v.dryLog || []), {title: opts.title, message: opts.message}].slice(-50)}).catch(() => {}); return; }
  chrome.notifications.create('', {type: 'basic', iconUrl: 'icon128.png', priority: 2, ...opts}, () => void chrome.runtime.lastError);
}
function setBadge(text) { try { chrome.action.setBadgeBackgroundColor({color: '#0b57d0'}); chrome.action.setBadgeText({text}); } catch {} }
function focusApp() { ready.then(() => { if (appTabId != null) chrome.tabs.get(appTabId).then(t => { chrome.windows.update(t.windowId, {focused: true}); chrome.tabs.update(appTabId, {active: true}); }).catch(() => {}); }); }
if (chrome.action) chrome.action.onClicked.addListener(focusApp);

function progress(step) {
  ready.then(() => { if (appTabId != null) chrome.tabs.sendMessage(appTabId, {to: 'bridge', type: 'progress', step}).catch(() => {}); });
}

function validJob(j) {
  return j && typeof j === 'object' && typeof j.url === 'string' && GROUP_URL.test(j.url) &&
    typeof j.text === 'string' && j.text.length <= 63206 && (j.notify == null || typeof j.notify === 'boolean') && (j.win == null || ['nofocus', 'tab', 'minimized', 'focused'].includes(j.win)) && (!j.link || (typeof j.link === 'string' && /^https:\/\/(www\.facebook\.com|fb\.watch)\//.test(j.link))) && Array.isArray(j.files) && j.files.length <= 20 &&
    j.files.every(f => f && typeof f.name === 'string' && /^(image|video)\//.test(f.type) && typeof f.data === 'string');
}

/* Dónde trabaja la extensión (para no interrumpir al usuario):
   nofocus  = ventana aparte, pequeña, en una esquina y sin quitar el foco (por defecto)
   tab      = pestaña en segundo plano en la ventana de la app
   minimized= ventana minimizada
   focused  = ventana en primer plano (lo más fiable si Facebook no responde en segundo plano) */
/* Ventana pequeña pegada al borde derecho de la ventana de la app (posición válida en cualquier pantalla) */
async function noFocusBounds(url) {
  const o = {url, type: 'normal', focused: false, width: 560, height: 820};
  try {
    if (appTabId != null) { const w = await chrome.windows.get((await chrome.tabs.get(appTabId)).windowId);
      if (w && w.width) { o.height = Math.max(600, Math.min(900, w.height || 820)); o.left = Math.max(0, (w.left || 0) + w.width - o.width); o.top = Math.max(0, w.top || 0); } }
  } catch {}
  return o;
}
async function openGroup(url, mode) {
  await ready;
  mode = ['nofocus', 'tab', 'minimized', 'focused'].includes(mode) ? mode : 'nofocus';
  let tabId = null;
  if (fbTabId != null) { try { const t = await chrome.tabs.get(fbTabId); if ((mode === 'tab') === (fbWinId == null)) tabId = fbTabId; else { await closeAll(); } void t; } catch { fbTabId = null; } }
  const loaded = new Promise(res => {
    const t = setTimeout(() => { chrome.tabs.onUpdated.removeListener(l); res(false); }, 45000);
    const l = (id, info) => { if (id === (tabId ?? fbTabId) && info.status === 'complete') { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); res(true); } };
    chrome.tabs.onUpdated.addListener(l);
  });
  if (tabId != null) {
    await chrome.tabs.update(tabId, mode === 'focused' ? {url, active: true} : {url});
    if (mode === 'focused' && fbWinId != null) chrome.windows.update(fbWinId, {focused: true}).catch(() => {});
  } else if (mode === 'tab') {
    let windowId;
    try { if (appTabId != null) windowId = (await chrome.tabs.get(appTabId)).windowId; } catch {}
    const t = await chrome.tabs.create({url, active: false, ...(windowId != null ? {windowId} : {})});
    fbTabId = tabId = t.id; fbWinId = null; ownTabs = [...new Set([...ownTabs, t.id])]; saveState();
  } else {
    const opts = mode === 'minimized' ? {url, type: 'normal', state: 'minimized'}
      : mode === 'focused' ? {url, type: 'normal', focused: true, width: 1100, height: 900}
      : await noFocusBounds(url);
    let w;
    try { w = await chrome.windows.create(opts); }
    catch {
      const {left, top, ...noPos} = opts; void left; void top;       // posición rechazada (fuera de pantalla): se conserva el tamaño
      try { w = await chrome.windows.create(noPos); } catch { w = await chrome.windows.create({url, type: 'normal', focused: mode === 'focused'}); }
    }
    fbWinId = w.id; fbTabId = tabId = w.tabs[0].id; wins = [...new Set([...wins, w.id])]; saveState();
  }
  const ok = await loaded;
  return ok ? tabId : null;
}

/* Responder a un comentario de Facebook con la sesión del usuario */
const validReply = j => j && typeof j === 'object' && typeof j.url === 'string' && /^https:\/\/(www|web|m)\.facebook\.com\//.test(j.url) && /comment_id=/.test(j.url) &&
  typeof j.text === 'string' && j.text.trim().length > 0 && j.text.length <= 8000 && (j.win == null || ['nofocus', 'tab', 'minimized', 'focused'].includes(j.win));
async function handleReply(job) {
  if (!validReply(job)) return {ok: false, step: 'ext', error: 'Datos de la respuesta no válidos (falta el enlace del comentario)'};
  const st = await checkStatus();
  if (st.loggedIn === false) return {ok: false, step: 'login', error: 'No has iniciado sesión en Facebook en este navegador.'};
  progress('Abriendo el comentario…');
  const url = job.url.replace(/^https:\/\/(web|m)\./, 'https://www.');
  const tabId = await openGroup(url, job.win);
  if (tabId == null) return {ok: false, step: 'load', error: 'La publicación no terminó de cargar'};
  let r = null;
  for (let i = 0; i < 30 && !r; i++) {
    try { r = await chrome.tabs.sendMessage(tabId, {cmd: 'reply', job}); } catch { /* fb.js aún no está listo */ }
    if (!r) await sleep(500);
  }
  if (!r) return {ok: false, step: 'load', error: 'No se pudo conectar con la página de Facebook'};
  if (r.ok && !r.test && job.close) await closeAll();
  return r;
}

async function handlePost(job) {
  if (!validJob(job)) return {ok: false, step: 'ext', error: 'Datos de publicación no válidos'};
  const st = await checkStatus();
  if (!st.online) return {ok: false, step: 'network', error: 'Sin conexión con Facebook. Comprueba tu conexión a Internet.'};
  if (st.loggedIn === false) return {ok: false, step: 'login', error: 'No has iniciado sesión en Facebook en este navegador.'};
  progress('Abriendo el grupo…');
  const tabId = await openGroup(job.url, job.win);
  if (tabId == null) return {ok: false, step: 'load', error: 'El grupo no terminó de cargar'};
  for (let i = 0; i < 30; i++) {
    try {
      const r = await chrome.tabs.sendMessage(tabId, {cmd: 'post', job});
      if (r) return r;
    } catch { /* fb.js aún no está listo */ }
    await sleep(500);
  }
  return {ok: false, step: 'load', error: 'No se pudo conectar con la página de Facebook'};
}

})();
