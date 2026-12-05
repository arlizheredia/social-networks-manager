/**
 * Combos de comida a partir del texto de los sitios y de Google: nombre, precio, peso, contenido (producto,
 * cantidad, unidad, marca), precio por libra y si el sitio lo destaca como más vendido. Con reglas, no con la IA:
 * el modelo pequeño inventaría cantidades y precios.
 */
import { normL } from '@/features/comments/text'
import { pricesIn } from './data'

export interface ComboItem { product: string; qty: number | null; unit: string; brand: string }
export interface Combo {
  name: string; price: number; currency: string
  /** Peso total en libras (explícito o sumado del contenido); 0 = sin dato. */
  weightLb: number
  items: ComboItem[]
  /** Precio por libra (en la moneda del combo) cuando se conoce el peso. */
  perLb: number | null
  bestSeller: boolean
  url: string
  /** De comida (los de aseo, limpieza o cuidado personal no cuentan para el combo de entrada ni la mediana). */
  food?: boolean
  /** «fuera»: el sitio dice que sus combos solo se entregan fuera del oriente (p. ej. «solo en La Habana»). */
  area?: 'fuera'
  /** Provincia a la que se entrega, si el combo la nombra («… (La Habana)», «EYM Combo Básico Granma»). */
  prov?: string
  /** De dónde salió, si no es de su sitio: «redes» (sus publicaciones) o «telegram». */
  src?: 'redes' | 'telegram'
}
/** Combos que se guardan por competidor (todo su catálogo de combos, no solo los primeros). */
export const MAX_COMBOS = 150
/** Precio por libra (en la moneda del combo) con 3 lb o más de peso conocido. */
export const perLbOf = (price: number, weightLb: number) => (weightLb >= 3 && price > 0 ? Math.round((price / weightLb) * 100) / 100 : null)
const PROV_NAMES: [RegExp, string][] = [
  [/pinar del rio/, 'Pinar del Río'], [/artemisa/, 'Artemisa'], [/\b(la )?habana\b/, 'La Habana'], [/mayabeque/, 'Mayabeque'], [/matanzas|matancer/, 'Matanzas'],
  [/cienfuegos/, 'Cienfuegos'], [/villa clara/, 'Villa Clara'], [/sancti spiritus/, 'Sancti Spíritus'], [/ciego de avila/, 'Ciego de Ávila'], [/camaguey/, 'Camagüey'],
  [/las tunas/, 'Las Tunas'], [/holguin/, 'Holguín'], [/granma|bayamo/, 'Granma'], [/santiago de cuba/, 'Santiago de Cuba'], [/guantanamo/, 'Guantánamo'],
  [/isla de la juventud/, 'Isla de la Juventud'], [/\boccidente\b/, 'Occidente'],
]
/** Provincia que nombra un combo (en su nombre o en la dirección de su página); undefined si no nombra ninguna o varias del oriente. */
export function provOfCombo(name: string, url = '') {
  const n = normL(name) + ' ' + normL(decodeURIComponent(String(url || '').replace(/^https?:\/\/[^/]+/, '')).replace(/[-_/]+/g, ' '))
  const hit = PROV_NAMES.filter(([re]) => re.test(n)).map(([, p]) => p)
  return hit.length === 1 ? hit[0] : hit.length > 1 && hit.every((p) => !['Las Tunas', 'Holguín', 'Granma', 'Santiago de Cuba', 'Guantánamo'].includes(p)) ? hit[0] : undefined
}
/** Precios que no son de un combo: descuentos, códigos, regalos, envíos o importes mínimos («obtén $15 de descuento»). */
const PROMO = /(descuento|codigo|cupon|\boff\b|ahorra|de regalo|regalamos|gratis|mayores? (a|de)|a partir de|minimo|de envio|recarga)/
const EAST = /(las tunas|tunas|granma|bayamo|manzanillo|holguin|santiago|guantanamo|oriente)/
/**
 * ¿El sitio dice que sus combos solo se entregan fuera del oriente? («Combos de Comida con entrega en La Habana»,
 * «Por ahora tenemos catálogo activo en La Habana», «Disponible ahora La Habana»), sin nombrar provincias del oriente
 * en esas mismas frases.
 */
