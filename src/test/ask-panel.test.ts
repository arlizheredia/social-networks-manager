/** La pestaña «Preguntar»: se dibuja, responde una pregunta sugerida y muestra cómo la entendió. */
import { afterEach, describe, expect, it } from 'vitest'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { AskPanel } from '@/features/comments/components/AskPanel'
import { useExplore } from '@/features/comments/explore'
import type { Comment } from '@/features/comments/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
afterEach(() => { document.body.innerHTML = '' })

const mk = (id: string, authorName: string, text: string) => ({
  idx: 0, id, parentId: '', type: 'comment', depth: 0, repliesCount: 0, authorName, badges: [], text, length: text.length, words: 3, hashtags: [], mentions: [], emojis: [], urls: [],
  isQuestion: false, attachments: [], createdAt: null, createdTs: NaN, dateText: '', dateApprox: false, reactions: 0, sentiment: 'neutral', sentimentScore: 0, platform: 'facebook', source: 't',
}) as unknown as Comment

describe('Pestaña Preguntar', () => {
  it('responde «Participantes por provincia» con su tabla', async () => {
    useExplore.setState({ comments: [mk('a', 'Ana', 'Soy de Holguín'), mk('b', 'Luis', 'yo en Bayamo'), mk('c', 'Rosa', 'gracias')], loadId: 7 })
    const el = document.createElement('div'); document.body.appendChild(el)
    await act(async () => { createRoot(el).render(h(AskPanel)) })
    const chip = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Participantes por provincia')!
    await act(async () => { chip.click() })
    await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
    const txt = el.textContent || ''
    expect(txt).toContain('Lo que entendí:')
    expect(txt).toContain('Participantes (personas distintas) por provincia')
    expect(txt).toContain('Participan 3 personas')
    expect(el.querySelector('table')).not.toBeNull()
  })
})
