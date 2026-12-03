import { describe, expect, it } from 'vitest'
import { influencerCollabs, type SocialPost } from '@/features/competition/social'
import type { Influencer } from '@/features/competition/influencers'

const inf = (x: Partial<Influencer>) => ({ id: x.handle, name: '', handle: '', network: 'instagram', url: 'https://instagram.com/' + x.handle, provinces: ['Holguín'], diaspora: false, followers: 12000, evidence: [], topics: [], kind: 'persona', risk: [], rivals: [], brandMention: false, score: 0, parts: {}, status: 'revisar', foundAt: 0, updatedAt: 0, ...x }) as Influencer
const post = (who: string, text: string): SocialPost => ({ url: 'https://www.instagram.com/p/abc', network: 'instagram', who, text, dynamics: [], reactions: 10, comments: 1, shares: null, views: null, reach: 12, source: 'perfil', at: 0 })

describe('Influencers que colaboran con la competencia', () => {
  const comps = [{ name: 'Cubakilos', aliases: [], status: 'confirmado' as const, socials: [{ network: 'instagram' as const, url: 'https://instagram.com/cubakilos', handle: 'cubakilos', followers: 1 }] }]
  it('los nombra una publicación del competidor o aparecen junto a él', () => {
    const r = influencerCollabs(comps, [
      inf({ name: 'Yuli Fit', handle: 'yuli.fit' }),
      inf({ name: 'Pepe Cocina', handle: 'pepecocina', rivals: ['Cubakilos'], evidence: [{ text: 'Pepe Cocina recomienda los combos de Cubakilos', url: 'https://example.com/a', source: 'google' }] }),
      inf({ name: 'Sin vínculo', handle: 'otra' }),
      inf({ name: 'Cubakilos', handle: 'cubakilos' }), // su propia cuenta no cuenta
    ], [post('Cubakilos', 'Gracias @yuli.fit por recibir nuestro combo')])
    expect(r.map((x) => x.name).sort()).toEqual(['Pepe Cocina', 'Yuli Fit'])
    expect(r.find((x) => x.name === 'Yuli Fit')).toMatchObject({ competitor: 'Cubakilos', evidenceUrl: 'https://www.instagram.com/p/abc' })
    expect(r.find((x) => x.name === 'Pepe Cocina')?.how).toMatch(/Aparece junto a Cubakilos/)
  })
})
