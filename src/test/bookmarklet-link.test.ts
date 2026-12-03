import { describe, expect, it } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { BookmarkletLink } from '@/components/BookmarkletLink'
import { GROUPS_BOOKMARKLET } from '@/features/publisher/bookmarklet'
import { EXTRACTOR_BOOKMARKLET } from '@/features/comments/bookmarklet'

describe('Marcadores para arrastrar a la barra', () => {
  it('el enlace lleva el código del marcador (React 19 bloquea «javascript:» en href)', async () => {
    const div = document.createElement('div'); document.body.appendChild(div)
    // con href, React lo cambia por un código que solo lanza un error
    await act(async () => createRoot(div).render(createElement('a', { href: GROUPS_BOOKMARKLET }, 'x')))
    expect(div.querySelector('a')!.getAttribute('href')).not.toBe(GROUPS_BOOKMARKLET)
    for (const code of [GROUPS_BOOKMARKLET, EXTRACTOR_BOOKMARKLET]) {
      const d2 = document.createElement('div'); document.body.appendChild(d2)
      await act(async () => createRoot(d2).render(createElement(BookmarkletLink, { code, children: 'SNM' })))
      expect(d2.querySelector('a')!.getAttribute('href')).toBe(code)
      expect(code.startsWith('javascript:')).toBe(true)
    }
  })
})
