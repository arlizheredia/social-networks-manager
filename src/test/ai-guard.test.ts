import { describe, expect, it } from 'vitest'
import { aiTextProblem, checkAI, COMMERCE_TOPIC } from '@/features/ai/guard'

describe('Control de calidad de los textos de la IA', () => {
  it('descarta divagaciones, preguntas de examen, hablar de sí misma, inglés y repeticiones', () => {
    expect(aiTextProblem('Comenzemos con una pregunta y le damos tres opciones al inicio. ¿Cómo se hace pausando? A) Presso B) Teclado C) Ratón')).toBeTruthy()
    expect(aiTextProblem('Como modelo de lenguaje no puedo responder sobre la marca Kanasta24 ni sus combos.')).toBeTruthy()
    expect(aiTextProblem('Here is a summary of the brand and its products for the clients in Cuba.')).toBeTruthy()
    expect(aiTextProblem('Kanasta24 vende combos. Kanasta24 vende combos. Kanasta24 vende combos. Kanasta24 vende combos.')).toBeTruthy()
    expect(aiTextProblem('Aquí tienes el resumen: la tienda vende combos con entrega a domicilio.')).toBeTruthy()
  })
  it('exige que trate del tema, nombre lo que debe y salga de los datos', () => {
    const src = 'Kanasta24 combos de alimentos entrega a domicilio Holguín Granma pago con Zelle y tarjeta'
    expect(checkAI('Kanasta24 vende combos de alimentos con entrega a domicilio en Holguín y Granma, y acepta Zelle.', { source: src, mustInclude: ['Kanasta24'], topic: COMMERCE_TOPIC })).toMatch(/^Kanasta24/)
    expect(aiTextProblem('La empresa organiza viajes turísticos y excursiones por las montañas de Europa con guías.', { topic: COMMERCE_TOPIC })).toBe('no trata del tema')
    expect(aiTextProblem('Los combos de la tienda llegan rápido a todas las provincias del oriente.', { mustInclude: ['Kanasta24'] })).toBe('no nombra lo que debe')
    expect(aiTextProblem('Kanasta24 ofrece vuelos baratos, hoteles exclusivos y cruceros por el Caribe.', { source: src })).toBe('habla de cosas que no están en los datos')
  })
})