export function combosOutsideEast(text: string) {
  const sents = String(text || '').split(/(?<=[.!?])\s+|\n+/).map(normL)
  const about = sents.filter((s) => /(combo|alimento|comida|catalogo)/.test(s) && /(la habana|habana)/.test(s) && /(entrega|disponible|solo|solamente|unicamente|por ahora|hoy|activo|tenemos)/.test(s))
  return about.length > 0 && !about.some((s) => EAST.test(s)) && !sents.some((s) => /(combo|alimento|comida)/.test(s) && /(entrega|disponible|llegamos|enviamos)/.test(s) && EAST.test(s) && !/proximamente|pronto/.test(s))
}
/** Combos que no son de comida, por su nombre. */
const NON_FOOD = /(aseo|limpieza|cuidado|higiene|masculin|femenin|belleza|cosmetic|perfum|ferret|electro|juguete|ropa|calzado|utiles|escolar|teclado|mouse|raton|aspiradora|gaming|gamer|auricular|audifono|reloj|procesador|robot|celular|telefono|laptop|tablet|barba)/
/** ¿Cuenta como combo de comida? */
export const isFoodCombo = (c: Pick<Combo, 'name' | 'food'>) => c.food !== false && !NON_FOOD.test(normL(c.name))

/** Productos habituales en los combos (forma canónica). */
const PRODUCTS: [string, RegExp][] = [
  ['Pollo', /\b(pollo|muslos?|cuartos? de pollo|pechugas?|alitas?)\b/], ['Cerdo', /\b(cerdo|chuletas?|lomo|masas? de cerdo|costillas?|pierna)\b/],
  ['Carne de res', /\b(res|carne de res|bistec|ternera)\b/], ['Picadillo', /\bpicadillo\b/], ['Jamón', /\bjamon(es)?\b/], ['Salchichas', /\b(salchichas?|perros calientes)\b/],
  ['Mortadella', /\b(mortadella|mortadela)\b/], ['Pescado', /\b(pescado|pargo|tilapia|merluza|atun|sardinas?)\b/], ['Huevos', /\bhuevos?\b/],
  ['Arroz', /\barroz\b/], ['Frijoles', /\b(frijol(es)?|frijoles negros|frijoles colorados|chicharos?|garbanzos?|lentejas?)\b/], ['Azúcar', /\bazucar\b/],
  ['Aceite', /\baceite\b/], ['Café', /\bcafe\b/], ['Leche', /\b(leche|leche en polvo)\b/], ['Pastas', /\b(espaguetis?|spaghetti|pastas?|coditos|macarrones|fideos)\b/],
  ['Puré de tomate', /\b(pure|pasta|salsa) de tomate\b/], ['Harina', /\bharina\b/], ['Sal', /\bsal\b/], ['Viandas', /\b(viandas?|malanga|yuca|boniato|papas?|platanos?)\b/],
  ['Galletas', /\bgalletas?\b/], ['Refrescos', /\b(refrescos?|maltas?|jugos?)\b/], ['Cerveza', /\bcervezas?\b/], ['Queso', /\bquesos?\b/], ['Mantequilla', /\b(mantequilla|margarina)\b/],
  ['Detergente', /\b(detergente|jabon|champu|aseo|papel higienico|pasta dental)\b/], ['Condimentos', /\b(condimentos?|sazon|comino|ajo|cebolla|vinagre)\b/],
]
/** Solo combos de comida: un alimento en el contenido o en el nombre (no ferretería, aseo solo, envíos…). */
const FOOD_NAME = /(comida|aliment|despensa|carnic|proteina|desayun|almuerzo|cena|pollo|cerdo|\bres\b|arroz|frijol|cafe|leche|huevo|picadillo|mercado|viveres|bodega|cocina)/
const NOT_COMBO = /(^paso\s*\d|se env[ií]a|enviamos|^env[ií]a|^recog|^regalo|tiempo establecido|rastre|seguimiento|aduana|tu paquete|nuestros? paquetes?|electrodom|ferret|ropa|calzado|celular|telefon|medicin|farmac|art[ií]culos de)/
const isFood = (p: string) => p !== 'Detergente'
const UNIT = /(\d+(?:[.,]\d+)?)\s*(lbs?|libras?|kg|kgs|kilos?|kilogramos?|g|gr|grs|gramos|ml|l|lt|litros?|oz|u|ud|uds|unidad(?:es)?|paquetes?|latas?|botellas?|pomos?|cajas?|bolsas?)\b/i
const COMBO_WORD = /\b(combos?|paquetes?|kit|jabas?|canastas?|cestas?|cajas? sorpresa|modulos?|bolsas?)\b/i
/** Línea de interfaz de una tienda (botones, monedas, filtros): nunca es el nombre de un producto. */
const UI_LINE = /^(add|añadir|anadir|agregar|comprar|ver producto|ver m[aá]s|ver detalles|usd|eur|mlc|restaurar filtros|agotado|sold out|nuevo|oferta|hay existencias|en stock|sin existencias|disponible|in stock|out of stock|[−+\-–×x]|\d+([.,]\d+)?)$/i
const BEST = /(mas vendid|best ?seller|popular|top ventas|favorit|recomendad|destacad|el preferido|oferta especial)/
/** Marcas habituales en combos para Cuba (además, palabras con mayúscula junto al producto). */
const KNOWN_BRANDS = ['Serrano', 'Cubita', 'Ybarra', 'Carbonell', 'Goya', 'Nestlé', 'Nido', 'Tyson', 'Perdue', 'Iberia', 'Barilla', 'Gallo', 'La Fina', 'Hamby', 'Sonrisa', 'Gilda', 'Vima', 'Mazola', 'Dos Pinos', 'Pilón', 'Bustelo', 'Café Bustelo', 'La Llave', 'Kirkland', 'Del Monte', 'Hunts', "Hunt's", 'Oscar Mayer', 'Sabor de Cuba', 'Ciego Montero', 'Bucanero', 'Cristal', 'Tropical']
const NOT_BRAND = new Set('combo combos paquete paquetes kit jaba canasta este contiene incluye total precio envio entrega cuba habana santiago holguin granma tunas guantanamo de del la el los las con para y o en por lb lbs kg ml unidad unidades familiar basico básico super súper especial cocina clasico clásico premium mixto económico economico grande pequeño mediano carne carnes polvo molida molido fresco fresca frescos temporada natural blanco blanca negro negros colorados entero entera paquete bolsa lata pomo botella caja unidad libra libras kilo gramos litro ver son solo que ojo repones reponer tambien trae traen desde prepara todos directo presupuesto variedad favorito asere carnicos lacteos express deshuesado bolsas pomos hamburguesa condimentado pan filete cuartos encuentros sin menudos girasol chocolate mango guayaba fresa vainilla tomate oliva pack white boliche bola gallina flan expresso cada nuevo nueva oferta ofertas hay incluye contiene'.split(' '))

