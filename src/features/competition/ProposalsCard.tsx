/**
 * Seguimiento de las propuestas de contenido de los informes: pendientes, publicadas (se detectan solas en las redes de
 * la marca o se marcan aquí con el enlace) y descartadas. El siguiente informe mide cómo funcionaron las publicadas.
 */
import { useState } from 'react'
import { Button, Card, Icon, Input, toast } from '@/components/ui'
import { cn } from '@/lib/cn'
import type { ProposalRec } from './contentPlan'
import { setComp, useCompetition } from './store'

const STATUS_TXT: Record<ProposalRec['status'], string> = { pendiente: 'Pendiente', publicada: 'Publicada', descartada: 'Descartada' }
const update = (id: string, p: Partial<ProposalRec>) => setComp((s) => ({ proposals: (s.proposals || []).map((x) => (x.id === id ? { ...x, ...p } : x)) }))

export function ProposalsCard() {
  const recs = useCompetition((s) => s.proposals) || []
  const [open, setOpen] = useState(false)
  const [link, setLink] = useState<Record<string, string>>({})
  if (!recs.length) return null
  const pend = recs.filter((x) => x.status === 'pendiente'), pub = recs.filter((x) => x.status === 'publicada')
  const shown = [...pend, ...pub, ...recs.filter((x) => x.status === 'descartada')].slice(0, 40)
  return (
    <Card filled>
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="edit_calendar" className="!text-[20px] text-primary" />
        <p className="m-0 mr-auto text-sm"><b>Propuestas de contenido</b> · {pend.length} pendiente{pend.length === 1 ? '' : 's'}, {pub.length} publicada{pub.length === 1 ? '' : 's'}. Las publicadas se detectan solas en las redes de tu marca (o márcalas aquí con su enlace) y el siguiente informe mide cómo funcionaron.</p>
        <Button variant="text" icon={open ? 'expand_less' : 'expand_more'} onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Ver'}</Button>
      </div>
      {open && (
        <ul className="m-0 mt-2 grid list-none gap-2 p-0 text-sm">
          {shown.map((x) => (
            <li key={x.id} className={cn('rounded-xl border border-outline-2 p-2', x.status === 'descartada' && 'opacity-60')}>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{x.title}</span>
                <span className="text-xs text-text-2">{x.network} · {new Date(x.createdAt).toLocaleDateString('es')}</span>
                <span className={cn('rounded-md px-1.5 py-0.5 text-xs', x.status === 'publicada' ? 'bg-success/15' : x.status === 'pendiente' ? 'bg-warn/15' : 'bg-surface-2')}>{STATUS_TXT[x.status]}{x.auto ? ' (detectada)' : ''}</span>
                {x.url && <a href={x.url} target="_blank" rel="noopener" className="text-xs">ver publicación</a>}
              </div>
              <p className="m-0 mt-1 whitespace-pre-line text-xs text-text-2">{x.text}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                {x.status !== 'publicada' && <>
                  <div className="min-w-[min(100%,16rem)] flex-1"><Input placeholder="Enlace de la publicación (Facebook, Instagram, TikTok)" value={link[x.id] || ''} onChange={(e) => setLink({ ...link, [x.id]: e.target.value })} /></div>
                  <Button variant="tonal" icon="check" onClick={() => { const u = (link[x.id] || '').trim(); if (u && !/^https?:\/\//.test(u)) { toast('Pega el enlace completo de la publicación'); return } update(x.id, { status: 'publicada', ...(u ? { url: u } : {}), publishedAt: Date.now(), auto: false }); toast('Marcada como publicada: el próximo informe medirá cómo funcionó') }}>Publicada</Button>
                </>}
                {x.status === 'pendiente' && <Button variant="text" icon="close" onClick={() => update(x.id, { status: 'descartada' })}>Descartar</Button>}
                {x.status !== 'pendiente' && <Button variant="text" icon="undo" onClick={() => update(x.id, { status: 'pendiente', url: undefined, publishedAt: undefined, auto: undefined })}>Volver a pendiente</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
