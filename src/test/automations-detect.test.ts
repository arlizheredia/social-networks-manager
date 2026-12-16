/** Propuestas detectadas en los comentarios sin cubrir y revisión de las fichas con las reglas del equipo. */
import { describe, expect, it } from 'vitest'
import { bestKeywords, customerItems, measure } from '@/features/comments/auto/measure'
import { detectProposals } from '@/features/comments/auto/detect'
import { insertNew } from '@/features/comments/auto/store'
import { endsInQuestion, validateAuto } from '@/features/comments/auto/validate'
import type { Automation } from '@/features/comments/auto/types'

const mk = (code: string, x: Partial<Automation> = {}): Automation => ({
  id: code, code, name: code, priority: 'Media', status: 'propuesta', purpose: '', importance: '', scope: 'todas', keywords: ['x'], publicReply: '¡Hola! ¿Desde dónde nos escribes? 🧡', privateReply: '', notes: '', measure: '', origin: 'inicial', ...x,
})
let seq = 0
/** n personas distintas escriben el texto en una publicación */
const many = (n: number, text: string, postId: string) => Array.from({ length: n }, () => ({ c: { id: 'c' + ++seq, authorName: 'Persona ' + seq, text, createdAt: '2026-11-25T12:00:00Z' }, postId }))
const items = (...r: ReturnType<typeof many>[]) => customerItems(r.flat(), []).items
const R = { s: { on: true }, p: { on: false }, q: { on: false } }
const posts = [{ id: 'p', label: 'Historia del teatro' }]

describe('Propuestas detectadas', () => {
  it('propone una nueva por tema, con el sitio de donde vienen los comentarios', () => {
    const [p] = detectProposals(items(many(8, 'bendiciones para todos', 's'), many(3, 'saludos', 's')), [], R, posts)
    expect(p).toMatchObject({ kind: 'nueva', gain: 11, people: 11, auto: { scope: 'sorteos-abiertos', keywords: ['bendiciones', 'saludos'], origin: 'detectada', general: true } })
  })
  it('amplía la que ya es de ese tema y actúa en el mismo sitio; si actúa en otro, propone una nueva', () => {
    const xs = items(many(7, 'me encantaria', 's'))
    const own = (scope: Automation['scope']) => mk('K24-07', { scope, keywords: ['participo', 'quiero participar'] })
    expect(detectProposals(xs, [own('sorteos-abiertos')], R, posts)[0]).toMatchObject({ kind: 'ampliar', adds: ['me encantaria'], auto: { code: 'K24-07', keywords: ['participo', 'quiero participar', 'me encantaria'] } })
    expect(detectProposals(xs, [own('fuera-sorteos')], R, posts)[0].kind).toBe('nueva')
  })
  it('al ampliar solo cuenta los comentarios de donde actúa esa automatización', () => {
    const own = mk('K24-07', { scope: 'sorteos-abiertos', keywords: ['participo', 'quiero participar'] })
    const [p] = detectProposals(items(many(8, 'me encantaria', 's'), many(2, 'me encantaria', 'p')), [own], R, posts)
    expect(p).toMatchObject({ kind: 'ampliar', gain: 8, people: 8 })
    expect(p.samples).toHaveLength(8)
  })
  it('nunca propone más de 10 palabras clave: amplía hasta donde cabe y, si está llena, propone otra', () => {
    const xs = items(...['me gustaria', 'me encantaria', 'me interesa', 'lo necesito'].map((t, i) => many(6 - i, t, 's')))
    const own = (n: number) => mk('K24-07', { scope: 'sorteos-abiertos', keywords: ['participo', 'quiero participar', ...Array.from({ length: n - 2 }, (_, i) => 'palabra' + i)] })
    expect(detectProposals(xs, [own(8)], R, posts)[0]).toMatchObject({ kind: 'ampliar', adds: ['me gustaria', 'me encantaria'], gain: 11 })
    expect(detectProposals(xs, [own(10)], R, posts)[0].kind).toBe('nueva')
    expect(detectProposals(items(...Array.from({ length: 14 }, (_, i) => many(4, 'respuesta' + String.fromCharCode(97 + i) + 'x', 'p'))), [], R, posts).every((p) => p.auto.keywords.length <= 10)).toBe(true)
  })
  it('al recortar se quedan las que más cubren, sin las que otra ya incluye ni la versión con tilde', () => {
    const xs = items(many(5, 'caja 1', 'p'), many(3, 'ojala', 'p'), many(1, 'suerte', 'p'))
    const a = mk('A', { keywords: ['caja 1', 'suerte', 'ojalá', 'ojala', 'caja', 'nada'] })
    expect(bestKeywords(a, xs, R, 2)).toEqual(['ojala', 'caja'])
    expect(bestKeywords(a, xs, R, 10)).toEqual(['suerte', 'ojala', 'caja', 'nada'])
  })
  it('reconoce la dinámica de una publicación', () => {
    const [p] = detectProposals(items(many(6, 'fueron los soldados', 'p'), many(4, 'el uniforme verde claro', 'p')), [], R, posts)
    expect(p).toMatchObject({ kind: 'dinamica', auto: { scope: 'publicaciones', postIds: ['p'], name: 'Dinámica: Historia del teatro' } })
  })
  it('ni quejas, ni lo ya cubierto, ni lo que dicen pocos, ni una sola persona muchas veces', () => {
    const one = many(9, 'bendiciones', 's').map((x) => ({ ...x, c: { ...x.c, authorName: 'La Misma' } }))
    expect(detectProposals(items(many(9, 'mi pedido no ha llegado', 'p'), many(3, 'saludos', 'q'), one), [], R, posts)).toEqual([])
    expect(detectProposals(items(many(9, 'bendiciones', 's')), [mk('A', { keywords: ['bendiciones'] })], R, posts)).toEqual([])
  })
  it('las generales van las últimas: «Hola, precio» lo responde la de precios', () => {
    const list = [mk('K24-01', { keywords: ['precio'], general: true }), mk('K24-90', { scope: 'mensajes' })]
    const all = insertNew(list, mk('K24-16', { keywords: ['hola'], general: true }))
    expect(all.map((a) => a.code)).toEqual(['K24-01', 'K24-16', 'K24-90'])
    expect(measure(items(many(1, 'Hola, precio?', 'p')), all, R).by.get('K24-01')!.answered).toHaveLength(1)
  })
  it('los borradores propuestos cumplen las reglas', () => {
    const ps = detectProposals(items(many(6, 'bendiciones', 's'), many(6, 'felicidades', 'p'), many(6, 'me gustaria', 'p'), many(6, 'buena iniciativa', 'q'), many(6, 'cual es el telefono', 'q'), many(6, 'tienen arroz', 'p')), [], R, posts)
    expect(ps.length).toBeGreaterThanOrEqual(6)
    for (const p of ps) expect(validateAuto(p.auto), p.auto.name).toEqual([])
  })
})

