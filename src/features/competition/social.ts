/**
 * Dinámicas en redes sociales de los negocios del sector (combos y envíos de comida a Cuba) y estudio de la competencia
 * en contenidos, ofertas y comunidad.
 *
 * Fuentes (todas públicas, sin iniciar sesión):
 *  - Búsquedas de publicaciones de Facebook, Instagram y TikTok del sector: el
 *    fragmento del resultado trae el alcance que muestra la red («1,2 mil reacciones · 345 comentarios», «12K views»).
 *  - Las publicaciones que el usuario sigue en sus seguimientos de comentarios (de la marca y de la competencia): su
 *    número de comentarios es alcance medido.
 *  - Los perfiles públicos de cada competidor (enlazados desde su sitio): seguidores y descripción.
 * Cada publicación se clasifica por su dinámica (sorteo, oferta, testimonio de entrega, vídeo, directo…), y el informe
 * ordena las dinámicas por el alcance que generan.
 */
import { normL } from '@/features/comments/text'
import type { Competitor } from './store'
import type { Influencer } from './influencers'
import type { Comment } from '@/features/comments/types'
import type { Post, TrackItem } from '@/features/comments/db'
import { isFoodCombo } from './combos'
import { pricesIn } from './data'

/** Versión de la extensión que lee los reels de Facebook, Instagram y TikTok con su actividad. */
export const SOCIAL_EXT_VERSION = '2.6.7'
/** Versión de la lectura de redes: si cambia, las redes de la competencia se vuelven a leer aunque se leyeran hace poco. */
export const SOCIAL_V = 6
/** Redes que se estudian: Facebook, Instagram y TikTok. */
export type SocialNet = 'facebook' | 'instagram' | 'tiktok'
export const SOCIAL_TXT: Record<SocialNet, string> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' }
export const isSocialNet = (n: string): n is SocialNet => n === 'facebook' || n === 'instagram' || n === 'tiktok'
/** Orden en que se muestran las redes: Facebook, Instagram y TikTok. */
export const NET_ORDER: Record<SocialNet, number> = { facebook: 0, instagram: 1, tiktok: 2 }
export const byNet = <T extends { network: SocialNet }>(a: T, b: T) => NET_ORDER[a.network] - NET_ORDER[b.network]

/** Publicación de una red social con su alcance visible. */
export interface SocialPost {
  url: string; network: SocialNet
  /** Negocio que la publica (nombre del competidor si se reconoce). */
  who: string
  text: string
  dynamics: DynamicKey[]
  reactions: number | null; comments: number | null; shares: number | null; views: number | null
  /** Alcance comparable: reproducciones, o interacciones (reacciones + 2×comentarios + 3×compartidos). */
  reach: number
  /** perfil: leída en la cuenta del competidor; seguimiento: de tus seguimientos; busqueda: de un resultado de Google. */
  source: 'perfil' | 'busqueda' | 'seguimiento'
  at: number
  /** Fecha de publicación, si la muestra la red. */
  postedAt?: number | null
  /** De un negocio parecido que solo está en redes (referente del sector, sin ficha de competidor). */
  referent?: boolean
  /** Cuenta en la que se leyó (para ocultarla si el usuario descarta esa cuenta). */
  account?: string
  /** Autor que muestra la página de la publicación (comprobado con la cuenta del competidor). */
  owner?: string
  /** Cuentas que menciona o etiqueta («@usuario»): posibles influencers que colaboran con el competidor. */
  mentions?: string[]
  /** Primera lectura, si se volvió a leer cuando ya tenía una semana (su actividad entonces). */
  early?: { at: number; reactions: number | null; comments: number | null; shares: number | null; views: number | null }
}
/** Perfil social de un competidor. */
export interface SocialProfile { network: SocialNet; url: string; handle: string; followers: number | null; bio?: string; at?: number
  /** De dónde salió: enlazada desde su sitio, indicada por el usuario o encontrada en Google (sin dato: de antes, se da por buena). */
  source?: 'sitio' | 'usuario' | 'google'
  /** false: encontrada en Google, falta que el usuario la confirme (se lee igual, pero se marca «por confirmar»). */
  confirmed?: boolean
  /** Por qué parece que no es suya (sin confirmar): sus publicaciones no se leen hasta que el usuario la confirme. */
  suspect?: string
  /** Ritmo de publicación contado en su cuadrícula (fechas de los enlaces): últimos 7 y 30 días. */
  cadence?: { at: number; d7: number; d30: number; /** la cuadrícula no llega a 30 días atrás: d30 es como mínimo */ capped?: boolean } }

/* ---------- Dinámicas ---------- */
export type DynamicKey = 'sorteo' | 'oferta' | 'testimonio' | 'video' | 'directo' | 'pregunta' | 'fecha' | 'familia' | 'informativo' | 'novedad' | 'humor'
export const DYNAMICS: { key: DynamicKey; label: string; re: RegExp; idea: string }[] = [
  { key: 'sorteo', label: 'Sorteos y concursos', re: /(sorteo|sorteamos|concurso|gana(dor|dora|r)?\b|participa|regalamos|giveaway|premio|comenta y gana|etiqueta a)/, idea: 'Sorteo de un combo entre quienes comenten y etiqueten a un familiar en Cuba (con bases claras y ganador público).' },
  { key: 'oferta', label: 'Ofertas y descuentos', re: /(oferta|descuento|rebaja|promo(cion)?|% ?off|\d+ ?%|black ?friday|cyber|liquidacion|2x1|precio especial|envio gratis)/, idea: 'Oferta con fecha límite y precio final visible (combo + envío), anunciada con cuenta atrás.' },
  { key: 'testimonio', label: 'Testimonios y fotos de entrega', re: /(entregad[oa]|lleg[oó]|recibi[oó]|cliente feliz|testimonio|gracias por confiar|foto de (la )?entrega|ya (esta|llego) en casa|satisfech)/, idea: 'Foto o vídeo corto de cada entrega (con permiso), con provincia y plazo real.' },
  { key: 'video', label: 'Vídeos y reels', re: /(\breel|\bvideo|\bvideos\b|tiktok|unboxing|mira como)/, idea: 'Reels de 15–30 s: armado del combo, entrega o comparación de precios.' },
  { key: 'directo', label: 'Directos (en vivo)', re: /(en vivo|en directo|\blive\b|transmision)/, idea: 'Directo semanal respondiendo dudas de cobertura y mostrando los combos.' },
  { key: 'pregunta', label: 'Preguntas y encuestas', re: /(encuesta|opina|que prefieres|cual (te gusta|prefieres|elegirias)|cuentanos|dinos|vota)/, idea: 'Pregunta o encuesta («¿qué combo le mandarías a tu mamá?») para generar comentarios.' },
  { key: 'fecha', label: 'Fechas señaladas', re: /(navidad|navideno|nochebuena|noche buena|fin de ano|ano nuevo|nochevieja|reyes|dia de las madres|dia de la madre|dia del padre|san valentin|dia del amor|dia de los ninos|dia de la mujer|san lazaro|caridad del cobre|black ?friday|accion de gracias|thanksgiving|regreso a clases|inicio del curso|carnaval|romerias|cumpleanos)/, idea: 'Campañas por fechas señaladas con fecha límite de pedido para llegar a tiempo.' },
  { key: 'familia', label: 'Emoción y familia', re: /(familia|mama|madre|abuel|hij[oa]s|los tuyos|seres queridos|desde lejos|aunque estes lejos|amor)/, idea: 'Historias de familias (quien envía y quien recibe), sin exagerar y con permiso.' },
  { key: 'informativo', label: 'Información útil (cobertura, pagos, plazos)', re: /(como (comprar|pedir|enviar|pagar)|pasos|cobertura|municipios|zelle|formas de pago|plazo|horario|preguntas frecuentes|te explicamos)/, idea: 'Publicaciones fijas con cobertura por municipio, formas de pago y plazos.' },
  { key: 'novedad', label: 'Productos nuevos', re: /(nuevo combo|nuevos combos|ya disponible|llego|llegaron|estrenamos|lanzamos|novedad)/, idea: 'Presentar cada combo nuevo con su contenido, peso y precio.' },
  { key: 'humor', label: 'Humor y memes', re: /(jaja|meme|humor|cuando tu|asi somos|chiste)/, idea: 'Humor cercano sobre la vida del cubano que envía desde fuera (sin burlas).' },
]
export const DYN_TXT = Object.fromEntries(DYNAMICS.map((d) => [d.key, d.label])) as Record<DynamicKey, string>
/** Dinámicas de una publicación (por su texto y por su enlace: /reel/, /videos/, /shorts/ son vídeos). */
export function dynamicsOf(text: string, url = ''): DynamicKey[] {
  const t = normL(text)
  const out = DYNAMICS.filter((d) => d.re.test(t)).map((d) => d.key)
  if (/\/(reel|reels|videos?|watch)\b|tiktok\.com\/@[^/]+\/video/i.test(url) && !out.includes('video')) out.push('video')
  return out
}

