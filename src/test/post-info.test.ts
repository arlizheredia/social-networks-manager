/** Datos de la publicación leídos de la red para la lista de Comentarios: texto, autor y fecha. */
import { describe, expect, it } from 'vitest'
import { postInfoPatch, postNeedsInfo, postReader, POSTINFO_VERSION } from '@/features/comments/tracking'
import type { Post } from '@/features/comments/db'

const now = '2026-12-09T12:00:00.000Z'
const base = (x: Partial<Post> = {}): Post => ({ id: 'p1', url: 'https://www.facebook.com/x/posts/1', platform: 'facebook', name: '', title: '', author: '', addedAt: now, method: 'auto', notes: '', ...x })

describe('Datos de las publicaciones', () => {
  it('guarda texto, autor y fecha (no la imagen: la lista no la muestra) y cuándo se leyeron', () => {
    const p = postInfoPatch(base(), { title: 'Kanasta 24', description: '¡Nuevos combos!', author: 'Kanasta 24', image: 'https://scontent/x.jpg', date: '2026-12-04T10:00:00.000Z' }, now)
    expect(p).toMatchObject({ title: 'Kanasta 24', text: '¡Nuevos combos!', author: 'Kanasta 24', infoAt: now })
    expect(p.image).toBeUndefined()
    // la imagen que guardaban versiones anteriores se quita al volver a leerla
    const old = base({ image: 'data:image/jpeg;base64,x' })
    expect({ ...old, ...postInfoPatch(old, { description: 'x' }, now) }.image).toBeUndefined()
    expect(p.publishedAt).toBe('2026-12-04T10:00:00.000Z')
  })
  it('entiende las fechas relativas que muestra la red', () => {
    expect(postInfoPatch(base(), { date: 'Hace 5 d' }, now).publishedAt).toBe('2026-12-04T12:00:00.000Z')
    expect(postInfoPatch(base(), { date: 'ayer' }, now).publishedAt).toBe('2026-12-08T12:00:00.000Z')
    // fecha completa con hora: la «a» de «a las» no puede tomarse por años
    expect(postInfoPatch(base(), { date: '5 de diciembre de 2025 a las 10:30' }, now).publishedAt).toBe(new Date(2025, 11, 5, 10, 30).toISOString())
  })
  it('descarta fechas imposibles (una lectura equivocada no ordena mal la lista)', () => {
    expect(postInfoPatch(base(), { date: '0001-12-09T10:00:00.000Z' }, now).publishedAt).toBeUndefined()
  })
  it('no pisa el nombre del usuario ni borra lo que ya se sabía', () => {
    const p = postInfoPatch(base({ name: 'Mi nombre', title: 'Título guardado', author: 'Autor', image: 'https://x/1.jpg', publishedAt: '2026-11-01T10:00:00.000Z' }), { title: 'Otro título', description: '', author: '', image: '', date: '' }, now)
    expect(p.title).toBeUndefined()
    expect(p.text).toBeUndefined()
    expect(p.author).toBeUndefined()
    expect(p.image).toBeUndefined()
    expect(p.publishedAt).toBeUndefined()
    expect(p.infoAt).toBe(now)
  })
  it('al volver a leerla sustituye lo leído antes (podía ser de otra publicación) sin tocar el nombre', () => {
    const old = base({ name: 'Mi nombre', title: 'Otra', text: 'Todo lo ilegal…', author: 'Otro', image: 'data:image/jpeg;base64,x' })
    const p = { ...old, ...postInfoPatch(old, { title: 'Kanasta 24', description: '¡Nuevos combos!', author: '', image: '' }, now, true) }
    expect(p).toMatchObject({ name: 'Mi nombre', title: 'Kanasta 24', text: '¡Nuevos combos!', author: '' })
    expect(p.image).toBeUndefined()
  })
  it('con una extensión anterior que ya sabe leerlas se leen igual, y se releen una vez al actualizarla', () => {
    expect(postReader('2.7.13')).toBe('')
    expect(postReader('2.7.15')).toBe('2.7.15')
    expect(postReader('9.0.0')).toBe(POSTINFO_VERSION)
    const leida = base({ infoAt: now, infoVer: '2.7.15', deepAt: now, deepVer: '2.7.15' })
    expect(postNeedsInfo(leida, '2.7.15')).toBe(false)
    expect(postNeedsInfo(leida, POSTINFO_VERSION)).toBe(true)
  })
  it('ignora fechas que no se pueden leer', () => {
    expect(postInfoPatch(base(), { date: 'no es fecha' }, now).publishedAt).toBeUndefined()
  })
  it('sabe qué publicaciones faltan por leer (una sola vez por publicación)', () => {
    // nunca leída: hay que leer texto, autor, imagen y fecha
    expect(postNeedsInfo(base())).toBe(true)
    // con datos pero sin fecha: falta abrirla en profundidad
    expect(postNeedsInfo(base({ infoAt: now }))).toBe(true)
    // completa (fecha, descripción, autor e imagen): no se vuelve a leer
    const completa = { infoAt: now, infoVer: POSTINFO_VERSION, publishedAt: now, author: 'Kanasta 24', text: '¡Nuevos combos!' }
    expect(postNeedsInfo(base(completa))).toBe(false)
    // con fecha pero sin descripción, autor o imagen: se intenta una vez
    expect(postNeedsInfo(base({ infoAt: now, publishedAt: now }))).toBe(true)
    expect(postNeedsInfo(base({ infoAt: now, publishedAt: now, author: 'Kanasta 24' }))).toBe(true)
    expect(postNeedsInfo(base({ infoAt: now, firstCommentAt: now }))).toBe(true)
    // leída en profundidad con el lector actual: no se repite sola (se puede actualizar a mano)
    expect(postNeedsInfo(base({ infoAt: now, deepAt: now, deepVer: POSTINFO_VERSION, infoVer: POSTINFO_VERSION }))).toBe(false)
    expect(postNeedsInfo(base({ infoAt: now, publishedAt: now, deepAt: now, deepVer: POSTINFO_VERSION, infoVer: POSTINFO_VERSION }))).toBe(false)
    expect(postNeedsInfo(base({ infoTriedAt: now, deepAt: now, deepVer: POSTINFO_VERSION, infoVer: POSTINFO_VERSION }))).toBe(false)
    // una lectura de una versión anterior del lector se repite una vez (ahora trae más datos)
    expect(postNeedsInfo(base({ infoAt: now, deepAt: now }))).toBe(true)
    expect(postNeedsInfo(base({ infoAt: now, publishedAt: now, deepAt: now }))).toBe(true)
    expect(postNeedsInfo(base({ ...completa, deepAt: now }))).toBe(false)
    // leída con un lector anterior (podía tomar datos de otra publicación de la página): se vuelve a leer una vez
    expect(postNeedsInfo(base({ ...completa, infoVer: '2.7.14' }))).toBe(true)
    expect(postNeedsInfo(base({ ...completa, infoVer: undefined }))).toBe(true)
    // sin fecha y sin lectura profunda, aunque la lectura rápida se haya intentado
    expect(postNeedsInfo(base({ infoTriedAt: now }))).toBe(true)
    // una fecha del comentario más antiguo no sustituye al preview que nunca se leyó
    expect(postNeedsInfo(base({ firstCommentAt: now }))).toBe(true)
    // ocultas y páginas de opiniones no se leen
    expect(postNeedsInfo(base({ hidden: true }))).toBe(false)
    expect(postNeedsInfo({ ...base(), url: 'https://www.facebook.com/x/reviews' })).toBe(false)
  })
})
