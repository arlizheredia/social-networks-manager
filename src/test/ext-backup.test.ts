/**
 * Copias en la extensión (Chrome no las borra aunque borre los datos de la página): se guardan las 6 más recientes y
 * siempre la que tiene más datos; y lo que falta aquí frente a una copia.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { missingFrom } from '@/features/settings/snapshots'

const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a: string, b: string) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
function ext() {
  const store: Record<string, unknown> = {}
  const chrome = { storage: { local: {
    get: async (k: string) => ({ [k]: store[k] }), set: async (o: Record<string, unknown>) => { Object.assign(store, o) }, remove: async (ks: string[]) => { ks.forEach((k) => delete store[k]) },
  } } }
  const f = new Function('chrome', `${grab('const BK_KEEP', '/* Estado del modo IA')}\nreturn { backupSave, backupList, backupGet }`)(chrome) as {
    backupSave: (j: object) => Promise<{ ok: boolean }>; backupList: () => Promise<{ list: { at: number }[] }>; backupGet: (j: object) => Promise<{ ok: boolean; data?: unknown }> }
  return { ...f, store }
}

describe('Copias en la extensión', () => {
  it('guarda y devuelve la copia; conserva las 6 más recientes y siempre la que tiene más datos', async () => {
    const e = ext()
    await e.backupSave({ at: 1, counts: { informes: 9, influencers: 40 }, data: { a: 1 } })
    for (let i = 2; i <= 9; i++) await e.backupSave({ at: i, counts: { informes: 1 }, data: { a: i } })
    const ats = (await e.backupList()).list.map((m) => m.at)
    expect(ats).toEqual([9, 8, 7, 6, 5, 4, 1])
    expect(await e.backupGet({ at: 1 })).toEqual({ ok: true, data: { a: 1 } })
    expect((await e.backupGet({ at: 2 })).ok).toBe(false)
    expect(Object.keys(e.store).filter((k) => k.startsWith('bk:'))).toHaveLength(7)
  })
  it('lo que falta aquí frente a una copia', () => {
    const here = { difusiones: 3, grupos: 2, seguimientos: 1, publicaciones: 5, informes: 0, competidores: 17, influencers: 0 }
    expect(missingFrom(here, { informes: 4, competidores: 17, influencers: 38 })).toEqual([{ k: 'informes', copy: 4, here: 0 }, { k: 'influencers', copy: 38, here: 0 }])
  })
})
