/** Dejar de seguir las publicaciones antiguas: su antigüedad y el ajuste (30 días por defecto, mínimo 10). */
import { describe, expect, it } from 'vitest'
import { postAgeDays } from '@/features/comments/tracking'
import { getPrefs, maxAgeDays, setPrefs } from '@/features/comments/prefs'

const ago = (d: number) => new Date(Date.now() - d * 864e5 - 3600_000).toISOString()

describe('Publicaciones antiguas en los seguimientos', () => {
  it('antigüedad: la fecha de publicación o, si no se sabe, la del comentario más antiguo', () => {
    expect(postAgeDays({ publishedAt: ago(45) }, [])).toBe(45)
    expect(postAgeDays({}, [{ createdAt: ago(3) }, { createdAt: ago(40) }, { createdAt: null }])).toBe(40)
    expect(postAgeDays({ publishedAt: 'no es fecha' }, [{ createdAt: ago(12) }])).toBe(12)
    expect(postAgeDays({}, [])).toBeNull()
    expect(postAgeDays({ firstCommentAt: ago(33) }, [])).toBe(33)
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
