/** Preguntas sobre los comentarios: provincias, productos, lectura de la pregunta y respuestas con cifras exactas. */
import { describe, expect, it } from 'vitest'
import type { Comment } from '@/features/comments/types'
import { placesIn, provincesIn } from '@/features/comments/ask/geo'
import { productsIn } from '@/features/comments/ask/products'
import { factsOf } from '@/features/comments/ask/facts'
import { describePlan, planByRules } from '@/features/comments/ask/parse'
import { answer, answerText } from '@/features/comments/ask/run'
import { suggestions } from '@/features/comments/ask/suggest'

let i = 0
const mk = (authorName: string, text: string, x: Partial<Comment> = {}): Comment => ({
  idx: i, id: 'c' + ++i, parentId: '', type: 'comment', depth: 0, repliesCount: 0, authorName, badges: [], text, length: text.length, words: text.split(/\s+/).length,
  hashtags: [], mentions: [], emojis: [], urls: [], isQuestion: /\?/.test(text), attachments: [], createdAt: '2026-12-05T20:00:00.000Z', createdTs: Date.parse('2026-12-05T20:00:00.000Z'),
  dateText: '', dateApprox: false, reactions: 0, sentiment: 'neutral', sentimentScore: 0, platform: 'facebook', source: 'test', ...x,
} as Comment)

describe('Provincias en los comentarios', () => {
  it('reconoce provincias, abreviaturas, gentilicios y municipios', () => {
    expect(provincesIn('¿Llegan a Holguín?')).toEqual(['Holguín'])
    expect(provincesIn('yo soy santiaguera')).toEqual(['Santiago de Cuba'])
    expect(provincesIn('para Stgo por favor')).toEqual(['Santiago de Cuba'])
    expect(placesIn('vivo en Bayamo')).toEqual([{ prov: 'Granma', muni: 'Bayamo' }])
    expect(provincesIn('entregan en Baracoa?')).toEqual(['Guantánamo'])
    expect(provincesIn('mi mamá está en La Habana')).toEqual(['La Habana'])
    expect(provincesIn('Santiago de Cuba y Guantánamo')).toEqual(['Santiago de Cuba', 'Guantánamo'])
  })
  it('los municipios que son palabras corrientes solo cuentan tras «en», «a», «para»…', () => {
    expect(provincesIn('qué banes tan lindos')).toEqual([])
    expect(provincesIn('vivo en Moa')).toEqual(['Holguín'])
    expect(provincesIn('el combo vino de Colombia')).toEqual(['Las Tunas'])  // («de Colombia» es ambiguo: se acepta)
    expect(provincesIn('Colombia gana')).toEqual([])
  })
})

describe('Productos en los comentarios', () => {
  it('reconoce productos con plurales, diminutivos y faltas de ortografía', () => {
    expect(productsIn('Quiero el pollito y aceite')).toEqual(['Pollo', 'Aceite'])
    expect(productsIn('tienen picadillo?')).toEqual(['Picadillo'])
    expect(productsIn('mándenme un cake de cumpleaños')).toEqual(['Cake'])
    expect(productsIn('el poyo llegó bien')).toEqual(['Pollo'])
  })
  it('evita palabras con otro sentido y el «combo» genérico solo si no se nombra nada concreto', () => {
    expect(productsIn('había mucha cola en la tienda')).toEqual([])
    expect(productsIn('el combo de pollo')).toEqual(['Pollo'])
    expect(productsIn('me encantó el combo')).toEqual(['Combos (sin decir cuál)'])
  })
})

describe('La provincia de cada persona', () => {
  it('vale para sus otros comentarios que no la nombran; el equipo no cuenta', () => {
    const list = [mk('Ana', 'Soy de Holguín'), mk('Ana', 'Quiero pollo'), mk('Kanasta', 'Hola Ana', { isTeam: true })]
    const f = factsOf(list)
    expect(f).toHaveLength(2)
    expect(f[1]).toMatchObject({ prov: 'Holguín', provFrom: 'persona', products: ['Pollo'] })
  })
})

describe('Lectura de la pregunta', () => {
  it('productos por provincia y participantes por provincia', () => {
    expect(planByRules('Productos más mencionados por provincia')).toMatchObject({ metric: 'productos', by: 'provincia' })
    expect(planByRules('relación de participantes por provincia')).toMatchObject({ metric: 'participantes', by: 'provincia' })
    expect(planByRules('¿De dónde son los que comentan?')).toMatchObject({ metric: 'participantes', by: 'provincia' })
  })
  it('filtros: provincia, mes, red, quejas', () => {
    const p = planByRules('¿Qué piden en Holguín en diciembre en Facebook?')
    expect(p).toMatchObject({ metric: 'productos', by: 'ninguno', f: { provinces: ['Holguín'], platforms: ['facebook'] } })
    expect(p.f.months?.[0]).toMatch(/-12$/)
    expect(planByRules('quejas por provincia')).toMatchObject({ metric: 'temas', by: 'provincia', f: { intents: ['queja', 'negativo'] } })
    expect(describePlan({ ...p, metric: 'productos', via: 'reglas' })[0]).toBe('Productos más mencionados')
  })
  it('las preguntas sugeridas se entienden sin la IA', () => {
    const want: Record<string, [string, string]> = {
      'Productos más mencionados por provincia': ['productos', 'provincia'], 'Participantes por provincia': ['participantes', 'provincia'],
      '¿De qué se quejan?': ['temas', 'ninguno'], '¿Qué preguntan los clientes?': ['intenciones', 'ninguno'], '¿Quiénes comentan más?': ['personas', 'ninguno'],
      '¿A qué hora comentan más?': ['actividad', 'ninguno'], '¿Qué piden en Holguín?': ['productos', 'ninguno'], 'Opinión por red social': ['sentimiento', 'red'],
    }
    for (const [q, [metric, by]] of Object.entries(want)) expect(planByRules(q), q).toMatchObject({ metric, by })
  })
  it('sin palabras reconocibles la métrica queda abierta (se decide por significado o búsqueda)', () => {
    expect(planByRules('¿Qué opina la gente del nuevo horario de entrega?').metric).toBe('sentimiento')
    expect(planByRules('háblame de las abuelas').metric).toBeNull()
  })
})

