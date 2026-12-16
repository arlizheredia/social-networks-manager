/**
 * Comentarios › Automatizaciones: las respuestas automáticas propuestas para Meta, su aprobación y la medición de qué
 * comentarios de clientes cubriría cada una. Es una simulación: aquí no se activa nada en Meta.
 */
import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { Banner, Button, Card, CardHead, Chip, Dialog, Empty, Field, Icon, IconButton, Input, MenuItem, Popover, Select, SkeletonList, Textarea, Toggle, confirmBox, toast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { copyText, download } from '@/lib/util'
import { uid } from '../db'
import { useTR } from '../tracking'
import { loadAutoData, type AutoData, type AutoPost } from '../auto/load'
import { bestKeywords, foldText, isComplaint, measure, parseKeywords, pctTxt, tryComment, type AutoResult, type Item } from '../auto/measure'
import { detectProposals, type Proposal } from '../auto/detect'
import { validateAuto, withoutTilde, type Issue } from '../auto/validate'
import { blankAuto, duplicateAuto, exportAutos, ignoreProposal, importAutos, insertNew, metaName, moveAuto, restoreProposals, saveAuto, setRaffle, setStatus, useAutos } from '../auto/store'
import { MAX_KEYWORDS, SCOPE_TXT, STATUS_TXT, type Automation, type AutoPriority, type AutoScope, type AutoStatus, type RaffleCfg } from '../auto/types'

const n = (x: number) => x.toLocaleString('es')
const pl = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`
const STATUS_CLS: Record<AutoStatus, string> = { propuesta: 'bg-primary-container text-on-primary-container', prueba: 'bg-warn-container text-warn', aprobada: 'bg-success/15 text-success', descartada: 'bg-surface-3 text-text-2' }
type Filter = 'activas' | AutoStatus
const FILTERS: { id: Filter; label: string }[] = [{ id: 'activas', label: 'Todas' }, { id: 'propuesta', label: 'Propuestas' }, { id: 'prueba', label: 'En prueba' }, { id: 'aprobada', label: 'Aprobadas' }, { id: 'descartada', label: 'Descartadas' }]

/** Publicaciones de sorteo: lo que marcó el usuario y, en las demás, lo que se deduce de su texto. */
const rafflesOf = (posts: AutoPost[], own: Record<string, RaffleCfg>) => Object.fromEntries(posts.map((p) => [p.id, own[p.id] ?? { on: p.raffle }]))

export function Automations() {
  const list = useAutos((s) => s.list), own = useAutos((s) => s.raffles), ignored = useAutos((s) => s.ignored)
  const { tracks, loaded } = useTR()
  const nav = useNavigate()
  const [data, setData] = useState<AutoData | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tid, setTid] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [onlyApproved, setOnlyApproved] = useState(false)
  const [filter, setFilter] = useState<Filter>('activas')
  const [open, setOpen] = useState<string | null>(null)
  const [edit, setEdit] = useState<Automation | null>(null)
  const [rafflesOpen, setRafflesOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const importFile = async (f?: File) => {
    if (!f) return
    try {
      const r = importAutos(await f.text())
      toast([r.added && pl(r.added, 'automatización importada', 'automatizaciones importadas'), r.updated && pl(r.updated, 'actualizada', 'actualizadas'), r.kept && `${pl(r.kept, 'editada aquí se conserva', 'editadas aquí se conservan')}`].filter(Boolean).join(' · '), 'upload_file')
    } catch (e) { toast((e as Error).message) }
  }

  const load = async (say = false) => {
    setBusy(true); setError('')
    try { const d = await loadAutoData(); setData(d); if (say) toast(`Medición hecha con ${pl(d.items.length, 'comentario', 'comentarios')} de clientes`, 'monitoring') }
    catch (e) { setError((e as Error).message || String(e)) }
    finally { setBusy(false) }
  }
  useEffect(() => { if (loaded) void load() }, [loaded]) // eslint-disable-line react-hooks/exhaustive-deps

  const raffles = useMemo(() => rafflesOf(data?.posts || [], own), [data, own])
  const items = useMemo(() => {
    if (!data) return []
    const ids = tid ? new Set(tracks.find((t) => t.id === tid)?.postIds) : null
    const a = from ? Date.parse(from + 'T00:00:00') : 0, b = to ? Date.parse(to + 'T23:59:59') : 0
    return data.items.filter((x) => (!ids || ids.has(x.postId)) && (!a || x.ts >= a) && (!b || (x.ts > 0 && x.ts <= b)))
  }, [data, tid, from, to, tracks])
  // las que compiten por responder, en su orden; las demás (descartadas o sin aprobar) se miden aparte
  const active = useMemo(() => list.filter((a) => (onlyApproved ? a.status === 'aprobada' : a.status !== 'descartada')), [list, onlyApproved])
  const m = useMemo(() => measure(items, active, raffles), [items, active, raffles])
  // a partir de lo que no cubre ninguna de las no descartadas, aunque se esté simulando solo con las aprobadas
  const found = useMemo(() => detectProposals(items, list, raffles, data?.posts || []), [items, list, raffles, data])

  if (!loaded || (!data && !error)) return <SkeletonList rows={4} />
  const shown = list.filter((a) => (filter === 'activas' ? a.status !== 'descartada' : a.status === filter))
  const count = (f: Filter) => list.filter((a) => (f === 'activas' ? a.status !== 'descartada' : a.status === f)).length
  const needClose = active.some((a) => a.scope === 'sorteos-cerrados') && data?.posts.some((p) => raffles[p.id]?.on && !raffles[p.id]?.closed)
  return (
    <div className="space-y-4">
      {error && <Banner tone="err" action={<Button size="sm" variant="text" onClick={() => load()}>Reintentar</Button>}>No se pudieron leer los comentarios: {error}</Banner>}
      <Card>
        <CardHead title="Medición" sub="Simula qué comentarios respondería cada automatización. Aquí no se activa nada en Meta: las aprobadas se configuran allí a mano." actions={<>
          <Button size="sm" variant="text" icon="redeem" disabled={!data?.posts.length} onClick={() => setRafflesOpen(true)}>Sorteos</Button>
          <Button size="sm" icon={busy ? 'progress_activity' : 'monitoring'} disabled={busy} onClick={() => load(true)}>Medir</Button>
        </>} />
        <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <label className="col-span-2 text-xs text-text-2">Comentarios de<Select className="!h-10" value={tid} onChange={(e) => setTid(e.target.value)}><option value="">Todos los seguimientos</option>{tracks.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></label>
          <label className="text-xs text-text-2">Desde<Input type="date" className="!h-10" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
          <label className="text-xs text-text-2">Hasta<Input type="date" className="!h-10" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
        </div>
        {!items.length ? (
          <Empty icon={<Icon name="forum" />} title="No hay comentarios de clientes que medir">{data?.items.length ? 'Cambia el seguimiento o las fechas.' : <>Extrae comentarios en un seguimiento y vuelve aquí.<div className="mt-3"><Button icon="track_changes" onClick={() => nav('/comentarios')}>Ir a Seguimiento</Button></div></>}</Empty>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              <Figure label="Comentarios de clientes" value={n(m.total)} sub={`${n(m.needs)} necesitan respuesta`} />
              <Figure label="Cubiertos, del total" value={pctTxt(m.covered, m.total)} sub={pl(m.covered, 'comentario', 'comentarios')} />
              <Figure label="Cubiertos, de los que necesitan respuesta" value={pctTxt(m.coveredNeeds, m.needs)} sub={`${n(m.needs - m.coveredNeeds)} quedan para el revisor`} />
              <Figure label="Quejas respondidas por error" value={n(m.complaints)} sub="Deben ir siempre al revisor" warn={m.complaints > 0} />
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-text-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5"><Toggle small checked={onlyApproved} onChange={setOnlyApproved} label="Simular solo con las aprobadas" />Simular solo con las aprobadas</label>
              {m.multi > 0 && <span>{pl(m.multi, 'comentario activa', 'comentarios activan')} más de una: responde la primera de la lista.</span>}
            </div>
            {data && <ExcludedNote data={data} />}
            {needClose && <p className="mt-2 flex items-start gap-1.5 text-xs text-warn"><Icon name="info" className="!text-[16px]" /><span>Hay sorteos sin fecha de cierre: se miden como abiertos. Indícala en <b>Sorteos</b> para medir la respuesta de sorteo cerrado.</span></p>}
          </>
        )}
      </Card>

      {!!items.length && <Detected found={found} ignored={ignored} needs={m.needs} onReview={(p) => setEdit(p.kind === 'ampliar' ? p.auto : { ...p.auto, id: uid('auto_') })} />}

      {!!list.length && <TryCard active={active} />}

      <Card>
        <CardHead title="Automatizaciones" sub="En orden de prioridad: si un comentario activa varias, Meta responde con la primera." actions={<>
          <Button size="sm" variant="tonal" icon="add" onClick={() => setEdit(blankAuto(list))}>Nueva</Button>
          <Popover align="right" trigger={(o) => <IconButton icon="import_export" label="Importar / exportar automatizaciones" onClick={o} />}>
            {(close) => <>
              <MenuItem icon="upload_file" onClick={() => { close(); fileRef.current?.click() }}>Importar desde archivo (JSON)</MenuItem>
              <MenuItem icon="download" disabled={!list.length} onClick={() => { close(); download(`automatizaciones-${new Date().toISOString().slice(0, 10)}.json`, exportAutos(), 'application/json') }}>Exportar todas (JSON)</MenuItem>
            </>}
          </Popover>
        </>} />
        <input ref={fileRef} type="file" hidden accept=".json,application/json" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void importFile(f) }} />
        {!list.length ? (
          <Empty icon={<Icon name="smart_toy" />} title="Aún no hay automatizaciones">Importa el archivo de automatizaciones del equipo o crea la primera.<div className="mt-3 flex flex-wrap justify-center gap-2"><Button icon="upload_file" onClick={() => fileRef.current?.click()}>Importar archivo</Button><Button variant="outlined" icon="add" onClick={() => setEdit(blankAuto(list))}>Crear una</Button></div></Empty>
        ) : <>
        <div className="mb-3 flex flex-wrap gap-2">{FILTERS.map((f) => <Chip key={f.id} selected={filter === f.id} onClick={() => setFilter(f.id)}>{`${f.label} (${count(f.id)})`}</Chip>)}</div>
        {!shown.length ? <p className="py-6 text-center text-sm text-text-2">No hay ninguna en este estado.</p> : (
          <ol className="divide-y divide-outline-2 overflow-hidden rounded-2xl border border-outline-2">
            {shown.map((a, i) => {
              const inSim = m.by.get(a.id)
              return <Row key={a.id} a={a} r={inSim} total={m.total} needs={m.needs} names={list} posts={data?.posts || []} open={open === a.id} onToggle={() => setOpen(open === a.id ? null : a.id)} onEdit={setEdit}
                first={!i} last={i === shown.length - 1} onMove={(d) => moveAuto(a.id, d, new Set(shown.map((x) => x.id)))} />
            })}
          </ol>
        )}
        </>}
      </Card>

      {m.uncovered.some((x) => x.needs) && <Uncovered items={m.uncovered.filter((x) => x.needs)} />}
      {edit && <Editor key={edit.id} a={edit} isNew={!list.some((x) => x.id === edit.id)} list={active} items={items} raffles={raffles} posts={data?.posts || []} onClose={() => setEdit(null)} />}
      <RafflesDialog open={rafflesOpen} onClose={() => setRafflesOpen(false)} posts={data?.posts || []} raffles={raffles} />
    </div>
  )
}

function Figure({ label, value, sub, warn }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className="rounded-2xl bg-surface-2 px-4 py-3">
      <div className="text-xs text-text-2">{label}</div>
      <div className={cn('text-2xl tabular-nums', warn && 'text-warn')}>{value}</div>
      <div className="text-xs text-text-2">{sub}</div>
    </div>
  )
}

const KIND: Record<Proposal['kind'], { txt: string; icon: string; cls: string }> = {
  nueva: { txt: 'Nueva', icon: 'add_circle', cls: 'bg-primary-container text-on-primary-container' },
  ampliar: { txt: 'Ampliar', icon: 'playlist_add', cls: 'bg-success/15 text-success' },
  dinamica: { txt: 'Dinámica de una publicación', icon: 'quiz', cls: 'bg-secondary-container text-on-secondary-container' },
  frase: { txt: 'Frase repetida', icon: 'format_quote', cls: 'bg-surface-3 text-text-2' },
}
/** Propuestas a partir de los comentarios sin cubrir: se revisan en el editor antes de añadirlas. */
function Detected({ found, ignored, needs, onReview }: { found: Proposal[]; ignored: string[]; needs: number; onReview: (p: Proposal) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const list = found.filter((p) => !ignored.includes(p.key)), hidden = found.length - list.length
  return (
    <Card>
      <CardHead title="Propuestas detectadas" sub="Lo que más se repite entre los comentarios que necesitan respuesta y ninguna automatización cubre. Las quejas no cuentan: las responde el revisor." />
      {!list.length ? <p className="py-2 text-sm text-text-2">{hidden ? 'No hay más propuestas que las ignoradas.' : 'No hay nada que se repita lo suficiente para proponer una automatización.'}</p> : (
        <ul className="divide-y divide-outline-2 overflow-hidden rounded-2xl border border-outline-2">
          {list.map((p) => {
            const k = KIND[p.kind], on = open === p.key
            return (
              <li key={p.key}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pr-2">
                  <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : p.key)} className="flex min-w-[min(100%,16rem)] flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-text/5">
                    <Icon name={k.icon} className="text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-medium">{p.kind === 'frase' ? `«${p.auto.keywords[0]}»` : p.kind === 'ampliar' ? `${p.auto.code} · ${p.auto.name}` : p.auto.name}</span><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', k.cls)}>{k.txt}</span></span>
                      <span className="block text-xs text-text-2">Cubriría {pl(p.gain, 'comentario', 'comentarios')} más ({pctTxt(p.gain, needs)} de los que necesitan respuesta) · {pl(p.people, 'persona', 'personas')}</span>
                      <span className="block truncate text-xs text-text-2">{p.adds ? 'Añadir: ' : 'Palabras: '}{(p.adds || p.auto.keywords).join(', ')}</span>
                    </span>
                  </button>
                  <div className="ml-auto flex items-center gap-1 pb-2 sm:pb-0">
                    <Button size="sm" variant="tonal" icon="rate_review" onClick={() => onReview(p)}>Revisar</Button>
                    <IconButton icon="visibility_off" label={`Ignorar la propuesta: ${p.auto.name}`} onClick={() => { ignoreProposal(p.key); toast('Propuesta ignorada', 'visibility_off') }} />
                  </div>
                </div>
                {on && <div className="border-t border-outline-2 bg-surface-2/40 px-4 pt-1 pb-3"><p className="pt-2 text-xs text-text-2">{SCOPE_TXT[p.auto.scope]}.</p><Samples title="Comentarios que cubriría" items={p.samples} /></div>}
              </li>
            )
          })}
        </ul>
      )}
      {hidden > 0 && <Button size="sm" variant="text" className="mt-2" icon="visibility" onClick={restoreProposals}>{`Volver a mostrar ${pl(hidden, 'ignorada', 'ignoradas')}`}</Button>}
    </Card>
  )
}

/** Lo que no cumple las reglas del equipo o las normas de Meta. */
function Issues({ issues, ok }: { issues: Issue[]; ok?: boolean }) {
  if (!issues.length) return ok ? <p className="flex items-center gap-1.5 text-xs text-success"><Icon name="verified" className="!text-[16px]" />Cumple las reglas del equipo y las normas de Meta que revisa la app.</p> : null
  return (
    <ul className="space-y-1">
      {[...issues].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1)).map((x) => <li key={x.text} className={cn('flex items-start gap-1.5 text-xs', x.level === 'error' ? 'text-error' : 'text-warn')}><Icon name={x.level === 'error' ? 'error' : 'warning'} className="!text-[16px]" /><span><b className="font-medium">{x.level === 'error' ? 'Corregir: ' : 'Revisar: '}</b>{x.text}</span></li>)}
    </ul>
  )
}

function ExcludedNote({ data }: { data: AutoData }) {
  const x = data.excluded
  return (
    <details className="mt-2 text-xs text-text-2">
      <summary className="cursor-pointer select-none">No cuentan {n(x.brand + x.postAuthor)} comentarios de la marca, su equipo y los autores de las publicaciones{x.duplicate ? `, ni ${n(x.duplicate)} repetidos` : ''}</summary>
      <p className="mt-1">Perfiles excluidos: {x.teamNames.join(', ') || 'ninguno'}. Si falta alguien del equipo, añádelo en Analizar y responder › Comentarios › Equipo.</p>
    </details>
  )
}

/** Pega un comentario y mira cuál respondería. */
function TryCard({ active }: { active: Automation[] }) {
  const [text, setText] = useState('')
  const res = useMemo(() => (foldText(text) ? tryComment(text, active) : []), [text, active])
  return (
    <Card>
      <CardHead title="Probar un comentario" sub="Escribe o pega un comentario para ver qué automatización se activaría." />
      <Input icon="chat" aria-label="Comentario de prueba" placeholder="Ej.: ¿Cuánto cuesta el combo?" value={text} onChange={(e) => setText(e.target.value)} />
      {!!foldText(text) && (
        <div className="mt-3 space-y-2 text-sm" aria-live="polite">
          {!res.length && <p className="text-text-2">No se activa ninguna: lo respondería el revisor.</p>}
          {res.map(({ a, keys }, i) => (
            <div key={a.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <Icon name={i ? 'subdirectory_arrow_right' : 'check_circle'} className={cn('!text-[18px]', i ? 'text-text-3' : 'text-success')} />
              <b className="font-medium">{a.code} · {a.name}</b>
              <span className="text-xs text-text-2">{i ? 'también se activa, pero tiene menos prioridad' : 'respondería'} · por {keys.map((k) => `«${k}»`).join(', ')}{a.scope !== 'todas' ? ` · ${SCOPE_TXT[a.scope].toLowerCase()}` : ''}</span>
            </div>
          ))}
          {isComplaint(text) && <p className="flex items-start gap-1.5 text-xs text-warn"><Icon name="warning" className="!text-[16px]" />Parece una queja: debe responderla el revisor, a mano.</p>}
        </div>
      )}
    </Card>
  )
}

function Row({ a, r, total, needs, names, posts, open, onToggle, onEdit, first, last, onMove }: {
  a: Automation; r?: AutoResult; total: number; needs: number; names: Automation[]; posts: AutoPost[]; open: boolean; onToggle: () => void; onEdit: (a: Automation) => void; first: boolean; last: boolean; onMove: (d: -1 | 1) => void
}) {
  const answered = r?.answered.length ?? 0, p = total ? (answered / total) * 100 : 0
  const errs = validateAuto(a, names).filter((x) => x.level === 'error').length
  const none = a.scope === 'mensajes' ? 'No se mide: responde mensajes privados, no comentarios'
    : !r ? (a.status === 'descartada' ? 'Descartada: no entra en la simulación' : 'Sin aprobar: no entra en esta simulación')
      : a.scope === 'publicaciones' && !a.postIds?.length ? 'Plantilla: duplícala y elige su publicación para medirla' : !a.keywords.length ? 'Sin palabras clave' : ''
  return (
    <li>
      <div className="flex items-center gap-1 pr-2">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-text/5">
          <Icon name="expand_more" className={cn('text-text-2 transition-transform duration-200', open && 'rotate-180')} />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-sm font-medium">{a.code} · {a.name}</span><span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', STATUS_CLS[a.status])}>{STATUS_TXT[a.status]}</span><span className="text-xs text-text-2">Prioridad {a.priority.toLowerCase()}</span>{!none && errs > 0 && <span className="text-xs text-error">{pl(errs, 'corrección pendiente', 'correcciones pendientes')}</span>}</span>
            {none ? <span className="block text-xs text-text-2">{none}</span> : (
              <span className="mt-1 flex items-center gap-2 text-xs text-text-2">
                <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-surface-3 sm:w-40"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(100, p)}%` }} /></span>
                <span className="min-w-0"><b className="font-medium text-text tabular-nums">{pctTxt(answered, total)}</b> · responde {n(answered)}{r!.matched.length !== answered ? ` de ${n(r!.matched.length)} que activa` : ''}{r!.complaints.length ? <span className="text-warn"> · {pl(r!.complaints.length, 'queja', 'quejas')}</span> : null}</span>
              </span>
            )}
          </span>
        </button>
        <div className="hidden sm:flex">
          <IconButton size="sm" icon="arrow_upward" label={`Dar más prioridad a ${a.code}`} disabled={first} onClick={() => onMove(-1)} />
          <IconButton size="sm" icon="arrow_downward" label={`Dar menos prioridad a ${a.code}`} disabled={last} onClick={() => onMove(1)} />
        </div>
        <Popover align="right" wrapClassName="shrink-0" trigger={(o) => <IconButton icon="more_vert" label={`Opciones de ${a.code}`} onClick={o} />}>
          {(close) => <>
            <MenuItem icon="edit" onClick={() => { close(); onEdit(a) }}>Editar</MenuItem>
            <MenuItem icon="content_copy" onClick={() => { close(); onEdit(duplicateAuto(a, names)) }}>Duplicar para probar</MenuItem>
            {!first && <MenuItem icon="arrow_upward" onClick={() => { close(); onMove(-1) }}>Subir prioridad</MenuItem>}
            {!last && <MenuItem icon="arrow_downward" onClick={() => { close(); onMove(1) }}>Bajar prioridad</MenuItem>}
            {a.status === 'descartada' ? <MenuItem icon="undo" onClick={() => { close(); setStatus(a.id, 'propuesta') }}>Recuperar como propuesta</MenuItem>
              : <MenuItem icon="block" danger onClick={() => { close(); setStatus(a.id, 'descartada'); toast(`${a.code} descartada: sigue en «Descartadas»`, 'block') }}>Descartar</MenuItem>}
          </>}
        </Popover>
      </div>
      {open && <Detail a={a} r={none ? undefined : r} total={total} needs={needs} names={names} posts={posts} onEdit={onEdit} />}
    </li>
  )
}

