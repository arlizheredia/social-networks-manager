/**
 * Un informe guardado refleja los competidores tal como estaban al generarlo. Si después confirmas a uno que entonces
 * estaba «sin confirmar», al verlo de nuevo (pantalla y exportación) ya sale como confirmado: se aplica el estado
 * actual de cada competidor, sin volver a analizar (el análisis se rehace solo al actualizarlo).
 */
import type { CompModel } from './analyze'
import { isSameCompetitor } from './discover'
import { useCompetition } from './store'

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function withCurrentStatus(m: CompModel): CompModel {
  const comps = useCompetition.getState().competitors.filter((c) => c.status !== 'pendiente')
  if (!m || !comps.length) return m
  const ok = (name: string) => comps.some((c) => isSameCompetitor(c, name))
  const SUF = ' (sin confirmar)'
  const strip = (name: string) => (name.endsWith(SUF) && ok(name.slice(0, -SUF.length)) ? name.slice(0, -SUF.length) : name)
  const pend = <T extends { pending?: boolean }>(x: T, name: string): T => (x.pending && ok(name) ? { ...x, pending: false } : x)
  const kind = <T extends { kind: string }>(x: T, name: string): T => (x.kind === 'por confirmar' && ok(name) ? { ...x, kind: 'competidor' } : x)
  const confirmedNow = [...(m.threats || []), ...(m.socialStudy?.byCompetitor || [])].filter((t) => t.pending && ok(t.name)).map((t) => t.name)
  const fixText = (s: string) => confirmedNow.reduce((acc, n) => acc.replace(new RegExp(`(${reEsc(n)}(?: \\([^)]*\\))?) \\[por confirmar\\]`, 'g'), '$1').split(`${n}${SUF}`).join(n), s)
  return {
    ...m,
    summary: m.summary.map(fixText),
    threats: m.threats.map((t) => pend(t, t.name)),
    comparison: m.comparison?.map((r) => kind(r, r.name)),
    combos: m.combos ? { ...m.combos, cheapest: m.combos.cheapest.map((x) => kind(x, x.who)), ladder: m.combos.ladder?.map((x) => kind(x, x.who)) } : m.combos,
    webPending: m.webPending?.filter((w) => !ok(w.name)),
    socialStudy: m.socialStudy ? { ...m.socialStudy, byCompetitor: m.socialStudy.byCompetitor.map((c) => pend(c, c.name)) } : m.socialStudy,
    influencerCollabs: m.influencerCollabs?.map((x) => pend(x, x.competitor)),
    fieldDigital: m.fieldDigital ? { ...m.fieldDigital, rows: m.fieldDigital.rows.map((r) => ({ ...r, name: strip(r.name) })) } : m.fieldDigital,
  }
}
