/**
 * Productos que menciona un comentario: los habituales en los combos y pedidos para Cuba (con plurales, diminutivos y
 * faltas de ortografía frecuentes) y los combos del catálogo de la marca (Competencia › marca).
 */
import { useCompetition } from '@/features/competition/store'
import { normL } from '../text'

/** Producto: nombre que se muestra y expresiones (sobre el texto en minúsculas y sin tildes). Se evitan las palabras con
 * otro sentido habitual en Cuba («cola» = fila, «sal» = salir, «salsa» = música, «cristal»). */
interface ProductDef { name: string; re: RegExp; generic?: boolean }
const P = (name: string, words: string, generic = false): ProductDef => ({ name, re: new RegExp(`(?<![a-z0-9])(${words})(?![a-z0-9])`), generic })

export const PRODUCTS: ProductDef[] = [
  P('Pollo', 'pollos?|pollitos?|poyos?|muslos?|contramuslos?|pechugas?|cuartos? de pollo|alitas|caja de pollo'),
  P('Cerdo', 'cerdo|puerco|lechon|lechoncito|chicharron(es)?|costillas?( de cerdo)?|lomo( de cerdo)?|bistec de cerdo|masas? de cerdo'),
  P('Carne de res', 'carne de res|res|bistec de res|carne roja'),
  P('Picadillo', 'picadillos?'),
  P('Salchichas', 'salchichas?|perros? calientes?|hot ?dogs?'),
  P('Jamón y embutidos', 'jamon(es)?|jamonada|mortadel+as?|chorizos?|salamis?|embutidos?|queso de puerco'),
  P('Pescado y mariscos', 'pescados?|camarones|camaron|atun|sardinas?|mariscos?|langostas?|filete de pescado'),
  P('Huevos', 'huevos?|carton(es)? de huevos?'),
  P('Arroz', 'arroz'),
  P('Frijoles', 'frijol(es)?|frijolitos|chicharos?|garbanzos?|lentejas?|potaje'),
  P('Aceite', 'aceites?|aceitico'),
  P('Azúcar', 'azucar'),
  P('Leche', 'leches?|lechita|leche en polvo|leche condensada'),
  P('Café', 'cafes?|cafecito|cafe molido'),
  P('Pastas', 'espaguetis?|espaguetti|spaguettis?|spaguetis?|fideos?|coditos?|macarrones|pastas? (italiana|corta|larga)'),
  P('Harina', 'harina'),
  P('Pan', 'pan|panes|pan de molde|panecitos?'),
  P('Galletas', 'galletas?|galleticas?'),
  P('Dulces y confituras', 'dulces?|caramelos?|confituras?|bombones|golosinas?|turron(es)?|chocolates?|bombom'),
  P('Cake', 'cakes?|kakes?|queques?|tortas?|pasteles?|pastel de cumpleanos'),
  P('Helado', 'helados?'),
  P('Queso', 'quesos?|queso gouda|queso crema'),
  P('Mantequilla', 'mantequilla|margarina'),
  P('Yogur', 'yogures|yogurt|yogur'),
  P('Refrescos y jugos', 'refrescos?|sodas?|jugos?|maltas?|gaseosas?'),
  P('Cerveza', 'cervezas?|cervecitas?|birras?|bucanero|heineken'),
  P('Ron y bebidas', 'ron|rones|havana club|bebidas alcoholicas|vinos?( tintos?| blancos?)|botella de vino|sidras?|whisky|vodka'),
  P('Viandas', 'yuca|malanga|platanos?|boniato|papas|calabaza|viandas?'),
  P('Frutas y vegetales', 'frutas?|vegetales|verduras|tomates?|pure de tomate|cebollas?|ajos?|pimientos?|aguacates?|mango|pina|guayaba|limon(es)?'),
  P('Condimentos', 'sazon|sazonador|comino|condimentos?|vinagre|mayonesa|ketchup|salsa de tomate'),
  P('Aseo personal', 'jabon(es)?|jaboncitos?|champu|shampoo|pasta dental|crema dental|desodorantes?|papel (sanitario|higienico)|almohadillas|toallas sanitarias|cuchillas|aseo'),
  P('Limpieza', 'detergentes?|cloro|lavaplatos|friegasuelos|suavizante|limpieza'),
  P('Medicinas', 'medicinas?|medicamentos?|pastillas|analgesicos?|antibioticos?|dipirona|paracetamol|ibuprofeno|vitaminas'),
  P('Electrodomésticos', 'ollas? (arrocera|reina|de presion|electrica)|arroceras?|ventiladores?|refrigeradores?|neveras?|splits?|aires? acondicionados?|televisor(es)?|planta electrica|paneles? solares?|microondas|batidoras?'),
  P('Gas y combustible', 'gas licuado|balita de gas|balitas?|carbon|combustible|gasolina'),
  P('Combos (sin decir cuál)', 'combos?|combitos?|modulos?|jabas?|paquetes?|cajas?', true),
]

/** Combos del catálogo de la marca, reconocibles por su nombre sin la palabra «combo» («Combo Navideño» → «navideno»). */
function catalogDefs(): ProductDef[] {
  try {
    const combos = useCompetition.getState().brand.combos || []
    const out: ProductDef[] = []
    const seen = new Set<string>()
    for (const c of combos) {
      const key = normL(c.name).replace(/\bcombos?\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()
      // (nombres de una sola palabra corta, como «básico», chocarían con el habla corriente: se exigen 6 letras)
      if (key.length < 6 || seen.has(key) || /^(basico|familiar|especial|grande|mediano|pequeno)$/.test(key)) continue
      seen.add(key)
      const words = key.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^a-z0-9]+')
      out.push(P(c.name.replace(/\s+/g, ' ').trim().slice(0, 60), `combos? ${words}|${words}`))
    }
    return out
  } catch { return [] }
}

let CACHE: { at: number; defs: ProductDef[] } | null = null
/** Diccionario completo: primero los combos del catálogo (más concretos), después los productos habituales. */
export function productDefs(): ProductDef[] {
  if (!CACHE || Date.now() - CACHE.at > 60_000) CACHE = { at: Date.now(), defs: [...catalogDefs(), ...PRODUCTS] }
  return CACHE.defs
}

const fold = (s: string) => ' ' + normL(s).replace(/[^a-z0-9]+/g, ' ') + ' '

/**
 * Productos que nombra un texto. «Combos (sin decir cuál)» solo cuenta si no se nombra ningún producto concreto
 * (un «combo de pollo» es pollo).
 */
export function productsIn(text: string, defs = productDefs()): string[] {
  const t = fold(text)
  if (t.length < 4) return []
  const got = defs.filter((d) => !d.generic && d.re.test(t)).map((d) => d.name)
  if (got.length) return [...new Set(got)]
  return defs.filter((d) => d.generic && d.re.test(t)).map((d) => d.name)
}
