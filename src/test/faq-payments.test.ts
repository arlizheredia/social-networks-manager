import { describe, expect, it } from 'vitest'
import { paymentsIn } from '@/features/competition/data'
import { infoPagesOf } from '@/features/competition/websearch'

describe('Preguntas frecuentes y moneda de pago', () => {
  it('reconoce la moneda en que se cobra (sin confundirla con precios en dólares)', () => {
    expect(paymentsIn('¿Qué tipos de monedas se aceptan en el proceso de compra? Los pagos se podrán realizar en Dólares USD.')).toContain('Pago en USD')
    expect(paymentsIn('Aceptamos pagos en euros con tarjeta')).toEqual(expect.arrayContaining(['Pago en EUR', 'Tarjeta']))
    expect(paymentsIn('Combo cárnico 45 USD. Combo básico 30 USD')).not.toContain('Pago en USD')
  })
  it('recuerda las páginas de preguntas frecuentes y de formas de pago del sitio', () => {
    const p = (url: string) => ({ url, title: '', text: '' })
    expect(infoPagesOf([p('https://tienda.com/'), p('https://tienda.com/preguntas-frecuentes/'), p('https://tienda.com/combos')])).toEqual(['https://tienda.com/preguntas-frecuentes/'])
    expect(infoPagesOf([p('https://tienda.com/formas-de-pago')], ['https://tienda.com/faq'])).toEqual(['https://tienda.com/faq', 'https://tienda.com/formas-de-pago'])
  })
})
