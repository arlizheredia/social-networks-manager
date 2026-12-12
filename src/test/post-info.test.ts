/** Datos de la publicación leídos de la red para la lista de Comentarios: título, texto y autor (la fecha la trae la extracción). */
import { describe, expect, it } from 'vitest'
import { postInfoPatch, postNeedsInfo, postReader, POSTINFO_VERSION } from '@/features/comments/tracking'
import type { Post } from '@/features/comments/db'

const now = '2026-12-09T12:00:00.000Z'
const base = (x: Partial<Post> = {}): Post => ({ id: 'p1', url: 'https://www.facebook.com/x/posts/1', platform: 'facebook', name: '', title: '', author: '', addedAt: now, method: 'auto', notes: '', ...x })

describe('Datos de las publicaciones', () => {
  it('guarda título, texto y autor y cuándo se leyeron; ni la imagen ni la fecha (la fecha la trae la extracción de comentarios)', () => {
    const p = postInfoPatch(base(), { title: 'Kanasta 24', description: '¡Nuevos combos!', author: 'Kanasta 24', image: 'https://scontent/x.jpg', date: '2026-12-04T10:00:00.000Z' }, now)
    expect(p).toMatchObject({ title: 'Kanasta 24', text: '¡Nuevos combos!', author: 'Kanasta 24', infoAt: now })
    expect(p.image).toBeUndefined()
    expect(p.publishedAt).toBeUndefined()
    // la imagen que guardaban versiones anteriores se quita al volver a leerla
    const old = base({ image: 'data:image/jpeg;base64,x' })
    expect({ ...old, ...postInfoPatch(old, { description: 'x' }, now) }.image).toBeUndefined()
  })
  it('no pisa el nombre del usuario ni borra lo que ya se sabía (tampoco la fecha de la extracción)', () => {
    const p = postInfoPatch(base({ name: 'Mi nombre', title: 'Título guardado', author: 'Autor', image: 'https://x/1.jpg', publishedAt: '2026-11-01T10:00:00.000Z' }), { title: 'Otro título', description: '', author: '', image: '', date: '2026-12-01' }, now)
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
    const leida = base({ infoAt: now, infoVer: '2.7.15' })
    expect(postNeedsInfo(leida, '2.7.15')).toBe(false)
    expect(postNeedsInfo(leida, POSTINFO_VERSION)).toBe(true)
  })
  it('cada publicación se lee una sola vez por lector, aunque no tenga fecha (no se abren pestañas para buscarla)', () => {
    expect(postNeedsInfo(base())).toBe(true)                                   // nunca leída
    expect(postNeedsInfo(base({ infoTriedAt: now }))).toBe(true)               // intentada con un lector anterior
    expect(postNeedsInfo(base({ infoAt: now, infoVer: POSTINFO_VERSION }))).toBe(false)          // sin fecha: no se repite
    expect(postNeedsInfo(base({ infoTriedAt: now, infoVer: POSTINFO_VERSION }))).toBe(false)     // falló: no se repite sola
    expect(postNeedsInfo(base({ infoAt: now, infoVer: '2.7.14', author: 'A', text: 'x' }))).toBe(true)  // lector anterior
    // ocultas y páginas de opiniones no se leen
    expect(postNeedsInfo(base({ hidden: true }))).toBe(false)
    expect(postNeedsInfo({ ...base(), url: 'https://www.facebook.com/x/reviews' })).toBe(false)
  })
})
