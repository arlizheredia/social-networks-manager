/**
 * Índice de recomendación a partir de los comentarios de experiencia: quién es promotor, pasivo o detractor, qué no
 * cuenta (saludos, preguntas de compra, el equipo), el índice, por red y por mes, lo pendiente de responder y su lugar
 * en el informe de comentarios.
 */
import { describe, expect, it } from 'vitest'
import { finalize } from '@/features/comments/normalize'
import { getPrefs, setPrefs } from '@/features/comments/prefs'
import { buildReport } from '@/features/comments/report'
import { reportHtml } from '@/features/comments/reportHtml'
import { goalReplies, recGroup, recommendIndex } from '@/features/comments/recommend'
import type { Platform } from '@/features/comments/types'

const mk = (rows: [string, string, Platform?, string?][]) => finalize(rows.map(([a, t, p, d], i) => ({ id: String(i + 1), authorName: a, text: t, platform: p || 'facebook', ...(d ? { createdAt: d } : {}) })), { platform: 'facebook' })
const g = (t: string) => recGroup(mk([['A', t]])[0])

describe('Índice de recomendación', () => {
  it('clasifica los comentarios de experiencia', () => {
    expect(g('Excelente servicio, llegó todo rapidísimo y fresco. Los recomiendo 100%')).toBe('promotor')
    expect(g('Mi mamá ya recibió el combo, súper contenta, gracias Kanasta24!!')).toBe('promotor')
    expect(g('Ya es la tercera vez que compro con ustedes')).toBe('promotor')
    expect(g('Gracias, ya llegó')).toBe('pasivo')
    expect(g('Llegó bien pero demoró 5 días')).not.toBe('promotor')
    expect(g('Todavía no me llega el pedido y ya van 6 días')).toBe('detractor')
    expect(g('No los recomiendo, pésimo servicio')).toBe('detractor')
    expect(g('Son unos estafadores')).toBe('detractor')
  })
  it('no cuentan los saludos, las preguntas de compra ni el equipo', () => {
    expect(g('Saludos a mi familia en Holguín ❤️')).toBeNull()
    expect(g('¿Cuánto demora a Guantánamo?')).toBeNull()
    expect(g('Feliz cumpleaños mamá')).toBeNull()
    expect(recGroup({ ...mk([['Kanasta24', 'Gracias por recomendarnos']])[0], isTeam: true })).toBeNull()
  })
  it('índice = % promotores − % detractores, por red y por mes, y lo que queda por responder', () => {
    const list = mk([
      ['Ana', 'Llegó todo perfecto, los recomiendo', 'facebook', '2026-11-05T12:00:00Z'],
      ['Ana', 'Otra vez excelente, siempre compro aquí', 'facebook', '2026-12-02T12:00:00Z'],
      ['Luis', 'Mi abuela recibió el pedido, excelente atención y muy rápido', 'instagram', '2026-12-03T12:00:00Z'],
      ['Eva', 'Gracias, ya llegó', 'facebook', '2026-12-04T12:00:00Z'],
      ['Raúl', 'Todavía no me llega el pedido, nadie responde', 'facebook', '2026-11-20T12:00:00Z'],
      ['Mía', 'Saludos para mi gente de Santiago', 'facebook', '2026-12-04T12:00:00Z'],
    ])
    const r = recommendIndex(list)
    expect(r).toMatchObject({ n: 5, pro: 3, pas: 1, det: 1, index: 40 })
    expect(r.level?.label).toBe('Bueno')
    expect(r.small).toBe(true)
    expect(r.byNet.find((x) => x.platform === 'instagram')).toMatchObject({ n: 1, index: 100 })
    expect(r.trend.map((x) => [x.key, x.index])).toEqual([['2026-11', 0], ['2026-12', 67]])
    expect(r.toThank.map((c) => c.authorName).sort()).toEqual(['Ana', 'Ana', 'Luis'])
    expect(r.toRecover.map((c) => c.authorName)).toEqual(['Raúl'])
    expect(r.ambassadors).toEqual([{ name: 'Ana', n: 2 }])
    expect(r.whyPro.map((x) => x.key)).toContain('entrega')
  })
  it('respuestas para subirlo, con o sin la marca configurada', () => {
    const [c] = mk([['Ana López', 'Llegó todo perfecto']])
    expect(goalReplies(c, 'recomendar', 'Kanasta24')[0]).toMatch(/^¡Muchas gracias, Ana!.*recomendando Kanasta24 en nuestra página/)
    const none = goalReplies(c, 'recuperar', '')
    expect(none.join(' ')).not.toMatch(/\{m\}|\{n\}|nosotros lo|envía a nosotros/)
    expect(none[1]).toMatch(/envíanos un mensaje privado/)
  })
  it('va en el informe de comentarios: cifra clave, apartado propio y recomendación', async () => {
    setPrefs({ report: { ...getPrefs().report, terms: 'Kanasta24' } })
    const list = mk([
      ['Ana', 'Llegó todo perfecto, los recomiendo'], ['Luis', 'Mi abuela recibió el pedido, excelente atención'],
      ['Raúl', 'Todavía no me llega el pedido, nadie responde'], ['Eva', 'Gracias, ya llegó'],
    ])
    const m = await buildReport({ comments: list, focus: '', terms: ['Kanasta24'], author: '', client: 'Kanasta24' })
    expect(m.rec).toMatchObject({ n: 4, pro: 2, det: 1, index: 25 })
    expect(m.summary.join(' ')).toMatch(/Índice de recomendación: \+25 \(bueno\)/)
    expect(m.recommendations.join(' ')).toMatch(/pedirles que recomienden Kanasta24/)
    const html = reportHtml(m)
    expect(html).toMatch(/índice de recomendación/)
    expect(html).toMatch(/<h2>\d\. Índice de recomendación<\/h2>/)
    expect(html).toMatch(/Agradecer y pedir la recomendación/)
  })
})

describe('Índice de recomendación · quejas en forma de pregunta', () => {
  it('«¿por qué todavía no llega mi pedido?» sí cuenta (detractor)', () => {
    expect(g('¿Por qué todavía no llega mi pedido? Ya van 7 días')).toBe('detractor')
  })
})
