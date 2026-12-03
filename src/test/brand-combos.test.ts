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

describe('Combos de un competidor que solo entrega fuera del oriente', () => {
  it('un descuento no es el precio de un combo y «solo en La Habana» se detecta', async () => {
    const { combosOutsideEast } = await import('@/features/competition/combos')
    const home = ['Entrega Express en La Habana, Cienfuegos, Camaguey, Las Tunas, Holguin y Granma.', 'Entrega en 72 horas Combos de Comida con entrega en La Habana', 'Ahora tenemos combos de Alimentos disponibles en La Habana', 'Ver Combos',
      'Si compras del 1ro al 25 de diciembre usa el código CARGOXMAS y obtén $15 de Descuento + Una Recarga Gratis', 'Comprar Solo en órdenes mayores a $100'].join('\n')
    expect(extractCombos(home, 'https://cubancargos.com/')).toEqual([])
    expect(combosOutsideEast(home)).toBe(true)
    expect(combosOutsideEast('Por ahora tenemos catálogo activo en La Habana; el resto de provincias estarán disponibles próximamente.')).toBe(true)
    // la que entrega en el oriente no
    expect(combosOutsideEast('Combos de comida con entrega en La Habana, Holguín y Santiago de Cuba.')).toBe(false)
    expect(combosOutsideEast('Actualmente se hacen entregas de combos en las cinco provincias del Oriente.')).toBe(false)
  })
  it('en la comparativa no entran sus combos', async () => {
    const { buildCompetitionModel } = await import('@/features/competition/analyze')
    const { newCompetitor } = await import('@/features/competition/store')
    const bp = { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '' }
    const m = await buildCompetitionModel({ from: '2026-11-14', to: '2026-11-20', provinces: ['Holguín'], tids: [], brandProfile: bp, competitors: [
      newCompetitor('Cuban Cargo', { status: 'confirmado', provinces: ['Holguín'], combos: [{ name: 'Combo Cárnico', price: 60, currency: 'USD', weightLb: 0, items: [], perLb: null, bestSeller: false, url: 'https://cubancargos.com/combos', area: 'fuera' }] }),
    ] })
    expect(m.combos?.cheapest).toEqual([])
    expect(m.combos?.scope?.excluded).toEqual(['Cuban Cargo'])
    expect(m.combos?.reading.join(' ')).toMatch(/solo se entregan fuera del oriente/)
  })
})

describe('Precios en euros con la moneda delante (WooCommerce)', () => {
  it('«€ 77,69» es un precio y los combos de la sección «Combos de Comida» cuentan', async () => {
    const { pricesIn } = await import('@/features/competition/data')
    expect(pricesIn('€ 77,69')).toEqual([{ value: 77.69, currency: 'EUR', raw: '€ 77,69' }])
    expect(pricesIn('US$ 45')).toEqual([{ value: 45, currency: 'USD', raw: 'US$ 45' }])
    const text = ['Combos de Comida', 'Ver todo', '-4%', 'Combo Rutina Completa', '€ 77,69', '€ 81,05', '−', '+', 'Añadir', '-10%', 'Combo De todo un poco', '€ 56,73', '€ 63,06', 'Añadir',
      'Ofertas', 'Ver más →', '-26%', 'Caja de Cuartos Traseros de Pollo GOLD LEAF 4 Bolsas de 10Lb', '€ 35,25', '€ 47,80', 'Añadir'].join('\n')
    expect(extractCombos(text, 'https://esencialpack.com/').map((c) => [c.name, c.price, c.currency])).toEqual([['Combo Rutina Completa', 77.69, 'EUR'], ['Combo De todo un poco', 56.73, 'EUR']])
  })
})

describe('Tienda con el contenido de cada combo antes del precio (Cubakilos)', () => {
  it('no toma la etiqueta «cantidad» como combo y llega al precio aunque el combo tenga muchos productos', () => {
    const many = Array.from({ length: 16 }, (_, i) => `${i + 1} Lb de Producto ${i + 1}`)
    const text = ['Combos de comida para Cuba', 'Combos de alimentos', 'Combo Económico', '¿Qué lleva? Ocultar (2) 5 Lb de Pollo', '5 Lb de Arroz', '$ 43,89', 'Combo Económico cantidad', 'Añadir al carrito',
      'Combos de Comida · Combos mixtos', 'Combo Mixto 2', '¿Qué lleva? Ocultar (16) 1 Cartón de Huevos 30u', ...many, '$ 115,50', 'Combo Mixto 2 cantidad', 'Añadir al carrito',
      'Combo Despensa Familiar: Leche, 30 Huevos, Aceite, Frijoles, Pan, Salsa y Café', '¿Qué lleva? Ocultar (1) Leche en polvo 1 kg, 30 huevos', '$ 36,34', 'Combo Despensa Familiar: Leche, 30 Huevos, Aceite, Frijoles, Pan, Salsa y Café cantidad'].join('\n')
    expect(extractCombos(text, 'https://cubakilos.com/tienda/').map((c) => [c.name, c.price])).toEqual([['Combo Económico', 43.89], ['Combo Mixto 2', 115.5], ['Combo Despensa Familiar', 36.34]])
  })
})

describe('Páginas de combos de cada competidor', async () => {
  const { comboPagesOf, mergeCatalog } = await import('@/features/competition/websearch')
  it('encuentra las páginas de combos de su sitio y las añade a la ficha, con las del usuario primero', () => {
    const ps = [
      { url: 'https://cubakilos.com/', title: 'Inicio', text: 'Combos a Cuba' },
      { url: 'https://cubakilos.com/tienda/combos-comida-cuba/', title: 'Combos', text: '' },
      { url: 'https://cubakilos.com/tienda/', title: 'Tienda', text: 'Combo Económico\n5 Lb de Pollo\n$ 43,89\nCombo Necesario\n5 Lb de Arroz\n$ 43,89' },
      { url: 'https://cubakilos.com/contacto/', title: 'Contacto', text: 'Escríbenos' },
      { url: 'https://otrositio.com/combos/', title: 'Otro', text: '' },
    ]
    expect(comboPagesOf(ps, 'https://cubakilos.com/')).toEqual(['https://cubakilos.com/tienda/combos-comida-cuba/', 'https://cubakilos.com/tienda/'])
    const mine = { catalogUrls: ['https://cubakilos.com/mis-combos/'], manual: ['catalogUrls'] }
    expect(mergeCatalog(mine, ['https://www.cubakilos.com/mis-combos', 'https://cubakilos.com/tienda/'])).toEqual(['https://cubakilos.com/mis-combos/', 'https://cubakilos.com/tienda/'])
  })
})
