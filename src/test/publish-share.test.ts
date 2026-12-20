/** Difundir compartiendo la publicación: cuándo se usa y cuándo se escribe en el grupo. */
import { beforeEach, describe, expect, it } from 'vitest'
import { viaShare } from '@/features/publisher/run'
import { humanTimes } from '@/features/publisher/logic'
import { cleanSettings, DEF_SETTINGS, getPub, setPub } from '@/features/publisher/store'
import type { HistoryEntry } from '@/features/publisher/types'

const entry = (url: string): HistoryEntry => ({ id: 'h', date: 0, url, text: 'Hola', mediaCount: 0, appendUrl: false, ack: false, items: [] })
const POST = 'https://www.facebook.com/share/p/1AD5Fwfkex/'
beforeEach(() => setPub({ settings: { ...DEF_SETTINGS } }))

describe('Difundir compartiendo', () => {
  it('es lo predeterminado y se puede cambiar', () => {
    expect(DEF_SETTINGS.autoVia).toBe('share')
    expect(cleanSettings({ autoVia: 'group' }).autoVia).toBe('group')
    expect(cleanSettings({ autoVia: 'x' }).autoVia).toBe('share')
  })
  it('comparte una publicación de Facebook sin archivos con la extensión al día', () => {
    expect(viaShare(entry(POST), false, '2.7.27')).toBe(true)
    expect(viaShare(entry('https://www.facebook.com/kanasta24/posts/pfbid0abc'), false, '2.8.0')).toBe(true)
    expect(viaShare(entry('https://www.facebook.com/reel/123'), false, '2.7.27')).toBe(true)
  })
  it('escribe en el grupo si hay archivos, no hay publicación, la extensión es antigua o se eligió así', () => {
    expect(viaShare(entry(POST), true, '2.7.27')).toBe(false)
    expect(viaShare(entry(''), false, '2.7.27')).toBe(false)
    expect(viaShare(entry('https://kanasta24.com/oferta'), false, '2.7.27')).toBe(false)
    expect(viaShare(entry('https://www.facebook.com/kanasta24'), false, '2.7.27')).toBe(false)
    expect(viaShare(entry('https://www.facebook.com/groups/compras/'), false, '2.7.27')).toBe(false)
    expect(viaShare(entry(POST), false, '2.7.26')).toBe(false)
    setPub({ settings: { ...getPub().settings, autoVia: 'group' } })
    expect(viaShare(entry(POST), false, '2.7.27')).toBe(false)
  })
  it('al compartir, la espera antes de empezar es corta (1–2,5 s)', () => {
    for (let i = 0; i < 30; i++) {
      const s = humanTimes(1000 + i, true).dwell, g = humanTimes(1000 + i).dwell
      expect(s).toBeGreaterThanOrEqual(1000); expect(s).toBeLessThanOrEqual(2500); expect(g).toBeGreaterThanOrEqual(2500); expect(g).toBeLessThanOrEqual(6000)
    }
  })
})
