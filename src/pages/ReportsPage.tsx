import { CompReportsTab } from '@/features/competition/components'
import { checkAI } from '@/features/ai/guard'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useTransition } from 'react'
import { useFitHeight } from '@/lib/useFitHeight'
import { useSearchParams } from 'react-router'
import { Banner, Button, Card, Chip, Dialog, Empty, Field, FullEditor, Icon, IconButton, Input, MenuItem, PageHead, Popover, Select, Tabs, Textarea, toast, confirmBox } from '@/components/ui'
import { copyRich, copyText } from '@/lib/util'
import { downloadHtml, downloadWord, printPdf, reportTextToHtml } from '@/lib/docexport'
import { generate, useAI, withTask } from '@/features/ai/engine'
import { NeedsAI } from '@/features/ai/AIDialog'
import { buildReport, whatsappMessage, type ReportModel } from '@/features/comments/report'
import { reportHtml, reportPlainText } from '@/features/comments/reportHtml'
import { focusName, focusSubj } from '@/features/comments/analysis'
import { setPrefs, usePrefs } from '@/features/comments/prefs'
import { countTxt, inHistory, trackProgress, trackWhen, useTR } from '@/features/comments/tracking'
import { useExplore } from '@/features/comments/explore'
import { usePublisher } from '@/features/publisher/store'
import { buildDiffusionRangeReport, diffusionRangeFileName, entriesIn, ymd } from '@/features/publisher/report'
import { entryTitle } from '@/features/publisher/logic'