/**
 * Páginas de artículos (blog, revista, noticias, guías): hablan de combos y citan precios, pero no son el catálogo de la
 * tienda. Sus combos no cuentan (en los datos reales salían «combos» como «3 a 10 días» o «Combo es un paquete cerrado»).
 */
// (las publicaciones de las redes no son artículos: «facebook.com/…/posts/…»)
export const isArticleUrl = (u: string) => !/^https?:\/\/([\w-]+\.)*(facebook|fb|instagram|tiktok|t)\.(com|me)\//i.test(String(u || '')) && /\/(blog|blogs|revista|noticias?|news|articulos?|article|magazine|guias?|post|posts)\//i.test(String(u || '').replace(/^https?:\/\/[^/]+/, '')) || /\/20\d\d\/\d\d\//.test(String(u || ''))
const ORIENTE = 'pinar del rio|artemisa|la habana|habana|mayabeque|matanzas|cienfuegos|villa clara|sancti spiritus|ciego de avila|camaguey|las tunas|tunas|holguin|granma|santiago de cuba|santiago|guantanamo|isla de la juventud'
/**
 * Nombres que no son de un combo aunque vayan junto a un precio: estado del producto («Hay existencias»), plazos
 * («3 a 10 días hábiles»), listas de provincias («Artemisa La Habana Mayabeque»), títulos de sección («Combos de comida
 * para Cuba desde 40 €»), descripciones («Combo compuesto por…») y frases de un texto («Combo es un paquete cerrado»).
 */
