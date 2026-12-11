/**
 * «Preguntar»: preguntas libres sobre los comentarios abiertos (de un seguimiento o de una publicación). La app
 * calcula las cifras; la IA de la app ayuda a entender la pregunta y, si está instalada, redacta el resumen.
 */
import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { Button, Card, Chip, Icon, IconButton, Input, toast } from '@/components/ui'
import { DataTable, RankBars } from '@/components/charts/Charts'
import { aiAuto, useAI } from '@/features/ai/engine'
import { copyText } from '@/lib/util'
import { useExplore } from '../explore'
import { platName } from '../text'
import type { Comment } from '../types'
import { factsOf } from '../ask/facts'
import { answer, answerText, polishSummary, type Answer } from '../ask/run'
import { suggestions } from '../ask/suggest'


interface Item { id: number; q: string; busy: boolean; a?: Answer; polished?: string; polishing?: boolean; error?: string }
/** Respuestas de los comentarios abiertos (se vacían al abrir otros). */
const useAsk = create<{ loadId: number; items: Item[] }>(() => ({ loadId: -1, items: [] }))
let seq = 0

async function ask(q: string, list: Comment[]) {
  const id = ++seq
  const patch = (x: Partial<Item>) => useAsk.setState((s) => ({ items: s.items.map((it) => (it.id === id ? { ...it, ...x } : it)) }))
  useAsk.setState((s) => ({ items: [{ id, q, busy: true }, ...s.items].slice(0, 20) }))
  try {
    const a = await answer(q, list)
    patch({ busy: false, a })
    if (aiAuto() && (a.table?.rows.length || a.bars?.length)) {
      patch({ polishing: true })
      const t = await polishSummary(a).catch(() => '')
      patch({ polishing: false, ...(t ? { polished: t } : {}) })
    }
  } catch (e) {
    patch({ busy: false, error: String((e as Error)?.message || e) })
  }
}

export function AskPanel() {
  const s = useExplore()
  const { loadId, items: all } = useAsk()
  const aiOn = useAI((x) => x.installed)
  const [q, setQ] = useState('')
  // preguntas con respuesta en estos comentarios (la provincia y el producto que más aparecen, quejas si las hay…)
  const suggested = useMemo(() => suggestions(s.comments), [s.comments])
  // otros comentarios abiertos: las respuestas anteriores ya no valen
  useEffect(() => { if (useAsk.getState().loadId !== s.loadId) useAsk.setState({ loadId: s.loadId, items: [] }) }, [s.loadId])
  const items = loadId === s.loadId ? all : []
  const busy = items.some((x) => x.busy)
  const go = (text: string) => { const t = text.trim(); if (!t || busy) return; setQ(''); void ask(t, s.comments) }
  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-2 flex items-center gap-2"><Icon name="psychology_alt" className="text-primary" /><h3 className="text-base font-medium">Pregunta sobre estos comentarios</h3></div>
        <p className="mb-3 text-sm text-text-2">Escribe lo que quieras saber de los {s.comments.length.toLocaleString('es')} comentarios abiertos: productos, provincias, participantes, quejas, preguntas, horarios… La app cuenta los datos y te muestra cómo entendió la pregunta.</p>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-[min(100%,16rem)] flex-1"><Input icon="search" placeholder="Ej.: ¿Qué productos piden más en cada provincia?" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go(q) }} /></div>
          <Button icon="send" disabled={!q.trim() || busy} onClick={() => go(q)}>Responder</Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">{suggested.map((x) => <Chip key={x} onClick={() => go(x)}>{x}</Chip>)}</div>
        {!aiOn && <p className="mt-3 flex items-start gap-1.5 text-xs text-text-2"><Icon name="info" className="!text-[16px]" />Sin la IA de la app se responden igual las preguntas habituales. Para entender mejor las preguntas libres y buscar comentarios por su significado, instálala en Ajustes › IA de la app (gratis, sin conexión).</p>}
      </Card>
      {items.map((it) => <AnswerCard key={it.id} it={it} list={s.comments} onRemove={() => useAsk.setState((st) => ({ items: st.items.filter((x) => x.id !== it.id) }))} />)}
    </div>
  )
}

function AnswerCard({ it, list, onRemove }: { it: Item; list: Comment[]; onRemove: () => void }) {
  const [own, setOwn] = useState(false)
  const a = it.a
  const provOf = new Map(factsOf(list).map((f) => [f.c, f.prov]))
  return (
    <Card>
      <div className="mb-2 flex items-start gap-2">
        <h3 className="min-w-0 flex-1 text-base font-medium">{it.q}</h3>
        {a && <IconButton size="sm" icon="content_copy" label="Copiar (para WhatsApp o un informe)" onClick={async () => toast((await copyText(answerText(own || !it.polished ? a : { ...a, summary: it.polished }))) ? 'Respuesta copiada' : 'No se pudo copiar')} />}
        <IconButton size="sm" icon="close" label="Quitar" onClick={onRemove} />
      </div>
      {it.busy && <p className="flex items-center gap-2 text-sm text-text-2"><Icon name="progress_activity" className="animate-spin" />Calculando…</p>}
      {it.error && <p className="text-sm text-error">No se pudo responder: {it.error}</p>}
      {a && <>
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-text-2">Lo que entendí:</span>
          {a.understood.map((u) => <span key={u} className="rounded-full bg-surface-2 px-2 py-0.5">{u}</span>)}
          <span className="text-text-3">· {a.base.toLocaleString('es')} comentarios de {a.people.toLocaleString('es')} personas</span>
        </div>
        <p className="text-sm leading-relaxed">{it.polished && !own ? it.polished : a.summary}</p>
        {(it.polished || it.polishing) && (
          <p className="mt-1 text-xs text-text-3">
            {it.polishing ? <><Icon name="progress_activity" className="animate-spin !text-[14px] align-[-2px]" /> Redactando con la IA de la app…</>
              : <>{own ? 'Resumen con las cifras calculadas.' : 'Redactado por la IA de la app con las cifras calculadas.'} <button type="button" className="text-primary underline" onClick={() => setOwn(!own)}>{own ? 'Ver la redacción de la IA' : 'Ver el resumen sin IA'}</button></>}
          </p>
        )}
        {!!a.bars?.length && <div className="mt-4"><RankBars rows={a.bars.slice(0, 12)} unit={a.barsUnit || ''} /></div>}
        {!!a.table?.rows.length && <div className="mt-4 overflow-x-auto"><DataTable head={a.table.head} rows={a.table.rows} /></div>}
        {a.notes.map((x) => <p key={x} className="mt-2 flex items-start gap-1.5 text-xs text-text-2"><Icon name="info" className="!text-[16px]" />{x}</p>)}
        {!!a.examples.length && (
          <div className="mt-4">
            <div className="mb-1.5 text-xs font-medium text-text-2">Comentarios de ejemplo</div>
            <ul className="space-y-2">
              {a.examples.map((c) => (
                <li key={c.id} className="rounded-2xl bg-surface-2 px-3 py-2 text-sm">
                  <div className="mb-0.5 flex flex-wrap items-center gap-x-2 text-xs text-text-2">
                    <span className="font-medium text-text">{c.authorName || 'Sin nombre'}</span>
                    <span>{platName(c.platform)}</span>
                    {provOf.get(c) && <span>· {provOf.get(c)}</span>}
                    {c.permalink && <a href={c.permalink} target="_blank" rel="noopener" className="ml-auto">Ver</a>}
                  </div>
                  <p className="line-clamp-3 whitespace-pre-line">{c.text}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </>}
    </Card>
  )
}