/* ---------- Tema: lo que hace la marca ---------- */
/**
 * Combos, comida, ayuda a la familia y envíos o entregas de alimentos (el enfoque de la marca), sus ofertas y sorteos,
 * y la compra y venta de artículos (productos a la venta, catálogo, disponibilidad, pedidos).
 */
const ON_TOPIC = /(oferta|descuento|rebaja|promo|precio|sorteo|gratis|compr[ae]|compras|comprar|venta|vend[eo]|vendemos|vender|articulo|catalogo|disponible|disponibilidad|existencia|stock|al por mayor|por mayor|mayorista|electrodomestico|ropa|calzado|perfume|combo|comida|aliment|viveres|mercado|canasta|cesta|despensa|bodega|supermercado|tienda|productos?\b|pollo|carne|cerdo|picadillo|jamon|arroz|aceite|frijol|leche|huevo|azucar|cafe\b|harina|pasta|spaguetti|aseo|detergente|jabon|cerveza|refresco|dulce|envio|enviar|envia|entrega|domicilio|a casa|pedido|familia|mama|madre|abuel|los tuyos|seres queridos|ayuda)/g
/** Otros servicios de estos negocios que no son el enfoque de la marca: recargas, viajes, trámites, dinero. */
const OFF_TOPIC = /(recarga|saldo|datos moviles|internet movil|vuelo|pasaje|boleto|viaje|hotel|pasaporte|visa\b|tramite|consulado|parole|remesa|envio de dinero|enviar dinero|transferencia|dolares en efectivo|tasa de cambio|mlc|tarjeta clasica)/g
/**
 * ¿La publicación es del enfoque de la marca (combos, comida, ayuda familiar, envíos de alimentos)? Sin texto no se
 * puede saber: no cuenta. Si habla más de recargas, viajes, trámites o dinero que de comida y envíos, tampoco.
 */
export function isOnTopic(text: string) {
  const t = normL(text || '')
  if (!t.trim()) return false
  const on = (t.match(ON_TOPIC) || []).length, off = (t.match(OFF_TOPIC) || []).length
  return on > 0 && on > off
}

/** Solo se deja fuera lo que claramente es de otro tema (recargas, viajes…); sin texto no se sabe: cuenta. */
export const notOffTopic = (text: string) => !String(text || '').trim() || isOnTopic(text)

/* ---------- Alcance visible ---------- */
/** «1,2 mil» → 1200; «12.3K» → 12300; «2 M» → 2 000 000; «345» → 345. */
export function countOf(raw: string): number | null {
  const m = String(raw || '').trim().toLowerCase().match(/^(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|mil|m|mill(?:ones|ón)?)?$/)
  if (!m) return null
  const unit = m[2] || ''
  let n = unit ? parseFloat(m[1].replace(',', '.')) : parseFloat(m[1].replace(/[.,\s](?=\d{3}\b)/g, '').replace(',', '.'))
  if (unit === 'k' || unit === 'mil') n *= 1e3
  else if (unit.startsWith('m')) n *= 1e6
  return Number.isFinite(n) ? Math.round(n) : null
}
const NUM = String.raw`(\d{1,3}(?:[.,\s]\d{3})+|\d+(?:[.,]\d+)?)\s*(k|mil|m|mill(?:ones|ón)?)?`
const pick = (t: string, words: string) => { const m = t.match(new RegExp(`${NUM}\\s*(?:${words})\\b`, 'i')) || t.match(new RegExp(`(?:${words})\\s*:?\\s*${NUM}`, 'i')); if (!m) return null; const g = m.slice(1).filter((x) => x !== undefined); return countOf(`${g[0]} ${g[1] || ''}`.trim()) }
/** Reacciones, comentarios, veces compartido y reproducciones que muestra un resultado o una publicación. */
export function metricsIn(text: string) {
  const t = String(text || '').replace(/ /g, ' ')
  return {
    reactions: pick(t, 'reacciones|reaccion|reactions?|me gusta|likes?|personas reaccionaron'),
    comments: pick(t, 'comentarios|comentario|comments?'),
    shares: pick(t, 'veces compartido|compartidos|compartido|shares?'),
    views: pick(t, 'reproducciones|visualizaciones|vistas|views?|visitas'),
  }
}
export const reachOf = (m: ReturnType<typeof metricsIn>) => m.views ?? ((m.reactions || 0) + 2 * (m.comments || 0) + 3 * (m.shares || 0))