export function badComboName(name: string) {
  const n = normL(name).replace(/[✅✔️⭐]+/gu, ' ').replace(/\s+/g, ' ').trim()
  if (!n || /^(combos?|paquetes?|cajas?|pollo|leche|cerdo|arroz)\.?$/.test(n)) return true
  if (/^(hay existencias|en stock|agotado|sin existencias|disponible|inicio\b|ver\b|por confirmar|entrega|plazo|segun\b)/.test(n)) return true
  if (/\b\d+\s*(a|-|–)\s*\d+\s*(dias|horas|hrs|h)\b|\bdias habiles\b|\bentrega a domicilio\b|\bcompuesto por\b|\bpara (la habana|cuba)\b.*\b(desde|entrega|combos)\b|^combos (de|completos|para)\b/.test(n)) return true
  // solo nombres de provincias
  if (!n.replace(new RegExp(`\\b(${ORIENTE})\\b`, 'g'), ' ').replace(/\b(a|y|e|del?|la)\b/g, ' ').trim()) return true
  // una oración (con verbo y punto final o pregunta): «Paquete llega al almacén.», «Cuándo conviene el combo»
  if (/[.?]$/.test(name.trim()) && n.split(' ').length >= 2) return true
  if (/^(cuando|como|que|por que|donde)\b|\b(es|son|funciona|conviene|quita|llega|trae)\b/.test(n) && n.split(' ').length >= 3) return true
  // un producto suelto en su paquete: «Cuartos de Pollo (paquete 10lb)»
  if (/\(\s*paquete\b/.test(n)) return true
  // una línea del contenido de un combo: «2 Pomos de Aceite 1 Lt», «1 Café La Llave 284 g»
  if (/^\d{1,2}\s+\p{L}/u.test(n) && !/\bcombo/.test(n)) return true
  return false
}
/**
 * Nombre de un producto del catálogo sin lo que la tienda le añade: el nombre del sitio («… | Cubakilos»,
 * «… - Esencial Pack»), «para Cuba» y la lista del contenido tras los dos puntos («Combo Económico: pollo, arroz y más»).
 */
export function cleanProductName(name: string, url = '') {
  let n = String(name || '').replace(/\s+/g, ' ').trim().replace(/\s+\|\s+.*$/, '')
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, '').split('.')[0] } catch { return '' } })()
  const dash = n.match(/^(.*\S)\s+[-–—]\s+([^-–—]{2,40})$/)
  if (dash && host && normL(dash[2]).replace(/[^a-z0-9]/g, '').length >= 3 && host.includes(normL(dash[2]).replace(/[^a-z0-9]/g, ''))) n = dash[1]
  const colon = n.match(/^([^:]{6,}?):\s+\S/)
  if (colon && colon[1].trim().split(/\s+/).length >= 2) n = colon[1]
  return n.replace(/\s+para cuba$/i, '').replace(/[\s,:;–—-]+$/, '').trim()
}
/** Añade un producto al contenido: el mismo producto sin cantidad no se repite y, con cantidad, sustituye al que no la tenía. */
function addItem(items: ComboItem[], it: ComboItem) {
  if (items.some((x) => x.product === it.product && x.qty === it.qty && x.brand === it.brand)) return
  if (it.qty == null && items.some((x) => x.product === it.product)) return
  const bare = items.findIndex((x) => x.product === it.product && x.qty == null)
  if (bare >= 0) items[bare] = it
  else items.push(it)
}

const toLb = (q: number, u: string) => { const x = u.toLowerCase(); return /^(lbs?|libras?)$/.test(x) ? q : /^(kg|kgs|kilos?|kilogramos?)$/.test(x) ? q * 2.2046 : /^(g|gr|grs|gramos)$/.test(x) ? q / 453.6 : /^oz$/.test(x) ? q / 16 : 0 }
const unitName = (u: string) => { const x = u.toLowerCase(); return /^(lbs?|libras?)$/.test(x) ? 'lb' : /^(kg|kgs|kilos?|kilogramos?)$/.test(x) ? 'kg' : /^(g|gr|grs|gramos)$/.test(x) ? 'g' : /^(l|lt|litros?)$/.test(x) ? 'L' : /^ml$/.test(x) ? 'ml' : /^(u|ud|uds|unidad(?:es)?)$/.test(x) ? 'u' : x }

