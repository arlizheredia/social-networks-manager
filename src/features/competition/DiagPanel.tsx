/**
 * Diagnóstico de la ficha de un competidor: qué se intentó en las últimas actualizaciones y qué salió, qué datos le
 * faltan todavía y el botón «Completar ahora» (busca de nuevo y lee sus redes solo para él).
 */
import { Button, Icon } from '@/components/ui'
import { cn } from '@/lib/cn'
import { useExtension } from '@/features/extension/bridge'
import { completeNow, useFilling } from './addCompetitor'
import { DIAG_LABEL, GAP_LABEL, gapsOf, STATUS_LABEL, type DiagKey, type DiagStatus } from './plan'
import { useCompetition, type Competitor } from './store'

const ORDER: DiagKey[] = ['site', 'catalog', 'sitemap', 'combos', 'detail', 'faq', 'siteSearch', 'deep', 'socialSite', 'socialGoogle', 'feeds', 'posts', 'ads', 'telegram', 'reviews']
const ICON: Record<DiagStatus, [string, string]> = {
  ok: ['check_circle', 'text-success'], vacio: ['radio_button_unchecked', 'text-text-3'], error: ['error', 'text-error'],
  bloqueado: ['block', 'text-warn'], noexiste: ['do_not_disturb_on', 'text-text-3'], omitido: ['schedule', 'text-text-3'],
}
const when = (t: number) => new Date(t).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })

export function DiagPanel({ id, onDone }: { id: string; onDone?: (c: Competitor) => void }) {
  const c = useCompetition((s) => s.competitors.find((x) => x.id === id))
  const posts = useCompetition((s) => s.socialPosts?.posts)
  const busy = useFilling((s) => s[id])
  const ext = useExtension((s) => s.publisher)
  if (!c) return null
  const n = (posts || []).filter((p) => p.source === 'perfil' && p.who === c.name).length
  const gaps = gapsOf(c, c.socials?.length ? n : undefined)
  const steps = [...(c.diag || [])].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key))
  const run = async () => { const x = await completeNow(id); if (x) onDone?.(x) }
  return (
    <section className="mb-4 rounded-xl border border-outline-2 p-3" aria-label="Diagnóstico de la ficha">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Icon name="fact_check" className="!text-[20px] text-primary" />
        <h3 className="m-0 mr-auto text-sm font-medium">Diagnóstico</h3>
        <Button variant="tonal" icon={busy ? 'progress_activity' : 'auto_fix_high'} disabled={!!busy || !ext} title={ext ? 'Busca de nuevo sus datos y lee sus redes ahora, solo para este competidor' : 'Necesita la extensión de Chrome'} onClick={run}>{busy || 'Completar ahora'}</Button>
      </div>
      <p className="mb-2 text-xs text-text-2">
        {gaps.length ? <>Le falta: {gaps.map((g) => <span key={g} className="mr-1 inline-block rounded-md bg-warn/15 px-1.5 py-0.5 text-text">{GAP_LABEL[g]}</span>)}</> : 'Ficha completa: tiene todos los datos que se buscan.'}
      </p>
      {steps.length ? (
        <ul className="m-0 grid list-none gap-1 p-0 text-xs">
          {steps.map((d) => (
            <li key={d.key} className="flex items-start gap-2">
              <Icon name={ICON[d.status][0]} className={cn('!text-[16px] shrink-0', ICON[d.status][1])} />
              <span className="min-w-0"><span className="font-medium">{DIAG_LABEL[d.key]}</span> · {STATUS_LABEL[d.status]}{d.note ? ` — ${d.note}` : ''} <span className="text-text-3">({when(d.at)})</span></span>
            </li>
          ))}
        </ul>
      ) : <p className="m-0 text-xs text-text-3">Aún no hay lecturas registradas: se anotan en cada búsqueda en Internet o con «Completar ahora».</p>}
    </section>
  )
}