describe('Respuestas (sin IA)', () => {
  const list = [
    mk('Ana', 'Soy de Holguín, quiero pollo y aceite'), mk('Ana', 'el pollo por favor'),
    mk('Luis', '¿Llegan a Bayamo? necesito picadillo'), mk('Marta', 'Desde Santiago pido pollo'),
    mk('Pedro', 'pollo para mi mamá en Holguín'), mk('Rosa', 'Excelente servicio, gracias', { sentiment: 'positivo' }),
    mk('Kanasta', 'Hola, sí llegamos', { isTeam: true }),
  ]
  it('productos por provincia: personas sin repetir, con «Sin provincia»', async () => {
    const a = await answer('Productos más mencionados por provincia', list)
    expect(a.plan.metric).toBe('productos')
    expect(a.table!.head[0]).toBe('Provincia')
    const hol = a.table!.rows.find((r) => r[0] === 'Holguín')!
    expect(hol[1]).toBe(2)                 // Ana y Pedro (Ana con dos comentarios cuenta una vez)
    expect(hol[2]).toBe('Pollo (2)')
    expect(a.summary).toMatch(/en Holguín, pollo \(2 personas\)/)
    expect(a.notes.join(' ')).toMatch(/La provincia se conoce en/)
  })
  it('participantes por provincia', async () => {
    const a = await answer('Participantes por provincia', list)
    expect(a.people).toBe(5)               // sin el equipo
    const rows = Object.fromEntries(a.table!.rows.map((r) => [r[0], r[1]]))
    expect(rows).toMatchObject({ Holguín: 2, Granma: 1, 'Santiago de Cuba': 1, 'Sin provincia': 1 })
    expect(a.summary).toMatch(/La provincia que más participa es Holguín \(2 personas/)
    expect(answerText(a)).toMatch(/^\*Participantes por provincia\*/)
  })
  it('un filtro que no deja nada lo dice', async () => {
    const a = await answer('¿Qué piden en Camagüey?', list)
    expect(a.base).toBe(0)
    expect(a.summary).toMatch(/Ningún comentario cumple/)
  })
})

describe('Preguntas sugeridas según los comentarios', () => {
  it('usan la provincia y el producto que más aparecen y solo proponen lo que tiene respuesta', () => {
    const list = [
      mk('Ana', 'Soy santiaguera, quiero pollo'), mk('Luis', 'en Santiago pido pollo'), mk('Marta', 'picadillo para Holguín'),
      mk('Rosa', 'Gracias'), mk('Juan', 'Saludos'),
    ]
    const s = suggestions(list)
    expect(s.slice(0, 2)).toEqual(['Productos más mencionados por provincia', 'Participantes por provincia'])
    expect(s).toContain('¿Qué piden en Santiago de Cuba?')
    expect(s).toContain('Participantes que piden pollo por provincia')
    expect(s).toContain('¿Quiénes comentan más?')
    expect(s).not.toContain('¿De qué se quejan?')          // no hay quejas
    expect(s).not.toContain('Opinión por red social')       // una sola red
    expect(s).not.toContain('¿Cuántos comentarios hay por mes?')
  })
  it('con quejas, varias redes y varios meses aparecen sus preguntas', () => {
    const neg = { sentiment: 'negativo' as const }
    const list = [
      mk('A', 'No ha llegado el pedido a Holguín', neg), mk('B', 'pésimo, demora en Bayamo', neg), mk('C', 'aún no llega, Santiago', neg),
      mk('D', 'todavía no llega a Moa? ', neg), mk('E', 'reclamo en Guantánamo', { ...neg, platform: 'instagram', createdTs: Date.parse('2026-11-02T10:00:00Z') }),
    ]
    const s = suggestions(list, 20)
    for (const q of ['¿De qué se quejan?', 'Quejas por provincia', 'Opinión por red social', '¿Cuántos comentarios hay por mes?']) expect(s).toContain(q)
  })
  it('todas las sugerencias posibles se entienden sin la IA', () => {
    const want: Record<string, string> = {
      '¿Qué piden en Santiago de Cuba?': 'productos', 'Participantes que piden pollo por provincia': 'participantes', 'Quejas por provincia': 'temas',
      '¿Cuántos comentarios hay por mes?': 'comentarios', 'Participantes que piden Combo Navideño por provincia': 'participantes',
    }
    for (const [q, metric] of Object.entries(want)) expect(planByRules(q).metric, q).toBe(metric)
    expect(planByRules('Participantes que piden pollo por provincia')).toMatchObject({ by: 'provincia', f: { products: ['Pollo'] } })
    expect(planByRules('¿Cuántos comentarios hay por mes?').by).toBe('mes')
  })
})
