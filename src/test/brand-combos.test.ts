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

describe('Página de combos con productos sin la palabra «combo»', () => {
  it('cuenta también cajas y cestas, y marca los que no son de comida', async () => {
    const { isFoodCombo } = await import('@/features/competition/combos')
    const text = ['Combo Alimenticio Rápido', '45.99', 'USD', 'Add', 'Combo Aseo Básico', '50.99', 'USD', 'Add', 'Mini Combos Cuidado Masculino', '25.00', 'USD', 'Add',
      'Caja Sorpresa K24', '43.99', 'USD', 'Add', 'Cesta Navideña', '76.99', 'USD', 'Add', 'RESTAURAR FILTROS'].join('\n')
    const cs = extractCombos(text, 'https://www.kanasta24.com/shop/category/combos-25')
    expect(cs.map((c) => c.name)).toEqual(['Combo Alimenticio Rápido', 'Combo Aseo Básico', 'Mini Combos Cuidado Masculino', 'Caja Sorpresa K24', 'Cesta Navideña'])
    expect(cs.filter((c) => !isFoodCombo(c)).map((c) => c.name)).toEqual(['Combo Aseo Básico', 'Mini Combos Cuidado Masculino'])
  })
})
