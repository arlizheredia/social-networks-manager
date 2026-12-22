/** Ficha de los comentarios negativos: tema, seguridad alimentaria, gravedad, intensidad, atribución y accionabilidad. */
import { describe, expect, it } from 'vitest'
import { classifyNegative, comparePriority, safetyComplaint } from '@/features/comments/negative'
import { finalize } from '@/features/comments/normalize'

const c = (text: string, x: { attachments?: { type: string; url: string }[]; reactions?: number; repliesCount?: number } = {}) =>
  classifyNegative({ text, attachments: x.attachments || [], reactions: x.reactions || 0, repliesCount: x.repliesCount || 0 })

describe('Seguridad alimentaria: filtro obligatorio', () => {
  it('cuerpo extraño, moho, caducado, cadena de frío y malestar son S1', () => {
    for (const t of ['El arroz del combo vino con gorgojos', 'Encontré un pelo en el picadillo', 'El queso llegó con moho', 'La leche estaba vencida',
      'El pollo llegó descongelado', 'Mi hijo se comió el jamón y tuvo diarrea', 'La lata de atún estaba hinchada', 'El picadillo olía mal']) {
      const r = c(t)
      expect(r.safety, t).toBeTruthy()
      expect(r.severity, t).toBe('S1')
      expect(r.topics, t).toContain('producto')
    }
  })
  it('negado o como pregunta antes de comprar no es una queja de seguridad', () => {
    expect(safetyComplaint('Todo fresquito, nada vencido, excelente')).toBeNull()
    expect(safetyComplaint('Llegó sin moho ni nada raro')).toBeNull()
    expect(safetyComplaint('¿El pollo llega descongelado?')).toBeNull()
    expect(safetyComplaint('¿Por qué me llegó el pollo descongelado?')).toBe('cadena de frío')
  })
  it('convierte el comentario en negativo aunque el resto suene bien', () => {
    const [x] = finalize([{ id: '1', authorName: 'Ana', text: 'Gracias por el combo, pero el pollo llegó descongelado', platform: 'facebook' }], { platform: 'facebook' })
    expect(x.sentiment).toBe('negativo')
    const [y] = finalize([{ id: '2', authorName: 'Ana', text: 'Gracias, todo bien rico', platform: 'facebook' }], { platform: 'facebook' })
    expect(y.sentiment).toBe('positivo')
  })
})

describe('Gravedad', () => {
  it('S1 por acciones legales, por pedir que no compren o por mucha repercusión', () => {
    expect(c('Los voy a denunciar a protección al consumidor').severity).toBe('S1')
    expect(c('No compren aquí, son unos estafadores').severity).toBe('S1')
    expect(c('El pedido llegó tarde', { reactions: 20 }).severity).toBe('S1')
  })
  it('S2 con dinero de por medio, pruebas, datos del pedido, un patrón o si ya reclamó', () => {
    expect(c('Me cobraron dos veces el combo').severity).toBe('S2')
    expect(c('Mi pedido llegó incompleto', { attachments: [{ type: 'photo', url: 'x' }] }).severity).toBe('S2')
    expect(c('Siempre falta algo en el pedido').severity).toBe('S2')
    expect(c('Llegó tarde y les escribí por WhatsApp y nadie responde').severity).toBe('S2')
  })
  it('S3 con causa identificable; S4 emoción o gusto sin datos', () => {
    expect(c('La entrega demoró bastante').severity).toBe('S3')
    expect(c('No me gustó el sabor').severity).toBe('S4')
    expect(c('Qué decepción').severity).toBe('S4')
  })
})

describe('Intensidad, atribución y accionabilidad', () => {
  it('intensidad: alta con insultos o boicot, media con decepción, baja si describe hechos', () => {
    expect(c('Son unos ladrones 😡').intensity).toBe('alta')
    expect(c('No lo recomiendo, qué decepción').intensity).toBe('media')
    expect(c('El pedido llegó con un día de retraso').intensity).toBe('baja')
  })
  it('atribución que hace el cliente', () => {
    expect(c('El mensajero me lo dejó en otra casa').attribution).toBe('reparto')
    expect(c('La página no me deja pagar con la tarjeta').attribution).toBe('plataforma')
    expect(c('El aceite venía con el envase roto y la calidad pésima').attribution).toBe('mixta')
    expect(c('La calidad del producto es mala').attribution).toBe('tienda')
    expect(c('Qué mal').attribution).toBe('no clara')
  })
  it('accionabilidad: con datos y pruebas, con datos o genérica; patrón y contacto previo', () => {
    expect(c('El pedido 123456 vino sin el aceite', { attachments: [{ type: 'photo', url: 'x' }] }).action).toBe('datos y pruebas')
    expect(c('El combo del sábado vino sin el aceite').action).toBe('datos sin pruebas')
    expect(c('Muy mal todo').action).toBe('genérica')
    expect(c('Otra vez me faltó el arroz').pattern).toBe(true)
    expect(c('Ya les escribí y no me resuelven').contacted).toBe(true)
  })
  it('prioridad: seguridad → gravedad → atribución → accionabilidad', () => {
    const items = ['Qué decepción', 'Me cobraron dos veces el combo', 'El queso llegó con moho', 'La entrega demoró bastante'].map((t) => ({ t, tag: c(t), impact: 0 }))
    expect(items.sort(comparePriority).map((x) => x.t)).toEqual(['El queso llegó con moho', 'Me cobraron dos veces el combo', 'La entrega demoró bastante', 'Qué decepción'])
  })
})

describe('Polaridad con comentarios reales (sorteos, saludos, nombres)', () => {
  const pol = (text: string) => finalize([{ id: 'x', authorName: 'Persona', text, platform: 'facebook' }], { platform: 'facebook' })[0]
  it('no son negativos: lamentos de sorteo, saludos, nombres que parecen precios y «hacer falta»', () => {
    for (const t of ['Nunca he tenido suerte en los sorteos pero aquí voy', 'Nunca me toca', 'Jamás he ganado nada, a ver si ahora', 'A mí jamás me ha tocado',
      'Buenas tarde a todos', 'Caro, canasta 24, caja verde', 'Me hacen falta las dos cajas', 'Que venga, que falta que hace'])
      expect(pol(t).sentiment, t).not.toBe('negativo')
  })
  it('siguen siendo negativas las quejas de precio y de entrega', () => {
    expect(pol('Bien caro que están las cosas y el envío lo cobran bien caro').sentiment).toBe('negativo')
    expect(pol('5 días de tardanza y la carne maloliente').sentiment).toBe('negativo')
    expect(classifyNegative({ text: '5 días de tardanza y la carne maloliente', attachments: [], reactions: 0, repliesCount: 0 }).safety).toBe('olor o sabor anormal')
  })
  it('«por falta de tiempo» no es un pedido incompleto', () => {
    expect(classifyNegative({ text: 'Es triste que por falta de tiempo o dinero no se pueda viajar', attachments: [], reactions: 0, repliesCount: 0 }).topics).not.toContain('entrega')
  })
})
