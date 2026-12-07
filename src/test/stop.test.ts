// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { publisherCommand, publisherCommandRetry, startExtensionBridge } from '@/features/extension/bridge'
import { checkStop, endJob, isStop, requestStop, startJob, stopRequested, useStop } from '@/lib/stop'

describe('Detener los procesos largos', () => {
  it('checkStop solo lanza tras pedir detener, y startJob borra la petición anterior', () => {
    startJob('competencia')
    expect(() => checkStop('competencia')).not.toThrow()
    requestStop('competencia')
    expect(stopRequested('competencia')).toBe(true)
    let err: unknown
    try { checkStop('competencia') } catch (e) { err = e }
    expect(isStop(err)).toBe(true)
    startJob('competencia')
    expect(stopRequested('competencia')).toBe(false)
    endJob('competencia')
    expect(useStop.getState().running).toEqual([])
  })

  it('al detener, la búsqueda en curso termina ya y las nuevas no se envían (sin reintentos)', async () => {
    startExtensionBridge()
    const sent: string[] = []
    const on = (e: MessageEvent) => { if (e.data?.src === 'fbp-app') sent.push(e.data.cmd) }
    window.addEventListener('message', on)
    startJob('internet')
    const p = publisherCommand('search', { queries: ['x'] })
    requestStop('internet')
    const r = await p
    expect(r).toMatchObject({ ok: false, step: 'stopped' })
    const t = Date.now()
    const r2 = await publisherCommandRetry('sites', { sites: [] })
    expect(r2.step).toBe('stopped')
    expect(Date.now() - t).toBeLessThan(1000)
    await new Promise((res) => setTimeout(res, 20))
    // la extensión recibe la orden de parar; la lectura nueva no llega a enviarse
    expect(sent).toContain('stop')
    expect(sent).not.toContain('sites')
    endJob('internet')
    window.removeEventListener('message', on)
  })

  it('detener un proceso no corta las búsquedas de otro que sigue en marcha', async () => {
    startJob('internet'); startJob('influencers')
    requestStop('influencers')
    const r = await Promise.race([publisherCommand('search', { queries: ['y'] }, 50), new Promise((res) => setTimeout(() => res('pendiente'), 10))])
    expect(r).toBe('pendiente')
    endJob('internet'); endJob('influencers')
  })

  it('la extensión: la pausa entre búsquedas termina al detener y las pestañas de la app se siguen', async () => {
    const src = readFileSync('extension/publisher.js', 'utf8')
    const a = src.indexOf('let STOP = 0;'), b = src.indexOf('const sleepStop')
    const code = src.slice(a, src.indexOf('\n', b))
    const removed: ((id: number) => void)[] = []
    const chrome = { tabs: { onRemoved: { addListener: (f: (id: number) => void) => removed.push(f) } } }
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const x = new Function('chrome', 'sleep', 'progress', `${code}\nreturn { trackJob, sleepStop, stopped, stop: () => { STOP = Date.now() + 1 } }`)(chrome, sleep, () => {})
    const t0 = Date.now() - 5
    const t = Date.now()
    setTimeout(() => x.stop(), 30)
    await x.sleepStop(5000, t0)
    expect(Date.now() - t).toBeLessThan(1500)
    // cerrar la pestaña de la app que pidió la búsqueda la detiene
    const t1 = Date.now() + 10
    await sleep(15)
    x.trackJob({ tab: { id: 7 } }, new Promise(() => {}))
    expect(x.stopped(t1 - 1)).toBe(false)
    removed.forEach((f) => f(7))
    expect(x.stopped(t1)).toBe(true)
  })
})
