/**
 * Quienes ya colaboran con la marca (los menciona o etiqueta en sus publicaciones) entran como influencers con la
 * provincia de la publicación, aunque sean un negocio o su perfil no diga la provincia; no cuentan como de la competencia.
 */
import { describe, expect, it } from 'vitest'
import { candidatesFromRivals, rejectReason, withBrand } from '@/features/competition/influencers'
import { setPrefs, getPrefs } from '@/features/comments/prefs'
import { newCompetitor, useCompetition } from '@/features/competition/store'

const post = (who: string, account: string, text: string, mentions: string[]) => ({ url: `https://www.instagram.com/p/${who}${mentions[0]}/`, network: 'instagram' as const, who, account, text, dynamics: [], reactions: 10, comments: 2, shares: 0, views: null, reach: 14, source: 'perfil' as const, at: Date.now(), mentions })

describe('Colaboradores de la marca', () => {
  it('Joiker Fashion (Santiago de Cuba) y la cuenta de Guantánamo: colaboran con Kanasta24', () => {
    setPrefs({ report: { ...getPrefs().report, client: 'Kanasta24', terms: 'Kanasta24' } })
    useCompetition.setState({
      brand: { coverage: {}, payments: [], deliveryHours: 0, publicPrices: false, reviews: '', socials: [{ network: 'instagram', handle: 'kanasta24', url: 'https://www.instagram.com/kanasta24/' }] } as never,
      competitors: [newCompetitor('Fagales Market', { socials: [{ network: 'instagram', handle: 'fagales', url: 'https://www.instagram.com/fagales/' }] as never })],
      socialPosts: { at: Date.now(), posts: [
        post('Kanasta24', 'kanasta24', 'Hoy con @joikerfashion en Santiago de Cuba: combos para toda la familia 🎁', ['joikerfashion']),
        post('Kanasta24', 'kanasta24', 'Nuestra embajadora @y_quien_te_dice_a_ti recibió su combo en Guantánamo', ['y_quien_te_dice_a_ti']),
        post('Fagales Market', 'fagales', 'Gracias @otra_creadora por la reseña', ['otra_creadora']),
      ] },
    } as never)
    const xs = candidatesFromRivals({ rivals: ['Fagales Market'], brand: 'Kanasta24' })
    const j = xs.find((x) => x.handle === 'joikerfashion')!, h = xs.find((x) => x.handle === 'y_quien_te_dice_a_ti')!, o = xs.find((x) => x.handle === 'otra_creadora')!
    expect(withBrand(j) && withBrand(h)).toBe(true)
    expect(j.provinces).toEqual(['Santiago de Cuba'])
    expect(h.provinces).toEqual(['Guantánamo'])
    expect(j.rivals).toEqual([])
    expect(rejectReason({ ...j, kind: 'negocio' })).toBe('')
    expect(rejectReason({ ...h, provinces: [] })).toBe('')
    expect(withBrand(o)).toBe(false)
    expect(o.rivals).toEqual(['Fagales Market'])
  })
})
