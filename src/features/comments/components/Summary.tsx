import { useMemo, useState } from 'react'
import { Button, Card, Chip, Icon } from '@/components/ui'
import { ColumnChart, DataTable, DivergingChart, Legend, RankBars, SegmentedBar, ViewToggle } from '@/components/charts/Charts'
import { fmtNum } from '@/lib/util'
import { activity, computeStats, detectRivals } from '../analysis'
import { PLATFORMS } from '../text'
import { refreshTeam } from '../explore'
import { fmtIndex, recommendIndex, type RecGoal } from '../recommend'
import { useCompetition } from '@/features/competition/store'
import { ImpactSection } from './ImpactSection'
import { ReplyDialog } from './ReplyDialog'
import { BrandReviewsStatus } from '@/features/competition/BrandReviewsStatus'
import type { Comment, Platform } from '../types'

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const DAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

function Kpi({ icon, label, value, sub }: { icon: string; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border border-outline-2 bg-surface p-4">
      <div className="flex items-center gap-2 text-xs text-text-2"><Icon name={icon} className="!text-[18px]" />{label}</div>
      <div className="mt-1 font-display text-[28px] leading-9 text-text">{value}</div>
      {sub && <div className="text-xs text-text-2">{sub}</div>}
    </div>
  )
}

function ChartCard({ title, sub, children, className, badge, table }: { title: string; sub?: string; children: React.ReactNode; className?: string; badge?: React.ReactNode; table?: { head: string[]; rows: (string | number)[][] } }) {
  const [asTable, setAsTable] = useState(false)
  return (
    <Card className={className}>
      <div className="mb-3 flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1"><h3 className="text-base text-text">{title}</h3>{sub && <p className="text-xs text-text-2">{sub}</p>}</div>
        {!asTable && badge}
        {table && <ViewToggle table={asTable} onChange={setAsTable} />}
      </div>
      {asTable && table ? <DataTable inline head={table.head} rows={table.rows} /> : children}
    </Card>
  )
}

