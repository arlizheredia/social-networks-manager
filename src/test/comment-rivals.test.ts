import { beforeEach, describe, expect, it, vi } from 'vitest'

const toasts: string[] = []
vi.mock('@/components/ui/Toast', () => ({ toast: (t: string) => { toasts.push(t) } }))
const { setPrefs, getPrefs } = await import('@/features/comments/prefs')
const { finalize } = await import('@/features/comments/normalize')
const { setComp, useCompetition } = await import('@/features/competition/store')
const { competitorsFromComments } = await import('@/features/competition/fromComments')

const mk = (id: string, author: string, text: string) => ({ id, authorName: author, text, platform: 'facebook' as const })
const list = () => finalize([
  mk('1', 'Julio Aguilera', 'Kanasta24 los mejores de Cuba'),
  mk('2', 'Dinna Ramirez', 'Pues a mí me envían todo con La Bodega del Chago, menos de 12 horas'),
  mk('3', 'Ana Matos', 'Qué lindas fotos, Harry siempre tan bueno'),
] as never, { platform: 'facebook' }) as never

describe('Competidores detectados en el análisis de comentarios', () => {
  beforeEach(() => {
    toasts.length = 0
    setComp({ competitors: [], ignored: [] })
    setPrefs({ report: { ...getPrefs().report, client: 'Kanasta24', terms: 'Kanasta24' } })
  })

  it('crea la ficha por confirmar y avisa al usuario', async () => {
    const names = await competitorsFromComments(list())
    expect(names.some((n) => /Bodega del Chago/.test(n))).toBe(true)
    const c = useCompetition.getState().competitors.find((x) => /Bodega del Chago/.test(x.name))!
    expect(c).toMatchObject({ status: 'pendiente', origin: 'comentarios', source: 'detectado' })
    expect(c.evidence).toMatch(/Bodega del Chago/)
    // ni la marca ni las personas
    expect(useCompetition.getState().competitors.some((x) => /kanasta|harry/i.test(x.name))).toBe(false)
    expect(toasts.join(' ')).toMatch(/Posible competidor detectado/)
  })

  it('no repite fichas ni recrea los descartados', async () => {
    await competitorsFromComments(list())
    const n = useCompetition.getState().competitors.length
    expect(await competitorsFromComments(list())).toEqual([])
    expect(useCompetition.getState().competitors.length).toBe(n)
    setComp({ competitors: [], ignored: ['La Bodega del Chago', 'Bodega del Chago'] })
    expect(await competitorsFromComments(list())).toEqual([])
  })
})
