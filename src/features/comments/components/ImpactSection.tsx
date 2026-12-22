import { useState } from 'react'
import { Card, Icon } from '@/components/ui'
import { RankBars } from '@/components/charts/Charts'
import { cn } from '@/lib/cn'
import { fmtNum, fmtRelative } from '@/lib/util'
import { impactGroups, impactOf, topAuthorsBy, type ImpactGroup } from '../analysis'
import { ATTR_LABEL, classifyNegative, comparePriority, negativeSummary, SEVERITY_LABEL, TOPIC_LABEL, type NegTag, type Severity } from '../negative'
import type { Comment, Sentiment } from '../types'

const plural = (n: number, one: string, many: string) => `${fmtNum(n)} ${n === 1 ? one : many}`

function Quote({ c }: { c: Comment }) {
  return (
    <div className="text-sm">
      <p className="whitespace-pre-wrap text-text">«{c.text.length > 320 ? c.text.slice(0, 317).trimEnd() + '…' : c.text}»</p>
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-text-2">
        <span className="font-medium text-text">{c.authorName || 'Anónimo'}</span>
        {!!c.reactions && <span>{plural(c.reactions, 'reacción', 'reacciones')}</span>}
        {!!c.repliesCount && <span>{plural(c.repliesCount, 'respuesta', 'respuestas')}</span>}
        {c.createdAt && <span>{fmtRelative(Date.parse(c.createdAt))}</span>}
        {c._post && <span className="max-w-60 truncate">· {c._post}</span>}
        {c.permalink && <a href={c.permalink} target="_blank" rel="noopener">Ver comentario</a>}
      </div>
    </div>
  )
}

const SEV_CLS: Record<Severity, string> = { S1: 'bg-error text-surface', S2: 'bg-error-container text-error', S3: 'bg-warn-container text-warn', S4: 'bg-surface-3 text-text-2' }
const tagCls = 'rounded-md px-1.5 py-0.5 text-[11px] font-medium'

/** Ficha de un comentario negativo: seguridad alimentaria, gravedad, tema, a quién culpa, intensidad y accionabilidad. */
export function NegTags({ t }: { t: NegTag }) {
  return (
    <div className="mb-1.5 flex flex-wrap items-center gap-1">
      {t.safety && <span className={cn(tagCls, 'inline-flex items-center gap-0.5 bg-error text-surface')} title="Revisión manual inmediata y trazabilidad por lote, producto y pedido"><Icon name="health_and_safety" className="!text-[14px]" />Seguridad alimentaria: {t.safety}</span>}
      <span className={cn(tagCls, SEV_CLS[t.severity])} title={'Gravedad: ' + t.why}>{SEVERITY_LABEL[t.severity]}</span>
      {t.topics.map((k) => <span key={k} className={cn(tagCls, 'bg-surface-3 text-text')}>{TOPIC_LABEL[k]}</span>)}
      <span className={cn(tagCls, 'bg-surface-3 text-text-2')} title="A quién culpa el cliente (la responsabilidad real se confirma al verificar)">{ATTR_LABEL[t.attribution]}</span>
      <span className={cn(tagCls, 'bg-surface-3 text-text-2')} title="Para el tono de la respuesta; no cambia la prioridad">Intensidad {t.intensity}</span>
      <span className={cn(tagCls, 'bg-surface-3 text-text-2')} title={t.action === 'genérica' ? 'Sin datos del pedido ni pruebas: para seguir el sentimiento' : 'Sirve para buscar la causa'}>{t.action === 'genérica' ? 'Genérica' : t.action === 'datos y pruebas' ? 'Con datos y pruebas' : 'Con datos'}</span>
      {t.pattern && <span className={cn(tagCls, 'bg-warn-container text-warn')}>Se repite</span>}
      {t.contacted && <span className={cn(tagCls, 'bg-warn-container text-warn')}>Ya reclamó</span>}
    </div>
  )
}

/** Negativos agrupados por parecido y ordenados por prioridad; el representante de cada grupo es el más prioritario. */
function byPriority(list: Comment[], max: number): (ImpactGroup & { tag: NegTag })[] {
  return impactGroups(list, 'negativo', 1000).map((g) => {
    const ranked = g.items.map((c) => ({ c, tag: classifyNegative(c), impact: impactOf(c) })).sort(comparePriority)
    return { ...g, rep: ranked[0].c, items: ranked.map((x) => x.c), tag: ranked[0].tag }
  }).sort((a, b) => comparePriority({ tag: a.tag, impact: a.impact }, { tag: b.tag, impact: b.impact })).slice(0, max)
}

/**
 * Comentarios positivos o negativos de mayor impacto (reacciones y respuestas), agrupados por parecido,
 * y las personas que más comentan de ese tipo.
 */