function Detail({ a, r, total, needs, names, posts, onEdit }: { a: Automation; r?: AutoResult; total: number; needs: number; names: Automation[]; posts: AutoPost[]; onEdit: (a: Automation) => void }) {
  const issues = validateAuto(a, names)
  const inNeeds = r ? r.answered.filter((x) => x.needs).length : 0
  return (
    <div className="space-y-4 border-t border-outline-2 bg-surface-2/40 px-4 py-4 text-sm">
      <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
        <Info label="Propósito">{a.purpose || '—'}</Info>
        <Info label="Importancia">{a.importance || '—'}</Info>
        <Info label="Dónde se activa">{SCOPE_TXT[a.scope]}{a.scope === 'publicaciones' && a.postIds?.length ? `: ${a.postIds.map((id) => posts.find((p) => p.id === id)?.label || 'publicación eliminada').join(', ')}` : ''}</Info>
        <Info label="Nombre en Meta"><code className="text-xs">{metaName(a)}</code></Info>
      </div>
      <Info label={`Palabras clave (${a.keywords.length})`}>
        {a.keywords.length ? <span className="mt-1 flex flex-wrap gap-1.5">{(r?.byKeyword ?? a.keywords.map((k) => ({ k, n: 0 }))).map(({ k, n: c }) => <span key={k} className={cn('rounded-md bg-surface-3 px-2 py-0.5 text-xs', r && !c && 'text-text-3')}>{k}{r ? <b className="ml-1 font-medium tabular-nums">{n(c)}</b> : null}</span>)}</span> : '—'}
      </Info>
      <div className="grid gap-3 md:grid-cols-2">
        <Message label="Respuesta pública" text={a.publicReply} />
        <Message label="Mensaje privado" text={a.privateReply} />
      </div>
      <Issues issues={issues} ok />
      {a.notes && <Info label="Notas">{a.notes}</Info>}
      {a.measure && <Info label="Cómo medir en Meta">{a.measure}</Info>}
      {r && (
        <div className="rounded-2xl border border-outline-2 bg-surface p-3">
          <div className="mb-1 text-xs font-medium text-text-2">Medición</div>
          <p>Activa {pl(r.matched.length, 'comentario', 'comentarios')} y respondería {n(r.answered.length)}: el {pctTxt(r.answered.length, total)} del total y el {pctTxt(inNeeds, needs)} de los que necesitan respuesta.{r.overlaps.length ? ` Coincide con ${r.overlaps.slice(0, 3).map((o) => `${names.find((x) => x.id === o.id)?.code} (${n(o.n)})`).join(', ')}.` : ''}</p>
          {!!r.complaints.length && <Samples title="Quejas que respondería por error" items={r.complaints} warn />}
          <Samples title="Comentarios que respondería" items={r.answered} />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {a.status !== 'aprobada' && a.status !== 'descartada' && <Button size="sm" icon="check" onClick={async () => {
          const q = r?.complaints.length || 0
          if (a.keywords.length > MAX_KEYWORDS) { toast(`Tiene ${a.keywords.length} palabras clave: deja como máximo ${MAX_KEYWORDS} antes de aprobarla`); return }
          if (!a.keywords.length && a.scope !== 'mensajes' && a.scope !== 'publicaciones') { toast('Añade palabras clave antes de aprobarla'); return }
          const why = [q && `Respondería ${pl(q, 'comentario que parece una queja', 'comentarios que parecen quejas')}. El revisor tendrá que estar pendiente de ellos.`, ...issues.filter((x) => x.level === 'error').map((x) => x.text)].filter(Boolean).join('\n\n')
          if (why && !(await confirmBox(`¿Aprobar ${a.code}?`, why, 'Aprobar de todos modos'))) return
          setStatus(a.id, 'aprobada'); toast(`${a.code} aprobada`, 'check_circle')
        }}>Aprobar</Button>}
        {a.status === 'aprobada' && <Button size="sm" variant="outlined" icon="undo" onClick={() => setStatus(a.id, 'prueba')}>Quitar aprobación</Button>}
        <Button size="sm" variant="outlined" icon="edit" onClick={() => onEdit(a)}>Editar</Button>
      </div>
    </div>
  )
}
const Info = ({ label, children }: { label: string; children: ReactNode }) => <div><div className="text-xs font-medium text-text-2">{label}</div><div>{children}</div></div>
function Message({ label, text }: { label: string; text: string }) {
  return (
    <div className="rounded-2xl border border-outline-2 bg-surface p-3">
      <div className="mb-1 flex items-center justify-between text-xs font-medium text-text-2">{label}{text && <IconButton size="sm" icon="content_copy" label={`Copiar: ${label.toLowerCase()}`} onClick={async () => toast((await copyText(text)) ? 'Copiado' : 'No se pudo copiar')} />}</div>
      <p className="max-h-56 overflow-y-auto whitespace-pre-line">{text || <span className="text-text-2">No lleva.</span>}</p>
    </div>
  )
}
/** Ejemplos reales (los que más se repiten primero no aportan: se muestran tal como llegaron). */
function Samples({ title, items, warn }: { title: string; items: Item[]; warn?: boolean }) {
  const [max, setMax] = useState(5)
  if (!items.length) return null
  return (
    <div className="mt-3">
      <div className={cn('mb-1 text-xs font-medium', warn ? 'text-warn' : 'text-text-2')}>{title} ({n(items.length)})</div>
      <ul className="space-y-1">{items.slice(0, max).map((x) => <li key={x.id} className="flex items-start gap-2 text-[13px]"><span className="min-w-0 flex-1 break-words"><span className="text-text-2">{x.author}:</span> {x.text}</span>{/^https:\/\//.test(x.url) && <a href={x.url} target="_blank" rel="noopener" className="shrink-0 text-xs">Ver</a>}</li>)}</ul>
      {items.length > max && <Button size="sm" variant="text" onClick={() => setMax(max + 20)}>Ver más</Button>}
    </div>
  )
}

function Uncovered({ items }: { items: Item[] }) {
  return (
    <Card>
      <CardHead title="Sin cubrir" sub="Comentarios que necesitan respuesta y no activan ninguna automatización. Sirven para ampliar palabras clave o crear una nueva." />
      <Samples title="Comentarios" items={items} />
    </Card>
  )
}

/* ---------- Crear y editar ---------- */
function Editor({ a, isNew, list, items, raffles, posts, onClose }: { a: Automation; isNew: boolean; list: Automation[]; items: Item[]; raffles: Record<string, RaffleCfg>; posts: AutoPost[]; onClose: () => void }) {
  const [d, setD] = useState(a)
  const [kw, setKw] = useState(a.keywords.join(', '))
  const set = (x: Partial<Automation>) => setD((y) => ({ ...y, ...x }))
  const draft: Automation = { ...d, keywords: parseKeywords(kw) }
  const key = useDeferredValue(JSON.stringify([draft.keywords, draft.scope, draft.postIds]))
  const r = useMemo(() => {
    const [keywords, scope, postIds] = JSON.parse(key) as [string[], AutoScope, string[] | undefined]
    const x = { ...a, keywords, scope, postIds }
    // la nueva se mide donde quedará al guardarla: antes de las más generales
    const sim = list.some((y) => y.id === a.id) ? list.map((y) => (y.id === a.id ? x : y)) : insertNew(list, x)
    const m = measure(items, sim, raffles), before = measure(items, list, raffles)
    return { me: m.by.get(a.id)!, total: m.total, gain: m.covered - before.covered }
  }, [key, a, list, items, raffles])
  // (al ampliar una existente, la ficha llega ya con las palabras nuevas: se compara con la guardada)
  const dirty = JSON.stringify(draft) !== JSON.stringify(useAutos.getState().list.find((x) => x.id === a.id) ?? a)
  const issues = validateAuto(draft, useAutos.getState().list)
  const plain = withoutTilde(draft.keywords).filter((k) => !draft.keywords.some((x) => x.toLowerCase() === k))
  const close = async () => { if (!dirty || (await confirmBox('¿Cerrar sin guardar?', 'Se perderán los cambios de esta automatización.', 'Cerrar sin guardar', true))) onClose() }
  const over = draft.keywords.length > MAX_KEYWORDS
  const can = !over && !!d.name.trim() && /^K24-\d{2,}$/.test(d.code) && !useAutos.getState().list.some((x) => x.id !== a.id && x.code === d.code)
  return (
    <Dialog open wide onClose={close} title={isNew ? 'Nueva automatización' : `Editar ${a.code}`}
      actions={<><Button variant="text" onClick={close}>Cancelar</Button><Button icon="save" disabled={!can || (!dirty && !isNew)} onClick={() => { saveAuto({ ...draft, name: d.name.trim() }); toast(`${d.code} guardada, en prueba`, 'science'); onClose() }}>Guardar en prueba</Button></>}>
      {a.status === 'aprobada' && <Banner tone="info" className="mb-4">Está aprobada. Al guardar cambios vuelve a prueba, para que la apruebes de nuevo.</Banner>}
      <div className="grid gap-x-4 sm:grid-cols-[8rem_1fr_9rem]">
        <Field label="Código" hint={/^K24-\d{2,}$/.test(d.code) ? (can || !d.name.trim() ? undefined : 'Ya existe') : 'Formato K24-16'}><Input value={d.code} onChange={(e) => set({ code: e.target.value.toUpperCase().trim() })} /></Field>
        <Field label="Nombre" hint={d.name.trim() ? `En Meta: ${metaName(d)}` : undefined}><Input autoFocus={isNew} maxLength={80} placeholder="Ej.: Horario de atención" value={d.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Prioridad"><Select value={d.priority} onChange={(e) => set({ priority: e.target.value as AutoPriority })}>{['Alta', 'Media', 'Baja'].map((x) => <option key={x}>{x}</option>)}</Select></Field>
      </div>
      <Field label={<>Palabras clave <span className={cn('font-normal', over ? 'text-error' : 'text-text-2')}>· {draft.keywords.length} de {MAX_KEYWORDS}</span></>} hint={over ? `Sobran ${draft.keywords.length - MAX_KEYWORDS}: el máximo es ${MAX_KEYWORDS}.` : 'Separadas por comas. Cada una debe aparecer entera en el comentario. Escríbelas sin tilde, como se suele escribir desde el móvil.'}><Textarea rows={3} value={kw} onChange={(e) => setKw(e.target.value)} placeholder="horario, a que hora abren, a qué hora abren" /></Field>
      {(over || !!plain.length) && (
        <div className="-mt-2 mb-3 flex flex-wrap gap-1">
          {over && <Button size="sm" variant="tonal" icon="filter_alt" onClick={() => setKw(bestKeywords(draft, items, raffles).join(', '))}>{`Dejar las ${MAX_KEYWORDS} que más cubren`}</Button>}
          {!!plain.length && <Button size="sm" variant="text" icon="spellcheck" onClick={() => setKw([...new Set(draft.keywords.map((k) => withoutTilde([k])[0] ?? k))].join(', '))}>Escribirlas sin tilde</Button>}
        </div>
      )}
      <Field label="Dónde se activa"><Select value={d.scope} onChange={(e) => set({ scope: e.target.value as AutoScope })}>{(Object.keys(SCOPE_TXT) as AutoScope[]).map((k) => <option key={k} value={k}>{SCOPE_TXT[k]}</option>)}</Select></Field>
      {d.scope === 'publicaciones' && (
        <Field label="Publicaciones">
          <div className="max-h-44 overflow-y-auto rounded-2xl border border-outline-2">{posts.map((p) => { const on = !!d.postIds?.includes(p.id); return <label key={p.id} className="flex cursor-pointer items-center gap-3 border-b border-outline-2 px-3 py-2 text-sm last:border-0"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={on} onChange={() => set({ postIds: on ? d.postIds!.filter((x) => x !== p.id) : [...(d.postIds || []), p.id] })} /><span className="min-w-0 flex-1 truncate">{p.label}</span><span className="text-xs text-text-2">{n(p.n)}</span></label> })}</div>
        </Field>
      )}
      <div className="mb-4 rounded-2xl bg-surface-2 p-3 text-sm" aria-live="polite">
        {d.scope === 'mensajes' ? <p className="text-text-2">Responde mensajes privados, así que no se puede medir con comentarios.</p> : !items.length ? <p className="text-text-2">No hay comentarios con los que medir.</p> : <>
          <p>Activa <b className="font-medium">{pl(r.me.matched.length, 'comentario', 'comentarios')}</b> y respondería {n(r.me.answered.length)} ({pctTxt(r.me.answered.length, r.total)}). {r.gain > 0 ? `Cubre ${pl(r.gain, 'comentario', 'comentarios')} más que ahora.` : r.gain < 0 ? `Deja sin cubrir ${pl(-r.gain, 'comentario', 'comentarios')} que ahora sí se cubren.` : 'No cambia lo que ya se cubre.'}</p>
          {r.me.byKeyword.some((x) => x.n) && <p className="mt-1 text-xs text-text-2">{r.me.byKeyword.filter((x) => x.n).slice(0, 12).map((x) => `${x.k} ${n(x.n)}`).join(' · ')}</p>}
          {!!r.me.complaints.length && <Samples title="Quejas que respondería por error" items={r.me.complaints} warn />}
          <Samples title="Comentarios que respondería" items={r.me.answered} />
        </>}
      </div>
      <Field label="Respuesta pública" hint="Corta, sin enlaces y terminada en una pregunta."><Textarea rows={3} value={d.publicReply} onChange={(e) => set({ publicReply: e.target.value })} /></Field>
      <Field label="Mensaje privado" hint="Opcional. Meta solo permite uno por comentario, así que debe ir completo."><Textarea rows={6} value={d.privateReply} onChange={(e) => set({ privateReply: e.target.value })} /></Field>
      <div className="mb-4 rounded-2xl bg-surface-2 p-3" aria-live="polite"><div className="mb-1 text-xs font-medium text-text-2">Revisión</div><Issues issues={issues} ok /></div>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label="Propósito"><Textarea rows={3} value={d.purpose} onChange={(e) => set({ purpose: e.target.value })} /></Field>
        <Field label="Importancia"><Textarea rows={3} value={d.importance} onChange={(e) => set({ importance: e.target.value })} /></Field>
        <Field label="Notas"><Textarea rows={3} value={d.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
        <Field label="Cómo medir en Meta"><Textarea rows={3} value={d.measure} onChange={(e) => set({ measure: e.target.value })} /></Field>
      </div>
    </Dialog>
  )
}

/** Qué publicaciones son de sorteo y cuándo cerraron (de ello depende qué respuesta de sorteo se activa). */
function RafflesDialog({ open, onClose, posts, raffles }: { open: boolean; onClose: () => void; posts: AutoPost[]; raffles: Record<string, RaffleCfg> }) {
  return (
    <Dialog open={open} onClose={onClose} wide title="Publicaciones de sorteo" actions={<Button onClick={onClose}>Listo</Button>}>
      <p className="mb-3 text-sm text-text-2">La app las propone por su texto: corrige las que no lo sean. Con la fecha de cierre, los comentarios posteriores a ese día cuentan para la respuesta de sorteo cerrado.</p>
      <ul className="divide-y divide-outline-2 rounded-2xl border border-outline-2">
        {posts.map((p) => {
          const r = raffles[p.id] || { on: false }
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
              <span className="min-w-[min(100%,12rem)] flex-1"><span className="block truncate text-sm">{p.label}</span><span className="text-xs text-text-2">{pl(p.n, 'comentario de clientes', 'comentarios de clientes')}</span></span>
              {r.on && <label className="flex items-center gap-2 text-xs text-text-2">Cerró el<Input type="date" className="!h-9" value={(r.closed || '').slice(0, 10)} onChange={(e) => setRaffle(p.id, { on: true, closed: e.target.value || undefined })} /></label>}
              <Toggle checked={r.on} label={`«${p.label}» es un sorteo`} onChange={(on) => setRaffle(p.id, { ...r, on })} />
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}
