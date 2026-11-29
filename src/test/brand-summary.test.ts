import { describe, expect, it } from 'vitest'
import { brandSummary, plausibleBrandSummary } from '@/features/competition/brandsite'

const SRC = 'Kanasta24. Combos de alimentos con entrega a domicilio en Holguín, Granma y Santiago de Cuba. Paga con Zelle, PayPal o tarjeta. Entregas en 24 a 72 horas.'

describe('Resumen de la marca según su sitio', () => {
  it('descarta lo que la IA inventa y no tiene que ver con la marca', () => {
    const bad = 'Comenzemos con una pregunta y le damos tres opciones al inicio, cada una permitiendo tres respuestas, con la opción correcta apareciendo primero. ¿Cómo se hace pausando? A) Presso B) Teclado C) Entendería que esta es una pregunta sobre la clave de una marca (la marca que contiene la palabra "pausa",'
    expect(plausibleBrandSummary(bad)).toBe(false)
    expect(plausibleBrandSummary(bad, SRC)).toBe(false)
    expect(brandSummary(bad)).toBe('')
  })
  it('acepta un resumen que habla de lo que ofrece la marca', () => {
    const good = 'Kanasta24 vende combos de alimentos con entrega a domicilio en Holguín, Granma y Santiago de Cuba, y acepta pagos con Zelle, PayPal o tarjeta.'
    expect(plausibleBrandSummary(good, SRC)).toBe(true)
    expect(brandSummary(good)).toBe(good)
  })
  it('descarta un resumen con palabras que no están en lo leído', () => {
    expect(plausibleBrandSummary('Kanasta24 ofrece vuelos baratos, hoteles exclusivos y cruceros con entrega inmediata de boletos.', SRC)).toBe(false)
  })
})