/** Un elemento del contenido: «Pollo 5 lbs», «-1 Aceite Ybarra [900 ml]», «2 x Arroz 5 lb». */
export function parseItem(seg: string): ComboItem | null {
  const raw = seg.replace(/[[\]()]/g, ' ').replace(/\s+/g, ' ').trim()
  const n = normL(raw)
  const prod = PRODUCTS.find(([, re]) => re.test(n))
  if (!prod) return null
  const m = raw.match(UNIT)
  const lead = raw.match(/^[-–•·*]?\s*(\d{1,2})\s*(?:x\s*)?[A-Za-zÁÉÍÓÚÑáéíóúñ]/)
  let qty: number | null = null, unit = ''
  if (m) { qty = parseFloat(m[1].replace(',', '.')); unit = unitName(m[2]) }
  if (lead && (!m || !/^(lb|kg|g|L|ml)$/.test(unit))) { qty = (qty && unit ? qty : 1) * +lead[1]; if (!unit) unit = 'u' }
  // marca: conocida, o palabra con mayúscula que no es el producto, una unidad ni una palabra común
  const known = KNOWN_BRANDS.find((b) => new RegExp('(^|[^\\p{L}])' + b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}])', 'iu').test(raw))
  let brand = known || ''
  if (!brand) {
    // (sin las palabras comunes del principio: «Guayaba Fresko» → «Fresko»; «Ver», «Son», «Solo»… no son marcas)
    const caps = (raw.match(/\b[A-ZÁÉÍÓÚÑ][\p{L}'’]{2,}(?:\s+[A-ZÁÉÍÓÚÑ][\p{L}'’]{2,})?/gu) || [])
      .map((w) => w.split(/\s+/).filter((_x, k, a) => !a.slice(0, k + 1).every((y) => NOT_BRAND.has(normL(y)))).join(' '))
      .filter((w) => w && !NOT_BRAND.has(normL(w).split(' ')[0]) && !PRODUCTS.some(([, re]) => re.test(normL(w))) && !UNIT.test(w))
    brand = caps[0] || ''
  }
  return { product: prod[0], qty, unit, brand }
}

