import { describe, expect, it } from 'vitest'
import { finalize } from '@/features/comments/normalize'
import { setPrefs, getPrefs } from '@/features/comments/prefs'
import { buildReport, whatsappMessage } from '@/features/comments/report'
import { reportHtml } from '@/features/comments/reportHtml'

describe('Comparaciones con la competencia', () => {
  it('son críticas y tienen su propio apartado en el informe y en WhatsApp', async () => {
    setPrefs({ report: { ...getPrefs().report, terms: 'Kanasta24' } })
    const raw = [
      { id: '1', authorName: 'Ana', text: 'Kanasta24 siempre puntuales, excelente servicio' },
      { id: '2', authorName: 'Dinna', text: 'Pues a mí me envían todo con La Bodega del Chago, menos de 12 horas. Productos de calidad y atención' },
      { id: '3', authorName: 'Luis', text: 'Mi pedido llegó tarde y nadie responde' },
    ]
    const list = finalize(raw.map((c) => ({ ...c, platform: 'facebook' as const })), { platform: 'facebook' })
    const cmp = list.find((c) => c.id === '2')!
    expect(cmp.sentiment).toBe('neutral') // elogiar a otra tienda no es un comentario negativo; va en su apartado
    expect(cmp.brandStance).toBe(true)
    const m = await buildReport({ comments: list, focus: '', terms: ['Kanasta24'], author: '', client: 'Kanasta24' })
    expect(m.rivals[0]?.name).toMatch(/Bodega del Chago/)
    const html = reportHtml(m)
    expect(html).toMatch(/<h2>\d\. Comparaciones con la competencia<\/h2>/)
    expect(html.indexOf('Comparaciones con la competencia')).toBeLessThan(html.indexOf('Qué se dice') < 0 ? Infinity : html.indexOf('Qué se dice'))
    const wa = whatsappMessage(m)
    expect(wa).toMatch(/⚠️ \*Comparan con la competencia\*: .*Bodega del Chago/)
    // en «Comentan en contra» no se repite como ejemplo
    const contra = wa.split('👎 Comentan en contra')[1] || ''
    expect(contra).not.toContain('Bodega del Chago')
  })
})

describe('Informe de comentarios: descartados, citas y numeración', () => {
  it('un competidor descartado en Competencia no cuenta como comparación; cada comentario se cita una vez', async () => {
    const { useCompetition } = await import('@/features/competition/store')
    setPrefs({ report: { ...getPrefs().report, terms: 'Kanasta24' } })
    const raw = [
      { id: '1', authorName: 'Ana', text: 'Kanasta24 siempre puntuales, excelente servicio' },
      { id: '2', authorName: 'Dinna', text: 'Pues a mí me envían todo con La Bodega del Chago, menos de 12 horas. Productos de calidad y atención' },
      { id: '3', authorName: 'Luis', text: 'Mi pedido llegó tarde y nadie responde' },
      { id: '4', authorName: 'Rosa', text: '¿Llegan a Baracoa?' },
    ]
    const list = finalize(raw.map((c) => ({ ...c, platform: 'facebook' as const })), { platform: 'facebook' })
    useCompetition.setState({ ignored: ['La Bodega del Chago'] })
    const m = await buildReport({ comments: list, focus: '', terms: ['Kanasta24'], author: '', client: 'Kanasta24' })
    useCompetition.setState({ ignored: [] })
    expect(m.rivals).toEqual([])
    const html = reportHtml(m)
    expect(html).not.toContain('Comparaciones con la competencia')
    // ningún comentario se cita dos veces
    for (const r of raw) expect(html.split(`«${r.text}»`).length).toBeLessThanOrEqual(2)
    // apartados numerados sin huecos, y referencias al final
    const nums = [...html.matchAll(/<h2>(\d+)\. /g)].map((x) => +x[1])
    expect(nums).toEqual(nums.map((_, i) => i + 1))
    expect(html).toMatch(/<h2>1\. Resumen ejecutivo<\/h2>/)
  })
})

describe('Comentarios que no son negativos', () => {
  it('buenos deseos, alivio, ilusión por el pedido, encargos con «sin» y elogios a otra tienda', () => {
    setPrefs({ report: { ...getPrefs().report, terms: 'Kanasta24' } })
    const raw = [
      { id: '1', authorName: 'Teresa', text: 'Un producto corazón que este mi hijo aquí y la pasé conmigo cualguiera cosa sería ideal con mucho amor en cuba para mí celebro cuando lo tengo el día en l mes no importa te deseo lo mejor me encantan los turrones' },
      { id: '2', authorName: 'Rosa', text: 'Menos mal que no se me fue el 1ero de diciembre para desearles éxitos y miles de bendiciones' },
      { id: '3', authorName: 'Rodolfo', text: 'Esperando el mio de Kanasta 24' },
      { id: '4', authorName: 'Dinna', text: 'Jjj. La preferida de Santiago de Cuba, la mejor, la del envío más rápido (en menos de 24 horas), la más eficiente, la de productos de excelencia y, además, certificados para el consumo es La Bodega del Chago. Estoy orgullosa de ser su cliente.' },
      { id: '5', authorName: 'Yanet', text: 'Lesbia Ballester,me gustaría además rodajas de piña en almíbar , mayonesa y aceitunas sin hueso, gracias, Dios les bendiga, Felicidades,soy de Camagüey.' },
      { id: '6', authorName: 'Luis', text: 'Llevo una semana esperando el pedido y nadie responde' },
    ]
    const list = finalize(raw.map((c) => ({ ...c, platform: 'facebook' as const })), { platform: 'facebook' })
    const s = Object.fromEntries(list.map((c) => [c.id, c.sentiment]))
    expect(s).toMatchObject({ 1: 'positivo', 2: 'positivo', 3: 'neutral', 4: 'neutral', 5: 'positivo', 6: 'negativo' })
    expect(list.find((c) => c.id === '1')!.brandStance).toBeFalsy()
    expect(list.find((c) => c.id === '4')!.brandStance).toBe(true)
  })
})
