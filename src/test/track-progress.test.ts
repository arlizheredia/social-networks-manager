/** Progreso de un seguimiento: lo extraído en la vuelta actual, también mientras una publicación está en curso. */
import { describe, expect, it } from 'vitest'
import { trackProgress } from '@/features/comments/tracking'
import type { Tracking } from '@/features/comments/db'

const t = (items: Tracking['items']): Tracking => ({ id: 'T', name: 'T', createdAt: '', status: 'running', date: '2026-12-15', postIds: Object.keys(items), items, fbOrder: 'all', fbLimit: 1500 } as Tracking)

describe('Progreso del seguimiento', () => {
  it('suma lo leído de las terminadas en esta vuelta y lo que lleva la que está en curso', () => {
    const pr = trackProgress(t({
      a: { status: 'done', count: 900, saved: 900, read: 120, newCount: 15 },
      b: { status: 'running', count: 340, saved: 1000 },
      c: { status: 'pending', count: 0 },
    }))
    expect(pr.roundRead).toBe(460)
    expect(pr.roundNew).toBe(15)
  })
  it('la primera vez, sin nada guardado, cuenta los que van llegando', () => {
    const pr = trackProgress(t({ a: { status: 'running', count: 75 }, b: { status: 'pending', count: 0 } }))
    expect(pr.roundRead).toBe(75)
    expect(pr.comments).toBe(75)
  })
})
