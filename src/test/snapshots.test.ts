import { describe, expect, it, vi } from 'vitest'

const mem = new Map<string, unknown>()
vi.mock('idb-keyval', () => ({ createStore: () => 's', get: async (k: string) => structuredClone(mem.get(k)), set: async (k: string, v: unknown) => { mem.set(k, structuredClone(v)) }, del: async (k: string) => { mem.delete(k) }, keys: async () => [...mem.keys()], entries: async () => [...mem.entries()], clear: async () => mem.clear(), getMany: async () => [], setMany: async () => {} }))
vi.mock('@/lib/idbStore', async (orig) => ({ ...(await orig<object>()), createStore: () => 's' }))
vi.mock('@/features/comments/db', async (orig) => { const a = await orig<typeof import('@/features/comments/db')>(); return { ...a, DB: { ...a.DB, exportAll: async () => ({ posts: [], trackings: [], results: [], pcomments: [] }), get: async () => undefined, put: async () => {} } } })
vi.mock('@/lib/lazyStorage', async (orig) => ({ ...(await orig<object>()), storageReady: () => true }))

describe('Copias automáticas', () => {
  it('guardan todo y restaurar solo añade lo que falta (sin límite de difusiones, sin pisar lo actual)', async () => {
    const { setPub, getPub } = await import('@/features/publisher/store')
    const { takeSnapshot, listSnapshots, restoreSnapshot } = await import('@/features/settings/snapshots')
    const H = (id: string, date: number, n = 'Antes') => ({ id, date, url: '', text: n, mediaCount: 0, appendUrl: false, ack: false, items: [{ gid: 'g', name: 'G', url: 'https://www.facebook.com/groups/g/', notes: '', status: 'done', at: date }] })
    // 350 difusiones: antes se conservaban solo 300
    setPub({ history: Array.from({ length: 350 }, (_, i) => H('h' + i, 1000 + i)) as never })
    const m = await takeSnapshot()
    expect(m?.counts.difusiones).toBe(350)
    expect((await listSnapshots())[0].key).toBe(m!.key)
    // se pierden difusiones y una cambia después de la copia
    setPub({ history: [H('h0', 1000, 'Cambiada después')] as never })
    await restoreSnapshot(m!.key)
    const h = getPub().history
    expect(h).toHaveLength(350)
    expect(h.find((x) => x.id === 'h0')!.text).toBe('Cambiada después') // lo actual no se pisa
  })
})
