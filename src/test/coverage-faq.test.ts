import { describe, expect, it } from 'vitest'
import { coverageLists, profileFromSite } from '@/features/competition/brandsite'

// «Envíos y entregas» de las preguntas frecuentes de una tienda: provincias con su lista de municipios
const faq = `Envíos y entregas
¿A qué provincias entregan?
Actualmente se hacen entregas en las cinco provincias del Oriente:
Provincia Holguín
Municipios:
1. Moa
2. Sagua de Tánamo
3. Frank País
4. Mayarí
5. Cueto
6. Antilla
7. Báguano
8. Banes
9. Rafael Freyre
10. Gibara
11. Calixto García
12. Holguín
13. Cacocun
14. Urbano Noris
Provincia Las Tunas
Municipio:
1. Majibacoa
2. Manatí
3. Puerto Padre
4. Jesús Menéndez
5. Las Tunas
6. Jobabo
7. Colombia
Provincia Granma
Municipios:
1. Bayamo
2. Jiguaní
3. Guisa
4. Cauto Cristo
5. Yara
6. Manzanillo
Provincia Santiago de Cuba
Municipio:
1. Santiago de Cuba
2. Mella
3. San Luis
4. Songo la Maya
5. Contramaestre
6. Palma Soriano
7. II Frente
8. III Frente
9. Guamá
Provincia Guantánamo
Municipio:
1. Guantánamo
2. Manuel Támes
3. El Salvador
4. Caimanera
5. Niceto Pérez
Provincia Camaguey
Municipio: Guáimaro
¿Cuánto tarda en llegar un pedido?
El tiempo promedio de entrega es de 24 a 72hrs, dependiendo del destino.`

describe('Cobertura por provincia desde las preguntas frecuentes', () => {
  it('cuenta todos los municipios listados bajo cada provincia, con sus variantes', () => {
    const l = coverageLists(faq)
    expect(l.get('Holguín')).toHaveLength(14)
    expect(l.get('Las Tunas')).toHaveLength(7)
    expect(l.get('Granma')).toHaveLength(6)
    expect(l.get('Santiago de Cuba')).toEqual(expect.arrayContaining(['Mella', 'Segundo Frente', 'Tercer Frente', 'Songo-La Maya', 'Guamá']))
    expect(l.get('Santiago de Cuba')).toHaveLength(9)
    expect(l.get('Guantánamo')).toHaveLength(5)
  })
  it('con espacios de la página (&nbsp;) también', () => {
    const l = coverageLists(faq.replace(/Antilla/, 'Antilla&nbsp;').replace(/Municipios:/g, 'Municipios:&nbsp;').replace(/Holguín\n13/, 'Holguín&nbsp;\n13'))
    expect(l.get('Holguín')).toHaveLength(14)
  })
  it('la ficha de la marca tiene las cinco provincias del oriente y el plazo', () => {
    const p = profileFromSite([{ url: 'https://tienda.com/preguntas-frecuentes', title: 'Preguntas frecuentes', text: faq }])
    expect(Object.keys(p.coverage).sort()).toEqual(['Granma', 'Guantánamo', 'Holguín', 'Las Tunas', 'Santiago de Cuba'])
    expect(p.coverage['Holguín']).toMatch(/^14 municipios/)
    expect(p.deliveryHours).toBe(72)
  })
})
