import { describe, expect, it } from 'vitest'
import { paymentsIn } from '@/features/competition/data'

describe('Formas de pago', () => {
  it('reconoce Visa, American Express, Maestro, JCB y Discover', () => {
    expect(paymentsIn('Formas de pago aceptadas: Visa, American Express, Maestro, JCB, Discover.')).toEqual(['Visa', 'American Express', 'Maestro', 'JCB', 'Discover', 'Tarjeta'].filter((x) => x !== 'Tarjeta'))
    expect(paymentsIn('Pagos seguros con tarjeta\nMaestro y Discover')).toEqual(expect.arrayContaining(['Maestro', 'Discover', 'Tarjeta']))
  })
  it('«discover» o «maestro» sueltos no son formas de pago', () => {
    expect(paymentsIn('Discover our new combos for your family')).toEqual([])
    expect(paymentsIn('El maestro de cocina prepara el combo')).toEqual([])
  })
})

describe('Nombres de producto junto a los precios', () => {
  it('no corta palabras al principio y toma la línea anterior cuando el precio va solo', async () => {
    const { pricedItems } = await import('@/features/competition/data')
    const long = 'Bienvenidos a nuestra tienda online con envíos a toda Cuba y el mejor servicio, el Combo de Pollo y Arroz familiar sale a 25.99 USD'
    const [x] = pricedItems(long)
    expect(x.product).toBe('Combo de Pollo y Arroz familiar')
    // aunque sea largo, empieza en una palabra completa
    const txt = 'Bienvenidos a nuestra tienda online con envíos a toda Cuba y el mejor servicio el Combo de Pollo y Arroz familiar'
    const [y] = pricedItems(txt + ' sale a 25.99 USD')
    expect(txt.toLowerCase().split(/\s+/)).toContain(y.product.split(' ')[0].toLowerCase())
    expect(pricedItems('Paquete de Arroz 5 lb\n$9.99\nVER PRODUCTO\nCombo Pollo 10 lb\n24,99 €')).toEqual([
      { product: 'Paquete de Arroz 5 lb', price: 9.99, currency: 'USD' }, { product: 'Combo Pollo 10 lb', price: 24.99, currency: 'EUR' },
    ])
  })
})