export function ImpactSection({ list, sent, onPerson }: { list: Comment[]; sent: Extract<Sentiment, 'positivo' | 'negativo'>; onPerson: (name: string) => void }) {
  const pos = sent === 'positivo'
  // los negativos, por prioridad (seguridad alimentaria → gravedad → a quién culpa → accionabilidad); los positivos, por impacto
  const groups: (ImpactGroup & { tag?: NegTag })[] = pos ? impactGroups(list, sent, 5) : byPriority(list, 6)
  const sum = pos ? null : negativeSummary(list)
  const people = topAuthorsBy(list, sent, 6)
  const total = list.filter((c) => !c.isTeam && c.sentiment === sent).length
  const [open, setOpen] = useState<number | null>(null)
  if (!total) return null
  return (
    <Card>
      <div className="mb-4 flex items-start gap-3">
        <span className={cn('grid size-10 shrink-0 place-items-center rounded-full text-white')} style={{ background: pos ? 'var(--viz-pos)' : 'var(--viz-neg)' }}>
          <Icon name={pos ? 'thumb_up' : 'thumb_down'} className="!text-[20px]" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg text-text">{pos ? 'Comentarios positivos de mayor impacto' : 'Comentarios negativos por prioridad'}</h3>
          <p className="text-xs text-text-2">
            {plural(total, pos ? 'comentario positivo' : 'comentario negativo', pos ? 'comentarios positivos' : 'comentarios negativos')} del público.
            {pos ? ' El impacto suma las reacciones y las respuestas; los comentarios parecidos se agrupan.'
              : ' Primero la seguridad alimentaria, luego la gravedad (S1 crítico a S4 bajo), a quién culpa el cliente y si trae datos o pruebas; a igualdad, el impacto. Los parecidos se agrupan.'}
          </p>
          {sum && (
            <div className="mt-2 flex flex-wrap gap-1">
              {!!sum.safety && <span className={cn(tagCls, 'inline-flex items-center gap-0.5 bg-error text-surface')}><Icon name="health_and_safety" className="!text-[14px]" />{plural(sum.safety, 'de seguridad alimentaria', 'de seguridad alimentaria')}</span>}
              {(['S1', 'S2', 'S3', 'S4'] as Severity[]).filter((k) => sum.severity[k]).map((k) => <span key={k} className={cn(tagCls, SEV_CLS[k])}>{k}: {fmtNum(sum.severity[k]!)}</span>)}
              {Object.entries(sum.topics).sort((a, b) => b[1]! - a[1]!).map(([k, n]) => <span key={k} className={cn(tagCls, 'bg-surface-3 text-text-2')}>{TOPIC_LABEL[k as keyof typeof TOPIC_LABEL]}: {fmtNum(n!)}</span>)}
            </div>
          )}
        </div>
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <ol className="space-y-3">
          {groups.map((g, i) => (
            <li key={g.rep.id} className="rounded-2xl border-l-4 bg-surface-2 p-3" style={{ borderColor: pos ? 'var(--viz-pos)' : 'var(--viz-neg)' }}>
              <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-text-2">
                <span className="rounded-md bg-surface-3 px-1.5 py-0.5 font-medium text-text">#{i + 1}</span>
                <span>Impacto <b className="font-medium text-text">{fmtNum(g.impact)}</b></span>
                {g.items.length > 1 && <span>· {plural(g.items.length, 'comentario parecido', 'comentarios parecidos')} de {plural(g.authors, 'persona', 'personas')}</span>}
              </div>
              {g.tag && <NegTags t={g.tag} />}
              <Quote c={g.rep} />
              {g.items.length > 1 && (
                <>
                  <button className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                    <Icon name={open === i ? 'expand_less' : 'expand_more'} className="!text-[18px]" />{open === i ? 'Ocultar' : 'Ver'} los {g.items.length - 1} parecidos
                  </button>
                  {open === i && (
                    <div className="mt-2 space-y-2 border-t border-outline-2 pt-2">
                      {(pos ? g.items.slice(1).sort((a, b) => impactOf(b) - impactOf(a)) : g.items.slice(1)).map((c) => <Quote key={c.id} c={c} />)}
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ol>
        <div>
          <h4 className="mb-1 text-sm font-medium text-text">{pos ? 'Quiénes más comentan a favor' : 'Quiénes más critican'}</h4>
          <p className="mb-3 text-xs text-text-2">Pulsa un nombre para ver todos sus comentarios.</p>
          <RankBars unit={pos ? 'comentarios positivos' : 'comentarios negativos'} onClick={onPerson} color={pos ? 'var(--viz-pos)' : 'var(--viz-neg)'}
            rows={people.map((p) => ({ key: p.name, label: p.name, value: p.count, sub: plural(p.reactions, 'reacción', 'reacciones') }))} />
        </div>
      </div>
    </Card>
  )
}
