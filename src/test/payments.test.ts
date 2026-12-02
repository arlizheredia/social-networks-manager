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
