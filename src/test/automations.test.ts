/** Automatizaciones: qué comentarios activan, cuál responde y qué comentarios cuentan (solo los de clientes). */
import { beforeEach, describe, expect, it } from 'vitest'
import { customerItems, measure, parseKeywords, pctTxt, tryComment, type RawItem } from '@/features/comments/auto/measure'
import { exportAutos, importAutos, metaName, nextCode, restoreAutos, saveAuto, setStatus, useAutos } from '@/features/comments/auto/store'
import type { Automation } from '@/features/comments/auto/types'
import type { RawComment } from '@/features/comments/types'

// fichas de prueba (las reales son internas y no van en el repositorio)
const mk = (code: string, name: string, x: Partial<Automation> = {}): Automation => ({
  id: 'ini-' + code, code, name, priority: 'Media', status: 'propuesta', purpose: '', importance: '', scope: 'todas', keywords: ['x'], publicReply: '', privateReply: '', notes: '', measure: '', origin: 'inicial', ...x,
})
const SEED = [mk('K24-07', 'Sorteos'), mk('K24-10', 'Saludos'), mk('K24-03', 'Municipios', { general: true }), mk('K24-15', 'Gracias', { general: true })]

let seq = 0
const c = (text: string, x: Partial<RawComment> = {}, postId = 'p1', postAuthor = 'Colaborador Uno'): RawItem => ({ c: { id: 'c' + ++seq, authorName: 'Ana Pérez', text, createdAt: '2026-11-25T12:00:00Z', ...x }, postId, postAuthor })
const auto = (code: string, keywords: string[], x: Partial<Automation> = {}): Automation => ({ ...SEED[0], id: code, code, keywords, scope: 'todas', ...x })
const items = (...r: RawItem[]) => customerItems(r, []).items

beforeEach(() => useAutos.setState({ list: SEED, raffles: {} }))

describe('Solo cuentan los comentarios de clientes', () => {
  it('fuera la marca, su equipo, los autores de las publicaciones, los repetidos y los vacíos', () => {
    const firma = 'Ana, el equipo de Kanasta24 te agradece 🧡'
    const { items: ok, excluded } = customerItems([
      c('Gracias por escribir', { authorName: 'Kanasta 24' }), c(firma, { authorName: 'Persona Del Equipo' }), c(firma, { authorName: 'Persona Del Equipo' }), c('Hola', { authorName: 'Persona Del Equipo' }),
      c('Miren mi video', { authorName: 'Colaborador Uno' }), c('Otro', { authorName: 'Luis', badges: ['Autor de la publicación'] }), c('De equipo', { authorName: 'Marta' }),
      c('Quiero el combo', { id: 'rep' }), c('Quiero el combo', { id: 'rep' }), c(''),
    ], [{ name: 'Marta' }])
    expect(ok.map((x) => x.text)).toEqual(['Quiero el combo'])
    expect(excluded).toMatchObject({ brand: 5, postAuthor: 2, duplicate: 1, empty: 1 })
  })
  it('un cliente que copia la firma una vez sigue contando', () => {
    expect(items(c('el equipo de kanasta24 te agradece jaja'))).toHaveLength(1)
  })
  it('las etiquetas de amigos y los emojis no necesitan respuesta', () => {
    const need = (t: string, m: string[] = []) => items(c(t, { mentions: m }))[0].needs
    expect(need('Marlon Martínez Vinent 💚')).toBe(false)
    expect(need('🧡💚')).toBe(false)
    expect(need('@ana.perez', ['@ana.perez'])).toBe(false)
    expect(need('Muchas Gracias')).toBe(true)
    expect(need('quiero participar')).toBe(true)
    expect(need('Santiago De Cuba')).toBe(true)
  })
})

