/** Dejar de seguir las publicaciones antiguas: su antigüedad y el ajuste (30 días por defecto, mínimo 10). */
import { describe, expect, it } from 'vitest'
import { postAgeDays, postDate, sortByPublished } from '@/features/comments/tracking'
import { getPrefs, maxAgeDays, setPrefs } from '@/features/comments/prefs'
import { fmtAgo } from '@/lib/util'

const ago = (d: number) => new Date(Date.now() - d * 864e5 - 3600_000).toISOString()

describe('Publicaciones antiguas en los seguimientos', () => {
  it('antigüedad: la fecha de publicación o, si no se sabe, la del comentario más antiguo', () => {
    expect(postAgeDays({ publishedAt: ago(45) }, [])).toBe(45)
    expect(postAgeDays({}, [{ createdAt: ago(3) }, { createdAt: ago(40) }, { createdAt: null }])).toBe(40)
    expect(postAgeDays({ publishedAt: 'no es fecha' }, [{ createdAt: ago(12) }])).toBe(12)
    expect(postAgeDays({}, [])).toBeNull()
    expect(postAgeDays({ firstCommentAt: ago(33) }, [])).toBe(33)
  })
  it('fecha de publicación: la de la red o, si no, la del comentario más antiguo', () => {
    const pub = ago(5), first = ago(9)
    expect(postDate({ publishedAt: pub })).toBe(Date.parse(pub))
    expect(postDate({ publishedAt: 'no es fecha', firstCommentAt: first })).toBe(Date.parse(first))
    expect(postDate({})).toBeNull()
  })
  it('lista ordenada de la más reciente a la más antigua; sin fecha, al final', () => {
    const p = (id: string, d?: number) => ({ id, publishedAt: d == null ? undefined : ago(d), addedAt: ago(100) })
    // sin fecha: se quedan al final, por cuándo se añadieron
    const l = sortByPublished([p('vieja', 20), p('sinFecha'), p('nueva', 2), p('media', 8)])
    expect(l.map((x) => x.id)).toEqual(['nueva', 'media', 'vieja', 'sinFecha'])
    expect(sortByPublished([p('a', 3)]).map((x) => x.id)).toEqual(['a'])
    expect(sortByPublished([])).toEqual([])
  })
  it('antigüedad en compacto: «Hace 5d», «Hace 3h»', () => {
    const now = Date.parse('2026-12-09T12:00:00Z')
    expect(fmtAgo(now - 30_000, now)).toBe('Hace un momento')
    expect(fmtAgo(now - 20 * 60_000, now)).toBe('Hace 20min')
    expect(fmtAgo(now - 3 * 3600_000, now)).toBe('Hace 3h')
    expect(fmtAgo(now - 5 * 864e5, now)).toBe('Hace 5d')
    expect(fmtAgo(now - 15 * 864e5, now)).toBe('Hace 2sem')
    expect(fmtAgo(now - 90 * 864e5, now)).toBe('Hace 3mes')
  })
  it('ajuste: 30 días por defecto, entre 10 y 365', () => {
    const ex = getPrefs().extract
    expect(ex.maxAgeDays).toBe(30)
    expect(maxAgeDays()).toBe(30)
    setPrefs({ extract: { ...ex, maxAgeDays: 5 } }); expect(maxAgeDays()).toBe(10)
    setPrefs({ extract: { ...ex, maxAgeDays: 60 } }); expect(maxAgeDays()).toBe(60)
    setPrefs({ extract: { ...ex, maxAgeDays: undefined as unknown as number } }); expect(maxAgeDays()).toBe(30)
    setPrefs({ extract: ex })
  })
})
