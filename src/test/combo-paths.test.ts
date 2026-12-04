import { describe, expect, it } from 'vitest'
import { COMBO_PATHS, isComboPage } from '@/features/competition/websearch'

describe('Página de combos por sus direcciones habituales', () => {
  it('prueba …/combos/, …/combos-comida-cuba/, …/combos-comida/ y otras', () => {
    for (const p of ['/combos/', '/combos-comida-cuba/', '/combos-comida/', '/combos-alimentos/', '/collections/combos', '/shop/category/combos']) expect(COMBO_PATHS).toContain(p)
  })
  it('acepta la página con combos con precio y rechaza «no encontrada»', () => {
    expect(isComboPage({ url: 'https://tienda.com/combos-comida-cuba/', title: 'Combos de comida a Cuba', text: 'Combo cárnico\n$45.00\nCombo básico\n$30.00\nAñadir al carrito' })).toBe(true)
    expect(isComboPage({ url: 'https://tienda.com/combos/', title: 'Página no encontrada', text: 'Error 404: la página que buscas no existe. Combos' })).toBe(false)
    expect(isComboPage({ url: 'https://tienda.com/combos/', title: 'Inicio', text: 'Bienvenido a nuestra tienda' })).toBe(false)
  })
})
