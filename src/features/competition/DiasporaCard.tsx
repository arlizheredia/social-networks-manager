/**
 * Mejoras del sitio para la diáspora: las tareas (pendientes, hechas solas al cambiar el sitio o marcadas aquí) y la
 * importación del informe de Google Analytics por país para medir el interés real y el efecto de las mejoras.
 */
import { useRef, useState } from 'react'
import { Button, Card, Icon, toast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { parseGaCsv, runDiasporaSerp, type SiteTask } from './diaspora'
import { setComp, useCompetition } from './store'

const update = (id: string, p: Partial<SiteTask>) => setComp((s) => ({ siteTasks: (s.siteTasks || []).map((x) => (x.id === id ? { ...x, ...p } : x)) }))

export function DiasporaCard() {
  const tasks = useCompetition((s) => s.siteTasks) || []
  const ga = useCompetition((s) => s.analytics) || []
  const serp = useCompetition((s) => s.diaSerp)
  const hasSite = useCompetition((s) => !!s.brand.urls?.length)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const file = useRef<HTMLInputElement>(null)
  if (!hasSite && !tasks.length && !ga.length) return null
  const pend = tasks.filter((t) => t.status === 'pendiente'), done = tasks.filter((t) => t.status === 'hecha')
  const last = [...ga].sort((a, b) => b.at - a.at)[0]
  const onFile = async (f: File | undefined) => {
    if (!f) return
    const r = parseGaCsv(await f.text(), f.name)
    if (!r) { toast('No se reconoce el archivo: exporta en Google Analytics el informe por país (Informes › Usuario › Datos demográficos › País › Compartir › Descargar CSV).'); return }
    setComp((s) => ({ analytics: [...(s.analytics || []), r].sort((a, b) => a.at - b.at).slice(-12) }))
    toast(`Google Analytics importado: ${r.rows.length} países${r.from ? ` (${r.from} a ${r.to})` : ''}. El próximo informe lo usa.`)
  }
  return (
    <Card filled>
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="flight_takeoff" className="!text-[20px] text-primary" />
        <p className="m-0 mr-auto text-sm"><b>Mejoras del sitio para la diáspora</b> · {pend.length} pendiente{pend.length === 1 ? '' : 's'}, {done.length} hecha{done.length === 1 ? '' : 's'}{last ? ` · Google Analytics: ${new Date(last.at).toLocaleDateString('es')}` : ''}{serp ? ` · Google: ${new Date(serp.at).toLocaleDateString('es')}` : ''}. Las hechas se detectan solas cuando el sitio cambia.</p>
        <input ref={file} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
        <Button variant="tonal" icon="upload_file" onClick={() => file.current?.click()} title="Google Analytics › Informes › Usuario › Datos demográficos › País › Compartir › Descargar CSV">Importar Google Analytics</Button>
        <Button variant="text" icon={busy ? 'progress_activity' : 'travel_explore'} disabled={!!busy || !hasSite} onClick={async () => { setBusy('…'); try { const r = await runDiasporaSerp((x) => setBusy(x), true); toast(r ? 'Búsquedas de la diáspora en Google hechas: el próximo informe las usa.' : 'No se pudo buscar (¿extensión de Chrome?)') } finally { setBusy('') } }}>{busy ? 'Buscando…' : 'Buscar en Google'}</Button>
        <Button variant="text" icon={open ? 'expand_less' : 'expand_more'} onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Ver'}</Button>
      </div>
      {open && (
        <div className="mt-2 space-y-2 text-sm">
          {!tasks.length && <p className="m-0 text-xs text-text-2">Las mejoras aparecen al generar un informe con tu sitio medido (Competencia › Tu marca › Sitio oficial y búsqueda en Internet).</p>}
          <ul className="m-0 grid list-none gap-1 p-0">
            {[...pend, ...done, ...tasks.filter((t) => t.status === 'descartada')].map((t) => (
              <li key={t.id} className={cn('flex flex-wrap items-start gap-2 rounded-xl border border-outline-2 p-2', t.status === 'descartada' && 'opacity-60')}>
                <Icon name={t.status === 'hecha' ? 'check_circle' : t.status === 'pendiente' ? 'radio_button_unchecked' : 'block'} className={cn('!text-[18px]', t.status === 'hecha' ? 'text-success' : 'text-text-3')} />
                <div className="min-w-0 flex-1">
                  <span className="font-medium">{t.label}</span> <span className="text-xs text-text-2">· {t.area}{t.doneAt ? ` · hecha el ${new Date(t.doneAt).toLocaleDateString('es')}${t.auto ? ' (detectada en el sitio)' : ''}` : ''}</span>
                  <p className="m-0 text-xs text-text-2">{t.action}</p>
                </div>
                {t.status === 'pendiente' && <><Button variant="text" icon="check" onClick={() => update(t.id, { status: 'hecha', doneAt: Date.now(), auto: false })}>Hecha</Button><Button variant="text" icon="close" onClick={() => update(t.id, { status: 'descartada' })}>Descartar</Button></>}
                {t.status !== 'pendiente' && <Button variant="text" icon="undo" onClick={() => update(t.id, { status: 'pendiente', doneAt: undefined, auto: undefined })}>Pendiente</Button>}
              </li>
            ))}
          </ul>
          {last && <p className="m-0 text-xs text-text-2">Última importación de Google Analytics{last.from ? ` (${last.from} a ${last.to})` : ''}: {last.rows.slice(0, 5).map((r) => `${r.country} ${r.sessions.toLocaleString('es')} sesiones`).join(' · ')}.</p>}
        </div>
      )}
    </Card>
  )
}
