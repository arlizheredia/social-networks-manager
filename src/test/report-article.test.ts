import { describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { ReportArticle } from '@/components/ReportArticle'

describe('Enlaces del informe en pantalla', () => {
  it('[n] lleva a su referencia dentro del informe (sin cambiar de pantalla) y los sitios se abren en otra pestaña', async () => {
    const div = document.createElement('div'); document.body.appendChild(div)
    const html = '<p>Dato<sup class="ref"><a href="#ref-1">[1]</a></sup></p><ol class="refs"><li id="ref-1">Sitio. <a href="https://cubakilos.com/">https://cubakilos.com/</a></li></ol>'
    await act(async () => createRoot(div).render(createElement(ReportArticle, { html })))
    const li = div.querySelector('#ref-1') as HTMLElement
    const scroll = vi.fn(); li.scrollIntoView = scroll
    const before = location.hash
    ;(div.querySelector('a[href="#ref-1"]') as HTMLElement).click()
    expect(scroll).toHaveBeenCalled()
    expect(li.classList.contains('ref-hit')).toBe(true)
    expect(location.hash).toBe(before)
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    ;(div.querySelector('a[href="https://cubakilos.com/"]') as HTMLElement).click()
    expect(open).toHaveBeenCalledWith('https://cubakilos.com/', '_blank', 'noopener')
  })
})
