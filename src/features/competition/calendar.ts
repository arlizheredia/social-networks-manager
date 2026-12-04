/**
 * Fechas y eventos próximos (Cuba y la diáspora) para que las dinámicas propuestas vayan con el momento: en diciembre,
 * Nochebuena, Navidad y Fin de año; en mayo, el Día de las Madres… Para cada fecha: cuánto falta, el último día para
 * pedir (según el plazo de entrega de la marca) e ideas de publicaciones con las dinámicas que mejor funcionan.
 */
import type { DynamicKey } from './social'

export interface SeasonEvent {
  key: string; name: string
  /** Fecha del evento (medianoche local). */
  date: number
  daysLeft: number
  /** Último día recomendado para pedir y que llegue a tiempo (null si el evento no es de regalo o entrega). */
  orderBy: number | null
  /** Cuándo empezar a publicar sobre la fecha. */
  startAt: number
  dynamics: DynamicKey[]
  ideas: string[]
  /** Palabras con que la competencia nombra la fecha en sus publicaciones (para buscar sus ejemplos). */
  words: RegExp
}

const D = (y: number, m: number, d: number) => new Date(y, m, d).getTime()
/** n-ésimo día de la semana del mes (0 = domingo): p. ej. el segundo domingo de mayo. */
const nth = (y: number, m: number, dow: number, n: number) => { const first = new Date(y, m, 1).getDay(); return D(y, m, 1 + ((dow - first + 7) % 7) + (n - 1) * 7) }