describe('Revisión con las reglas', () => {
  const txt = (x: Partial<Automation>, list: Automation[] = []) => validateAuto(mk('K24-20', { keywords: ['arroz'], ...x }), list).map((i) => i.text).join(' | ')
  it('una ficha correcta no tiene avisos', () => expect(txt({ privateReply: 'Listo en 48 horas: https://tienda.com ¿Te ayudamos?' })).toBe(''))
  it('avisa de lo que limita el alcance, del cebo, de enlaces en público y de fechas', () => {
    expect(txt({ publicReply: 'Todavía no llegamos. ¿Dónde vives?' })).toMatch(/limita el alcance/)
    expect(txt({ publicReply: 'Etiqueta a un amigo. ¿Sí?' })).toMatch(/cebo/)
    expect(txt({ publicReply: 'Comenta K24 y te escribimos. ¿Sí?' })).toMatch(/cebo/)
    expect(txt({ publicReply: 'Mira www.tienda.com ¿te gusta?' })).toMatch(/enlace/)
    expect(txt({ publicReply: 'Oferta de Nochebuena. ¿La quieres?' })).toMatch(/fecha o temporada/)
    expect(txt({ privateReply: 'Tu cupón: [CÓDIGO]. ¿Te ayudamos?' })).toMatch(/sin rellenar/)
  })
  it('la respuesta pública termina en pregunta, aunque siga un emoji', () => {
    expect(endsInQuestion('¿Para quién sería? 🧡')).toBe(true)
    expect(txt({ publicReply: '¡Gracias!' })).toMatch(/no termina en una pregunta/)
  })
  it('palabras clave: quejas, neutras, sin tilde y repetidas en otra', () => {
    expect(txt({ keywords: Array.from({ length: 11 }, (_, i) => 'arroz ' + i) })).toMatch(/11 palabras clave: el máximo es 10/)
    expect(txt({ keywords: ['estafa'] })).toMatch(/quejas o acusaciones/)
    expect(txt({ keywords: ['servicio'] })).toMatch(/Demasiado generales/)
    expect(txt({ keywords: ['teléfono'] })).toMatch(/sin tilde: telefono/)
    expect(txt({ keywords: ['teléfono', 'telefono'] })).toBe('')
    expect(txt({}, [mk('K24-02', { keywords: ['Arroz'] })])).toMatch(/Ya están en K24-02/)
  })
})
