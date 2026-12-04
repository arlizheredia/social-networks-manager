import { describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'

describe('Ajustes › Datos › Papelera', () => {
  it('se pinta sin bucle con la papelera vacía y con elementos', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { Trash } = await import('@/features/settings/SettingsDialog')
    const { useCompetition, newCompetitor } = await import('@/features/competition/store')
    const div = document.createElement('div'); document.body.appendChild(div)
    const root = createRoot(div)
    useCompetition.setState({ trash: undefined })
    await act(async () => root.render(createElement(Trash)))
    expect(div.textContent).toContain('La papelera está vacía')
    await act(async () => useCompetition.setState({ trash: [{ item: newCompetitor('Cubakilos'), at: Date.now(), why: 'eliminada' }] }))
    expect(div.textContent).toContain('Cubakilos')
    expect(err.mock.calls.some((c) => /Maximum update depth|getSnapshot should be cached/.test(String(c[0])))).toBe(false)
    err.mockRestore()
  })
})
