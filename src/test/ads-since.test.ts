import { describe, expect, it } from 'vitest'
import { parseAdLibrary } from '@/features/competition/adsTelegram'

const ad = (dateLine: string) => ['Activo', 'Identificador de la biblioteca: 123', dateLine, 'Plataformas', 'Ver detalles del anuncio', 'Cubakilos', 'Publicidad', 'Envía tu caja de España a Cuba'].join('\n')

describe('Biblioteca de anuncios: desde cuándo circula', () => {
  it('reconoce las distintas formas en que Meta escribe la fecha', () => {
    for (const [line, want] of [
      ['Comenzó a circular el 12 nov 2026', '12 nov 2026'],
      ['Comenzó a circularse el 3 de octubre de 2026', '3 de octubre de 2026'],
      ['En circulación desde el 5 sept 2026', '5 sept 2026'],
      ['Started running on Nov 12, 2026', 'Nov 12, 2026'],
      ['12 nov 2026 - 20 nov 2026', '12 nov 2026'],
    ]) expect(parseAdLibrary(ad(line)).ads[0]?.start, line).toBe(want)
  })
})