/* ---------- Publicaciones a partir de resultados de búsqueda ---------- */
/** Enlace de una publicación (no de un perfil): su red. */
export function postNetwork(url: string): SocialNet | null {
  const u = String(url || '')
  if (/facebook\.com\/.+\/(posts|videos|reel|photos?)\/|facebook\.com\/(permalink|story|reel|watch|photo)/i.test(u)) return 'facebook'
  if (/instagram\.com\/(?:[\w.]+\/)?(p|reel|reels|tv)\/[\w-]+/i.test(u)) return 'instagram'
  if (/tiktok\.com\/@[^/]+\/(video|photo)\//i.test(u)) return 'tiktok'
  return null
}
/** Negocio que publica: el competidor cuyo nombre o usuario aparece en el enlace o el título; si no, el del título. */
function whoOf(url: string, title: string, comps: Pick<Competitor, 'name' | 'aliases'>[]) {
  const flat = (s: string) => normL(s).replace(/[^a-z0-9]/g, '')
  const hay = flat(url + ' ' + title)
  const c = comps.find((x) => [x.name, ...x.aliases].some((n) => flat(n).length >= 5 && hay.includes(flat(n))))
  if (c) return c.name
  const handle = (url.match(/(?:tiktok\.com\/@|instagram\.com\/|facebook\.com\/|t\.me\/)([\w.]+)/i) || [])[1]
  const fromTitle = title.split(/\s[|·•–-]\s|\son\s(?:instagram|tiktok)|\s\|\s/i)[0].replace(/^(video de|tiktok de|reel de)\s+/i, '').trim()
  return (fromTitle && fromTitle.length <= 60 ? fromTitle : handle || 'Negocio sin identificar').replace(/\s*\(@[\w.]+\).*$/, '')
}
/** Publicaciones con su alcance a partir de resultados de búsqueda (sin repetir). */
export function postsFromHits(hits: { url: string; title: string; snippet: string }[], comps: Pick<Competitor, 'name' | 'aliases'>[], now = Date.now()): SocialPost[] {
  const out: SocialPost[] = []
  hits.forEach((h) => {
    const network = postNetwork(h.url)
    if (!network || out.some((p) => p.url === h.url)) return
    const text = `${h.title} ${h.snippet}`.replace(/\s+/g, ' ').trim()
    // solo del sector: combos, comida o envíos a Cuba
    if (!/(combo|comida|aliment|envio|envios|enviar|cuba|cubano|remesa|mercado|tienda)/.test(normL(text))) return
    const m = metricsIn(text)
    out.push({ url: h.url, network, who: whoOf(h.url, h.title, comps), text: h.snippet.replace(/\s+/g, ' ').trim().slice(0, 240), dynamics: dynamicsOf(text, h.url), ...m, reach: reachOf(m), source: 'busqueda', at: now })
  })
  return out
}
/** Búsquedas de publicaciones del sector en cada red (y de los competidores principales). */
export function socialQueries(comps: Pick<Competitor, 'name'>[] = []) {
  return [
    'site:facebook.com combos de comida a Cuba sorteo',
    'site:facebook.com envío de combos a Cuba oferta',
    'site:tiktok.com combos de comida para Cuba',
    'site:instagram.com combos de comida Cuba',
    ...comps.slice(0, 3).map((c) => `"${c.name}" combos Cuba facebook OR tiktok OR instagram`),
  ]
}

/* ---------- Perfiles sociales de la competencia ---------- */
/** Enlace a un perfil (no a una publicación): red y usuario. */
export function profileLink(url: string): { network: SocialNet; handle: string; url: string } | null {
  // páginas de Facebook sin nombre de usuario: «profile.php?id=123» y «people/Nombre/123»
  // páginas nuevas de Facebook: «facebook.com/p/Pa-Mi-Gente-Envios-a-Cuba-100089…/» (nombre con guiones y número)
  const pp = String(url || '').match(/^https?:\/\/(?:[\w-]+\.)?(?:facebook|fb)\.com\/p\/([^/?#]+?)-(\d{8,})\/?(?:[?#].*)?$/i)
  if (pp) return { network: 'facebook', handle: decodeURIComponent(pp[1]).replace(/-/g, ' '), url: `https://www.facebook.com/p/${pp[1]}-${pp[2]}/` }
  const id = String(url || '').match(/^https?:\/\/(?:[\w-]+\.)?(?:facebook|fb)\.com\/(?:profile\.php\?(?:[^#]*&)?id=(\d{5,})|people\/([^/?#]+)\/(\d{5,}))/i)
  if (id) return { network: 'facebook', handle: id[2] ? decodeURIComponent(id[2]).replace(/-/g, ' ') : id[1], url: id[1] ? `https://www.facebook.com/profile.php?id=${id[1]}` : `https://www.facebook.com/people/${id[2]}/${id[3]}/` }
  const u = String(url || '').split(/[?#]/)[0].replace(/\/$/, '')
  if (postNetwork(u)) return null
  let m = u.match(/^https?:\/\/(?:[\w-]+\.)?(?:facebook|fb)\.com\/(?!sharer|share|dialog|plugins|groups|events|watch|login|profile\.php|policies|help|privacy|business|ads|hashtag|photo|story|tr$)([\w.-]{3,60})$/i)
  if (m) return { network: 'facebook', handle: m[1], url: `https://www.facebook.com/${m[1]}` }
  m = u.match(/^https?:\/\/(?:[\w-]+\.)?instagram\.com\/([\w.]{2,30})$/i)
  if (m && !/^(p|reel|explore|accounts)$/i.test(m[1])) return { network: 'instagram', handle: m[1], url: `https://www.instagram.com/${m[1]}/` }
  m = u.match(/^https?:\/\/(?:www\.|m\.)?tiktok\.com\/@([\w.]{2,30})$/i)
  if (m) return { network: 'tiktok', handle: m[1], url: `https://www.tiktok.com/@${m[1]}` }
  return null
}
/** Perfiles de un competidor a partir de enlaces (de su sitio o de su ficha), uno por red. */
export function profilesFrom(urls: string[], prev: SocialProfile[] = []): SocialProfile[] {
  const out = prev.filter((p) => isSocialNet(p.network))
  urls.forEach((u) => {
    const p = profileLink(u)
    if (!p) return
    // la indicada por el usuario sustituye a una encontrada en Google sin confirmar
    const i = out.findIndex((x) => x.network === p.network)
    if (i < 0) out.push({ ...p, followers: null, source: 'usuario', confirmed: true })
    else if (out[i].url === p.url || out[i].confirmed === false) out[i] = { ...out[i], ...p, source: 'usuario', confirmed: true, followers: out[i].url === p.url ? out[i].followers : null }
  })
  return out.slice(0, 5)
}

/**
 * Perfiles de un competidor a partir de los enlaces de su sitio (iconos de redes, «sameAs»…): uno por red, el que
 * lleva su nombre si hay varios (el sitio puede enlazar también a socios o a quien lo hizo); los descartados no.
 */
export function siteProfiles(c: Pick<Competitor, 'name' | 'aliases' | 'url' | 'socials' | 'socialsRejected'>, urls: string[]): SocialProfile[] {
  const out = (c.socials || []).filter((p) => isSocialNet(p.network))
  const found = [...new Map(urls.map(profileLink).filter((p): p is NonNullable<typeof p> => !!p && isSocialNet(p.network) && !(c.socialsRejected || []).includes(p.url)).map((p) => [p.url.toLowerCase(), p])).values()]
  ;(['facebook', 'instagram', 'tiktok'] as const).forEach((net) => {
    const l = found.filter((p) => p.network === net)
    const best = l.find((p) => accountMatches(c, p.handle)) || (l.length === 1 ? l[0] : undefined)
    if (!best) return
    // la que enlaza su propio sitio queda confirmada; sustituye a la encontrada en Google sin confirmar
    const i = out.findIndex((p) => p.network === net)
    if (i < 0) out.push({ ...best, followers: null, source: 'sitio', confirmed: true })
    else if (out[i].url.toLowerCase() === best.url.toLowerCase()) out[i] = { ...out[i], source: out[i].source === 'usuario' ? 'usuario' : 'sitio', confirmed: true }
    else if (out[i].confirmed === false) out[i] = { ...best, followers: null, source: 'sitio', confirmed: true }
  })
  return out
}

/* ---------- Estudio: dinámicas con más alcance y competencia en contenidos, ofertas y comunidad ---------- */

export interface SocialStudy {
  sources: { search: number; tracked: number; profiles: number; accounts: number; /** Publicaciones de otros temas (recargas, viajes…) que no cuentan como referencia. */ offTopic?: number }
  /** Dinámicas ordenadas por alcance medio (las que más alcance generan primero). */
  dynamics: { key: DynamicKey; label: string; posts: number; avgReach: number; maxReach: number; idea: string; examples: { who: string; network: SocialNet; url: string; reach: number; text: string }[] }[]
  /** Publicaciones del sector con más alcance. */
  top: { who: string; network: SocialNet; url: string; reach: number; engagement?: number; metrics: string; dynamics: string[]; text: string }[]
  byCompetitor: {
    name: string
    /** Sin confirmar por el usuario. */
    pending?: boolean
    profiles: { network: SocialNet; url: string; followers: number | null; cadence?: SocialProfile['cadence'] }[]
    content: { posts: number; networks: string[]; dynamics: { label: string; n: number }[]; best?: { url: string; reach: number; text: string }
      /** De lo leído: cuántas son del enfoque de la marca y cuántas sin texto (no se pudo leer su descripción). */
      read?: { all: number; onTopic: number; noText: number }
      /** Publicaciones por semana (aproximado, por las fechas de lo leído). */
      perWeek?: number | null
      /** Formatos: cuántas de cada uno y su interacción media; y el que mejor le funciona. */
      formats?: { key: 'reel' | 'publicacion'; label: string; n: number; avg: number }[]
      bestFormat?: string
      /**
       * Sus publicaciones con más impacto de los últimos 30 días (hasta 3): cuántas veces superan lo habitual de su
       * propia cuenta en esa red (la mediana de su interacción), su interacción por cada 1 000 seguidores y qué las hizo
       * funcionar.
       */
      highlights?: { url: string; network: SocialNet; format: 'reel' | 'publicacion'; postedAt: number | null; engagement: number; metrics: string; ratio: number | null; per1k: number | null; dynamics: string[]; why: string[]; text: string }[]
      /** Lectura en una línea: lo que mejor le funciona. */
      lesson?: string
      /** Lo más reciente de sus páginas oficiales: desde qué fecha y sus dinámicas con la interacción media de cada una. */
      recent?: { n: number; since: number | null; dynamics: { label: string; n: number; avg: number }[] }
      /** Sus publicaciones y reels con más actividad (de sus cuentas). */
      top: { url: string; network: SocialNet; reach: number; engagement?: number; metrics: string; dynamics: string[]; text: string; postedAt: number | null }[]
      /** La dinámica que más actividad le da (alcance medio). */
      bestDynamic?: { label: string; avgReach: number; posts: number } }
    offers: { combos: number; entry: string; promos: string[]; ads: number; telegram: string
      /** Ofertas publicadas en sus redes: cuántas de las leídas, de qué tipo y los precios que anuncian. */
      social?: { n: number; of: number; types: string[]; prices: string[] } }
    community: { followers: number | null; comments: number; pos: number; neg: number; replies: number; questions: number
      /** De sus propias publicaciones: interacción media, comentarios por publicación e interacción por cada 1 000 seguidores. */
      avgEng?: number | null; avgComments?: number | null; per1k?: number | null }
    reading: string
  }[]
  brand: { posts: number; dynamics: string[] }
  /** Negocios parecidos que solo están en redes (referentes del sector, no competidores con ficha). */
  referents?: { name: string; network: SocialNet; url: string; followers: number | null; posts: number; avgEng: number; bestDynamic?: string }[]
  /** Formatos en todo el sector: interacción media de reels y de publicaciones. */
  formats?: { key: 'reel' | 'publicacion'; label: string; n: number; avg: number }[]
  /** Por qué no se pudieron leer las redes en la última revisión (p. ej. extensión antigua). */
  error?: string
  takeaways: string[]
  recs: string[]
}
const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.0', '')} K` : String(Math.round(n)))
/** Interacción de una publicación: reacciones (me gusta) + 2 × comentarios + 3 × compartidos (sin reproducciones). */
export const engagementOf = (p: Pick<SocialPost, 'reactions' | 'comments' | 'shares'>) => (p.reactions || 0) + 2 * (p.comments || 0) + 3 * (p.shares || 0)
const bothOf = (p: Pick<SocialPost, 'reactions' | 'comments'>) => (p.reactions || 0) > 0 && (p.comments || 0) > 0
/**
 * Orden de las publicaciones con más impacto: primero las que combinan reacciones y comentarios, después las de más
 * interacción y, a igualdad, las de más alcance (reproducciones).
 */
export const byEngagement = (a: SocialPost, b: SocialPost) => Number(bothOf(b)) - Number(bothOf(a)) || engagementOf(b) - engagementOf(a) || b.reach - a.reach
/** Actividad para las tablas de impacto: reacciones y comentarios primero, luego compartidos y reproducciones. */
export const engagementTxt = (p: Pick<SocialPost, 'reactions' | 'comments' | 'shares' | 'views'>) => [p.reactions != null && `${fmt(p.reactions)} reacciones`, p.comments != null && `${fmt(p.comments)} comentarios`, p.shares != null && `${fmt(p.shares)} compartidos`, p.views != null && `${fmt(p.views)} reproducciones`].filter(Boolean).join(' · ')
export const metricsTxt = (p: Pick<SocialPost, 'reactions' | 'comments' | 'shares' | 'views'>) => [p.views != null && `${fmt(p.views)} reproducciones`, p.reactions != null && `${fmt(p.reactions)} reacciones`, p.comments != null && `${fmt(p.comments)} comentarios`, p.shares != null && `${fmt(p.shares)} compartidos`].filter(Boolean).join(' · ')
const NET_OF: Record<string, SocialNet> = { facebook: 'facebook', instagram: 'instagram', tiktok: 'tiktok' }
const flat = (s: string) => normL(s).replace(/[^a-z0-9]/g, '')
const sameName = (a: string, b: string) => { const x = flat(a), y = flat(b); return x.length >= 4 && y.length >= 4 && (x === y || (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x)))) }

/** Publicaciones seguidas (de la marca y de la competencia) con su número de comentarios como alcance medido. */
export function postsFromTracking(posts: Post[], items: Map<string, TrackItem>, comps: Pick<Competitor, 'name' | 'aliases'>[], brand: string, now = Date.now()): SocialPost[] {
  return posts.filter((p) => NET_OF[p.platform] && items.has(p.id)).map((p) => {
    const it = items.get(p.id)!, comments = it.total ?? it.count ?? 0
    const text = [p.title, p.name].filter(Boolean).join(' · ')
    const who = comps.find((c) => [c.name, ...c.aliases].some((n) => sameName(n, p.author || '')))?.name || (sameName(brand, p.author || '') ? brand : p.author || 'Sin autor')
    return { url: p.url, network: NET_OF[p.platform], who, text: text.slice(0, 240), dynamics: dynamicsOf(text, p.url), reactions: null, comments, shares: null, views: null, reach: 2 * comments, source: 'seguimiento' as const, at: now }
  })
}

/**
 * Publicaciones leídas en las cuentas de la competencia que no son suyas: la misma publicación (su texto) aparece en
 * varios competidores (la sección de reels muestra también reels recomendados de otras cuentas), direcciones sin
 * publicación concreta («…/reel/?s=tab»), páginas sin contenido («(1) Facebook») y la descripción de la página
 * («Esencial Pack. 8892 seguidores · 253 personas están hablando de esto»).
 */
export function ownPosts<T extends Pick<SocialPost, 'url' | 'who' | 'text' | 'source'>>(posts: T[], comps: Pick<Competitor, 'name' | 'socials'>[] = []): T[] {
  // sus cuentas de Facebook: una publicación en «facebook.com/<otra cuenta>/posts/…» no es suya
  const fb = new Map(comps.map((c) => [normL(c.name), (c.socials || []).filter((x) => x.network === 'facebook').map((x) => String(x.handle || '').toLowerCase())]))
  const key = (p: T) => normL(p.text || '').replace(/[^a-z0-9]/g, '').slice(0, 160)
  const whos = new Map<string, Set<string>>()
  posts.forEach((p) => { if (p.source !== 'perfil') return; const k = key(p); if (k.length >= 20) whos.set(k, (whos.get(k) || new Set()).add(normL(p.who))) })
  return posts.filter((p) => {
    if (p.source !== 'perfil') return true
    const t = String(p.text || '').trim()
    if (/\/(reel|watch)\/?(\?|$)/.test(p.url) || /^\(\d+\)\s*facebook$/i.test(t) || /^notificaciones$/i.test(t) || /\d[\d\s.,]*\s*seguidores\s*·/i.test(t)) return false
    // abiertas desde las notificaciones de quien usa la app (publicaciones de sus amigos, no del competidor)
    if (/[?&](notif_id|notif_t|from_close_friend)=/.test(p.url)) return false
    const owner = p.url.match(/facebook\.com\/([\w.-]+)\/posts\//i)?.[1]?.toLowerCase()
    const mine = fb.get(normL(p.who))
    if (owner && mine?.length && !mine.includes(owner)) return false
    const k = key(p)
    return !(k.length >= 20 && (whos.get(k)?.size || 0) >= 2)
  })
}

export function buildSocialStudy(I: { brand: string; posts: SocialPost[]; comps: Competitor[]; comments: (Comment & { _postAuthor?: string })[] }): SocialStudy | null {
  // (sin repetir: lo guardado antes puede tener la misma publicación con otra dirección)
  const posts = uniquePosts(I.posts.filter((p) => isSocialNet(p.network) && (p.reach > 0 || p.source === 'seguimiento')))
  const profiles = I.comps.flatMap((c) => (c.socials || []).filter((p) => isSocialNet(p.network)))
  if (!posts.length && !profiles.length) return null
  const isBrand = (who: string) => sameName(who, I.brand)
  // como referencia solo cuentan las publicaciones del enfoque de la marca (combos, comida, ayuda familiar, envíos);
  // las de recargas, viajes o trámites de estos negocios no
  const rel = (p: SocialPost) => p.source !== 'perfil' || isOnTopic(p.text)
  const offTopic = posts.filter((p) => !isBrand(p.who) && p.reach > 0 && !rel(p)).length
  const sector = posts.filter((p) => !isBrand(p.who) && p.reach > 0 && rel(p))
  // dinámicas: alcance medio de las publicaciones que la usan
  // (por interacción visible: reacciones + 2 × comentarios + 3 × compartidos, que tienen todos los formatos; las
  //  reproducciones solo las tienen los vídeos y harían ganar siempre a los reels)
  const avgEng = (ps: SocialPost[]) => (ps.length ? Math.round(ps.reduce((a, p) => a + engagementOf(p), 0) / ps.length) : 0)
  const dynamics = DYNAMICS.map((d) => {
    const ps = sector.filter((p) => p.dynamics.includes(d.key)).sort((a, b) => engagementOf(b) - engagementOf(a))
    return { key: d.key, label: d.label, posts: ps.length, avgReach: avgEng(ps), maxReach: ps[0] ? engagementOf(ps[0]) : 0, idea: d.idea, examples: ps.slice(0, 2).map((p) => ({ who: p.who, network: p.network, url: p.url, reach: p.reach, text: p.text })) }
  }).filter((d) => d.posts > 0).sort((a, b) => b.avgReach - a.avgReach || b.posts - a.posts)
  const formatsOf = (ps: SocialPost[]) => (['publicacion', 'reel'] as const).map((k) => { const l = ps.filter((p) => formatOf(p.url) === k); return { key: k, label: FORMAT_TXT[k], n: l.length, avg: avgEng(l) } }).filter((f) => f.n)
  const formats = formatsOf(sector)
  // hasta 10 por red (Facebook, Instagram y TikTok), los de más actividad
  const top = (['facebook', 'instagram', 'tiktok'] as const).flatMap((net) => sector.filter((p) => p.network === net).sort(byEngagement).slice(0, 10)).map((p) => ({ who: p.who, network: p.network, url: p.url, reach: p.reach, engagement: engagementOf(p), metrics: engagementTxt(p) || `${fmt(p.reach)} de alcance`, dynamics: p.dynamics.map((k) => DYN_TXT[k]), text: p.text }))
  // la competencia, una por una
  // confirmados primero; los sin confirmar también se estudian (el informe lo aclara)
  const main = [...I.comps].sort((a, b) => Number(a.status === 'pendiente') - Number(b.status === 'pendiente') || (b.mentions || 0) - (a.mentions || 0)).slice(0, 12)
  const byCompetitor = main.map((c) => {
    // todas sus publicaciones (frecuencia, formatos y comunidad) y, como referencia, las del enfoque de la marca
    const mineAll = posts.filter((p) => sameName(p.who, c.name) || c.aliases.some((a) => sameName(p.who, a)))
    const mine = mineAll.filter(rel)
    const dyn = DYNAMICS.map((d) => ({ label: d.label, n: mine.filter((p) => p.dynamics.includes(d.key)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n)
    const best = [...mine].sort(byEngagement)[0]
    const profs = (c.socials || []).filter((p) => isSocialNet(p.network)).sort(byNet).map((p) => ({ network: p.network, url: p.url, followers: p.followers, ...(p.cadence ? { cadence: p.cadence } : {}) }))
    const followers = profs.some((p) => p.followers != null) ? profs.reduce((a, p) => a + (p.followers || 0), 0) : null
    // comunidad: comentarios en sus publicaciones seguidas, su tono y si la página responde
    const onPage = I.comments.filter((x) => x._postAuthor && sameName(x._postAuthor, c.name))
    const replies = onPage.filter((x) => sameName(x.authorName || '', c.name)).length
    const people = onPage.filter((x) => !sameName(x.authorName || '', c.name))
    const pos = people.filter((x) => x.sentiment === 'positivo').length, neg = people.filter((x) => x.sentiment === 'negativo').length
    const questions = people.filter((x) => /\?/.test(x.text || '')).length
    const food = (c.combos || []).filter((x) => x.area !== 'fuera')
    const cheap = [...food].sort((a, b) => a.price - b.price)[0]
    const promos = [...new Set(mine.filter((p) => p.dynamics.includes('oferta') || p.dynamics.includes('sorteo')).map((p) => p.text.slice(0, 110)))].slice(0, 2)
    const offers = { combos: food.length, entry: cheap ? `«${cheap.name}», ${cheap.price} ${cheap.currency}${isFoodCombo(cheap) ? '' : ' (no es de comida)'}` : '', promos, ads: c.ads?.active || 0, telegram: c.telegram ? `${c.telegram.title}${c.telegram.combos ? ` (${c.telegram.combos} combos)` : ''}` : '' }
    const nets = [...new Set([...profs.map((p) => SOCIAL_TXT[p.network]), ...mine.map((p) => SOCIAL_TXT[p.network])])]
    const reading = [
      nets.length ? `Presente en ${nets.join(', ')}${followers ? ` con ${fmt(followers)} seguidores en total` : ''}.` : 'No se encontraron sus redes sociales.',
      dyn.length ? `Su contenido se apoya en ${dyn.slice(0, 3).map((x) => x.label.toLowerCase()).join(', ')}.` : '',
      best ? `Su publicación con más interacción: ${engagementTxt(best) || fmt(best.reach) + ' de alcance'}.` : '',
      offers.ads ? `Invierte en publicidad (${offers.ads} anuncio${offers.ads === 1 ? '' : 's'} activo${offers.ads === 1 ? '' : 's'}).` : '',
      onPage.length ? `En sus publicaciones seguidas: ${people.length} comentarios de clientes (${pos} a favor, ${neg} en contra)${replies ? ` y ${replies} respuesta${replies === 1 ? '' : 's'} de la página` : ', sin respuestas de la página'}.` : '',
    ].filter(Boolean).join(' ')
    const top = [...mine].filter((p) => p.reach > 0).sort(byEngagement).slice(0, 5).map((p) => ({ url: p.url, network: p.network, reach: p.reach, engagement: engagementOf(p), metrics: engagementTxt(p) || `${fmt(p.reach)} de alcance`, dynamics: p.dynamics.map((k) => DYN_TXT[k]), text: p.text, postedAt: p.postedAt ?? null }))
    const byDyn = DYNAMICS.map((d) => { const ps = mine.filter((p) => p.reach > 0 && p.dynamics.includes(d.key)); return { label: d.label, posts: ps.length, avgReach: avgEng(ps) } }).filter((x) => x.posts).sort((a, b) => b.avgReach - a.avgReach)
    const bestDynamic = byDyn[0]
    // contenidos: frecuencia (por las fechas de lo leído) y formatos
    const own = mineAll.filter((p) => p.source === 'perfil'), ownRel = own.filter(rel)
    // para su impacto y sus contenidos solo se deja fuera lo que claramente es de otro tema (las publicaciones cuya
    // descripción no se pudo leer cuentan, sin explicación de por qué funcionaron)
    const ownOk = own.filter((p) => notOffTopic(p.text))
    const noText = own.filter((p) => !String(p.text || '').trim()).length
    // frecuencia: contada en la cuadrícula de cada cuenta (últimos 30 días) o, sin ese dato, por las fechas de lo leído
    // (sin las fijadas ni las antiguas)
    const cad = profs.filter((x) => x.cadence && Date.now() - x.cadence.at < 21 * 864e5)
    const dates = own.filter((p) => !isOldPost(p)).map((p) => p.postedAt).filter((d): d is number => !!d).sort((a, b) => a - b)
    const perWeek = cad.length ? Math.round((cad.reduce((a, x) => a + x.cadence!.d30, 0) / 30) * 7 * 10) / 10
      : dates.length >= 3 ? Math.round((dates.length / Math.max(1, (Date.now() - dates[0]) / (7 * 864e5))) * 10) / 10 : null
    const fmts = formatsOf(own), bestFormat = fmts.length > 1 ? [...fmts].sort((a, b) => b.avg - a.avg)[0].label : undefined
    // ofertas en sus redes: publicaciones con precio, descuento, envío gratis, sorteo o combo nuevo
    const OFFER: [string, RegExp][] = [['precio', /\$|usd|eur|cup|mlc/], ['descuento', /(descuento|rebaja|% ?off|\d+ ?%|2x1|precio especial|black ?friday|cyber)/], ['envío gratis', /envio (gratis|gratuito)|sin costo de envio/], ['sorteo', /(sorteo|concurso|regalamos|giveaway)/], ['combo nuevo', /(nuevo combo|nuevos combos|ya disponible|estrenamos)/]]
    const offerPosts = ownRel.filter((p) => pricesIn(p.text).length || OFFER.some(([, re]) => re.test(normL(p.text))))
    const social = ownRel.length ? { n: offerPosts.length, of: ownRel.length, types: OFFER.filter(([, re]) => offerPosts.some((p) => re.test(normL(p.text)))).map(([k]) => k),
      prices: [...new Set(offerPosts.flatMap((p) => pricesIn(p.text).slice(0, 1).map((x) => `${x.value} ${x.currency}`)))].slice(0, 4) } : undefined
    // comunidad en sus propias publicaciones: interacción media, comentarios y por cada 1 000 seguidores
    const withEng = own.filter((p) => p.reactions != null || p.comments != null)
    const fol = (net: SocialNet) => profs.find((x) => x.network === net)?.followers || null
    const per = withEng.map((p) => { const f = fol(p.network); return f ? (engagementOf(p) / f) * 1000 : null }).filter((x): x is number => x != null)
    // impacto: sus publicaciones del enfoque de la marca de los últimos 30 días, comparadas con lo habitual de su propia
    // cuenta en esa red (todas sus publicaciones leídas) y por cada 1 000 seguidores
    const W30 = Date.now() - 30 * 864e5
    // (lo habitual de la cuenta: la mediana, para que una publicación viral no dispare la referencia)
    const avgNet = (net: SocialNet) => { const l = own.filter((p) => p.network === net && (p.reactions != null || p.comments != null)).map(engagementOf).sort((a, b) => a - b); if (l.length < 2) return null; const m = l.length >> 1; return (l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2) || null }
    const highlights = ownOk.filter((p) => (p.postedAt ?? p.at) >= W30 && engagementOf(p) > 0).map((p) => {
      const e = engagementOf(p), avg = avgNet(p.network), f = profs.find((x) => x.network === p.network)?.followers || null
      return { url: p.url, network: p.network, format: formatOf(p.url), postedAt: p.postedAt ?? null, engagement: e, metrics: engagementTxt(p), ratio: avg ? Math.round((e / avg) * 10) / 10 : null,
        per1k: f ? Math.round((e / f) * 10000) / 10 : null, dynamics: p.dynamics.map((k) => DYN_TXT[k]), why: whyItWorked(p), text: p.text }
    }).sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1) || b.engagement - a.engagement).slice(0, 3)
    const lesson = (() => {
      const h = highlights[0]
      if (!h) return undefined
      const strong = highlights.filter((x) => (x.ratio ?? 0) >= 1.5)
      const reasons = strong.flatMap((x) => x.why), top = reasons.sort((a, b) => reasons.filter((r) => r === b).length - reasons.filter((r) => r === a).length)[0]
      if (strong.length && top) return `Le funciona: ${top} (${strong.length === 1 ? `×${String(strong[0].ratio).replace('.', ',')} lo habitual` : `${strong.length} publicaciones por encima de lo habitual`}).`
      if (h.ratio != null && h.ratio < 1.2) return 'Ninguna publicación reciente destaca sobre lo habitual: su contenido rinde parejo.'
      return `Su publicación con más interacción: ${h.why[0] || h.dynamics[0]?.toLowerCase() || 'sin un motivo claro'}.`
    })()
    const commu = { avgEng: withEng.length ? avgEng(withEng) : null, avgComments: withEng.length ? Math.round(withEng.reduce((a, p) => a + (p.comments || 0), 0) / withEng.length) : null, per1k: per.length ? Math.round((per.reduce((a, x) => a + x, 0) / per.length) * 10) / 10 : null }
    const reading2 = reading + (bestDynamic && byDyn.length > 1 ? ` Lo que más actividad le da: ${bestDynamic.label.toLowerCase()} (${fmt(bestDynamic.avgReach)} de interacción media).` : '')
    return { name: c.name, pending: c.status === 'pendiente', profiles: profs, content: { posts: mine.length, networks: nets, dynamics: dyn.slice(0, 4), best: best ? { url: best.url, reach: best.reach, text: best.text } : undefined, top, bestDynamic, perWeek, formats: fmts, bestFormat, highlights, lesson, read: { all: own.length, onTopic: ownRel.length, noText }, recent: { n: ownOk.length, since: dates.length ? dates[0] : null, dynamics: byDyn.map((x) => ({ label: x.label, n: x.posts, avg: x.avgReach })) } }, offers: { ...offers, social }, community: { ...commu, followers, comments: people.length, pos, neg, replies, questions }, reading: reading2 }
  })
  const brandPosts = posts.filter((p) => isBrand(p.who))
  const brandDyn = [...new Set(brandPosts.flatMap((p) => p.dynamics))]
  // conclusiones y recomendaciones: lo que más alcance genera y la marca aún no hace
  const T: string[] = []
  if (dynamics.length) T.push(`En el sector, las dinámicas con más interacción son ${dynamics.slice(0, 3).map((d) => `${d.label.toLowerCase()} (${fmt(d.avgReach)} de interacción media en ${d.posts} publicación${d.posts === 1 ? '' : 'es'})`).join(', ')}.`)
  const leaders = byCompetitor.filter((c) => c.community.followers).sort((a, b) => (b.community.followers || 0) - (a.community.followers || 0))
  if (leaders.length) T.push(`Por comunidad, ${leaders.slice(0, 3).map((c) => `${c.name} (${fmt(c.community.followers!)} seguidores)`).join(', ')} ${leaders.length === 1 ? 'es la referencia' : 'son las referencias'} en redes.`)
  const answering = byCompetitor.filter((c) => c.community.comments >= 3)
  const silent = answering.filter((c) => !c.community.replies)
  if (silent.length) T.push(`${silent.map((c) => c.name).join(', ')} no ${silent.length === 1 ? 'responde' : 'responden'} a los comentarios de sus clientes: una oportunidad para destacar con atención rápida.`)
  const withAds = byCompetitor.filter((c) => c.offers.ads)
  if (withAds.length) T.push(`${withAds.map((c) => c.name).join(', ')} ${withAds.length === 1 ? 'combina' : 'combinan'} contenido orgánico con publicidad pagada.`)
  // formatos: qué rinde más en el sector (por interacción)
  if (formats.length > 1) { const [a, b] = [...formats].sort((x, y) => y.avg - x.avg); if (a.avg > 0) T.push(`Por formato, ${a.label.toLowerCase()} logran ${fmt(a.avg)} de interacción media frente a ${fmt(b.avg)} de ${b.label.toLowerCase()}.`) }
  const offering = byCompetitor.filter((c) => c.offers.social?.n)
  if (offering.length) T.push(`Publican ofertas en sus redes ${offering.slice(0, 4).map((c) => `${c.name} (${c.offers.social!.n} de ${c.offers.social!.of} publicaciones${c.offers.social!.types.length ? `: ${c.offers.social!.types.join(', ')}` : ''})`).join(', ')}.`)
  // referentes del sector: negocios parecidos que solo están en redes
  const refPosts = sector.filter((p) => p.referent)
  const referents = [...new Set(refPosts.map((p) => p.who))].map((who) => {
    const ps = refPosts.filter((p) => p.who === who)
    const bd = DYNAMICS.map((d) => ({ d, l: ps.filter((p) => p.dynamics.includes(d.key)) })).filter((x) => x.l.length).sort((a, b) => avgEng(b.l) - avgEng(a.l))[0]
    return { name: who, network: ps[0].network, url: ps[0].url.replace(/\/(posts|reel|reels|videos?|p|photos?|video)\/.*$/i, ''), followers: null, posts: ps.length, avgEng: avgEng(ps), bestDynamic: bd?.d.label }
  }).sort((a, b) => b.avgEng - a.avgEng)
  const missing = dynamics.filter((d) => !brandDyn.includes(d.key)).slice(0, 3)
  const R = missing.map((d) => `Probar ${d.label.toLowerCase()} (en el sector logran ${fmt(d.avgReach)} de interacción media): ${d.idea}`)
  if (silent.length || !answering.length) R.push(`Responder cada comentario y pregunta en menos de 2 horas: la comunidad se gana con atención, y ${silent.length ? 'parte de la competencia no lo hace' : 'es lo que más valoran quienes compran a distancia'}.`)
  return { sources: { search: posts.filter((p) => p.source === 'busqueda').length, tracked: posts.filter((p) => p.source === 'seguimiento').length, profiles: profiles.filter((p) => p.followers != null).length, accounts: posts.filter((p) => p.source === 'perfil').length, offTopic }, dynamics, top, byCompetitor, brand: { posts: brandPosts.length, dynamics: brandDyn.map((k) => DYN_TXT[k]) }, takeaways: T, recs: R, formats, referents }
}

/* ---------- Cuentas de cada competidor y sus últimas publicaciones ---------- */
/** Cuenta a la que pertenece una publicación (tiktok.com/@usuario/video/… → @usuario). */
export function profileFromPost(url: string): { network: SocialNet; handle: string; url: string } | null {
  let m = String(url || '').match(/tiktok\.com\/@([\w.]{2,30})\/(video|photo)\//i)
  if (m) return { network: 'tiktok', handle: m[1], url: `https://www.tiktok.com/@${m[1]}` }
  m = String(url || '').match(/facebook\.com\/([\w.-]{3,60})\/(posts|videos|reel)\//i)
  if (m && !/^(watch|reel|groups|permalink|story)$/i.test(m[1])) return { network: 'facebook', handle: m[1], url: `https://www.facebook.com/${m[1]}` }
  return null
}
/** ¿La cuenta es de este competidor? (su usuario o el título del resultado llevan su nombre) */
export function accountMatches(c: Pick<Competitor, 'name' | 'aliases' | 'url'>, handle: string, title = '') {
  const f = (s: string) => normL(s).replace(/^(la|el|los|las)\s+/, '').replace(/[^a-z0-9]/g, '')
  const names = [c.name, ...c.aliases, (c.url || '').replace(/^https?:\/\/(www\.)?/, '').split(/[./]/)[0]].map(f).filter((n) => n.length >= 5)
  const h = f(handle), t = f(title)
  return names.some((n) => h.includes(n) || (h.length >= 5 && n.includes(h)) || (t.length > 0 && t.includes(n)))
}
/** Página con las últimas publicaciones de la cuenta: reels en Instagram y Facebook, el perfil en TikTok. */
export function feedUrl(p: Pick<SocialProfile, 'network' | 'url' | 'handle'>) {
  const base = p.url.replace(/\/$/, '')
  return p.network === 'instagram' || p.network === 'facebook' ? `${base}/reels/` : base
}
/**
 * Páginas que se leen de cada cuenta: en Facebook e Instagram, sus reels y su muro o cuadrícula (fotos, textos,
 * álbumes: donde suelen publicar las ofertas); en TikTok, el perfil.
 */
export function feedUrls(p: Pick<SocialProfile, 'network' | 'url' | 'handle'>) {
  // páginas de Facebook sin usuario («profile.php?id=…», «/p/Nombre-123…/»): sus reels están en «&sk=reels_tab»
  const fbId = p.network === 'facebook' ? (p.url.match(/profile\.php\?(?:[^#]*&)?id=(\d{5,})/) || p.url.match(/facebook\.com\/(?:p|people)\/[^/?#]+?[-/](\d{8,})\/?$/) || [])[1] : ''
  if (fbId) return [`https://www.facebook.com/profile.php?id=${fbId}&sk=reels_tab`, `https://www.facebook.com/profile.php?id=${fbId}`]
  const base = p.url.replace(/\/$/, '')
  return p.network === 'instagram' || p.network === 'facebook' ? [`${base}/reels/`, p.network === 'instagram' ? `${base}/` : base] : [base]
}
/** Formato de una publicación por su enlace: reel o vídeo, o publicación (foto, texto o álbum). */
export const formatOf = (url: string): 'reel' | 'publicacion' => (/\/(reel|reels|videos?|watch|tv)\b|tiktok\.com\/@[^/]+\/video/i.test(url) ? 'reel' : 'publicacion')
export const FORMAT_TXT = { reel: 'Reels y vídeos', publicacion: 'Publicaciones (foto, texto o álbum)' } as const
/**
 * Clave única de una publicación: la misma con otra dirección (desde el muro o desde los reels, con o sin el usuario,
 * con parámetros de seguimiento…) da la misma clave, así no se abre ni se cuenta dos veces.
 */
export function postKey(url: string) {
  const u = String(url || '')
  let m = u.match(/tiktok\.com\/@[^/]+\/(?:video|photo)\/(\d+)/i); if (m) return 'tt:' + m[1]
  m = u.match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/i); if (m) return 'ig:' + m[1]
  m = u.match(/facebook\.com\/(?:.+\/)?(?:reel|videos)\/(?:[^/?#]+\/)?(\d+)/i) || u.match(/facebook\.com\/watch\/?\?(?:.*&)?v=(\d+)/i); if (m) return 'fbv:' + m[1]
  m = u.match(/facebook\.com\/.+\/posts\/([\w]+)/i) || u.match(/[?&](?:story_)?fbid=([\w]+)/i) || u.match(/facebook\.com\/.+\/photos\/[^/]+\/(\d+)/i); if (m) return 'fbp:' + m[1]
  return u.split('#')[0].split('?')[0].replace(/^https?:\/\/(www\.|m\.)?/, '').replace(/\/$/, '').toLowerCase()
}
/** Sin repetir (por su clave), en el orden en que llegan. */
export const uniquePosts = <T extends { url: string }>(l: T[]) => { const seen = new Set<string>(); return l.filter((x) => { const k = postKey(x.url); return !seen.has(k) && !!seen.add(k) }) }

/** Publicaciones que se abren de cada cuenta: las más recientes de su página oficial en cada red. */
export function pickFromFeed(links: { url: string; label: string }[], network: SocialNet, n = 6, handle = '') {
  const mine = feedLinksOf(links, network, handle)
  // las primeras: las más recientes (en el orden en que la red las muestra) y las de más actividad en la cuadrícula
  // (reproducciones); en Facebook e Instagram, mitad publicaciones del muro y mitad reels. Las que por su texto no
  // tratan del negocio van al final. Después, unas pocas de reserva (por si las elegidas no sirven)
  const late = (l: { label: string }) => l.label.replace(/\d[\d.,]*\s*(k|mil|m)?\s*$/i, '').trim().length >= 30 && !isOnTopic(l.label)
  const ordered = [...mine.filter((l) => !late(l)), ...mine.filter(late)]
  const recentN = Math.ceil(n / 2) + (n >= 4 ? 0 : 1)
  let recent: typeof mine
  if (network === 'tiktok') recent = ordered.slice(0, recentN)
  else {
    const other = ordered.filter((l) => formatOf(l.url) === 'publicacion').slice(0, Math.ceil(recentN / 2))
    recent = [...other, ...ordered.filter((l) => formatOf(l.url) === 'reel').slice(0, recentN - other.length)]
    if (recent.length < recentN) recent = [...recent, ...ordered.filter((l) => !recent.includes(l)).slice(0, recentN - recent.length)]
  }
  // (las de más actividad, primero entre las que tratan del negocio)
  const rest0 = ordered.filter((l) => !recent.includes(l))
  const active0 = pickActive(rest0.filter((l) => !late(l)), n - recent.length)
  const active = [...active0, ...pickActive(rest0.filter(late), n - recent.length - active0.length)]
  const chosen = [...recent, ...ordered.filter((l) => active.some((a) => a.url === l.url))]
  const rest = ordered.filter((l) => !chosen.includes(l))
  return [...chosen, ...rest].slice(0, n + 4).map((l, i) => ({ ...l, spare: i >= chosen.length || i >= n }))
}
/**
 * Enlaces de la cuadrícula que son de esa cuenta: fuera los de otras cuentas («facebook.com/otra/posts/…»,
 * «instagram.com/otra/p/…») y los abiertos desde notificaciones. Los reels sin usuario en la dirección se comprueban
 * al abrirlos (su autor).
 */
export function feedLinksOf(links: { url: string; label: string }[], network: SocialNet, handle = '') {
  const f = (x: string) => normL(x).replace(/[^a-z0-9]/g, '')
  const h = f(handle)
  return uniquePosts(links.filter((l) => {
    if (postNetwork(l.url) !== network || /[?&](notif_id|notif_t|from_close_friend|comment_id)=/.test(l.url) || /\/(reel|watch)\/?(\?|$)/.test(l.url)) return false
    if (!h || /^\d+$/.test(handle)) return true
    const u = (l.url.match(/facebook\.com\/([\w.-]+)\/(?:posts|videos|photos)\//i) || l.url.match(/instagram\.com\/([\w.]+)\/(?:p|reel|reels|tv)\//i) || l.url.match(/tiktok\.com\/@([\w.]+)\//i) || [])[1]
    return !u || /^\d+$/.test(u) || f(u) === h
  }))
}
/** Autor de una publicación según su página: datos de la extensión (2.7.2+), el texto de Instagram («… - usuario el 3 de…») o su dirección (TikTok). */
export interface PostOwner { handle?: string; name?: string; id?: string }
export function ownerOf(url: string, page: { title?: string; meta?: { ogTitle?: string; ogDesc?: string }; stats?: PostStats }): PostOwner | null {
  const o = page.stats?.owner
  if (o && (o.handle || o.name || o.id)) return o
  const tt = url.match(/tiktok\.com\/@([\w.]+)\//i)
  if (tt) return { handle: tt[1] }
  const ig = String(page.meta?.ogDesc || '').match(/comments?\s*-\s*([\w.]{2,30})\s+(?:el|on)\s/i) || String(page.meta?.ogTitle || page.title || '').match(/\(@([\w.]{2,30})\)/)
  if (ig) return { handle: ig[1] }
  return null
}
/** ¿El autor es la cuenta del competidor? true / false; null si la página no dice quién la publicó. */
export function ownerMatches(c: Pick<Competitor, 'name' | 'aliases' | 'url'>, p: Pick<SocialProfile, 'handle' | 'url'>, o: PostOwner | null): boolean | null {
  if (!o) return null
  const f = (x: string) => normL(x).replace(/^(la|el|los|las)\s+/, '').replace(/[^a-z0-9]/g, '')
  if (o.id && (p.url.includes(o.id) || p.handle === o.id)) return true
  if (o.handle) return f(o.handle) === f(p.handle) || accountMatches(c, o.handle, o.name || '')
  if (o.name) { const n = f(o.name), names = [c.name, ...(c.aliases || []), p.handle].map(f).filter((x) => x.length >= 4); return names.some((x) => n.includes(x) || (n.length >= 4 && x.includes(n))) }
  return o.id ? false : null
}
/**
 * Fecha de publicación que lleva el propio enlace: los vídeos de TikTok (su número) y las publicaciones de Instagram
 * (su código). Facebook no la lleva.
 */
export function dateFromLink(url: string): number | null {
  const tt = url.match(/tiktok\.com\/@[^/]+\/(?:video|photo)\/(\d{15,})/i)
  if (tt) { const t = Number(BigInt(tt[1]) >> 32n) * 1000; return t > 1.4e12 && t < Date.now() + 864e5 ? t : null }
  const ig = url.match(/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]{10,12})(?:[/?#]|$)/i)
  if (ig) {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    let id = 0n
    for (const ch of ig[1]) { const v = A.indexOf(ch); if (v < 0) return null; id = id * 64n + BigInt(v) }
    const t = Number((id >> 23n) + 1314220021721n)
    return t > 1.4e12 && t < Date.now() + 864e5 ? t : null
  }
  return null
}
/** Ritmo de publicación de una cuenta por las fechas de los enlaces de su cuadrícula (TikTok e Instagram). */
export function cadenceOf(links: { url: string }[], now = Date.now()): SocialProfile['cadence'] | undefined {
  const ds = [...new Set(links.map((l) => postKey(l.url)))].map((k) => dateFromLink(links.find((l) => postKey(l.url) === k)!.url)).filter((d): d is number => d != null)
  if (ds.length < 3) return undefined
  const d7 = ds.filter((d) => now - d <= 7 * 864e5).length, d30 = ds.filter((d) => now - d <= 30 * 864e5).length
  // (todas las de la cuadrícula son de este mes: había más, la cuenta es como mínimo esa)
  return { at: now, d7, d30, ...(d30 === ds.length && Math.min(...ds) > now - 30 * 864e5 ? { capped: true } : {}) }
}
/**
 * ¿Parece que una cuenta encontrada en Google no es del negocio? Motivo, o '' si nada lo indica:
 * - su descripción no habla de envíos, combos, tienda ni Cuba;
 * - es un perfil personal (muestra «amigos»);
 * - sus seguidores no cuadran con sus otras redes (50 veces más, o 100 veces menos).
 */
export function suspectAccount(p: Pick<SocialProfile, 'network' | 'followers'>, pr: { followers?: number | null; bio?: string }, pageText: string, others: Pick<SocialProfile, 'followers' | 'confirmed' | 'source'>[]): string {
  const bio = normL(pr.bio || '')
  if (bio.length >= 25 && !/(combo|envio|envia|entrega|domicilio|tienda|mercado|market|shop|store|pedido|cuba|habana|remesa|recarga|alimento|comida|paquete|agencia|carga|cargo|delivery|oferta)/.test(bio)) return 'su descripción no habla del negocio'
  if (p.network === 'facebook' && /\b\d[\d.,]*\s*(mil\s+)?(amigos|friends)\b/i.test(pageText.slice(0, 4000))) return 'es un perfil personal'
  const f = pr.followers ?? p.followers
  // (frente a la mayor de sus otras redes: con 50 veces más o 100 veces menos, no es la misma marca)
  const ref = Math.max(0, ...others.map((x) => x.followers || 0))
  if (f != null && ref >= 1000 && f >= 100_000 && f > ref * 50) return 'muchos más seguidores que sus otras redes'
  if (f != null && ref >= 5000 && f * 100 < ref) return 'muchos menos seguidores que sus otras redes'
  return ''
}
/** Publicación fijada o antigua (más de 60 días al leerla): no cuenta como reciente ni para la frecuencia. */
export const isOldPost = (p: Pick<SocialPost, 'postedAt' | 'at'>) => !!p.postedAt && p.at - p.postedAt > 60 * 864e5
/** De las últimas publicaciones (en su orden), las de más actividad: por el número que muestra la red en la cuadrícula (reproducciones en TikTok) o, sin él, las más recientes. */
export function pickActive(links: { url: string; label: string }[], n = 3) {
  const latest = links.slice(0, 12).map((l, i) => ({ ...l, i, count: countOf((l.label.match(/(\d[\d.,]*\s*(?:k|mil|m)?)\s*$/i) || [])[1] || '') }))
  const counted = latest.filter((l) => l.count != null)
  return (counted.length >= Math.min(3, latest.length) ? [...counted].sort((a, b) => (b.count || 0) - (a.count || 0)) : latest).slice(0, n)
}
const MONTHS: Record<string, number> = { january: 0, enero: 0, february: 1, febrero: 1, march: 2, marzo: 2, april: 3, abril: 3, may: 4, mayo: 4, june: 5, junio: 5, july: 6, julio: 6, august: 7, agosto: 7, september: 8, septiembre: 8, setiembre: 8, october: 9, octubre: 9, november: 10, noviembre: 10, december: 11, diciembre: 11 }
/** Fecha que muestra la red («on December 1, 2026», «el 1 de diciembre de 2026», «2026-12-01»). */
export function dateIn(text: string): number | null {
  const t = normL(text)
  let m = t.match(/\b(january|february|march|april|may|june|july|august|september|october|november|december) (\d{1,2}),? (20\d{2})/)
  if (m) return Date.UTC(+m[3], MONTHS[m[1]], +m[2])
  m = t.match(/\b(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?: de (20\d{2}))?/)
  if (m) return Date.UTC(m[3] ? +m[3] : new Date().getUTCFullYear(), MONTHS[m[2]], +m[1])
  m = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
  if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3])
  return null
}
/** Una publicación leída de su página: actividad (me gusta, comentarios, reproducciones), texto y fecha. */
export interface PostStats { likes?: number | null; comments?: number | null; shares?: number | null; views?: number | null; desc?: string; time?: number | null; owner?: PostOwner }
/** Cuentas mencionadas en un texto («@usuario», «gracias a @usuario»), sin correos ni la propia cuenta. */
export function mentionsIn(text: string, self = ''): string[] {
  const own = normL(self).replace(/[^a-z0-9._]/g, '')
  return [...new Set([...String(text || '').matchAll(/(?<![\w.@])@([A-Za-z0-9._]{3,30})(?![\w@]|\.[a-z]{2,}\b)/g)].map((m) => m[1].replace(/\.+$/, '').toLowerCase()))].filter((h) => h.length >= 3 && h !== own && !/^(gmail|hotmail|yahoo|outlook)$/.test(h)).slice(0, 10)
}
export function postFromPage(c: Pick<Competitor, 'name'>, network: SocialNet, url: string, page: { title: string; text: string; meta?: { ogTitle?: string; ogDesc?: string }; stats?: PostStats }, gridLabel = '', now = Date.now()): SocialPost {
  const p = postFromPage0(c, network, url, page, gridLabel, now)
  const m = mentionsIn([page.stats?.desc, page.meta?.ogDesc].filter(Boolean).join(' '), profileFromPost(url)?.handle)
  return m.length ? { ...p, mentions: m } : p
}
function postFromPage0(c: Pick<Competitor, 'name'>, network: SocialNet, url: string, page: { title: string; text: string; meta?: { ogTitle?: string; ogDesc?: string }; stats?: PostStats }, gridLabel = '', now = Date.now()): SocialPost {
  const meta = [page.meta?.ogDesc, page.meta?.ogTitle].filter(Boolean).join(' · ')
  const head = `${meta} \n ${page.title} \n ${String(page.text || '').slice(0, 4000)}`
  const m = metricsIn(head)
  // los datos de la página (extensión 2.4.12+) mandan sobre lo que se lee en el texto
  const st = page.stats
  if (st) {
    if (st.likes != null) m.reactions = st.likes
    if (st.comments != null) m.comments = st.comments
    if (st.shares != null) m.shares = st.shares
    if (st.views != null) m.views = st.views
    if (st.desc) {
      const text = st.desc.replace(/\s+/g, ' ').trim().slice(0, 240)
      return { url, network, who: c.name, text, dynamics: dynamicsOf(`${text} ${meta}`, url), ...m, reach: reachOf(m), source: 'perfil', at: now, postedAt: st.time ? st.time * 1000 : dateIn(meta) }
    }
  }
  // reproducciones: las que muestra la cuadrícula de reels (TikTok, Facebook e Instagram las ponen sobre cada vídeo)
  if (m.views == null) { const g = countOf((gridLabel.match(/(\d[\d.,]*\s*(?:k|mil|m)?)\s*$/i) || [])[1] || ''); if (g != null) m.views = g }
  // texto: lo que va entre comillas en la descripción («…: "Combo navideño 🎄"») o la descripción misma
  const q = (page.meta?.ogDesc || '').match(/[:：]\s*[«"“](.+?)[»"”]\s*(?:\.|$)/)
  const text = (q ? q[1] : page.meta?.ogDesc || page.meta?.ogTitle || page.title || '').replace(/\s+/g, ' ').trim().slice(0, 240)
  return { url, network, who: c.name, text, dynamics: dynamicsOf(`${text} ${meta}`, url), ...m, reach: reachOf(m), source: 'perfil', at: now, postedAt: dateIn(meta) }
}

/**
 * Qué hizo funcionar una publicación, por lo que dice su texto y su formato (hasta 3 motivos): precio visible, oferta,
 * sorteo, pide comentar o etiquetar, emoción familiar, fecha señalada, entrega real, pregunta, vídeo.
 */
export function whyItWorked(p: Pick<SocialPost, 'text' | 'url' | 'dynamics'>): string[] {
  const t = normL(p.text || ''), d = new Set(p.dynamics), out: string[] = []
  if (d.has('sorteo')) out.push('sorteo')
  if (/(comenta|etiqueta|comparte|escribenos|dinos|cuentanos|deja tu)/.test(t)) out.push('pide comentar o etiquetar')
  if (pricesIn(p.text || '').length) out.push('precio visible')
  if (d.has('oferta') && !out.includes('sorteo')) out.push('oferta o descuento')
  if (d.has('fecha')) out.push('fecha señalada')
  if (d.has('familia')) out.push('emoción familiar')
  if (d.has('testimonio')) out.push('entrega real o testimonio')
  if (d.has('novedad')) out.push('combo nuevo')
  if (/\?/.test(p.text || '') && !out.includes('pide comentar o etiquetar')) out.push('pregunta al público')
  if (formatOf(p.url) === 'reel') out.push('vídeo')
  return out.slice(0, 3)
}

/* ---------- Influencers que colaboran con la competencia ---------- */
export interface InfluencerCollab {
  competitor: string; pending?: boolean
  name: string; network: string; url: string; followers: number | null; provinces: string[]
  /** Cómo se detectó (lo nombra una publicación del competidor, o aparece junto a él en Internet). */
  how: string; evidenceUrl?: string
}
/**
 * Influencers (de Competencia › Influencers) que colaboran con un competidor: los nombra (@usuario) una publicación de
 * sus cuentas, o aparecen junto a él en lo que se encontró del influencer (Google, su perfil, directorios).
 */
export function influencerCollabs(comps: Pick<Competitor, 'name' | 'aliases' | 'status' | 'socials'>[], infs: Influencer[], posts: SocialPost[]): InfluencerCollab[] {
  const out: InfluencerCollab[] = []
  const seen = new Set<string>()
  const NETN: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' }
  for (const c of comps) {
    const names = [c.name, ...(c.aliases || [])]
    const own = new Set((c.socials || []).map((p) => flat(p.handle)))
    const mine = posts.filter((p) => p.source === 'perfil' && p.who === c.name)
    for (const x of infs) {
      if (x.gone || own.has(flat(x.handle)) || names.some((n) => sameName(n, x.name))) continue
      const k = c.name + '|' + x.id
      if (seen.has(k)) continue
      const h = flat(x.handle)
      // 1) una publicación del competidor lo nombra (@usuario o su nombre completo)
      const post = h.length >= 3 ? mine.find((p) => new RegExp(`@${x.handle.replace(/^@/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(p.text) || (x.name.trim().split(/\s+/).length >= 2 && normL(p.text).includes(normL(x.name)))) : undefined
      // 2) aparece junto al competidor en lo encontrado del influencer
      const ev = !post && (x.rivals || []).some((r) => names.some((n) => sameName(n, r))) ? (x.evidence || []).find((e) => names.some((n) => normL(e.text).includes(normL(n)))) || x.evidence?.[0] : undefined
      if (!post && !ev) continue
      seen.add(k)
      out.push({ competitor: c.name, pending: c.status === 'pendiente', name: x.name, network: NETN[x.network] || x.network, url: x.url, followers: x.followers, provinces: x.provinces,
        how: post ? `Lo nombra una publicación de ${c.name} en ${NETN[post.network]}` : `Aparece junto a ${c.name}${ev?.text ? `: «${ev.text.slice(0, 120)}»` : ''}`, evidenceUrl: post?.url || ev?.url })
    }
  }
  return out.sort((a, b) => (b.followers || 0) - (a.followers || 0))
}
