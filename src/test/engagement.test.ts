import { describe, expect, it } from 'vitest'
import { byEngagement, engagementTxt, type SocialPost } from '@/features/competition/social'

const p = (url: string, x: Partial<SocialPost>): SocialPost => ({ url, network: 'facebook', who: 'C', text: '', dynamics: [], reactions: null, comments: null, shares: null, views: null, reach: 0, source: 'perfil', at: 0, ...x })
describe('Publicaciones con más impacto', () => {
  it('primero las que combinan reacciones y comentarios, después la interacción, al final las reproducciones', () => {
    const list = [
      p('vistas', { views: 90000, reach: 90000 }), // muchas reproducciones, sin interacción
      p('solo-likes', { reactions: 900, comments: 0, reach: 900 }),
      p('combina', { reactions: 300, comments: 80, shares: 5, reach: 475 }),
      p('combina-poco', { reactions: 20, comments: 3, reach: 26 }),
    ]
    expect([...list].sort(byEngagement).map((x) => x.url)).toEqual(['combina', 'combina-poco', 'solo-likes', 'vistas'])
    expect(engagementTxt(list[2])).toBe('300 reacciones · 80 comentarios · 5 compartidos')
  })
})
