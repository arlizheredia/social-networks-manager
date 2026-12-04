import { describe, expect, it, vi } from 'vitest'

vi.mock('idb-keyval', () => ({ createStore: () => 's', get: async () => undefined, set: async () => {}, del: async () => {}, entries: async () => [], clear: async () => {}, keys: async () => [], getMany: async () => [], setMany: async () => {} }))
vi.mock('@/lib/idbStore', async (orig) => ({ ...(await orig<object>()), createStore: () => 's' }))
const tables: Record<string, Map<string, any>> = { posts: new Map(), trackings: new Map() }
vi.mock('@/features/comments/db', async (orig) => {
  const a = await orig<typeof import('@/features/comments/db')>()
  return { ...a, DB: { ...a.DB,
    all: async (t: string) => [...(tables[t] || new Map()).values()].map((x) => structuredClone(x)),
    put: async (t: string, v: any) => { tables[t].set(v.id, structuredClone(v)) },
    del: async (t: string, k: string) => { tables[t].delete(k) },
    pc: async (pid: string) => ({ postId: pid, comments: [], updatedAt: '2026-12-01T10:00:00Z', ...(pid === 'p1' ? { url: 'https://www.facebook.com/holguinenfotos/posts/1', title: 'Holguín en Fotos en la calle' } : {}) }),
    resultsOfRaw: async () => [], backfillExtractedAt: async () => {} } }
})

describe('Publicaciones de los seguimientos', () => {
  it('las que faltan se reconstruyen con lo guardado de sus comentarios; eliminar una usada solo la oculta', async () => {
    tables.trackings.set('t1', { id: 't1', name: 'S', date: '2026-12-01', createdAt: '', status: 'done', postIds: ['p1', 'p2'], items: {}, fbOrder: 'all', fbLimit: 0 })
    tables.posts.set('p2', { id: 'p2', url: 'https://www.facebook.com/x/posts/2', platform: 'facebook', name: 'Dos', title: '', author: '', addedAt: '', method: 'extension', notes: '' })
    const { loadTR, useTR, deletePosts } = await import('@/features/comments/tracking')
    await loadTR()
    const p1 = useTR.getState().posts.find((p) => p.id === 'p1')!
    expect(p1).toMatchObject({ url: 'https://www.facebook.com/holguinenfotos/posts/1', title: 'Holguín en Fotos en la calle', platform: 'facebook' })
    expect(tables.posts.has('p1')).toBe(true)
    // quitar de la lista una publicación que está en un seguimiento: se oculta, no se borra
    await deletePosts(['p2'])
    expect(tables.posts.get('p2').hidden).toBe(true)
    expect(useTR.getState().posts.find((p) => p.id === 'p2')?.hidden).toBe(true)
  })
})