const SPLIT = /\s*(?:\n|·|•|;|,|\s-\s|\s–\s|(?=\s-\d)|\s\+\s|\by\b(?=\s+\d))\s*/
/** Combos que aparecen en un texto (página de un sitio o fragmento de Google). */
export function extractCombos(text: string, url = ''): Combo[] {
  const lines = String(text || '').split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const out: Combo[] = []
  // en la página de combos de una tienda todo producto es un combo: el nombre es la línea que va justo antes del precio
  const comboPage = /combo/i.test(url)
  const outside = combosOutsideEast(text)
  // secciones «Combos de comida» de una portada: sus combos son de comida aunque el nombre no lo diga («Combo Amanecer Feliz»)
  const foodSec: boolean[] = []
  let sec = false
  lines.forEach((l, k) => {
    const n = normL(l)
    if (l.length <= 40 && /^(combos?|paquetes?|cajas?|jabas?)\s+(de\s+)?(comida|alimentos?|viveres|cocina)\b/.test(n)) sec = true
    else if (l.length <= 30 && (/^(ofertas|ver mas|electrodomesticos|aseo|higiene|limpieza|bebidas|mas vendidos|novedades|categorias|tecnologia|ferreteria)\b/.test(n) || /^(combos?|paquetes?)\s+(de\s+)?(aseo|higiene|limpieza|electro|ferreteria)/.test(n))) sec = false
    foodSec[k] = sec
  })
  const titleLike = (l: string, k: number) => comboPage && l.length >= 4 && l.length <= 70 && /\p{L}{3,}/u.test(l) && !UI_LINE.test(l) && !pricesIn(l).length && /^\s*[$€]?\s?\d/.test(lines[k + 1] || '') && !!pricesIn(lines.slice(k + 1, k + 3).join('\n')).length
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if ((!COMBO_WORD.test(line) && !titleLike(line, i)) || line.length > 220) continue
    // etiqueta del campo de cantidad de la tienda («Combo Económico cantidad»), no otro combo
    if (/\s(cantidad|quantity)$/i.test(line)) continue
    // «4 Bolsas de 10 lb», «2 paquetes de…»: una cantidad dentro de un producto, no un combo
    if (!titleLike(line, i) && !/(^|[^\d\s]\s*)\b(combos?|paquetes?|kit|jabas?|canastas?|cestas?|cajas? sorpresa|modulos?|bolsas?)\b/i.test(line.replace(/\d+\s*(combos?|paquetes?|kit|jabas?|canastas?|cestas?|modulos?|bolsas?)\b/gi, ''))) continue
    // «Combos de comida…», «Ver combos»: títulos y enlaces de sección, no un combo (salvo que lleven su precio al lado)
    if (/\bcombos\b/i.test(line) && !titleLike(line, i) && !pricesIn(line + '\n' + (lines[i + 1] || '')).length) continue
    // bloque: la línea del combo y las siguientes hasta el próximo combo (como mucho 14 líneas)
    const block = [line]
    // (hasta 24 líneas: hay combos con más de 15 productos; termina en el título del combo siguiente)
    // (en la cuadrícula de una tienda, también en el título del producto siguiente: si no, su contenido se sumaba a este)
    for (let j = i + 1; j < lines.length && j <= i + 24 && !(COMBO_WORD.test(lines[j]) && pricesIn(lines[j]).length) && !(/^(combo|paquete|caja sorpresa|cesta)\b/i.test(lines[j]) && lines[j].length <= 90 && !/\s(cantidad|quantity)$/i.test(lines[j])) && !(j > i + 1 && titleLike(lines[j], j)); j++) block.push(lines[j])
    const btxt = block.join('\n')
    // el primer precio del bloque que no sea un descuento, un código, un envío o un importe mínimo
    // (cada línea con la siguiente: en las tiendas el importe y la moneda suelen ir en líneas separadas, «54.99» / «USD»)
    // con descuento, el precio actual («El precio original era: 18,80 €. 13,15 € El precio actual es: 13,15 €.»)
    const now_ = btxt.match(/precio actual es:?\s*([^\n]{1,30})/i)
    let pr: ReturnType<typeof pricesIn>[number] | undefined = now_ ? pricesIn(now_[1])[0] : undefined
    for (let k = 0; k < block.length && !pr; k++) {
      if (PROMO.test(normL(block[k]))) continue
      const two = block[k] + '\n' + (block[k + 1] || '')
      pr = pricesIn(two).find((x) => two.indexOf(x.raw) < block[k].length)
    }
    if (!pr) continue
    // nombre: la oración del combo, sin el precio, el contenido ni las palabras de enlace («El combo cárnico sale a $117» → «Combo cárnico»)
    const sent = line.split(/(?<=[.!?])\s+/).find((x) => COMBO_WORD.test(x)) || line
    const at = sent.search(COMBO_WORD)
    let name = (at > 25 ? sent.slice(at) : sent).replace(/^ver detalles\s*/i, '').replace(/^[\d.,]+\s*\(\s*[\d.,]+\s*\)\s*/, '').split(/(?:\s[-–|·:]\s|:\s|\$|\d+(?:[.,]\d+)?\s*(?:usd|eur|mlc|dolares|dólares)|este combo|contiene|incluye)/i)[0]
    let prev = ''
    // (sin dejar solo «Combo»: «Combo A» se queda como está)
    while (prev !== name) { prev = name; name = name.replace(/(?:^|\s+)(precio|desde|solo|a|en|por|de|sale|salen|cuesta|cuestan|vale|valen|el|la|los|las|un|una|y|es|son|con|al)\s*$/i, '').replace(/[\s,:;(–—-]+$/, '').trim(); if (/^(combo|paquete|caja)s?$/i.test(name)) { name = prev; break } }
    // (sin emojis ni signos delante: «🔥 Combo Familiar» → «Combo Familiar»)
    name = name.replace(/^[^\p{L}\d]+/u, '').replace(/^(el|la|los|las|un|una|nuestro|nuestra)\s+/i, '')
    // (más de 70 letras: una frase o una descripción, no el nombre de un combo)
    if (name.length > 70) continue
    name = name.charAt(0).toUpperCase() + name.slice(1)
    if (name.length < 4 || badComboName(name)) continue
    // descartar textos del proceso de envío, listas de categorías y combos que no son de comida
    const nn = normL(name)
    if (NOT_COMBO.test(nn) || (name.match(/,/g) || []).length >= 2 || /\betc\.?$/i.test(name)) continue
    const items: ComboItem[] = []
    btxt.replace(/.*?(contiene|incluye|productos?:)/i, '').split(SPLIT).forEach((seg) => {
      if (seg.length > 90) return
      const it = parseItem(seg)
      if (it) addItem(items, it)
    })
    const explicit = name.match(/(\d+(?:[.,]\d+)?)\s*(lbs?|libras?|kg)\b/i) || btxt.match(/(?:total|peso)[^\d]{0,15}(\d+(?:[.,]\d+)?)\s*(lbs?|libras?|kg)\b/i)
    const summed = items.reduce((a, x) => a + (x.qty && /^(lb|kg|g)$/.test(x.unit) ? toLb(x.qty, x.unit) : 0), 0)
    // el total nunca es menor que la suma del contenido («Combo Cárnico (carne de res 5 lb, pollo 5 lb)» → 10 lb)
    const weightLb = Math.round(Math.max(explicit ? toLb(parseFloat(explicit[1].replace(',', '.')), explicit[2]) : 0, summed) * 10) / 10
    const perLb = perLbOf(pr.value, weightLb)
    // en la página de combos del sitio («/shop/category/combos-25») todos son combos aunque el nombre no diga de qué
    const foodish = items.some((i) => isFood(i.product)) || FOOD_NAME.test(nn) || !!foodSec[i]
    if (!foodish && !comboPage) continue
    if (!out.some((c) => c.name === name && Math.abs(c.price - pr.value) < 0.01)) out.push({ name, price: pr.value, currency: pr.currency, weightLb, items, perLb, bestSeller: BEST.test(normL(btxt)), url, food: !NON_FOOD.test(nn), ...(outside ? { area: 'fuera' as const } : {}) })
  }
  return out.slice(0, MAX_COMBOS)
}