/** Resumen del análisis: indicadores, tendencias y gráficos estadísticos. */
export function Summary({ list, platform, onSearch }: { list: Comment[]; platform: Platform; onSearch: (q: string) => void }) {
  const st = useMemo(() => computeStats(list), [list])
  const act = useMemo(() => activity(list), [list])
  const [cum, setCum] = useState(false)
  const T = Math.max(1, st.total)
  const posts = useMemo(() => {
    const m = new Map<string, { label: string; n: number }>()
    list.forEach((c) => { const k = c._ref?.postId; if (!k) return; const e = m.get(k) || { label: c._post || k, n: 0 }; e.n++; m.set(k, e) })
    return [...m].sort((a, b) => b[1].n - a[1].n).slice(0, 8)
  }, [list])

  // Serie de actividad: por periodo (con media móvil) o acumulada
  const totals = act.buckets.reduce<number[]>((a, b) => [...a, (a[a.length - 1] || 0) + b.n], [])
  const series = act.buckets.map((b, i) => {
    return { label: b.label, value: cum ? totals[i] : b.n, line: cum ? undefined : +b.avg.toFixed(2), extra: [{ label: 'positivos', value: fmtNum(b.pos) }, { label: 'negativos', value: fmtNum(b.neg) }] }
  })
  const trendTxt = act.trend
    ? act.trend.dir === 'up' ? `Tendencia al alza: +${act.trend.pct} % al final del periodo frente al inicio.`
      : act.trend.dir === 'down' ? `Tendencia a la baja: ${act.trend.pct} % al final del periodo frente al inicio.`
        : 'Actividad estable a lo largo del periodo.'
    : ''
  const hasHours = act.byHour.some(Boolean)

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon="forum" label="Comentarios revisados" value={fmtNum(st.total)} sub={`${fmtNum(st.comments)} ${st.comments === 1 ? 'comentario' : 'comentarios'} · ${fmtNum(st.replies)} ${st.replies === 1 ? 'respuesta' : 'respuestas'}`} />
        <Kpi icon="group" label="Personas que comentan" value={fmtNum(st.uniqueAuthors)} sub={st.uniqueAuthors ? `${(st.total / st.uniqueAuthors).toLocaleString('es', { maximumFractionDigits: 1 })} ${st.total === st.uniqueAuthors ? 'comentario' : 'comentarios'} por persona` : undefined} />
        <Kpi icon="favorite" label={PLATFORMS[platform]?.reactLabel ?? 'Reacciones'} value={fmtNum(st.reacts)} sub={`${(st.total ? st.reacts / st.total : 0).toLocaleString('es', { maximumFractionDigits: 1 })} de media por comentario`} />
        <Kpi icon="help" label="Preguntas" value={fmtNum(st.q)} sub={`${pct(st.q, st.total)} % de los comentarios`} />
      </div>

      {act.buckets.length > 0 && (
        <ChartCard table={{ head: ['Periodo', 'Comentarios', 'Positivos', 'Negativos'], rows: act.buckets.map((b) => [b.label, b.n, b.pos, b.neg]) }}
          title={`Actividad por ${act.per}`}
          sub={[act.peak && act.peak.n ? `Pico: ${act.peak.label} con ${fmtNum(act.peak.n)} ${act.peak.n === 1 ? 'comentario' : 'comentarios'}.` : '', trendTxt].filter(Boolean).join(' ')}
          badge={<div className="flex flex-wrap items-center gap-2">
            {act.approx && <span className="rounded-md bg-warn-container px-1.5 py-0.5 text-[11px] text-warn" title="Algunas fechas se calculan a partir de tiempos relativos («hace 2 h»)">≈ fechas aproximadas</span>}
            <Chip selected={!cum} onClick={() => setCum(false)}>Por {act.per}</Chip>
            <Chip selected={cum} onClick={() => setCum(true)}>Acumulado</Chip>
          </div>}
        >
          <ColumnChart data={series} valueLabel={cum ? 'comentarios acumulados' : 'comentarios'} lineLabel={cum ? undefined : 'media móvil'} height={220} />
          {!cum && <div className="mt-2"><Legend items={[{ label: 'Comentarios', color: 'var(--viz-1)' }, { label: 'Tendencia (media móvil)', color: 'var(--viz-ink-2)', line: true }]} /></div>}
        </ChartCard>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard table={{ head: ['Sentimiento', 'Comentarios', '%'], rows: [['Positivos', st.pos, `${pct(st.pos, T)} %`], ['Neutrales', st.neu, `${pct(st.neu, T)} %`], ['Negativos', st.neg, `${pct(st.neg, T)} %`]] }} title="Sentimiento estimado" sub="Orientativo: se estima con un diccionario de palabras y emojis. Puedes corregir cada comentario.">
          <SegmentedBar parts={[
            { label: 'Positivos', value: st.pos, color: 'var(--viz-pos)', ink: 'var(--viz-on-fill)' },
            { label: 'Neutrales', value: st.neu, color: 'var(--viz-neu)', ink: 'var(--viz-on-neu)' },
            { label: 'Negativos', value: st.neg, color: 'var(--viz-neg)', ink: 'var(--viz-on-fill)' },
          ]} />
          <div className="mt-3"><Legend items={[{ label: `Positivos · ${fmtNum(st.pos)}`, color: 'var(--viz-pos)' }, { label: `Neutrales · ${fmtNum(st.neu)}`, color: 'var(--viz-neu)' }, { label: `Negativos · ${fmtNum(st.neg)}`, color: 'var(--viz-neg)' }]} /></div>
          <p className="mt-3 text-sm text-text-2">
            {st.pos > st.neg * 2 ? 'La conversación es mayoritariamente favorable.' : st.neg > st.pos ? 'Predominan los comentarios negativos.' : 'Positivos y negativos están equilibrados.'}{' '}
            Índice neto: <b className="font-medium text-text">{pct(st.pos, T) - pct(st.neg, T) > 0 ? '+' : ''}{pct(st.pos, T) - pct(st.neg, T)}</b> (positivos menos negativos, sobre 100).
          </p>
        </ChartCard>

        {act.buckets.length > 1 ? (
          <ChartCard table={{ head: ['Periodo', 'Positivos', 'Neutrales', 'Negativos'], rows: act.buckets.map((b) => [b.label, b.pos, b.neu, b.neg]) }} title={`Sentimiento por ${act.per}`} sub="Positivos hacia arriba y negativos hacia abajo: muestra cuándo crecen las críticas.">
            <DivergingChart data={act.buckets.map((b) => ({ label: b.label, pos: b.pos, neg: b.neg, neu: b.neu }))} />
            <div className="mt-2"><Legend items={[{ label: 'Positivos', color: 'var(--viz-pos)' }, { label: 'Negativos', color: 'var(--viz-neg)' }]} /></div>
          </ChartCard>
        ) : (
          <ChartCard title="Autores más activos" sub="Pulsa un nombre para ver sus comentarios.">
            <RankBars unit="comentarios" rows={st.authors.slice(0, 8).map((a) => ({ key: a.name, label: a.name, value: a.count }))} onClick={(k) => onSearch('@' + k)} />
          </ChartCard>
        )}
      </div>

      <RecommendCard list={list} onSearch={onSearch} />

      {/* Primero los positivos y luego los negativos de mayor impacto, con quién más comenta de cada tipo */}
      <ImpactSection list={list} sent="positivo" onPerson={(n) => onSearch('@' + n)} />
      <ImpactSection list={list} sent="negativo" onPerson={(n) => onSearch('@' + n)} />

      {(hasHours || act.byWeekday.some(Boolean)) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {hasHours && (
            <ChartCard table={{ head: ['Hora', 'Comentarios'], rows: act.byHour.map((n, h) => [`${h}:00`, n]) }} title="Actividad por hora del día" sub={(() => { const h = act.byHour.indexOf(Math.max(...act.byHour)); return `Hora con más comentarios: ${h}:00 – ${h + 1}:00.` })()}>
              <ColumnChart data={act.byHour.map((n, h) => ({ label: `${h} h`, value: n }))} valueLabel="comentarios" height={180} />
            </ChartCard>
          )}
          {act.byWeekday.some(Boolean) && (
            <ChartCard table={{ head: ['Día', 'Comentarios'], rows: act.byWeekday.map((n, d) => [DAYS[d], n]) }} title="Actividad por día de la semana" sub={`Día con más comentarios: ${DAYS[act.byWeekday.indexOf(Math.max(...act.byWeekday))].toLowerCase()}.`}>
              <ColumnChart data={act.byWeekday.map((n, d) => ({ label: DAYS[d].slice(0, 3), value: n }))} valueLabel="comentarios" height={180} />
            </ChartCard>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {act.buckets.length > 1 && (
          <ChartCard title="Autores más activos" sub="Pulsa un nombre para ver sus comentarios.">
            <RankBars unit="comentarios" rows={st.authors.slice(0, 8).map((a) => ({ key: a.name, label: a.name, value: a.count }))} onClick={(k) => onSearch('@' + k)} />
          </ChartCard>
        )}
        <ChartCard title="Palabras más frecuentes">
          <RankBars unit="veces" rows={st.words.slice(0, 10).map(([w, n]) => ({ key: w, label: w, value: n }))} />
          {st.words.length > 10 && <div className="mt-3 flex flex-wrap gap-1.5 text-xs text-text-2">Otras: {st.words.slice(10, 26).map(([w, n]) => <span key={w} className="rounded-md bg-surface-2 px-1.5">{w} {n}</span>)}</div>}
        </ChartCard>
        {posts.length > 1 && (
          <ChartCard title="Comentarios por publicación">
            <RankBars unit="comentarios" rows={posts.map(([k, p]) => ({ key: k, label: p.label, value: p.n }))} />
          </ChartCard>
        )}
      </div>

      {(st.emojis.length > 0 || st.hashtags.length > 0 || st.mentions.length > 0) && (
        <Card>
          {st.emojis.length > 0 && <><h3 className="mb-2 text-base">Emojis más usados</h3><div className="mb-4 flex flex-wrap gap-3 text-xl">{st.emojis.slice(0, 14).map(([e, n]) => <span key={e} title={`${n} veces`}>{e}<sub className="ml-0.5 text-xs text-text-2">{n}</sub></span>)}</div></>}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {st.hashtags.length > 0 && <div><h3 className="mb-2 text-base">Hashtags</h3><div className="flex flex-wrap gap-1.5">{st.hashtags.map(([w, n]) => <span key={w} className="rounded-md bg-surface-2 px-2 py-0.5 text-sm">{w} <b className="font-medium text-text-2">{n}</b></span>)}</div></div>}
            {st.mentions.length > 0 && <div><h3 className="mb-2 text-base">Menciones</h3><div className="flex flex-wrap gap-1.5">{st.mentions.map(([w, n]) => <span key={w} className="rounded-md bg-surface-2 px-2 py-0.5 text-sm">@{w} <b className="font-medium text-text-2">{n}</b></span>)}</div></div>}
          </div>
        </Card>
      )}
    </div>
  )
}

const TONE = { good: 'bg-success-container text-success', warn: 'bg-warn-container text-warn', bad: 'bg-error-container text-error' } as const

/**
 * Índice de recomendación (promotores − detractores) de los comentarios de experiencia, por red y por mes, y lo que se
 * puede hacer para subirlo: agradecer y pedir la recomendación, recuperar a los detractores y preguntar a los pasivos.
 */
function RecommendCard({ list, onSearch }: { list: Comment[]; onSearch: (q: string) => void }) {
  const ignored = useCompetition((s) => s.ignored)
  const r = useMemo(() => recommendIndex(list, new Set(detectRivals(list, ignored || []).flatMap((x) => x.ids))), [list, ignored])
  const [reply, setReply] = useState<{ queue: Comment[]; goal: RecGoal } | null>(null)
  const P = (x: number) => pct(x, r.n)
  const sub = 'Las reseñas de la pestaña Opiniones (si la sigues en Seguimiento) y los comentarios que cuentan una experiencia de compra o recomiendan la marca. Índice = % de promotores − % de detractores (de −100 a +100); orientativo, a partir de lo escrito.'
  if (!r.n) return (
    <Card>
      <h3 className="text-base text-text">Índice de recomendación</h3>
      <p className="mt-1 text-sm text-text-2">Aún no hay comentarios que cuenten una experiencia de compra (entregas, pedidos, recomendaciones). {sub}</p>
    </Card>
  )
  const acts: { goal: RecGoal; list: Comment[]; icon: string; label: string; hint: string }[] = [
    { goal: 'recomendar', list: r.toThank, icon: 'volunteer_activism', label: 'Agradecer y pedir la recomendación', hint: 'Promotores sin respuesta: que recomienden la marca en la página' },
    { goal: 'recuperar', list: r.toRecover, icon: 'healing', label: 'Recuperar detractores', hint: 'Contestar en público y resolver por privado' },
    { goal: 'mejorar', list: r.toAsk, icon: 'lightbulb', label: 'Preguntar qué mejorar', hint: 'Pasivos sin respuesta' },
  ]
  return (
    <ChartCard title="Índice de recomendación" sub={sub}
      table={r.trend.length ? { head: ['Mes', 'Comentarios de experiencia', 'Promotores', 'Pasivos', 'Detractores', 'Índice'], rows: r.trend.map((x) => [x.label, x.n, x.pro, x.pas, x.det, fmtIndex(x.index)]) } : undefined}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div>
          <div className="flex flex-wrap items-end gap-3">
            <span className="font-display text-[44px] leading-[48px] text-text">{fmtIndex(r.index)}</span>
            {r.level && <span className={`mb-2 rounded-md px-2 py-0.5 text-xs font-medium ${TONE[r.level.tone]}`}>{r.level.label}</span>}
          </div>
          <p className="mb-3 text-sm text-text-2">
            De {fmtNum(r.n)} {r.n === 1 ? 'comentario' : 'comentarios'} de experiencia: {fmtNum(r.pro)} promotores ({P(r.pro)} %), {fmtNum(r.pas)} pasivos y {fmtNum(r.det)} detractores ({P(r.det)} %).
            {r.small && <span className="text-warn"> Pocos datos: el índice es orientativo.</span>}
          </p>
          <SegmentedBar parts={[
            { label: 'Promotores', value: r.pro, color: 'var(--viz-pos)', ink: 'var(--viz-on-fill)' },
            { label: 'Pasivos', value: r.pas, color: 'var(--viz-neu)', ink: 'var(--viz-on-neu)' },
            { label: 'Detractores', value: r.det, color: 'var(--viz-neg)', ink: 'var(--viz-on-fill)' },
          ]} />
          <div className="mt-2"><Legend items={[{ label: `Promotores · ${fmtNum(r.pro)}`, color: 'var(--viz-pos)' }, { label: `Pasivos · ${fmtNum(r.pas)}`, color: 'var(--viz-neu)' }, { label: `Detractores · ${fmtNum(r.det)}`, color: 'var(--viz-neg)' }]} /></div>
          {r.bySource.reviews && (
            <p className="mt-3 text-xs text-text-2">
              Reseñas de la pestaña Opiniones: <b className="font-medium text-text">{fmtIndex(r.bySource.reviews.index)}</b> ({fmtNum(r.bySource.reviews.n)}: {fmtNum(r.bySource.reviews.pro)} recomiendan, {fmtNum(r.bySource.reviews.det)} no)
              {r.bySource.comments && <> · Comentarios: <b className="font-medium text-text">{fmtIndex(r.bySource.comments.index)}</b> ({fmtNum(r.bySource.comments.n)})</>}
            </p>
          )}
          {r.byNet.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2 text-xs">
              {r.byNet.map((x) => <span key={x.platform} className="rounded-md bg-surface-2 px-2 py-1">{PLATFORMS[x.platform]?.name || x.platform}: <b className="font-medium text-text">{fmtIndex(x.index)}</b> <span className="text-text-2">({fmtNum(x.n)})</span></span>)}
            </div>
          )}
          {(r.whyPro.length > 0 || r.whyDet.length > 0) && (
            <p className="mt-3 text-sm text-text-2">
              {r.whyPro.length > 0 && <>Lo que hace recomendar: <b className="font-medium text-text">{r.whyPro.map((x) => x.name).join(', ')}</b>. </>}
              {r.whyDet.length > 0 && <>Lo que más critican los detractores: <b className="font-medium text-text">{r.whyDet.map((x) => x.name).join(', ')}</b>.</>}
            </p>
          )}
        </div>
        <div>
          {r.trend.length > 0 && <>
            <p className="mb-1 text-xs text-text-2">Por mes: promotores hacia arriba y detractores hacia abajo.</p>
            <DivergingChart data={r.trend.map((x) => ({ label: x.label, pos: x.pro, neg: x.det, neu: x.pas }))} />
            <p className="mt-1 text-xs text-text-2">Índice por mes: {r.trend.map((x) => `${x.label} ${fmtIndex(x.index)}`).join(' · ')}</p>
          </>}
          <h4 className="mt-3 mb-2 text-sm font-medium text-text">Para subirlo</h4>
          <div className="flex flex-col gap-2">
            {acts.map((a) => (
              <Button key={a.goal} size="sm" variant={a.goal === 'recuperar' && a.list.length ? 'filled' : 'tonal'} icon={a.icon} disabled={!a.list.length} title={a.hint} className="justify-start"
                onClick={() => setReply({ queue: a.list, goal: a.goal })}>{a.label} ({fmtNum(a.list.length)})</Button>
            ))}
          </div>
          {r.ambassadors.length > 0 && (
            <p className="mt-3 text-xs text-text-2">Posibles embajadores (recomiendan más de una vez):{' '}
              {r.ambassadors.map((a, i) => <span key={a.name}>{i ? ', ' : ''}<button type="button" className="text-primary underline" onClick={() => onSearch('@' + a.name)}>{a.name}</button> ({a.n})</span>)}
            </p>
          )}
        </div>
      </div>
      <BrandReviewsStatus className="mt-3 border-t border-outline-2 pt-2" />
      {reply && <ReplyDialog queue={reply.queue} start={0} goal={reply.goal} onClose={() => { setReply(null); refreshTeam() }} />}
    </ChartCard>
  )
}
