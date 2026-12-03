import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { CompDashboard } from '@/features/competition/Dashboard'
import type { CompModel } from '@/features/competition/analyze'

const study = {
  sources: { search: 0, tracked: 0, profiles: 4, accounts: 2 },
  dynamics: [{ key: 'video', label: 'Vídeos y reels', posts: 3, avgReach: 1200, maxReach: 3000, idea: '', examples: [] }],
  top: [{ who: 'Cubakilos', network: 'tiktok', url: 'https://www.tiktok.com/@cubakilos/video/1', reach: 3000, metrics: '3 K reproducciones', dynamics: ['Vídeos y reels'], text: 'combo' }],
  byCompetitor: [{ name: 'Cubakilos', profiles: [{ network: 'tiktok', url: 'https://www.tiktok.com/@cubakilos', followers: 15400 }, { network: 'facebook', url: 'https://facebook.com/cubakilos', followers: null }],
    content: { posts: 3, networks: ['TikTok'], dynamics: [], best: { url: 'https://www.tiktok.com/@cubakilos/video/1', reach: 3000, text: 'combo' }, top: [], bestDynamic: { label: 'Vídeos y reels', avgReach: 1200, posts: 3 } },
    offers: { combos: 15, entry: '25 USD', promos: ['Envío gratis'], ads: 0, telegram: '' },
    community: { followers: 15400, comments: 0, pos: 0, neg: 0, replies: 0, questions: 0 }, reading: '' }],
  brand: { posts: 0, dynamics: [] }, takeaways: [], recs: [],
}

describe('panel de la competencia: gráficos de redes sociales', () => {
  it('muestra dinámicas, publicaciones con más impacto, seguidores y ofertas', () => {
    const m = { brand: 'Kanasta24', comparison: [], social: { total: 0, pos: 0, neu: 0, neg: 0, posPct: 0, negPct: 0 }, socialStudy: study } as unknown as CompModel
    const html = renderToString(createElement(CompDashboard, { m }))
    for (const t of ['Dinámicas que más actividad generan', 'Publicaciones y reels con más impacto', 'Seguidores en redes sociales', 'Su publicación con más impacto', 'Ofertas publicadas']) expect(html).toContain(t)
    expect(html).toContain('15 K')
    expect(html).toContain('3 K reproducciones')
  })
})