function WhatsAppDialog({ m, open, onClose }: { m: ReportModel; open: boolean; onClose: () => void }) {
  const prefs = usePrefs()
  const aiReady = useAI((s) => s.installed)
  const [text, setText] = useState('')
  const [busy, startAi] = useTransition()
  const sign = prefs.waSign || m.author
  useEffect(() => { if (open) setText(whatsappMessage(m, prefs.waTone) + (sign ? '\n\n— ' + sign : '')) }, [open, prefs.waTone, sign, m])
  const ai = () => startAi(async () => {
    try {
      const tone = { cercano: 'cercano y profesional, en forma impersonal (por ejemplo, «se revisaron»)', formal: 'formal, en forma impersonal (por ejemplo, «se revisaron»)', breve: 'muy breve (2 o 3 frases), en forma impersonal' }[prefs.waTone]
      const sys = 'Eres un especialista en comunicación y redes sociales. Escribes mensajes para WhatsApp en español, claros y humanos, para personas sin conocimientos técnicos. Usa lenguaje sencillo. Nunca uses términos técnicos como "índice neto", "puntos", "KPI" o porcentajes complicados: habla de cantidades de comentarios. No menciones la inteligencia artificial. No inventes datos. Usa *negrita* de WhatsApp con moderación y como mucho 3 emojis. Responde solo con el mensaje.'
      const user = `Escribe un mensaje ${tone} para un canal de WhatsApp que acompañe un informe de comentarios en redes sociales. Incluye: cuántos comentarios se analizaron; cuántos hablan de ${m.focus ? focusSubj(m.focus.q) : m.terms.join(', ') || 'la marca'} y cuántos de esos son positivos y negativos; quiénes comentan en contra de la marca con dos o tres ejemplos breves de lo que dicen; y, de los positivos, solo quiénes son los que más comentan a favor. No des opiniones personales. Máximo 700 caracteres. Termina indicando que se adjunta el informe.${sign ? ' Firma: ' + sign + '.' : ''}\n\nMensaje base con los datos correctos (reescríbelo con naturalidad):\n${whatsappMessage(m, 'cercano')}`
      let t = (await withTask('Redactando el mensaje', (p) => generate(sys, user, { onProgress: p }))).replace(/^```\w*\n?|```$/g, '').trim()
      try { const j = JSON.parse(t); t = j.mensaje || j.message || t } catch { /* texto */ }
      if (!t) throw new Error('La IA no devolvió texto.')
      const base = whatsappMessage(m, 'cercano')
      if (!checkAI(t, { min: 60, source: base + ' ' + (sign || '') + ' informe comentarios redes sociales adjunta marca', grounded: 0.3 })) throw new Error('el texto redactado no corresponde al informe; se mantiene el mensaje con los datos.')
      setText(t); toast('Redactado con la IA. Revísalo antes de enviarlo.')
    } catch (e) { toast('IA: ' + (e as Error).message) }
  })
  return (
    <Dialog open={open} onClose={onClose} title="Mensaje para WhatsApp" className="!w-[min(720px,calc(100vw-32px))]" icon={<Icon name="chat" className="text-success" />}
      actions={<><Button variant="text" icon="auto_awesome" disabled={!aiReady || busy} onClick={ai}>{busy ? 'Redactando…' : 'Redactar con IA'}</Button><Button variant="outlined" icon="open_in_new" onClick={() => window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener')}>Abrir en WhatsApp</Button><Button icon="content_copy" onClick={async () => toast((await copyText(text)) ? 'Mensaje copiado: pégalo en WhatsApp junto al informe' : 'No se pudo copiar')}>Copiar mensaje</Button></>}>
      <div className="mb-3 flex flex-wrap gap-3">
        <Field label="Tono" className="!mb-0"><Select value={prefs.waTone} onChange={(e) => setPrefs({ waTone: e.target.value as typeof prefs.waTone })}><option value="cercano">Cercano</option><option value="formal">Formal</option><option value="breve">Muy breve</option></Select></Field>
        <Field label="Firma" className="!mb-0 flex-1"><Input className="!h-10" value={prefs.waSign} placeholder={m.author} onChange={(e) => setPrefs({ waSign: e.target.value })} /></Field>
      </div>
      <Textarea rows={12} className="h-[min(38dvh,340px)]" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-1 text-xs text-text-2">{[...text].length} caracteres</div>
    </Dialog>
  )
}

function CommentsReport() {
  const [params] = useSearchParams()
  const { tracks, runs } = useTR()
  const prefs = usePrefs()
  const aiReady = useAI((s) => s.installed)
  const explore = useExplore()
  const done = tracks.filter((t) => inHistory(t) && !runs.includes(t.id))
  const [source, setSource] = useState<'tracks' | 'open'>('tracks')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [opts, setOpts] = useState({ ...prefs.report })
  const [model, setModel] = useState<ReportModel | null>(null)
  const [prog, setProg] = useState<string | null>(null)
  const [err, setErr] = useState('')
  const [wa, setWa] = useState(false)
  const pickFromUrl = useEffectEvent(() => {
    const t = params.get('t')
    const valid = (prefs.repSel || []).filter((id) => done.some((x) => x.id === id))
    setSel(new Set(t ? t.split(',').filter((id) => done.some((x) => x.id === id)) : valid))
  })
  useEffect(() => { pickFromUrl() }, [params, tracks.length])
  // periodo de los COMENTARIOS (no de los seguimientos): por fecha del comentario o de su extracción
  const [rng, setRng] = useState<{ from: string; to: string; basis: 'comment' | 'extraction' }>({ from: '', to: '', basis: 'comment' })
  const dayAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
  const today = dayAgo(0)
  const presetR = (n: number | null) => setRng({ ...rng, from: n == null ? '' : dayAgo(n), to: n == null ? '' : today })
  const isPre = (n: number | null) => (n == null ? !rng.from && !rng.to : rng.from === dayAgo(n) && rng.to === today)
  const gen = async () => {
    setErr(''); setProg(`Buscando los comentarios sobre ${focusName(opts.focus)}…`)
    try {
      if (source === 'tracks') setPrefs({ repSel: [...sel] })
      const m = await withTask('Preparando el informe', async (p) => buildReport({
        tids: source === 'tracks' ? [...sel] : undefined, range: source === 'tracks' ? { from: rng.from || undefined, to: rng.to || undefined, basis: rng.basis } : undefined, comments: source === 'open' ? explore.comments : undefined, title: source === 'open' ? explore.meta?.title : undefined,
        focus: opts.focus, terms: opts.terms.split(',').map((s) => s.trim()).filter(Boolean), author: opts.author, client: opts.client,
        onProgress: (a, b) => { p(a / b); setProg(`Buscando los comentarios sobre ${focusName(opts.focus)}… ${Math.round((a / b) * 100)} %`) },
        onComments: (all) => { void import('@/features/competition/fromComments').then((x) => x.competitorsFromComments(all, { where: 'el análisis de comentarios' })).catch(() => {}) },
      }))
      setModel(m)
    } catch (e) { setErr((e as Error).message) } finally { setProg(null) }
  }
  const html = useMemo(() => (model ? reportHtml(model) : ''), [model])
  const file = `informe-comentarios-${new Date().toISOString().slice(0, 10)}`
  const title = model ? `Informe de comentarios${model.focus ? ' sobre ' + model.focus.name : ''}` : ''

  if (model) return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant="text" icon="arrow_back" onClick={() => setModel(null)}>Cambiar selección</Button>
        <span className="flex-1" />
        <Button variant="tonal" icon="chat" onClick={() => setWa(true)}>Mensaje para WhatsApp</Button>
        <Button variant="outlined" icon="content_copy" onClick={async () => toast((await copyRich(html, reportPlainText(html))) ? 'Informe copiado: pégalo en Word o en un correo' : 'No se pudo copiar')}>Copiar</Button>
        <Popover align="right" trigger={(o) => <Button icon="download" onClick={o}>Exportar</Button>}>
          {(close) => <>
            <MenuItem icon="description" onClick={() => { close(); downloadWord(file, title, html) }}>Word (.doc)</MenuItem>
            <MenuItem icon="picture_as_pdf" onClick={() => { close(); printPdf(title, html) }}>PDF (imprimir)</MenuItem>
            <MenuItem icon="html" onClick={() => { close(); downloadHtml(file, title, html) }}>Página web (.html)</MenuItem>
          </>}
        </Popover>
      </div>
      <article className="report-view rounded-3xl border border-outline-2 bg-surface p-6 sm:p-10" dangerouslySetInnerHTML={{ __html: html }} />
      <WhatsAppDialog m={model} open={wa} onClose={() => setWa(false)} />
    </div>
  )

  return (
    <Card>
      {!aiReady && <div className="mb-4"><NeedsAI what="El informe de comentarios" /></div>}
      <h3 className="mb-2 text-lg">¿De qué comentarios?</h3>
      <div className="mb-3 flex flex-wrap gap-2">
        <Chip selected={source === 'tracks'} onClick={() => setSource('tracks')}>Seguimientos ({done.length})</Chip>
        <Chip selected={source === 'open'} onClick={() => setSource('open')}>Los abiertos en «Analizar» ({explore.comments.length})</Chip>
      </div>
      {source === 'tracks' && (done.length ? (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-text-2">Seguimientos: <Chip onClick={() => setSel(new Set(done.map((t) => t.id)))}>Todos</Chip><Chip onClick={() => setSel(new Set())}>Ninguno</Chip></div>
          <div className="mb-4 max-h-72 overflow-y-auto rounded-2xl border border-outline-2">
            {done.map((t) => { const pr = trackProgress(t); return (
              <label key={t.id} className="flex cursor-pointer items-center gap-3 border-b border-outline-2 px-3 py-2 last:border-0 hover:bg-text/4">
                <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={sel.has(t.id)} onChange={(e) => { const s = new Set(sel); e.target.checked ? s.add(t.id) : s.delete(t.id); setSel(s) }} />
                <div className="min-w-0"><div className="truncate">{t.name}</div><div className="text-xs text-text-2">Actualizado {trackWhen(t)} · {countTxt(pr.n, 'publicación', 'publicaciones')} · {countTxt(pr.comments, 'comentario', 'comentarios')}</div></div>
              </label>
            ) })}
          </div>
        </>
      ) : <Empty icon={<Icon name="analytics" />} title="Todavía no hay seguimientos completados">Cuando extraigas alguno en Comentarios › Seguimiento, podrás elegirlo aquí.</Empty>)}
      {source === 'tracks' && done.length > 0 && (
        <div className="mb-4 rounded-2xl bg-surface-2 p-3">
          <div className="mb-2 text-sm font-medium">Periodo de los comentarios</div>
          <div className="mb-2 flex flex-wrap gap-2">
            <Chip selected={isPre(0)} onClick={() => presetR(0)}>Hoy</Chip>
            <Chip selected={isPre(6)} onClick={() => presetR(6)}>Últimos 7 días</Chip>
            <Chip selected={isPre(29)} onClick={() => presetR(29)}>Últimos 30 días</Chip>
            <Chip selected={isPre(null)} onClick={() => presetR(null)}>Todos</Chip>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="w-full text-xs text-text-2 sm:w-auto">Desde<Input type="date" className="!h-10" value={rng.from} max={rng.to || undefined} onChange={(e) => setRng({ ...rng, from: e.target.value })} /></label>
            <label className="w-full text-xs text-text-2 sm:w-auto">Hasta<Input type="date" className="!h-10" value={rng.to} min={rng.from || undefined} onChange={(e) => setRng({ ...rng, to: e.target.value })} /></label>
            <label className="w-full text-xs text-text-2 sm:w-auto">Según la fecha<Select className="!h-10" value={rng.basis} onChange={(e) => setRng({ ...rng, basis: e.target.value as 'comment' | 'extraction' })}><option value="comment">del comentario</option><option value="extraction">de extracción</option></Select></label>
          </div>
          <p className="mt-2 text-xs text-text-2">Se analizan los comentarios de ese periodo en las publicaciones actuales de los seguimientos elegidos{rng.from && rng.to ? ', y se comparan con el periodo anterior de la misma duración' : ''}. «De extracción» es el día en que la app vio el comentario por primera vez (útil para el informe diario de lo nuevo).</p>
        </div>
      )}
      {source === 'open' && !explore.comments.length && <p className="mb-4 text-text-2">No hay comentarios abiertos. Ábrelos en Comentarios › Analizar y responder.</p>}
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        <Field label="Enfoque del informe" hint="La IA buscará los comentarios que cumplen este criterio. Déjalo vacío para analizarlos todos."><Input value={opts.focus} onChange={(e) => setOpts({ ...opts, focus: e.target.value })} /></Field>
        <Field label="Temas a vigilar (opcional)" hint="Separados por comas."><Input value={opts.terms} onChange={(e) => setOpts({ ...opts, terms: e.target.value })} /></Field>
        <Field label="Elaborado por"><Input value={opts.author} onChange={(e) => { setOpts({ ...opts, author: e.target.value }); setPrefs({ report: { ...prefs.report, author: e.target.value } }) }} /></Field>
        <Field label="Cliente / marca"><Input value={opts.client} onChange={(e) => { setOpts({ ...opts, client: e.target.value }); setPrefs({ report: { ...prefs.report, client: e.target.value } }) }} /></Field>
      </div>
      {err && <Banner tone="err" className="mb-3">No se pudo generar el informe: {err}</Banner>}
      {prog ? <div className="flex items-center gap-2 text-primary"><Icon name="progress_activity" className="animate-spin" />{prog}</div> : (
        <Button icon="analytics" disabled={!aiReady && !!opts.focus.trim() || (source === 'tracks' ? !sel.size : !explore.comments.length)} onClick={gen}>Generar informe</Button>
      )}
    </Card>
  )
}

function DiffusionReport() {
  const state = usePublisher()
  const [params] = useSearchParams()
  // periodo: con el mismo día en «Desde» y «Hasta» es el informe diario
  const [from, setFrom] = useState(params.get('desde') || ymd(Date.now()))
  const [to, setTo] = useState(params.get('hasta') || params.get('desde') || ymd(Date.now()))
  const lo = from <= to ? from : to, hi = from <= to ? to : from
  // Preferencias globales de informes (Ajustes › Informes): las mismas para comentarios y difusión
  const rep = usePrefs((p) => p.report)
  const meta = { author: rep.author, brand: rep.client }
  const setMeta = (m: { author: string; brand: string }) => setPrefs({ report: { ...rep, author: m.author, client: m.brand } })
  const entries = entriesIn(lo, hi)
  const [ids, setIds] = useState<Set<string>>(new Set())
  const [text, setText] = useState('')
  const [dirty, setDirty] = useState(false)
  useEffect(() => { setIds(new Set(entriesIn(lo, hi).map((h) => h.id))) }, [lo, hi, state.history.length])
  const regen = () => { setText(buildDiffusionRangeReport(lo, hi, [...ids], meta)); setDirty(false) }
  // el texto se rehace al cambiar la selección o el periodo, salvo que el usuario lo haya editado
  const autoRegen = useEffectEvent(() => { if (!dirty) regen() })
  useEffect(() => { autoRegen() }, [ids, rep.author, rep.client, lo, hi])
  const file = diffusionRangeFileName(lo, hi)
  // el texto ocupa el alto disponible: los botones quedan a 40 px del final de la ventana
  const areaRef = useRef<HTMLTextAreaElement>(null), actionsRef = useRef<HTMLDivElement>(null)
  useFitHeight(areaRef, actionsRef, { margin: 40, deps: [entries.length] })
  const title = file
  const [full, setFull] = useState(false)
  const edit = (v: string) => { setText(v); setDirty(true) }
  const copy = async () => toast((await copyText(text)) ? 'Informe copiado' : 'No se pudo copiar')
  const word = () => downloadWord(file, title, reportTextToHtml(text), true)
  const pdf = () => printPdf(title, reportTextToHtml(text), true)
  return (
    <Card>
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-4">
        <Field label="Desde"><Input type="date" max={ymd(Date.now())} value={from} onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value) }} /></Field>
        <Field label="Hasta"><Input type="date" max={ymd(Date.now())} value={to} onChange={(e) => { setTo(e.target.value); if (e.target.value < from) setFrom(e.target.value) }} /></Field>
        <Field label="Elaborado por"><Input maxLength={80} placeholder="Tu nombre" value={meta.author} onChange={(e) => setMeta({ ...meta, author: e.target.value })} /></Field>
        <Field label="Cliente o marca"><Input maxLength={80} placeholder="Opcional" value={meta.brand} onChange={(e) => setMeta({ ...meta, brand: e.target.value })} /></Field>
      </div>
      <div className="mb-1 text-[13px] font-medium text-text-2">Publicaciones incluidas</div>
      {entries.length ? (
        <div className="mb-4 space-y-1">{entries.map((h) => (
          <label key={h.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={ids.has(h.id)} onChange={(e) => { const s = new Set(ids); e.target.checked ? s.add(h.id) : s.delete(h.id); setIds(s) }} /><span className="truncate">{entryTitle(h).slice(0, 90)}</span></label>
        ))}</div>
      ) : <p className="mb-4 text-text-2">No hay publicaciones {lo === hi ? 'en esa fecha' : 'en ese periodo'}.</p>}
      <Field label="Texto del informe · puedes editarlo antes de copiarlo o exportarlo">
        <div className="relative">
          <Textarea ref={areaRef} className="min-h-40 pr-12 font-mono text-xs" value={text} onChange={(e) => edit(e.target.value)} />
          <IconButton icon="open_in_full" label="Editar a pantalla completa" className="!absolute top-1.5 right-1.5 bg-surface/90" onClick={() => setFull(true)} />
        </div>
      </Field>
      <FullEditor open={full} onClose={() => setFull(false)} title={<>Informe de difusión · {lo === hi ? lo : `${lo} a ${hi}`}</>} value={text} onChange={edit}
        actions={<>
          <Button size="sm" variant="outlined" icon="content_copy" onClick={copy}>Copiar</Button>
          <Button size="sm" variant="outlined" icon="description" onClick={word}>Word</Button>
          <Button size="sm" icon="picture_as_pdf" onClick={pdf}>PDF</Button>
        </>} />
      <div ref={actionsRef} className="flex flex-wrap gap-2">
        <Button variant="text" icon="refresh" onClick={async () => { if (!dirty || (await confirmBox('¿Regenerar el informe?', 'Se perderán los cambios que hayas hecho en el texto.', 'Regenerar'))) regen() }}>Regenerar</Button>
        {/* en el móvil, los tres botones se reparten el ancho de la fila (sin iconos para que quepa el texto) */}
        <div className="grid w-full grid-cols-1 gap-2 min-[260px]:grid-cols-3 sm:ml-auto sm:flex sm:w-auto [&>button]:!px-2 max-[399px]:[&_.ms]:!hidden sm:[&>button]:!px-5">
          <Button variant="outlined" icon="content_copy" onClick={copy}>Copiar</Button>
          <Button variant="outlined" icon="description" onClick={word}>Word</Button>
          <Button icon="picture_as_pdf" onClick={pdf}>PDF</Button>
        </div>
      </div>
    </Card>
  )
}

export default function ReportsPage() {
  const [params] = useSearchParams()
  // por defecto, la difusión (primera pestaña); los enlaces desde un seguimiento (?t=) o con tipo=comentarios abren el análisis de comentarios
  const [tab, setTab] = useState<'comentarios' | 'difusion' | 'competencia'>(params.get('t') || params.get('tipo') === 'comentarios' ? 'comentarios' : params.get('tipo') === 'competencia' ? 'competencia' : 'difusion')
  return (
    <div>
      <PageHead title="Informes" sub="Informes profesionales listos para copiar, Word, PDF o WhatsApp." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'difusion', label: 'Difusión en grupos', short: 'Difusión', icon: 'send' }, { id: 'comentarios', label: 'Análisis de comentarios', short: 'Comentarios', icon: 'forum' }, { id: 'competencia', label: 'Análisis de la competencia', short: 'Competencia', icon: 'radar' }]} />
      <div key={tab} className="anim-page">{tab === 'comentarios' ? <CommentsReport /> : tab === 'competencia' ? <CompReportsTab /> : <DiffusionReport />}</div>
    </div>
  )
}