/** Producto de una tienda leído de sus datos (JSON-LD de la página o el catálogo de WooCommerce o Shopify). */
export interface StoreProduct { name: string; price: number; currency: string; url: string; desc?: string; cats?: string[]; stock?: boolean; src?: string }
const CUR: Record<string, string> = { USD: 'USD', EUR: 'EUR', CUP: 'CUP', MLC: 'MLC', CAD: 'CAD', MXN: 'MXN' }
/**
 * Combos a partir de los productos que declara la tienda (no del texto de la página): el nombre y el precio son los
 * suyos; el contenido, el peso y si es de comida salen de su descripción. Solo los que son combos (por su nombre o su
 * categoría) o, en una categoría de combos, todos.
 */
export function structuredCombos(products: StoreProduct[]): Combo[] {
  const out: Combo[] = []
  products.forEach((p) => {
    const name = cleanProductName(p.name, p.url).slice(0, 70)
    if (name.length < 4 || !(p.price > 0)) return
    const nn = normL(name), cats = normL((p.cats || []).join(' ')), desc = String(p.desc || '')
    const isCombo = COMBO_WORD.test(nn) || /\b(combos?|paquetes?|jabas?|canastas?|cestas?|kits?|modulos?)\b/.test(cats) || /combo/i.test(p.url || '')
    if (!isCombo || NOT_COMBO.test(nn)) return
    const items: ComboItem[] = []
    desc.split(SPLIT).forEach((seg) => {
      if (seg.length > 90) return
      const it = parseItem(seg)
      if (it) addItem(items, it)
    })
    const explicit = name.match(/(\d+(?:[.,]\d+)?)\s*(lbs?|libras?|kg)\b/i) || desc.match(/(?:total|peso)[^\d]{0,15}(\d+(?:[.,]\d+)?)\s*(lbs?|libras?|kg)\b/i)
    const summed = items.reduce((a, x) => a + (x.qty && /^(lb|kg|g)$/.test(x.unit) ? toLb(x.qty, x.unit) : 0), 0)
    const weightLb = Math.round(Math.max(explicit ? toLb(parseFloat(explicit[1].replace(',', '.')), explicit[2]) : 0, summed) * 10) / 10
    const currency = CUR[String(p.currency || '').toUpperCase()] || (p.currency ? String(p.currency).toUpperCase() : 'USD')
    const price = Math.round(p.price * 100) / 100
    const perLb = perLbOf(price, weightLb)
    if (!out.some((c) => normL(c.name) === nn && Math.abs(c.price - price) < 0.01)) out.push({ name: name.charAt(0).toUpperCase() + name.slice(1), price, currency, weightLb, items, perLb, bestSeller: BEST.test(normL(name + ' ' + cats)), url: p.url || '', food: !NON_FOOD.test(nn + ' ' + cats) })
  })
  return out.slice(0, MAX_COMBOS)
}

