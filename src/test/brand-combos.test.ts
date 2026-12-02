import { describe, expect, it } from 'vitest'
import { extractCombos, validCombo } from '@/features/competition/combos'

// página de combos de una tienda (Odoo): nombre, precio y moneda en líneas separadas
const page = ['RESTAURAR FILTROS', 'Combo Mi Pequeña', '54.99', 'USD', '54.99', 'USD', 'Add', '−', '+', 'Combo Básico Mi Pequeño', '49.99', 'USD', '49.99', 'USD', 'Add',
  'Combo Anticipa la Navidad', '81.99', 'USD', 'Add', 'Combo Alimenticio Rápido', '45.99', 'USD', 'Add'].join('\n')

describe('Combos de la página de combos del sitio de la marca', () => {
  it('en la página de combos cuentan todos, aunque el nombre no diga de qué son', () => {
    const cs = extractCombos(page, 'https://www.kanasta24.com/shop/category/combos-25')
    expect(cs.map((c) => [c.name, c.price])).toEqual([['Combo Mi Pequeña', 54.99], ['Combo Básico Mi Pequeño', 49.99], ['Combo Anticipa la Navidad', 81.99], ['Combo Alimenticio Rápido', 45.99]])
    expect(cs.every(validCombo)).toBe(true)
  })
  it('fuera de una página de combos se sigue exigiendo que sea de comida', () => {
    expect(extractCombos(page, 'https://www.kanasta24.com/').map((c) => c.name)).toEqual(['Combo Alimenticio Rápido'])
  })
})