describe('Activación y medición', () => {
  it('la palabra debe aparecer entera, sin distinguir tildes, mayúsculas ni signos', () => {
    const a = [auto('K24-15', ['gas', 'cuánto cuesta'])]
    expect(tryComment('¿Tienen GAS?', a)).toHaveLength(1)
    expect(tryComment('cuanto   cuesta!!', a)).toHaveLength(1)
    expect(tryComment('los gastos de envío', a)).toHaveLength(0)
  })
  it('responde solo la primera en el orden; los solapes no se cuentan dos veces', () => {
    const m = measure(items(c('precio del gas'), c('precio'), c('nada')), [auto('A', ['gas']), auto('B', ['precio'])], {})
    expect(m).toMatchObject({ total: 3, covered: 2, multi: 1 })
    expect(m.by.get('A')!.answered).toHaveLength(1)
    expect(m.by.get('B')!).toMatchObject({ overlaps: [{ id: 'A', n: 1 }] })
    expect(m.by.get('B')!.matched).toHaveLength(2)
    expect(m.by.get('B')!.answered).toHaveLength(1)
    expect(m.uncovered.map((x) => x.text)).toEqual(['nada'])
  })
  it('los sorteos separan abierto y cerrado por la fecha de cierre', () => {
    const list = items(c('participo', {}, 's1'), c('participo', { createdAt: '2026-11-30T12:00:00Z' }, 's1'), c('participo', {}, 'p1'))
    const open = auto('O', ['participo'], { scope: 'sorteos-abiertos' }), closed = auto('C', ['participo'], { scope: 'sorteos-cerrados' })
    const run = (r: object) => { const m = measure(list, [open, closed], { s1: { on: true, ...r } }); return [m.by.get('O')!.answered.length, m.by.get('C')!.answered.length] }
    expect(run({ closed: '2026-11-27' })).toEqual([1, 1])
    expect(run({})).toEqual([2, 0])
  })
  it('señala las quejas que respondería por error', () => {
    const m = measure(items(c('mi gas no ha llegado')), [auto('A', ['gas'])], {})
    expect(m.complaints).toBe(1)
    expect(m.by.get('A')!.complaints).toHaveLength(1)
  })
  it('lee las palabras clave del editor y conserva las versiones con y sin tilde', () => {
    expect(parseKeywords(' holguín, holguin\nHolguín;  , 🧡')).toEqual(['holguín', 'holguin'])
  })
})

describe('Fichas', () => {
  it('importa un archivo en su orden, sin repetir códigos ni aceptar datos que no lo son', () => {
    useAutos.setState({ list: [] })
    const text = JSON.stringify({ list: [...SEED, SEED[0], { code: 'otra cosa' }, null, { code: 'K24-20', name: 'Mínima', status: 'rara', keywords: ['a', 3] }] })
    expect(importAutos(text)).toEqual({ added: 5, updated: 0, kept: 0 })
    const { list } = useAutos.getState()
    expect(list.map((a) => a.code)).toEqual(['K24-07', 'K24-10', 'K24-03', 'K24-15', 'K24-20'])
    expect(list[4]).toMatchObject({ status: 'propuesta', scope: 'todas', keywords: ['a'] })
    expect(() => importAutos('{}')).toThrow(/no contiene/)
    expect(() => importAutos('hola')).toThrow(/JSON/)
  })
  it('al volver a importar respeta lo editado aquí; lo exportado se puede importar', () => {
    saveAuto({ ...SEED[0], name: 'Mía' })
    expect(importAutos(JSON.stringify(SEED))).toEqual({ added: 0, updated: 3, kept: 1 })
    expect(useAutos.getState().list[0].name).toBe('Mía')
    const saved = exportAutos(), before = useAutos.getState().list
    useAutos.setState({ list: [] })
    importAutos(saved)
    expect(useAutos.getState().list).toEqual(JSON.parse(JSON.stringify(before)))
  })
  it('código siguiente y nombre para Meta según la convención', () => {
    expect(nextCode(SEED)).toBe('K24-16')
    expect(metaName({ code: 'K24-05', name: 'Camagüey (Guáimaro)' })).toBe('K24-05-camaguey')
  })
  it('una nueva queda detrás de las concretas y delante de las generales', () => {
    saveAuto({ ...SEED[0], id: 'nueva', code: 'K24-16' })
    const codes = useAutos.getState().list.map((a) => a.code)
    expect(codes.indexOf('K24-16')).toBeGreaterThan(codes.indexOf('K24-10'))
    expect(codes.indexOf('K24-16')).toBeLessThan(codes.indexOf('K24-03'))
    expect([pctTxt(1, 2689), pctTxt(0, 2689), pctTxt(560, 2689)]).toEqual(['<0,1 %', '0 %', '20,8 %'])
  })
  it('editar una aprobada la devuelve a prueba', () => {
    const id = SEED[0].id
    setStatus(id, 'aprobada')
    expect(useAutos.getState().list[0]).toMatchObject({ status: 'aprobada' })
    saveAuto({ ...useAutos.getState().list[0], name: 'Otro' })
    expect(useAutos.getState().list[0]).toMatchObject({ status: 'prueba', name: 'Otro', approvedAt: undefined })
  })
  it('al restaurar una copia recupera lo editado y lo creado, sin pisar lo que se cambió aquí', () => {
    const [a, b] = SEED
    saveAuto({ ...b, name: 'Editada aquí' })
    restoreAutos({ list: [{ ...a, name: 'De la copia', updatedAt: 'x' }, { ...b, name: 'Vieja', updatedAt: 'x' }, { ...a, id: 'mia', code: 'K24-16' }], raffles: { s1: { on: true } } })
    const s = useAutos.getState()
    expect(s.list.find((x) => x.id === a.id)!.name).toBe('De la copia')
    expect(s.list.find((x) => x.id === b.id)!.name).toBe('Editada aquí')
    expect(s.list.some((x) => x.id === 'mia')).toBe(true)
    expect(s.raffles.s1.on).toBe(true)
  })
})