/** ¿Es un combo de comida válido? (para filtrar también los ya guardados en las fichas). */
export function validCombo(c: Combo) {
  const nn = normL(c.name)
  if (NOT_COMBO.test(nn) || (c.name.match(/,/g) || []).length >= 2 || /\betc\.?$/i.test(c.name)) return false
  // leídos de un artículo (blog, revista) o con un nombre que no es de combo (guardados con versiones anteriores)
  if (isArticleUrl(c.url) || badComboName(c.name) || c.name.length >= 70) return false
  // precio imposible para un combo de comida (un dato mal puesto en la tienda: «Combo La Habana… 1,12 USD»)
  if (/^(USD|EUR|GBP|CAD)$/.test(c.currency) && c.price > 0 && c.price < 5) return false
  // aparatos que la tienda llama «combo» («Combo Gamer Teclado + Mouse»)
  if (/\b(teclado|mouse|raton|aspiradora|gaming|gamer|auriculares?|audifonos?|relojes?|procesador|celular|laptop|tablet)\b/.test(nn)) return false
  // un producto suelto con el precio de otro (leído de una cuadrícula desordenada): «Paquete de Arroz 5 lb» a 100 €
  if (/^(paquetes?|bolsas?|sacos?) de\b/.test(nn) && c.weightLb > 0 && c.price / c.weightLb > 10) return false
  return c.items.some((i) => isFood(i.product)) || FOOD_NAME.test(nn) || /combo/i.test(c.url || '')
}

/** Productos más frecuentes en un conjunto de combos (en cuántos combos aparece cada uno). */
export function topProducts(combos: Combo[], n = 10) {
  const c = new Map<string, number>()
  combos.forEach((x) => new Set(x.items.map((i) => i.product)).forEach((p) => c.set(p, (c.get(p) || 0) + 1)))
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([product, count]) => ({ product, count }))
}
/** Marcas que aparecen en los combos, con su producto. */
export function topBrands(combos: Combo[], n = 12) {
  const c = new Map<string, { brand: string; products: Set<string>; count: number }>()
  combos.forEach((x) => x.items.filter((i) => i.brand).forEach((i) => { const k = normL(i.brand); const e = c.get(k) || { brand: i.brand, products: new Set(), count: 0 }; e.products.add(i.product); e.count++; c.set(k, e) }))
  return [...c.values()].sort((a, b) => b.count - a.count).slice(0, n).map((e) => ({ brand: e.brand, products: [...e.products], count: e.count }))
}
/** Productos que piden los clientes en los comentarios («¿tienen combos de pollo?», «necesito aceite»). */
export function demandedProducts(texts: string[], n = 8) {
  const c = new Map<string, number>()
  texts.forEach((t) => { const x = normL(t); if (!/(combo|tienen|hay|venden|necesito|quiero|busco|cuando|traen|pedi|compre|llego)/.test(x)) return; PRODUCTS.forEach(([p, re]) => { if (re.test(x)) c.set(p, (c.get(p) || 0) + 1) }) })
  return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([product, count]) => ({ product, count }))
}