/** Definición de cada fecha: cuándo cae en un año dado, si se regala (se pide con antelación) e ideas. */
const EVENTS: { key: string; name: string; at: (y: number) => number; gift: boolean; lead: number; dynamics: DynamicKey[]; words: RegExp; ideas: (c: { brand: string; order: string }) => string[] }[] = [
  { key: 'reyes', name: 'Día de Reyes', at: (y) => D(y, 0, 6), gift: true, lead: 10, dynamics: ['sorteo', 'familia', 'oferta'], words: /reyes|magos/,
    ideas: ({ order }) => [`Combo de dulces y golosinas para los niños${order}.`, 'Sorteo de un combo para niños entre quienes cuenten qué pedían de pequeños a los Reyes.', 'Reel corto de una entrega a una familia con niños (con permiso).'] },
  { key: 'valentin', name: 'Día del Amor y la Amistad (San Valentín)', at: (y) => D(y, 1, 14), gift: true, lead: 12, dynamics: ['familia', 'oferta', 'pregunta'], words: /san valentin|dia del amor|amistad/,
    ideas: ({ order }) => [`Combo «Del amor» para la pareja, la madre o una amistad en Cuba${order}.`, 'Pregunta: «¿A quién le mandarías un combo este 14 de febrero?» (genera comentarios).', 'Historias con mensajes de quienes envían desde fuera a sus seres queridos.'] },
  { key: 'mujer', name: 'Día Internacional de la Mujer', at: (y) => D(y, 2, 8), gift: true, lead: 8, dynamics: ['familia', 'oferta'], words: /dia de la mujer|8 de marzo/,
    ideas: ({ order }) => [`Combo para homenajear a las mujeres de la familia${order}.`, 'Publicación de reconocimiento a las madres, abuelas y hermanas que reciben los combos.'] },
  { key: 'romerias', name: 'Romerías de Mayo (Holguín)', at: (y) => D(y, 4, 2), gift: false, lead: 7, dynamics: ['familia', 'informativo'], words: /romerias/,
    ideas: () => ['Contenido local de Holguín durante las Romerías: entregas en la ciudad y saludo a los holguineros de fuera.'] },
  { key: 'madres', name: 'Día de las Madres', at: (y) => nth(y, 4, 0, 2), gift: true, lead: 20, dynamics: ['familia', 'sorteo', 'testimonio', 'oferta'], words: /dia de las madres|dia de la madre|mama/,
    ideas: ({ order }) => [`Combo Día de las Madres (con un detalle dulce)${order}; anúncialo con 2–3 semanas de antelación.`, 'Sorteo: «Cuéntanos qué le dirías a tu mamá en Cuba» y etiqueta a quien lo recibiría.', 'Reel de entregas a madres (con permiso), con el mensaje de quien lo envía.', 'Recordatorio «último día para pedir» en historias y en los grupos de cada provincia.'] },
  { key: 'padres', name: 'Día de los Padres', at: (y) => nth(y, 5, 0, 3), gift: true, lead: 14, dynamics: ['familia', 'oferta', 'humor'], words: /dia de los padres|dia del padre|papa/,
    ideas: ({ order }) => [`Combo Día de los Padres (cárnico o con bebidas)${order}.`, 'Humor cercano: «Lo que de verdad quiere papá en Cuba» (sin burlas).', 'Pregunta: «¿Qué le mandarías a tu papá?» para generar comentarios.'] },
  { key: 'ciclones', name: 'Inicio de la temporada ciclónica', at: (y) => D(y, 5, 1), gift: false, lead: 7, dynamics: ['informativo', 'oferta'], words: /ciclon|huracan|tormenta/,
    ideas: () => ['Combo de emergencia (agua, enlatados, velas, fósforos, pilas) para tener en casa.', 'Publicación informativa: cómo pedir y entregar si hay afectaciones por ciclones.'] },
  { key: 'ninos', name: 'Día de los Niños', at: (y) => nth(y, 6, 0, 3), gift: true, lead: 12, dynamics: ['familia', 'sorteo'], words: /dia de los ninos|nino/,
    ideas: ({ order }) => [`Combo infantil (merienda, dulces, leche)${order}.`, 'Sorteo de un combo infantil entre quienes envíen a niños en Cuba.'] },
  { key: 'carnaval', name: 'Carnaval de Santiago de Cuba', at: (y) => D(y, 6, 21), gift: false, lead: 10, dynamics: ['familia', 'video', 'humor'], words: /carnaval/,
    ideas: () => ['Contenido festivo y local de Santiago durante el carnaval: reel de entregas en la ciudad y saludo a los santiagueros de fuera.', 'Combo para compartir en familia durante los días de carnaval.'] },
  { key: 'curso', name: 'Inicio del curso escolar', at: (y) => nth(y, 8, 1, 1), gift: true, lead: 14, dynamics: ['informativo', 'oferta', 'familia'], words: /curso escolar|regreso a clases|escuela|uniforme/,
    ideas: ({ order }) => [`Combo «Regreso a clases» (merienda y aseo)${order}.`, 'Publicación informativa con lo que trae el combo escolar y su precio.'] },
  { key: 'caridad', name: 'Día de la Virgen de la Caridad del Cobre', at: (y) => D(y, 8, 8), gift: false, lead: 5, dynamics: ['familia'], words: /caridad del cobre|cachita/,
    ideas: () => ['Saludo respetuoso a las familias del oriente en una fecha de gran arraigo (sin uso comercial de símbolos religiosos).'] },
  { key: 'gracias', name: 'Día de Acción de Gracias (diáspora en EE. UU.)', at: (y) => nth(y, 10, 4, 4), gift: true, lead: 10, dynamics: ['familia', 'testimonio'], words: /accion de gracias|thanksgiving/,
    ideas: ({ order }) => [`«Este Día de Acción de Gracias, comparte también con tu familia en Cuba»: combo para compartir${order}.`, 'Publicación de agradecimiento a los clientes con fotos de entregas del año (con permiso).'] },
  { key: 'blackfriday', name: 'Black Friday y Cyber Monday', at: (y) => nth(y, 10, 4, 4) + 864e5, gift: false, lead: 10, dynamics: ['oferta'], words: /black ?friday|cyber ?monday|viernes negro/,
    ideas: () => ['Oferta por tiempo limitado con precio tachado y cuenta atrás (de viernes a lunes).', 'Anuncio segmentado a quienes envían a las provincias del análisis, solo esos días.'] },
  { key: 'sanlazaro', name: 'Día de San Lázaro', at: (y) => D(y, 11, 17), gift: false, lead: 5, dynamics: ['familia'], words: /san lazaro|babalu/,
    ideas: () => ['Fecha de gran arraigo en Cuba (16–17 de diciembre): saludo respetuoso y combos para la reunión familiar, sin uso comercial de símbolos religiosos.'] },
  { key: 'nochebuena', name: 'Nochebuena y Navidad', at: (y) => D(y, 11, 24), gift: true, lead: 25, dynamics: ['fecha', 'familia', 'oferta', 'sorteo', 'testimonio'], words: /nochebuena|noche buena|navidad|navideno|christmas/,
    ideas: ({ order }) => [`Combo Nochebuena (cerdo, arroz, frijoles negros, yuca y turrón)${order}; publícalo fijado en la página y en los grupos de cada provincia.`, 'Cuenta atrás en historias: «Quedan X días para pedir y que llegue el 24».', 'Sorteo de un combo navideño entre quienes etiqueten a la familia que lo recibiría.', 'Reel del armado del combo navideño y de una entrega (con permiso).', 'Mensaje emocional: la cena en familia aunque se esté lejos.'] },
  { key: 'finano', name: 'Fin de año y Año Nuevo', at: (y) => D(y, 11, 31), gift: true, lead: 20, dynamics: ['fecha', 'oferta', 'familia', 'testimonio'], words: /fin de ano|ano nuevo|nochevieja|31 de diciembre/,
    ideas: ({ order }) => [`Combo Fin de Año (cerdo, bebidas y dulces)${order}.`, 'Recordatorio «último día para pedir» en historias y en los grupos (2–3 días antes).', 'Resumen del año con fotos de entregas: «Gracias por confiar en nosotros este año».', 'Pregunta: «¿Qué no puede faltar en la mesa de fin de año en tu casa?» para generar comentarios.'] },
]

const fmtDay = (t: number) => new Date(t).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })

/**
 * Fechas y eventos de los próximos `days` días, del más cercano al más lejano. `deliveryHours`: plazo de entrega de la
 * marca (para el último día de pedido; sin él se dejan 4 días).
 */
export function upcomingEvents(now = Date.now(), days = 60, deliveryHours = 0, brand = ''): SeasonEvent[] {
  const today = new Date(now); today.setHours(0, 0, 0, 0)
  const t0 = today.getTime(), y = today.getFullYear()
  const lag = Math.max(2, Math.ceil((deliveryHours || 72) / 24) + 1)
  return [y, y + 1].flatMap((yy) => EVENTS.map((e) => ({ e, date: e.at(yy) })))
    .filter(({ date }) => date >= t0 && date - t0 <= days * 864e5)
    .sort((a, b) => a.date - b.date)
    .map(({ e, date }) => {
      const orderBy = e.gift ? date - lag * 864e5 : null
      const order = orderBy ? ` con fecha límite de pedido destacada («pide antes del ${fmtDay(orderBy)} para que llegue a tiempo»)` : ''
      return { key: e.key, name: e.name, date, daysLeft: Math.round((date - t0) / 864e5), orderBy, startAt: Math.max(t0, date - e.lead * 864e5), dynamics: e.dynamics, words: e.words, ideas: e.ideas({ brand, order }) }
    })
}
export { fmtDay }
