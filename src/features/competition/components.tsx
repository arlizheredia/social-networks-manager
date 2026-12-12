/** Componentes de la sección Competencia: vista del informe, fichas de competidores, perfil de la marca e historial. */
import { useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { collapseRows } from '@/lib/motion'
import { BrandIcon, Button, Card, CardHead, Chip, Dialog, Empty, Field, Icon, IconButton, Input, MenuItem, NumberField, Popover, Switch, Textarea, confirmBox, toast, SkeletonList } from '@/components/ui'
import { copyRich } from '@/lib/util'
import { cn } from '@/lib/cn'
import { ReportArticle } from '@/components/ReportArticle'
import { downloadHtml, downloadWord, printPdf } from '@/lib/docexport'
import { reportPlainText } from '@/features/comments/reportHtml'
import { PAYMENTS, PROVINCES, type Province } from './data'
import { analysisName, fullReport, fullReports, runsOf, trashCompetitors, clearCompetitors, commitBrand, commitCompetitors, confirmCompetitor, deleteCompReports, removeCompetitor, deleteCompetitor, loadCompHistory, setComp, setRun, sharedLogos, useCompRun, upsertCompetitor, useCompHistory, useCompetition, confirmSocial, rejectSocial, type BrandProfile, type Competitor, type PriceRef, type SavedCompReport } from './store'
import { compHtml, compParts, compTitle, consolidatedHtml } from './html'
import { ReportPartsDialog } from './ReportPartsDialog'
import { countSections, loadOmit } from './reportParts'
import { CompDashboard } from './Dashboard'
import type { CompModel } from './analyze'
import { addCompetitor, useFilling } from './addCompetitor'
import { DiagPanel } from './DiagPanel'
import { markRunning } from './running'
import { withCurrentStatus } from './reportStatus'
import { recreateReport, useRecreating } from './runAnalysis'
import { budget, setPlanOff, usePlanOff } from './plan'
import { pickQueries, researchCompetitor, researchOnWeb, researchSocial, similarQueries } from './websearch'
import { byNet, isSocialNet, metricsTxt, postKey, profilesFrom, SOCIAL_TXT, SOCIAL_V, uniquePosts } from './social'
import { fmtFollowers } from './influencers'
import { ProposalsCard } from './ProposalsCard'
import { DiasporaCard } from './DiasporaCard'
import { runDiasporaSerp } from './diaspora'
import { researchMoreSources } from './adsTelegram'
import { brandSummary } from './brandsite'
import { dedupePending, pruneNonBusiness } from './discover'
import { isFoodCombo } from './combos'
import { versionAtLeast } from './siteAudit'
import { getPrefs } from '@/features/comments/prefs'
import { brandKeys } from '@/features/comments/normalize'
import { useExtension } from '@/features/extension/bridge'
import { BrandReviewsStatus } from './BrandReviewsStatus'
import { anyStopping, endJob, requestStop, startJob, stopRequested, useStop } from '@/lib/stop'

const ymd = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
/** «Informe de la competencia y redes sociales - Kanasta24-26-11-2026 14-35» (fecha y hora en que se generó). */
export const stamp = (t: number | string) => { const d = new Date(t), p = (n: number) => String(n).padStart(2, '0'); return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}-${p(d.getMinutes())}` }
export const compFileName = (brand: string, generatedAt: number | string) => `Informe de la competencia y redes sociales - ${brand}-${stamp(generatedAt)}`

/** Vista del informe con copiar y exportar (Word, PDF, HTML). */
export function CompReportView({ html: full, file, back, dashboard, rid, model }: { html: string; title?: string; file: string; /** con el modelo se pueden elegir las secciones que se exportan */ model?: CompModel; back?: { label: string; onClick: () => void }; dashboard?: ReactNode; /** informe guardado: se recrea al abrirlo con las fichas y los datos actuales */ rid?: string }) {
  const [view, setView] = useState<'panel' | 'report'>(dashboard ? 'panel' : 'report')
  // secciones elegidas: lo que se ve en «Informe para exportar» es lo que se exporta (y se copia)
  const [omit, setOmit] = useState<string[]>(loadOmit)
  const [picking, setPicking] = useState(false)
  const html = useMemo(() => (model && omit.length ? compHtml(model, omit) : full), [model, omit, full])
  const present = useMemo(() => (picking && model ? compParts(model) : null), [picking, model])
  const cnt = countSections(omit)
  // al abrir un informe guardado se recrea (rápido, sin Internet) con las fichas actuales, si cambiaron desde la
  // última vez; mientras tanto se ve el guardado. El nuevo sustituye al guardado y la vista lo sigue sola
  const recreating = useRecreating((s) => (rid ? !!s[rid] : false))
  const recreate = useEffectEvent((force: boolean) => { const r = rid && useCompHistory.getState().list.find((x) => x.id === rid); if (r) void recreateReport(r, force).then((n) => { if (force && n !== r) toast('Informe recreado con los datos guardados', 'refresh') }) })
  useEffect(() => { recreate(false) }, [rid])
  return (
    <div>
      {/* una sola línea: volver · pestañas · copiar y exportar (sobre la misma línea divisoria) */}
      <div className="mb-5 flex items-center gap-1 border-b border-outline-2 sm:gap-2">
        {back && <IconButton icon="arrow_back" label={back.label} onClick={back.onClick} className="mb-1 shrink-0" />}
        {dashboard ? (
          <div role="tablist" className="flex min-w-0 overflow-x-auto">
            {([['panel', 'Panel de análisis', 'Panel', 'monitoring'], ['report', 'Informe para exportar', 'Informe', 'description']] as const).map(([id, label, shortL, icon]) => (
              <button key={id} role="tab" aria-selected={view === id} onClick={() => setView(id)}
                className={cn('relative inline-flex shrink-0 items-center gap-2 px-3 py-3 text-sm font-medium transition-colors sm:px-4', view === id ? 'text-primary' : 'text-text-2 hover:text-text')}>
                <Icon name={icon} className="!text-[20px]" /><span className="sm:hidden">{shortL}</span><span className="hidden sm:inline">{label}</span>
                {view === id && <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-t bg-primary" />}
              </button>
            ))}
          </div>
        ) : back && <span className="py-3 text-sm font-medium text-text-2">{back.label}</span>}
        <span className="flex-1" />
        <div className="mb-1.5 flex shrink-0 items-center gap-1 sm:gap-2">
          {recreating && <span className="hidden items-center gap-1.5 text-xs text-text-2 md:inline-flex" role="status"><Icon name="progress_activity" className="animate-spin !text-[16px]" />Actualizando con los datos guardados…</span>}
          {rid && <IconButton icon="refresh" label="Recrear el informe con los datos guardados (sin Internet)" disabled={recreating} className={recreating ? 'animate-spin' : ''} onClick={() => recreate(true)} />}
          {/* en pantalla estrecha, solo iconos (con su texto de ayuda) */}
          <IconButton icon="content_copy" label="Copiar el informe" className="sm:!hidden" onClick={async () => toast((await copyRich(html, reportPlainText(html))) ? 'Informe copiado: pégalo en Word o en un correo' : 'No se pudo copiar')} />
          <Button variant="outlined" size="sm" icon="content_copy" className="max-sm:!hidden" onClick={async () => toast((await copyRich(html, reportPlainText(html))) ? 'Informe copiado: pégalo en Word o en un correo' : 'No se pudo copiar')}>Copiar</Button>
          <Popover align="right" trigger={(o) => <><IconButton icon="download" label="Exportar" className="bg-primary !text-on-primary sm:!hidden" onClick={o} /><Button size="sm" icon="download" className="max-sm:!hidden" onClick={o}>Exportar</Button></>}>
            {(close) => <>
              <MenuItem icon="description" onClick={() => { close(); downloadWord(file, file, html) }}>Word (.doc)</MenuItem>
              <MenuItem icon="picture_as_pdf" onClick={() => { close(); printPdf(file, html) }}>PDF (imprimir)</MenuItem>
              <MenuItem icon="html" onClick={() => { close(); downloadHtml(file, file, html) }}>Página web (.html)</MenuItem>
              {model && <MenuItem icon="checklist" onClick={() => { close(); setPicking(true) }}>Elegir secciones…</MenuItem>}
            </>}
          </Popover>
        </div>
      </div>
      {model && omit.length > 0 && (!dashboard || view === 'report') && (
        <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-text-2"><Icon name="checklist" className="!text-[16px]" />Se exportan {cnt.kept} de {cnt.total} secciones.
          <Button size="sm" variant="text" onClick={() => setPicking(true)}>Cambiar</Button><Button size="sm" variant="text" onClick={() => setOmit([])}>Todo</Button></p>
      )}
      {dashboard && view === 'panel' ? dashboard : <ReportArticle html={html} />}
      {model && <ReportPartsDialog open={picking} omit={omit} present={present} onClose={() => setPicking(false)} onApply={setOmit} />}
    </div>
  )
}

/** Selector de provincias del oriente (varias). */
export function ProvincePicker({ value, onChange }: { value: Province[]; onChange: (v: Province[]) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {PROVINCES.map((p) => <Chip key={p} icon={value.includes(p) ? undefined : 'add'} selected={value.includes(p)} onClick={() => onChange(value.includes(p) ? value.filter((x) => x !== p) : PROVINCES.filter((x) => x === p || value.includes(x)))}>{p}</Chip>)}
      <Button size="sm" variant="text" onClick={() => onChange(value.length === PROVINCES.length ? [] : [...PROVINCES])}>{value.length === PROVINCES.length ? 'Ninguna' : 'Todo el oriente'}</Button>
    </div>
  )
}

/* ---------- Fichas de competidores ---------- */
function CompetitorDialog({ c, onClose }: { c: Competitor | null; onClose: () => void }) {
  const [f, setF] = useState<Competitor | null>(c)
  // referencia para saber qué cambió el usuario (lo que rellena la búsqueda no cuenta como corrección)
  const [base, setBase] = useState<Competitor | null>(c)
  const [busy, setBusy] = useState<string | null>(null)
  const ext = useExtension((x) => x.publisher)
  // texto tal como se escribe (con saltos de línea); las direcciones se sacan de él
  const [refText, setRefText] = useState((c?.refUrls || []).join('\n'))
  const [catText, setCatText] = useState((c?.catalogUrls || []).join('\n'))
  useEffect(() => { setF(c); setBase(c); setRefText((c?.refUrls || []).join('\n')); setCatText((c?.catalogUrls || []).join('\n')) }, [c])
  if (!f) return null
  /** Busca de nuevo en Internet con lo escrito ahora (nombre, otros nombres, enlace). */
  const research = async () => {
    if (!f.name.trim()) { toast('Escribe el nombre del competidor'); return }
    setBusy('Buscando…')
    try {
      const FIELDS = ['name', 'aliases', 'url', 'refUrls', 'catalogUrls'] as const
      const typed = base ? FIELDS.filter((k) => JSON.stringify(f[k]) !== JSON.stringify(base[k])) : []
      const cur = { ...f, name: f.name.trim(), manual: [...new Set([...(f.manual || []), ...typed])] }
      const r = await researchCompetitor(cur, (st, p) => setBusy(`${st}${p != null ? ` ${Math.round(p)} %` : ''}`))
      if (r.error && !r.hits && !r.pages) { toast(r.error); return }
      upsertCompetitor(r.competitor); setF(r.competitor); setBase(r.competitor); setRefText((r.competitor.refUrls || []).join('\n')); setCatText((r.competitor.catalogUrls || []).join('\n'))
      toast(`Ficha actualizada con ${r.hits} resultado${r.hits === 1 ? '' : 's'} de la búsqueda${r.pages ? ` y ${r.pages} página${r.pages === 1 ? '' : 's'} de su sitio` : ''}`, 'travel_explore')
    } catch (e) { toast((e as Error).message) } finally { setBusy(null) }
  }
  const up = (x: Partial<Competitor>) => setF({ ...f, ...x })
  const save = () => {
    if (!f.name.trim()) { toast('Escribe el nombre del competidor'); return }
    const out = { ...f, name: f.name.trim(), prices: f.prices.filter((p) => p.product.trim() || p.price) }
    // lo que el usuario cambia queda como corregido: la detección automática ya no lo sobrescribe
    const FIELDS = ['name', 'aliases', 'provinces', 'payments', 'deliveryHours', 'coverage', 'prices', 'rating', 'reputation', 'model', 'url', 'refUrls', 'catalogUrls'] as const
    const changed = base ? FIELDS.filter((k) => JSON.stringify(out[k]) !== JSON.stringify(base[k])) : []
    upsertCompetitor({ ...out, manual: [...new Set([...(f.manual || []), ...changed])] })
    toast(changed.length ? 'Ficha corregida: la IA ya no cambiará esos datos' : 'Ficha guardada'); onClose()
  }
  const setPrice = (i: number, x: Partial<PriceRef>) => up({ prices: f.prices.map((p, k) => (k === i ? { ...p, ...x } : p)) })
  return (
    <Dialog open onClose={onClose} wide title={`Ficha: ${c?.name || ''}`} icon={<Icon name="storefront" className="text-primary" />}
      actions={<>
        <Button variant="tonal" icon={busy ? 'progress_activity' : 'travel_explore'} className="mr-auto" disabled={!!busy || !ext} title={ext ? 'Busca en Internet con el nombre, los otros nombres y el enlace escritos ahora' : 'Necesita la extensión de Chrome'} onClick={research}>{busy || 'Buscar de nuevo en Internet'}</Button>
        <Button variant="text" onClick={onClose}>Cancelar</Button><Button disabled={!!busy} onClick={save}>Guardar</Button>
      </>}>
      <p className="mb-3 text-sm text-text-2">{f.source === 'detectado' ? `Creada por la IA${f.detectedAt ? ' el ' + new Date(f.detectedAt).toLocaleDateString('es') : ''} a partir de ${f.mentions || 0} comentario${f.mentions === 1 ? '' : 's'}${f.page ? ' (incluye su propia página)' : ''}. ` : ''}Corrige lo que no sea exacto: lo que cambies ya no lo sobrescribe la detección automática. Si cambias el nombre o los otros nombres, pulsa «Buscar de nuevo en Internet» para completar la ficha con ellos.{f.manual?.length ? ` Corregido: ${f.manual.length} campo${f.manual.length === 1 ? '' : 's'}.` : ''}</p>
      {c && <DiagPanel id={c.id} onDone={(x) => { setF(x); setBase(x); setRefText((x.refUrls || []).join('\n')); setCatText((x.catalogUrls || []).join('\n')) }} />}
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        <Field label="Nombre *"><Input autoFocus maxLength={80} value={f.name} onChange={(e) => up({ name: e.target.value })} placeholder="Ej.: Fagales Market" /></Field>
        <Field label="Otros nombres" hint="Separados por comas: cómo lo escribe la gente."><Input value={f.aliases.join(', ')} onChange={(e) => up({ aliases: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} placeholder="Fagales, Fagales Mkt" /></Field>
      </div>
      <div className="mb-1 text-[13px] font-medium text-text-2">Provincias con presencia</div>
      <div className="mb-4"><ProvincePicker value={f.provinces} onChange={(v) => up({ provinces: v })} /></div>
      <div className="mb-1 text-[13px] font-medium text-text-2">Métodos de pago</div>
      <div className="mb-4 flex flex-wrap gap-2">{PAYMENTS.map((p) => <Chip key={p.name} selected={f.payments.includes(p.name)} onClick={() => up({ payments: f.payments.includes(p.name) ? f.payments.filter((x) => x !== p.name) : [...f.payments, p.name] })}>{p.name}</Chip>)}</div>
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-3">
        <Field label="Plazo de entrega (horas)" hint="0 = sin dato. 5 días = 120."><NumberField value={f.deliveryHours} min={0} max={2000} onChange={(v) => up({ deliveryHours: v })} /></Field>
        <Field label="Calificación (de 5)" hint="Trustpilot u otra; vacío = sin dato."><Input type="number" step="0.1" min={0} max={5} value={f.rating ?? ''} onChange={(e) => up({ rating: e.target.value === '' ? null : Math.max(0, Math.min(5, +e.target.value)) })} /></Field>
        <Field label="Enlace (web o página)"><Input value={f.url} onChange={(e) => up({ url: e.target.value })} placeholder="https://…" /></Field>
      </div>
      <Field label="Direcciones de referencia" hint="Una por línea: su sitio, su página de Facebook, su catálogo de combos o sus reseñas (Trustpilot…). Al buscar de nuevo se leen primero estas páginas.">
        <Textarea className="!min-h-16 font-mono text-sm" placeholder={'https://www.facebook.com/…\nhttps://…/combos'} value={refText}
          onChange={(e) => { setRefText(e.target.value); up({ refUrls: e.target.value.split(/\s+/).map((u) => u.trim()).filter((u) => u.includes('.')).map((u) => (/^https?:\/\//i.test(u) ? u : 'https://' + u)) }) }} />
      </Field>
      <Field label="Páginas de combos" hint={`Una por línea: donde publica sus combos con precio. Las que escribas se leen siempre y primero; las que la app encuentra en su sitio (enlaces de combos u ofertas) se añaden solas${f.combos?.length ? `. Combos leídos: ${f.combos.length}` : ''}.`}>
        <Textarea className="!min-h-16 font-mono text-sm" placeholder={'https://…/combos\nhttps://…/categoria/combos-de-comida'} value={catText}
          onChange={(e) => { setCatText(e.target.value); up({ catalogUrls: e.target.value.split(/\s+/).map((u) => u.trim()).filter((u) => u.includes('.')).map((u) => (/^https?:\/\//i.test(u) ? u : 'https://' + u)) }) }} />
      </Field>
      <Field label="Cobertura" hint="Ej.: 15 provincias, incluye zonas rurales; solo cabecera provincial."><Input value={f.coverage} onChange={(e) => up({ coverage: e.target.value })} /></Field>
      <Field label="Propuesta de valor" hint="Ej.: primero se entrega, luego se paga; factura y evidencia fotográfica."><Textarea className="!min-h-16" value={f.model} onChange={(e) => up({ model: e.target.value })} /></Field>
      <Field label="Reputación" hint="Lo que dicen las reseñas: puntos fuertes y quejas."><Textarea className="!min-h-16" value={f.reputation} onChange={(e) => up({ reputation: e.target.value })} /></Field>
      <div className="mb-1 flex items-center gap-2 text-[13px] font-medium text-text-2"><span className="flex-1">Precios de referencia</span><Button size="sm" variant="text" icon="add" onClick={() => up({ prices: [...f.prices, { product: '', price: 0, currency: 'USD', note: '' }] })}>Añadir precio</Button></div>
      {f.prices.map((p, i) => (
        <div key={i} className="mb-2 flex flex-wrap items-center gap-2">
          <div className="min-w-[min(100%,10rem)] flex-[2]"><Input className="!h-10" placeholder="Combo / producto" value={p.product} onChange={(e) => setPrice(i, { product: e.target.value })} /></div>
          <div className="w-24"><Input className="!h-10" type="number" step="0.01" placeholder="Precio" value={p.price || ''} onChange={(e) => setPrice(i, { price: +e.target.value })} /></div>
          <div className="w-20"><Input className="!h-10" value={p.currency} onChange={(e) => setPrice(i, { currency: e.target.value.toUpperCase().slice(0, 4) })} /></div>
          <div className="min-w-[min(100%,10rem)] flex-[2]"><Input className="!h-10" placeholder="Observación" value={p.note} onChange={(e) => setPrice(i, { note: e.target.value })} /></div>
          <IconButton size="sm" icon="delete" label="Quitar precio" onClick={() => up({ prices: f.prices.filter((_, k) => k !== i) })} />
        </div>
      ))}
      <Switch label="Datos verificados hoy" sub={f.verifiedAt ? `Última verificación: ${new Date(f.verifiedAt).toLocaleDateString('es')}` : 'Sin verificar: el informe lo marca como pendiente.'} checked={!!f.verifiedAt && ymd(f.verifiedAt) === ymd(Date.now())} onChange={(v) => up({ verifiedAt: v ? Date.now() : null })} />
    </Dialog>
  )
}

/** Investiga en Internet (DuckDuckGo o Google, por medio de la extensión) la marca y la competencia, y guarda las fichas. */
export async function runResearch(onStep?: (s: string, pct?: number) => void, opts: { maxAgeMs?: number; provinces?: Province[] } = {}) {
  const st0 = useCompetition.getState(), prefs = getPrefs().report
  // las provincias del análisis que se actualiza (o las elegidas en Competidores)
  const st = opts.provinces?.length ? { ...st0, provinces: opts.provinces } : st0
  // si se buscó hace poco (p. ej. hoy) para las mismas provincias, se reutiliza: no se repite la búsqueda en Google
  // cambiar el sitio o las páginas que se leen siempre obliga a buscar de nuevo
  const key = 'v5|' + st.provinces.join('|') + (st.adLibrary ? '|ads' : '') + (st.telegram ? '|tg' : '') + '|' + [...(st.brand.urls || []), ...(st.brand.catalogUrls || [])].join(' ')
  // con la extensión que mide sitios, si falta medir el de la marca o el de algún competidor con dirección web, se busca de nuevo
  const canMeasure = versionAtLeast(useExtension.getState().publisher)
  const unmeasured = canMeasure && ((!st.brand.site && !!st.brand.urls?.length) || st.competitors.some((c) => c.status !== 'pendiente' && /^https?:/.test(c.url || '') && !c.site))
  // quedan búsquedas de tiendas parecidas a la marca sin hacer: la búsqueda sigue ampliándose
  const morePending = pickQueries(similarQueries(prefs.client || prefs.terms.split(',')[0]?.trim() || 'tu marca', st.brand, st.provinces), st.webQueries || {}, 0).pending > 0
  // (en modo pruebas nunca se reutiliza: se busca de nuevo)
  if (opts.maxAgeMs && !usePlanOff.getState().off && !unmeasured && !morePending && st.lastWeb && st.lastWeb.key === key && Date.now() - st.lastWeb.at < opts.maxAgeMs) {
    // la búsqueda en Google se reutiliza, pero las redes sociales tienen su propia frecuencia
    // (y se vuelven a leer si cambió la forma de leerlas, aunque fuera hace poco)
    if (Date.now() - (st.socialPosts?.at || 0) > opts.maxAgeMs || st.socialPosts?.v !== SOCIAL_V) await runSocialResearch(onStep).catch(() => {})
    return { brandProfile: st.brand, brandFound: [], competitors: st.competitors, found: [], refreshed: [], blocked: false, error: '', brand: prefs.client || 'tu marca', reused: true }
  }
  const brand = prefs.client || prefs.terms.split(',')[0]?.trim() || 'tu marca'
  // tiempo máximo de la actualización (25 min): si se acaba, las lecturas opcionales quedan para la siguiente
  const B = budget(25 * 60_000)
  const more = st.adLibrary || st.telegram
  // Google ocupa la primera parte; luego la Biblioteca de anuncios y Telegram y, al final, las redes sociales
  // lo leído se guarda tras cada fase (si se recarga la página no se pierde); cada vez frente a lo último guardado, así
  // lo que el usuario cambie mientras tanto se conserva
  let bBase = st.brand, cBase = st.competitors
  const checkpoint = (p: { brandProfile?: BrandProfile; competitors?: Competitor[] }) => {
    if (p.brandProfile) { commitBrand(p.brandProfile, bBase); bBase = p.brandProfile }
    if (p.competitors) { commitCompetitors(p.competitors, cBase); cBase = p.competitors }
  }
  const r = await researchOnWeb({ provinces: st.provinces, brand, brandKeys: brandKeys(), brandProfile: st.brand, competitors: st.competitors, ignored: st.ignored, budget: B, checkpoint, onStep: (x, p) => onStep?.(x, p == null ? undefined : p * (more ? 0.6 : 0.8)) })
  let competitors = r.competitors, found = r.found, extra = { ads: 0, channels: 0, needsUpdate: false, error: '' }
  if (more && !B.over(8 * 60_000) && !anyStopping()) {
    try {
      const m = await researchMoreSources({ provinces: st.provinces, brandKeys: brandKeys(), competitors, ignored: st.ignored, adLibrary: st.adLibrary, telegram: st.telegram, onStep: (x, p) => onStep?.(x || 'Anuncios y Telegram…', p == null ? undefined : 60 + p * 0.2) })
      competitors = m.competitors; found = [...found, ...m.found]; extra = { ads: m.ads, channels: m.channels, needsUpdate: m.needsUpdate, error: m.error }
    } catch (e) { extra.error = (e as Error).message }
  }
  // lo que el usuario cambió en la ficha mientras se buscaba se conserva
  checkpoint({ brandProfile: r.brandProfile, competitors })
  // detenida por el usuario: lo leído queda guardado y no cuenta como búsqueda completa (la próxima no la reutiliza)
  if (anyStopping()) return { ...r, competitors, found, brand, reused: false, ...extra }
  if (!r.error) setComp({ lastWeb: { at: Date.now(), key } })
  // lo que busca la diáspora en Google: ¿aparece el sitio de la marca? (una vez por semana)
  if (!r.blocked && !B.over(6 * 60_000) && !anyStopping()) await runDiasporaSerp((x) => onStep?.(x, 79)).catch(() => {})
  // las redes sociales de la competencia (sus reels y publicaciones con más impacto), con las fichas ya guardadas
  if (!r.blocked && !anyStopping()) await runSocialResearch((x, p) => onStep?.(x || 'Redes sociales…', p == null ? undefined : 80 + p * 0.2)).catch(() => {})
  if (extra.needsUpdate) toast('Para leer la Biblioteca de anuncios, actualiza la extensión de Chrome a la versión 2.3.6 (Ajustes › Extensión).', 'extension')
  return { ...r, competitors, found, brand, reused: false, ...extra }
}

/**
 * Redes sociales de la competencia: sus cuentas y sus reels y publicaciones con más impacto (con tus sesiones abiertas
 * en el navegador). Se acumulan las del último año (hasta 1000), sin repetir y con la actividad más reciente.
 */
export async function runSocialResearch(onStep?: (s: string, pct?: number) => void, only?: string[]) {
  const base = useCompetition.getState().competitors
  const st0 = useCompetition.getState(), pr0 = getPrefs().report
  const brandName = pr0.client || pr0.terms.split(',')[0]?.trim() || 'la marca'
  const so = await researchSocial({ competitors: base, onStep, only, ...(!only && st0.brand.socials?.length ? { brand: { name: brandName, socials: st0.brand.socials } } : {}) })
  commitCompetitors(so.competitors, base)
  // seguidores y ritmo de las cuentas de la marca (sin tocar las que el usuario cambió mientras tanto)
  if (so.brandSocials) setComp((s) => ({ brand: { ...s.brand, socials: (s.brand.socials || []).map((x) => so.brandSocials!.find((y) => y.url === x.url) || x) } }))
  // (sin repetir: la misma publicación con otra dirección cuenta una vez; la leída ahora sustituye a la anterior)
  const now = new Set(so.posts.map((p) => postKey(p.url)))
  const keep = (useCompetition.getState().socialPosts?.posts || []).filter((p) => p.source === 'perfil' && Date.now() - p.at < 365 * 864e5 && !now.has(postKey(p.url)))
  // (lo leído con versiones anteriores de la lectura se descarta)
  const prev = useCompetition.getState().socialPosts
  const keep2 = prev?.v === SOCIAL_V ? keep : []
  // (leer un solo competidor no cuenta como revisión de las redes de todos)
  setComp({ socialPosts: { at: only ? prev?.at || 0 : Date.now(), v: SOCIAL_V, error: so.error || '', posts: uniquePosts([...so.posts, ...keep2]).sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, 1000) } })
  return so
}

/** Estado de la búsqueda en Internet (el porcentaje solo avanza: los avisos sin porcentaje conservan el último). */
const setBusy = (v: string | null, p?: number) => setRun((st) => ({ research: v, researchPct: v == null ? 0 : p == null ? st.researchPct : Math.max(st.researchPct, Math.round(p)) }))
/**
 * Búsqueda en Internet (botón «Buscar en Internet»). Queda anotada mientras dura: si se recarga la página, se reanuda
 * sola (lo ya leído está guardado y no se vuelve a leer).
 */
export async function startWebResearch() {
  if (useCompRun.getState().research || useCompRun.getState().step) return
  setBusy('Buscando…')
  markRunning({ kind: 'research', at: Date.now() })
  startJob('internet')
  try {
    const r = await runResearch((x, p) => setBusy(x || 'Buscando…', p))
    if (stopRequested('internet')) toast('Búsqueda en Internet detenida: lo leído hasta ahora se conserva.', 'stop_circle')
    else if (r.error && !r.brandFound.length && !r.found.length) toast(r.error)
    else toast([r.brandFound.length ? `${r.brand}: ${r.brandFound.join(', ')}` : `No se encontraron datos nuevos de ${r.brand}`, r.found.length ? `${r.found.length} competidor${r.found.length === 1 ? '' : 'es'} nuevo${r.found.length === 1 ? '' : 's'} por confirmar` : '', 'ads' in r && r.ads ? `${r.ads} anuncio${r.ads === 1 ? '' : 's'} activo${r.ads === 1 ? '' : 's'}` : '', 'channels' in r && r.channels ? `${r.channels} canal${r.channels === 1 ? '' : 'es'} de Telegram` : ''].filter(Boolean).join(' · '), 'travel_explore')
  } catch (e) { toast(stopRequested('internet') ? 'Búsqueda en Internet detenida: lo leído hasta ahora se conserva.' : (e as Error).message) } finally { endJob('internet'); setBusy(null); markRunning(null) }
}

/** Botón y estado de la búsqueda en Internet. */
export function WebResearch({ compact, part, className }: { compact?: boolean; /** solo el botón o solo el estado (para barras de opciones) */ part?: 'button' | 'status'; className?: string }) {
  const b = useCompetition((s) => s.brand)
  const socialAt = useCompetition((s) => s.socialPosts?.at), socialN = useCompetition((s) => s.socialPosts?.posts.filter((p) => p.source === 'perfil').length || 0)
  const ext = useExtension((s) => s.publisher)
  // en el almacén compartido: se conserva al cambiar de pestaña o de sección
  const busy = useCompRun((s) => s.research), pct = useCompRun((s) => s.researchPct)
  const generating = useCompRun((s) => !!s.step)
  const planOff = usePlanOff((s) => s.off)
  const go = () => startWebResearch()
  const stopping = useStop((s) => s.stopping.includes('internet'))
  const stopBtn = busy ? <Button variant="tonal" icon="stop_circle" disabled={stopping} onClick={() => requestStop('internet')} title="Detiene la búsqueda; lo leído hasta ahora se conserva">{stopping ? 'Deteniendo…' : 'Detener'}</Button> : null
  const button0 = <Button className={className} variant={compact ? 'tonal' : 'filled'} icon={busy ? 'progress_activity' : 'travel_explore'} disabled={!!busy || !ext || generating} onClick={go} title={ext ? undefined : 'Necesita la extensión de Chrome'}>{busy ? `${busy} ${pct} %` : generating ? 'Generando el informe…' : 'Buscar en Internet'}</Button>
  const button = stopBtn ? <span className="inline-flex flex-wrap items-center gap-2">{button0}{stopBtn}</span> : button0
  const status = [!ext ? 'Necesita la extensión de Chrome.' : '', socialAt && !busy ? `Redes de la competencia revisadas: ${new Date(socialAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })} · ${socialN} publicaciones` : '',
    b.analyzedAt && !busy ? `Última búsqueda: ${new Date(b.analyzedAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}` : ''].filter(Boolean)
  if (part === 'button') return button
  if (part === 'status' && planOff) return <div className="flex flex-wrap items-center gap-2 text-xs"><span className="inline-flex items-center gap-1 rounded-md bg-warn/15 px-1.5 py-0.5 text-text"><Icon name="science" className="!text-[14px] text-warn" />Modo pruebas: cada búsqueda lee todo de nuevo</span><button type="button" className="text-primary underline" onClick={() => setPlanOff(false)}>Desactivar</button>{status.length > 0 && <span className={cn(ext ? 'text-text-2' : 'text-warn')}>{status.join(' · ')}</span>}</div>
  if (part === 'status') return status.length ? <p className={cn('text-xs', ext ? 'text-text-2' : 'text-warn')}>{status.join(' · ')}</p> : null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant={compact ? 'tonal' : 'filled'} icon={busy ? 'progress_activity' : 'travel_explore'} disabled={!!busy || !ext || generating} onClick={go}>{busy ? `${busy} ${pct} %` : generating ? 'Generando el informe…' : 'Buscar en Internet ahora'}</Button>
      {stopBtn}
      {!ext && <span className="text-xs text-warn">Necesita la extensión de Chrome.</span>}
      {socialAt && !busy && <span className="text-xs text-text-2">Reels y publicaciones de la competencia revisados: {new Date(socialAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })} · {socialN} publicaciones</span>}
      {b.analyzedAt && !busy && <span className="text-xs text-text-2">Última búsqueda: {new Date(b.analyzedAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}{b.urls?.length ? ` · sitio: ${b.urls.map((u) => u.replace(/^https?:\/\/(www\.)?/, '')).join(', ')}` : ' · no se encontró un sitio propio'}</span>}
    </div>
  )
}

/** Logo del competidor en un círculo (su foto de perfil en redes o el icono de su sitio); sin logo, un icono. */
function CompLogo({ c, icon, shared }: { c: Competitor; icon: string; shared?: Set<string> }) {
  const [bad, setBad] = useState(false)
  if (c.logo && !bad && !shared?.has(c.logo)) return (
    <img src={c.logo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} title={c.logoFrom === 'red' ? 'Foto de perfil de su red social' : 'Icono de su sitio'}
      className={cn('hidden size-9 shrink-0 rounded-full object-cover ring-1 ring-outline-2 min-[360px]:block', c.logoFrom === 'sitio' && 'bg-white p-1 object-contain')} />
  )
  return <span className="hidden size-9 shrink-0 place-items-center rounded-full bg-secondary-container text-on-secondary-container min-[360px]:grid"><Icon name={icon} className="!text-[20px]" /></span>
}

/**
 * Cuentas en redes encontradas en Google que faltan por confirmar (de los competidores confirmados): cada una con su
 * botón, las dudosas con el motivo, y «Confirmar las no dudosas» de una vez.
 */
function PendingAccounts({ comps }: { comps: Competitor[] }) {
  const [open, setOpen] = useState(false)
  const list = comps.filter((c) => c.status !== 'pendiente').flatMap((c) => (c.socials || []).filter((p) => isSocialNet(p.network) && p.confirmed === false).map((p) => ({ c, p })))
  if (!list.length) return null
  const ok = list.filter((x) => !x.p.suspect), bad = list.length - ok.length
  return (
    <Card filled>
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="person_search" className="!text-[20px] text-warn" />
        <p className="m-0 mr-auto text-sm"><b>{list.length} cuenta{list.length === 1 ? '' : 's'} en redes por confirmar</b>{bad ? ` · ${bad} dudosa${bad === 1 ? '' : 's'} (no se leen hasta confirmarlas)` : ''}. Las encontradas en Google pueden ser de otra persona: confirma las que son del competidor.</p>
        {ok.length > 0 && <Button variant="tonal" icon="done_all" onClick={async () => { if (await confirmBox(`¿Confirmar ${ok.length} cuenta${ok.length === 1 ? '' : 's'}?`, `Se dan por buenas las cuentas por confirmar que no parecen dudosas:\n${ok.map((x) => `${x.c.name}: @${x.p.handle} (${SOCIAL_TXT[x.p.network]})`).join('\n')}`)) ok.forEach((x) => confirmSocial(x.c.id, x.p.url)) }}>Confirmar las no dudosas</Button>}
        <Button variant="text" icon={open ? 'expand_less' : 'expand_more'} onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Revisar una a una'}</Button>
      </div>
      {open && (
        <ul className="m-0 mt-2 grid list-none gap-1 p-0 text-sm">
          {list.map(({ c, p }) => (
            <li key={c.id + p.url} className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{c.name}</span>
              <a href={p.url} target="_blank" rel="noopener" className="inline-flex items-center gap-1"><BrandIcon brand={p.network} size={12} />@{p.handle.replace(/^@/, '')}</a>
              {p.followers != null && <span className="text-text-2">· {fmtFollowers(p.followers)}</span>}
              {p.suspect && <span className="rounded-md bg-warn/15 px-1.5 py-0.5 text-xs">Dudosa: {p.suspect}</span>}
              <span className="flex-1" />
              <Button variant="text" icon="check" onClick={() => confirmSocial(c.id, p.url)}>Es suya</Button>
              <Button variant="text" icon="close" className="!text-error" onClick={() => rejectSocial(c.id, p.url)}>No es suya</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Perfiles del competidor en redes sociales (para estudiar sus dinámicas) y cuántas publicaciones suyas se leyeron. */
function SocialRow({ c }: { c: Competitor }) {
  const posts = useCompetition((s) => s.socialPosts?.posts)
  const rejected = new Set(c.socialsRejected || [])
  const mine = (posts || []).filter((p) => p.source === 'perfil' && p.who === c.name && !(p.account && rejected.has(p.account)))
  const socials = (c.socials || []).filter((p) => isSocialNet(p.network)).sort(byNet)
  const combos = c.combos?.length ? <span className="text-text-2">· {c.combos.length} combo{c.combos.length === 1 ? ' leído' : 's leídos'}</span> : null
  if (!socials.length) return <div className="mt-1 text-[11px] text-text-3">Sin perfiles de Facebook, Instagram ni TikTok · se buscan solos en cada búsqueda en Internet; también puedes añadirlos en su ficha (direcciones de referencia) {combos}</div>
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
      {socials.map((p) => (
        <span key={p.url} className={cn('inline-flex items-center rounded-md', p.confirmed === false ? 'border border-dashed border-warn' : 'bg-surface-2')}>
          <a href={p.url} target="_blank" rel="noopener" title={`Perfil en ${SOCIAL_TXT[p.network]}${p.confirmed === false ? ' · encontrado en Google: confirma si es suyo' : p.source === 'sitio' ? ' · enlazado desde su sitio' : ''}${p.at ? ` · leído el ${new Date(p.at).toLocaleDateString('es')}` : ''}`} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-text no-underline hover:bg-text/8">
            <BrandIcon brand={p.network} size={12} />{/^\d+$/.test(p.handle) ? 'Página de Facebook' : '@' + p.handle.replace(/^@/, '')}{p.followers != null && <span className="text-text-2">· {fmtFollowers(p.followers)}</span>}{p.confirmed === false && <span className="text-warn">· {p.suspect ? `dudosa (${p.suspect})` : 'por confirmar'}</span>}
          </a>
          {p.confirmed === false && <>
            <button type="button" className="grid size-6 place-items-center rounded-md text-success hover:bg-text/8" title="Sí, es su cuenta" aria-label={`Confirmar la cuenta de ${SOCIAL_TXT[p.network]} @${p.handle}`} onClick={() => confirmSocial(c.id, p.url)}><Icon name="check" className="!text-[16px]" /></button>
            <button type="button" className="grid size-6 place-items-center rounded-md text-error hover:bg-text/8" title="No es su cuenta: no se vuelve a asociar y sus publicaciones dejan de contar" aria-label={`Descartar la cuenta de ${SOCIAL_TXT[p.network]} @${p.handle}`} onClick={() => rejectSocial(c.id, p.url)}><Icon name="close" className="!text-[16px]" /></button>
          </>}
        </span>
      ))}
      {combos}
      {mine.length > 0 && <span className="text-text-2">· {mine.length} publicaci{mine.length === 1 ? 'ón leída' : 'ones leídas'}{(() => { const b = [...mine].sort((a, z) => z.reach - a.reach)[0]; return b ? <> · la de más impacto: <a href={b.url} target="_blank" rel="noopener">{metricsTxt(b) || 'ver'}</a></> : null })()}</span>}
    </div>
  )
}

/**
 * Logo de la marca: el icono que se leyó de su sitio o, si aún no se leyó, el de su sitio oficial (apple-touch-icon
 * o favicon); si ninguno carga, el icono genérico.
 */
function BrandLogo({ b }: { b: { logo?: string; urls?: string[] } }) {
  const origin = (() => { try { return b.urls?.[0] ? new URL(b.urls[0]).origin : '' } catch { return '' } })()
  const srcs = [b.logo, origin && `${origin}/apple-touch-icon.png`, origin && `${origin}/favicon.ico`].filter((x): x is string => !!x)
  const [i, setI] = useState(0)
  if (i >= srcs.length) return <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-container text-on-primary-container"><Icon name="storefront" className="!text-[22px]" /></span>
  return <img key={srcs[i]} src={srcs[i]} alt="" referrerPolicy="no-referrer" onError={() => setI(i + 1)} className="size-11 shrink-0 rounded-full bg-white object-contain p-1 ring-1 ring-outline-2" />
}

/** Ficha de la marca: se detecta del sitio online; se puede corregir (lo corregido no se sobrescribe). */
function BrandCard({ brand }: { brand: string }) {
  const b = useCompetition((s) => s.brand)
  // lo que el usuario cambia queda como corregido
  const up = (x: Partial<typeof b>) => setComp({ brand: { ...b, ...x, manual: [...new Set([...(b.manual || []), ...Object.keys(x)])] } })
  const man = new Set(b.manual || [])
  const ev = b.evidence || {}
  /** Estado de cada dato: corregido a mano, detectado en el sitio (con su frase) o no encontrado. */
  const tag = (k: string) => (man.has(k) ? <span className="ml-1 text-xs font-normal text-text-2">· corregido</span>
    : !b.analyzedAt ? null : ev[k] ? <span className="ml-1 text-xs font-normal text-success">· detectado en Internet</span>
      : <span className="ml-1 text-xs font-normal text-warn">· no encontrado en Internet</span>)
  const proof = (k: string) => (!man.has(k) && ev[k] ? <p className="-mt-1 mb-3 text-xs text-text-2"><Icon name="format_quote" className="!text-[14px] align-[-2px]" /> {ev[k]}</p> : null)
  return (
    <Card>
      <CardHead title={<span className="flex items-center gap-3"><BrandLogo key={b.urls?.[0] || ''} b={b} />Tu marca: {brand}</span>} sub={`La ficha se completa buscando ${brand} en Internet: su sitio, sus formas de pago, entregas y lo que dicen de ella otros sitios. Se compara con la competencia en cada provincia. Puedes corregir cualquier dato: lo corregido no se sobrescribe.`} />
      <Field label="Sus redes" hint="Una por línea: su página de Facebook, su Instagram y su TikTok. Se leen sus publicaciones como las de la competencia (para saber cuánto publica y qué le funciona) y se miden las propuestas de contenido. Las enlazadas desde su sitio se añaden solas.">
        <Textarea rows={2} placeholder={'https://www.facebook.com/…\nhttps://www.instagram.com/…'} defaultValue={(b.socials || []).map((p) => p.url).join('\n')} key={(b.socials || []).map((p) => p.url).join('|')}
          onBlur={(e) => { const urls = e.target.value.split(/\s+/).filter(Boolean); const next = profilesFrom(urls, (b.socials || []).filter((p) => urls.includes(p.url))); if (next.map((p) => p.url).join('|') !== (b.socials || []).map((p) => p.url).join('|')) { setComp({ brand: { ...b, socials: next } }); toast(next.length ? `${next.length} cuenta${next.length === 1 ? '' : 's'} de ${brand} guardada${next.length === 1 ? '' : 's'}` : 'Redes de la marca borradas') } }} />
      </Field>
      <Field label="Sitio oficial" hint="Su portada se mide y se compara con los sitios de la competencia (apartado «Presencia digital» del informe). Si se deja vacío, se usa el que encuentre la búsqueda en Internet.">
        <Input type="url" placeholder="https://…" defaultValue={b.urls?.[0] || ''} key={b.urls?.[0] || ''}
          onBlur={(e) => {
            const v = e.target.value.trim()
            if (!v) { if (b.urls?.length) setComp({ brand: { ...b, urls: [], site: null } }); return }
            let origin = ''
            try { origin = new URL(/^https?:\/\//.test(v) ? v : 'https://' + v).origin } catch { toast('Escribe una dirección válida, p. ej. https://tumarca.com'); return }
            if (origin !== b.urls?.[0]) { setComp({ brand: { ...b, urls: [origin, ...(b.urls || []).filter((u) => u !== origin)], site: null } }); toast('Sitio guardado: se medirá en la próxima actualización con búsqueda en Internet') }
          }} />
      </Field>
      <Field label="Páginas que se leen siempre" hint={`Opcional, separadas por espacios: las direcciones donde ${brand} muestra sus combos con precio o explica envíos y cobertura (p. ej. https://tumarca.com/shop/category/combos https://tumarca.com/preguntas-frecuentes). Se leen siempre al actualizar; si se deja vacío, se buscan desde la portada.${b.combos?.length ? ` Combos detectados: ${b.combos.length}${` (desde ${Math.min(...b.combos.map((c) => c.price))} ${b.combos[0].currency}; ${b.combos.filter(isFoodCombo).length} de comida)`}.` : ''}`}>
        <Input placeholder="https://…/combos  https://…/preguntas-frecuentes" defaultValue={(b.catalogUrls || []).join(' ')} key={(b.catalogUrls || []).join(' ')}
          onBlur={(e) => {
            const list = e.target.value.split(/[\s,]+/).filter(Boolean).map((v) => { try { return new URL(/^https?:\/\//.test(v) ? v : 'https://' + v).href } catch { return '' } })
            if (list.some((u) => !u)) { toast('Escribe una dirección válida, p. ej. https://tumarca.com/shop/category/combos'); return }
            if (list.join(' ') !== (b.catalogUrls || []).join(' ')) { setComp({ brand: { ...b, catalogUrls: list } }); toast(list.length ? `${list.length === 1 ? 'Página guardada' : `${list.length} páginas guardadas`}: se leerán en la próxima actualización con búsqueda en Internet` : 'Páginas quitadas') }
          }} />
      </Field>
      <div className="mb-5"><WebResearch /></div>
      {!!b.pages?.length && (
        <details className="mb-4 rounded-2xl border border-outline-2 px-4 py-2 text-sm">
          <summary className="cursor-pointer text-text-2">Ver lo que se encontró en Internet ({b.pages.length} página{b.pages.length === 1 ? '' : 's'})</summary>
          <ul className="mt-2 space-y-1">{b.pages.map((p) => (
            <li key={p.url} className="flex gap-2"><a href={p.url} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate">{p.title || p.url}</a><span className={cn('shrink-0 text-xs', (p.chars ?? 1000) < 300 ? 'text-warn' : 'text-text-2')}>{p.chars != null ? `${p.chars.toLocaleString('es')} caracteres${p.chars < 300 ? ' · casi sin texto' : ''}` : ''}</span></li>
          ))}</ul>
          <p className="mt-2 text-xs text-text-2">Si un dato no aparece, puede que el sitio lo muestre en imágenes o solo al pagar: corrígelo a mano y no se volverá a cambiar.</p>
        </details>
      )}
      {brandSummary(b.summary) && <p className="mb-4 rounded-2xl bg-surface-2 p-3 text-sm"><b className="font-medium">Propuesta (según el sitio):</b> {b.summary}</p>}
      <div className="mb-1 text-[13px] font-medium text-text-2">Cobertura por provincia{tag('coverage')}</div>
      <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">{PROVINCES.map((p) => (
        <label key={p} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"><span className="w-36 shrink-0">{p}</span><div className="min-w-[min(100%,8rem)] flex-1"><Input className="!h-10" placeholder="Sin presencia" value={b.coverage[p] || ''} onChange={(e) => up({ coverage: { ...b.coverage, [p]: e.target.value } })} /></div></label>
      ))}</div>
      {proof('coverage')}
      <div className="mb-1 text-[13px] font-medium text-text-2">Métodos de pago que comunicas{tag('payments')}</div>
      <div className="mb-4 flex flex-wrap gap-2">{PAYMENTS.map((p) => <Chip key={p.name} selected={b.payments.includes(p.name)} onClick={() => up({ payments: b.payments.includes(p.name) ? b.payments.filter((x) => x !== p.name) : [...b.payments, p.name] })}>{p.name}</Chip>)}</div>
      {proof('payments')}
      <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
        <Field label={<>Plazo de entrega habitual (horas){tag('deliveryHours')}</>} hint={!man.has('deliveryHours') && ev.deliveryHours ? `«${ev.deliveryHours}»` : undefined}><NumberField value={b.deliveryHours} min={0} max={2000} onChange={(v) => up({ deliveryHours: v })} /></Field>
        <Field label={<>Reseñas verificables{tag('reviews')}</>} hint={!man.has('reviews') && ev.reviews ? `«${ev.reviews}»` : 'Dónde (Trustpilot, Google…); vacío = no hay.'}><Input value={b.reviews} onChange={(e) => up({ reviews: e.target.value })} /></Field>
      </div>
      <Switch label="Combos públicos con precio" sub={`Publicas qué incluye cada combo y cuánto cuesta.${man.has('publicPrices') ? ' (corregido)' : !b.analyzedAt ? '' : ev.publicPrices ? ` Detectado: ${ev.publicPrices}.` : ' No se encontraron precios en el sitio.'}`} checked={b.publicPrices} onChange={(v) => up({ publicPrices: v })} />
      {man.size > 0 && <Button size="sm" variant="text" icon="restart_alt" onClick={() => setComp({ brand: { ...b, manual: [] } })}>Usar de nuevo lo detectado en Internet</Button>}
    </Card>
  )
}

export function CompetitorsTab({ brand }: { brand: string }) {
  const comps = useCompetition((s) => s.competitors)
  const shared = sharedLogos(comps)
  const ignored = useCompetition((s) => s.ignored)
  const [edit, setEdit] = useState<Competitor | null>(null)
  const [adding, setAdding] = useState(false)
  const filling = useFilling()
  // fichas detectadas que no son negocios («EL COMBO PA CUANDO» y otras frases de los comentarios) se quitan al abrir
  // y las «por confirmar» que repiten a un competidor que ya tienes (con otro nombre o por su sitio)
  // (las limpiadas van a la papelera: se pueden restaurar)
  useEffect(() => { const s = useCompetition.getState(), pruned = pruneNonBusiness(s.competitors), next = dedupePending(pruned); trashCompetitors(s.competitors.filter((c) => !pruned.includes(c)), 'limpiada sola: no parece un negocio'); trashCompetitors(pruned.filter((c) => !next.some((x) => x.id === c.id)), 'unida a otra ficha (repetida)'); if (pruned.length !== s.competitors.length || next !== pruned) setComp({ competitors: next }) }, [])
  // búsqueda por nombre (también por sus otros nombres y su sitio), sin acentos ni mayúsculas
  const [q, setQ] = useState('')
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const match = (c: Competitor) => !q.trim() || [c.name, ...c.aliases, c.url || '', ...(c.socials || []).map((p) => p.handle)].some((x) => norm(x).includes(norm(q.trim())))
  const pending = comps.filter((c) => c.status === 'pendiente' && match(c))
  const sorted = comps.filter((c) => c.status !== 'pendiente' && match(c)).sort((a, b) => (b.mentions || 0) - (a.mentions || 0) || a.name.localeCompare(b.name, 'es'))
  return (
    <div className="space-y-4">
      {/* barra de opciones: buscador a la izquierda; buscar en Internet, añadir y borrar a la derecha */}
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-72"><Input icon="search" type="search" aria-label="Buscar competidores por nombre" placeholder="Buscar por nombre" value={q} onChange={(e) => setQ(e.target.value)} disabled={!comps.length} /></div>
          {q.trim() && <span className="text-sm text-text-2">{pending.length + sorted.length} de {comps.length}</span>}
          <span className="hidden flex-1 sm:block" />
          {/* en pantallas estrechas: «Buscar en Internet» a todo el ancho y debajo los otros dos a partes iguales */}
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <WebResearch compact part="button" className="col-span-2 w-full sm:w-auto" />
          <Button icon="add" className={cn('w-full sm:w-auto', !(comps.length > 0 || ignored.length > 0) && 'col-span-2')} onClick={() => setAdding(true)}>Añadir competidor</Button>
          {(comps.length > 0 || ignored.length > 0) && <Button variant="text" icon="delete_sweep" className="w-full !text-error sm:w-auto" onClick={async () => {
            if (await confirmBox('¿Borrar todos los competidores?', `Se borrarán las ${comps.length} fichas (por confirmar, detectadas y corregidas) y la lista de descartados. La ficha de tu marca y los informes del historial no cambian. La próxima búsqueda empezará de cero.`, 'Borrar todo', true)) { clearCompetitors(); toast('Competidores borrados') }
          }}>Borrar todos</Button>}
          </div>
        </div>
        <WebResearch part="status" />
        <BrandReviewsStatus />
      </div>
      <PendingAccounts comps={comps} />
      {pending.length > 0 && (
        <Card filled>
          <CardHead title={`Posibles competidores · por confirmar (${pending.length})`} sub="Los señalan la búsqueda en Internet o el análisis de comentarios (tiendas y páginas de venta que nombran tus clientes). Confírmalos para incluirlos en el ranking (entran en el informe al actualizar el análisis) o descártalos (no volverán a aparecer)." />
          <div className="divide-y divide-outline-2 overflow-hidden rounded-2xl border border-outline-2 bg-surface">
            {pending.map((c) => (
              <div key={c.id} data-row-id={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 min-[400px]:px-4">
                <CompLogo c={c} shared={shared} icon={c.origin === 'comentarios' ? 'forum' : 'public'} />
                <div className="min-w-[min(100%,12rem)] flex-1">
                  <div className="font-medium break-words">{c.name} {c.url && <a href={c.url} target="_blank" rel="noopener" className="ml-1 text-xs font-normal break-all">{c.url.replace(/^https?:\/\/(www\.)?/, '')}</a>}</div>
                  {c.origin === 'comentarios' && <div className="text-xs text-text-2">Detectado en los comentarios{c.detectedAt ? ' el ' + new Date(c.detectedAt).toLocaleDateString('es') : ''}{c.mentions ? ` · ${c.mentions} ${c.mentions === 1 ? 'mención' : 'menciones'}` : ''}</div>}
                  {c.evidence && <div className="line-clamp-2 text-xs text-text-3">«{c.evidence}»</div>}
                  <SocialRow c={c} />
                  <div className="text-xs text-text-2">{[c.provinces.join(', '), c.payments.join(', '), c.model].filter(Boolean).join(' · ') || 'Sin datos de cobertura ni pago'}</div>
                  {c.web?.snippet && <div className="truncate text-xs text-text-3">«{c.web.snippet}» · búsqueda: {c.web.query}</div>}
                </div>
                <div className="flex w-full items-center gap-1 sm:ml-auto sm:w-auto">
                <Button size="sm" variant="tonal" className="grow sm:grow-0" icon="check" onClick={() => { confirmCompetitor(c.id); toast(`«${c.name}» confirmado como competidor: entrará en el informe la próxima vez que actualices el análisis`) }}>Confirmar</Button>
                <IconButton size="sm" icon="edit" label="Corregir ficha" onClick={() => setEdit(c)} />
                <IconButton size="sm" icon="delete" label="Eliminar esta ficha" onClick={async () => { if (await confirmBox(`¿Eliminar «${c.name}»?`, 'Su ficha va a la papelera (se puede restaurar en Ajustes › Datos). Si vuelve a aparecer en una búsqueda, se creará de nuevo (para que no vuelva, usa Descartar).', 'Eliminar', true)) { await collapseRows([c.id]); removeCompetitor(c.id); toast(`«${c.name}» eliminado`) } }} />
                <IconButton size="sm" icon="block" label="Descartar: no es un competidor (no volverá a aparecer)" onClick={async () => { await collapseRows([c.id]); deleteCompetitor(c.id); toast(`«${c.name}» descartado`) }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
      <Card>
        <CardHead title={`Competidores (${sorted.length}${q.trim() ? ' encontrados' : ''})`} sub="Detectados en tus comentarios y en Internet, o añadidos por ti; sus fichas se completan solas. Lo que corrijas no se sobrescribe." />
        {!comps.length ? <Empty icon={<Icon name="travel_explore" />} title="Aún no hay competidores detectados">Genera un informe de competencia: la IA buscará a la competencia en tus seguimientos de comentarios. Para analizar a un competidor a fondo, añade sus publicaciones de Facebook a un seguimiento.</Empty> : sorted.length > 0 && (
          <div className="divide-y divide-outline-2 overflow-hidden rounded-2xl border border-outline-2">
            {!sorted.length && <p className="p-6 text-center text-sm text-text-2">{q.trim() ? <>Ningún competidor confirmado se llama «{q.trim()}». <button className="font-medium text-primary" onClick={() => setQ('')}>Ver todos</button></> : 'Aún no hay competidores confirmados.'}</p>}
            {sorted.map((c) => (
              <div key={c.id} data-row-id={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 min-[400px]:px-4">
                <CompLogo c={c} shared={shared} icon={c.page ? 'storefront' : 'travel_explore'} />
                <div className="min-w-[min(100%,12rem)] flex-1">
                  <div className="font-medium">{c.name}{c.rating != null && <span className="ml-2 text-xs text-text-2">★ {c.rating}</span>}</div>
                  {c.url && /^https?:/.test(c.url) && <a href={c.url} target="_blank" rel="noopener" className="block truncate text-xs" title="Sitio oficial">{c.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>}
                  <div className="text-xs text-text-2">{c.provinces.join(', ') || 'Sin presencia detectada'}{c.payments.length ? ' · ' + c.payments.join(', ') : ''}{c.deliveryHours ? ` · ${c.deliveryHours <= 48 ? c.deliveryHours + ' h' : Math.round(c.deliveryHours / 24) + ' días'}` : ''}</div>
                  <div className="text-xs text-text-2">{c.source === 'web' ? 'Encontrado en Internet' : c.source === 'detectado' ? 'Detectado por la IA' : c.source === 'manual' && c.detectedAt ? 'Añadido por ti' : 'Ficha anterior'}{c.mentions ? ` · ${c.mentions} ${c.mentions === 1 ? 'mención' : 'menciones'}` : ''}{c.lastSeen ? ` · visto ${new Date(c.lastSeen).toLocaleDateString('es')}` : ''}{c.page ? ' · tiene página seguida' : ''}{c.manual?.length ? ' · corregido a mano' : ''}</div>
                  {(c.ads?.active || c.telegram || !!c.reviewsFb?.n) && <div className="mt-0.5 flex flex-wrap gap-1 text-[11px] font-medium">
                    {!!c.reviewsFb?.n && <a href={c.reviewsFb.url} target="_blank" rel="noopener" title={`${c.reviewsFb.pro} lo recomiendan y ${c.reviewsFb.det} no${c.reviewsFb.whyDet.length ? ` · se quejan de ${c.reviewsFb.whyDet.map((x) => x.name).join(', ')}` : ''} · leídas el ${new Date(c.reviewsFb.at).toLocaleDateString('es')}`}
                      className={cn('rounded-md px-1.5 py-0.5 no-underline', (c.reviewsFb.index ?? 0) >= 20 ? 'bg-success-container text-success' : (c.reviewsFb.index ?? 0) >= 0 ? 'bg-warn-container text-warn' : 'bg-error-container text-error')}>
                      Opiniones: {c.reviewsFb.index == null ? '—' : `${c.reviewsFb.index > 0 ? '+' : ''}${c.reviewsFb.index}`} ({c.reviewsFb.n})</a>}
                    {!!c.ads?.active && <a href={c.ads.url} target="_blank" rel="noopener" className="rounded-md bg-primary-container px-1.5 py-0.5 text-on-primary-container no-underline">{c.ads.active} {c.ads.active === 1 ? 'anuncio activo' : 'anuncios activos'}</a>}
                    {c.telegram && <a href={c.telegram.url} target="_blank" rel="noopener" className="rounded-md bg-secondary-container px-1.5 py-0.5 text-on-secondary-container no-underline">Telegram: {c.telegram.title}{c.telegram.combos ? ` · ${c.telegram.combos} combos` : ''}</a>}
                  </div>}
                  <SocialRow c={c} />
                  {filling[c.id] && <div className="mt-1 flex items-center gap-1.5 text-xs text-primary" role="status"><Icon name="progress_activity" className="animate-spin !text-[16px]" />Completando la ficha: {filling[c.id]}</div>}
                </div>
                <div className="ml-auto flex shrink-0 items-center">
                <IconButton size="sm" icon="edit" label="Corregir ficha" onClick={() => setEdit(c)} />
                <IconButton size="sm" icon="delete" label="Eliminar esta ficha" onClick={async () => { if (await confirmBox(`¿Eliminar «${c.name}»?`, 'Su ficha va a la papelera con sus datos (se puede restaurar en Ajustes › Datos). Si vuelve a aparecer en los comentarios o en una búsqueda, se creará de nuevo (para que no vuelva, usa Descartar).', 'Eliminar', true)) { await collapseRows([c.id]); removeCompetitor(c.id); toast(`«${c.name}» eliminado`) } }} />
                <IconButton size="sm" icon="block" label="Descartar: no es un competidor (no volverá a aparecer)" onClick={async () => { if (await confirmBox('¿Descartar este competidor?', `«${c.name}» se quitará y la IA no lo volverá a crear aunque aparezca en los comentarios.`, 'Descartar', true)) { await collapseRows([c.id]); deleteCompetitor(c.id) } }} />
                </div>
              </div>
            ))}
          </div>
        )}
        {ignored.length > 0 && (
          <p className="mt-3 text-xs text-text-2">Descartados: {ignored.join(', ')} · <button className="font-medium text-primary" onClick={() => setComp({ ignored: [] })}>Volver a detectarlos</button></p>
        )}
      </Card>
      <BrandCard brand={brand} />
      <CompetitorDialog c={edit} onClose={() => setEdit(null)} />
      <AddCompetitorDialog open={adding} onClose={() => setAdding(false)} onExisting={(c) => setEdit(c)} />
    </div>
  )
}

/** Añadir un competidor: nombre y, si se sabe, su sitio o una de sus redes; la ficha se completa sola desde Internet. */
function AddCompetitorDialog({ open, onClose, onExisting }: { open: boolean; onClose: () => void; onExisting: (c: Competitor) => void }) {
  const [name, setName] = useState('')
  const [link, setLink] = useState('')
  if (!open) return null
  const close = () => { setName(''); setLink(''); onClose() }
  const add = () => {
    if (!name.trim() && !link.trim()) { toast('Escribe el nombre del competidor o la dirección de su sitio o su página'); return }
    const r = addCompetitor(name, link)
    if (!r) { toast('La dirección no es válida'); return }
    close()
    if (r.existed) { toast(`«${r.competitor.name}» ya está en tu lista: se abre su ficha.`); onExisting(r.competitor) }
    else toast(`«${r.competitor.name}» añadido: su ficha se está completando desde Internet.`, 'storefront')
  }
  return (
    <Dialog open onClose={close} title="Añadir competidor" icon={<Icon name="add_business" className="text-primary" />}
      actions={<><Button variant="text" onClick={close}>Cancelar</Button><Button icon="add" onClick={add}>Añadir</Button></>}>
      <p className="mb-3 text-sm text-text-2">Se añade como competidor confirmado y se busca en Internet para rellenar su ficha: sitio, provincias, formas de pago, plazo de entrega, combos y precios, redes sociales y logo.</p>
      <Field label="Nombre"><Input autoFocus value={name} placeholder="p. ej. Cubakilos" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} /></Field>
      <Field label="Sitio web o página en redes (opcional)" hint="Ayuda a encontrar al negocio correcto: cubakilos.com o facebook.com/cubakilos"><Input value={link} placeholder="https://…" onChange={(e) => setLink(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} /></Field>
    </Dialog>
  )
}

/* ---------- Vistas de informe que siguen al informe guardado ---------- */
export interface CompView { html: string; title: string; file: string; model?: CompModel; /** informe guardado que se muestra */ rid?: string; /** análisis cuya evolución se muestra */ aid?: string }
export const reportView = (r: SavedCompReport): CompView => { const m = withCurrentStatus(r.model as CompModel); return { rid: r.id, html: compHtml(m), title: compTitle(m), file: compFileName(m.brand, m.generatedAt || r.createdAt), model: m } }
export const evolutionView = (aid: string, provinces: Province[], rs: SavedCompReport[]): CompView => {
  const b = (rs[0]?.model as CompModel | undefined)?.brand || ''
  return { aid, html: consolidatedHtml(rs), title: `Evolución de la competencia - ${analysisName(provinces)} - ${b}`, file: `Evolución de la competencia - ${analysisName(provinces)} - ${b}-${stamp(Date.now())}` }
}
/**
 * Si el informe que se está viendo se rehace (p. ej. al confirmar un competidor), el panel y lo que se exporta pasan
 * a la versión nueva sin cerrar la vista.
 */
export function useLiveView(view: CompView | null, setView: (v: CompView | null) => void) {
  const list = useCompHistory((s) => s.list)
  const analyses = useCompetition((s) => s.analyses)
  // (también si confirmas un competidor con el informe abierto: pasa a salir confirmado)
  const comps = useCompetition((s) => s.competitors)
  // solo cuando cambia el historial; la vista y los análisis se leen en su valor actual
  const follow = useEffectEvent(() => {
    if (!view) return
    if (view.rid) { const r = list.find((x) => x.id === view.rid); if (r && r.model != null) { const v = reportView(r); if (v.html !== view.html) setView(v) } }
    else if (view.aid) { const a = analyses.find((x) => x.id === view.aid); if (a) void fullReports(runsOf(list, a)).then((rs) => { const v = evolutionView(a.id, a.provinces, rs); if (v.html !== view.html) setView(v) }) }
  })
  useEffect(() => { follow() }, [list, comps])
}

/* ---------- Historial ---------- */
export function CompHistoryTab() {
  const { list, loaded } = useCompHistory()
  useEffect(() => { if (!loaded) loadCompHistory() }, [loaded])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [view, setView] = useState<CompView | null>(null)
  useLiveView(view, setView)
  const shown = list.filter((r) => (!from || r.to >= from) && (!to || r.from <= to))
  const ids = [...sel].filter((id) => shown.some((r) => r.id === id))
  const open = async (r: SavedCompReport) => setView(reportView(await fullReport(r)))
  const consolidate = async (rs0: SavedCompReport[]) => {
    if (!rs0.length) { toast('Elige informes o un rango de fechas con informes'); return }
    const rs = await fullReports(rs0)
    const brand = (rs[0].model as CompModel).brand
    setView({ html: consolidatedHtml(rs), title: `Informe consolidado de la competencia y redes sociales - ${brand}`, file: `Informe consolidado de la competencia y redes sociales - ${brand}-${stamp(Date.now())}` })
  }
  const sorted = useMemo(() => shown, [shown])
  if (view) return <CompReportView {...view} dashboard={view.model ? <CompDashboard m={view.model} /> : undefined} back={{ label: 'Volver al historial', onClick: () => setView(null) }} />
  if (!loaded) return <SkeletonList rows={3} />
  if (loaded && !list.length) return <Card><Empty icon={<Icon name="radar" />} title="Aún no hay informes de competencia">Créalos en la sección Competencia; quedan guardados aquí para analizarlos después.</Empty></Card>
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="w-full text-xs text-text-2 sm:w-auto">Desde<Input type="date" className="!h-10" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="w-full text-xs text-text-2 sm:w-auto">Hasta<Input type="date" className="!h-10" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        {(from || to) && <Button variant="outlined" icon="summarize" className="w-full self-end sm:w-auto" onClick={() => consolidate(shown)}>Consolidado del periodo ({shown.length})</Button>}
        <span className="flex-1" />
        {ids.length > 0 && <>
          <Button icon="summarize" onClick={() => consolidate(shown.filter((r) => sel.has(r.id)))}>Consolidado ({ids.length})</Button>
          <Button variant="text" className="!text-error" onClick={async () => { if (await confirmBox('¿Eliminar informes?', `Se eliminarán ${ids.length} informe(s) de competencia.`, 'Eliminar', true)) { await collapseRows(ids); await deleteCompReports(ids); setSel(new Set()) } }}>Eliminar</Button>
        </>}
      </div>
      {sorted.length > 0 && (
        <label className="flex items-center gap-3 pl-[17px] text-sm text-text-2">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" aria-label="Seleccionar todos" checked={sorted.every((r) => sel.has(r.id))}
            ref={(el) => { if (el) el.indeterminate = ids.length > 0 && ids.length < sorted.length }}
            onChange={(e) => setSel(e.target.checked ? new Set(sorted.map((r) => r.id)) : new Set())} />
          {ids.length ? `${ids.length} de ${sorted.length} seleccionado${ids.length === 1 ? '' : 's'}` : 'Seleccionar todos'}
        </label>
      )}
      <div className="divide-y divide-outline-2 rounded-3xl border border-outline-2 bg-surface">
        {sorted.map((r) => (
          <div key={r.id} data-row-id={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={sel.has(r.id)} onChange={(e) => { const s = new Set(sel); e.target.checked ? s.add(r.id) : s.delete(r.id); setSel(s) }} aria-label="Seleccionar informe" />
            <div className="min-w-[min(100%,12rem)] flex-1">
              <div className="truncate font-medium">Competencia {r.brand} · {r.from === r.to ? new Date(r.from + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }) : `${new Date(r.from + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short' })} – ${new Date(r.to + 'T12:00').toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}`}</div>
              <div className="truncate text-xs text-text-2">{r.headline} · creado {new Date(r.createdAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}</div>
            </div>
            <IconButton icon="visibility" label="Ver informe" onClick={() => open(r)} />
            <IconButton icon="delete" label="Eliminar" onClick={async () => { if (await confirmBox('¿Eliminar el informe?', 'Se borrará del historial.', 'Eliminar', true)) { await collapseRows([r.id]); deleteCompReports([r.id]) } }} />
          </div>
        ))}
        {!sorted.length && <p className="p-6 text-center text-text-2">No hay informes en esas fechas.</p>}
      </div>
    </div>
  )
}

/* ---------- Informes › Análisis de la competencia ---------- */
/** Informes de cada análisis de competencia: el último (con su panel) y la evolución de sus actualizaciones. */
export function CompReportsTab() {
  const nav = useNavigate()
  const analyses = useCompetition((s) => s.analyses)
  const { list, loaded } = useCompHistory()
  useEffect(() => { if (!loaded) loadCompHistory() }, [loaded])
  const [view, setView] = useState<CompView | null>(null)
  useLiveView(view, setView)
  if (view) return <CompReportView {...view} dashboard={view.model ? <CompDashboard m={view.model} /> : undefined} back={{ label: 'Volver a los análisis', onClick: () => setView(null) }} />
  if (!loaded) return <SkeletonList rows={2} />
  const withRuns = analyses.map((a) => ({ a, rs: runsOf(list, a) })).filter((x) => x.rs.length)
  if (!withRuns.length) return (
    <Card><Empty icon={<Icon name="radar" />} title="Aún no hay análisis de la competencia">Créalo en Competencia eligiendo las provincias; cada vez que lo actualices, su informe aparecerá aquí.
      <div className="mt-3"><Button icon="radar" onClick={() => { setRun({ tab: 'new' }); nav('/competencia') }}>Ir a Competencia</Button></div></Empty></Card>
  )
  return (
    <div className="space-y-4">
    <ProposalsCard />
    <DiasporaCard />
    <Card>
      <h3 className="mb-1 text-lg">Análisis de la competencia</h3>
      <p className="mb-3 text-sm text-text-2">El informe de cada análisis es el de su última actualización. «Evolución» compara todas sus actualizaciones. Para recoger información nueva, actualízalo en Competencia.</p>
      <div className="divide-y divide-outline-2 overflow-hidden rounded-2xl border border-outline-2">
        {withRuns.map(({ a, rs }) => {
          const last = rs[0]
          return (
            <div key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-3 min-[400px]:px-4">
              <span className="hidden size-10 shrink-0 place-items-center rounded-full bg-secondary-container text-on-secondary-container min-[360px]:grid"><Icon name="radar" /></span>
              <div className="min-w-[min(100%,12rem)] flex-1">
                <div className="font-medium">{analysisName(a.provinces)}</div>
                <div className="text-xs text-text-2">Última actualización: {new Date(last.createdAt).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })} · {rs.length} {rs.length === 1 ? 'actualización' : 'actualizaciones'}</div>
                {last.headline && <div className="mt-0.5 line-clamp-2 text-sm text-text-2">{last.headline}</div>}
              </div>
              {/* en pantallas estrechas los botones ocupan todo el ancho */}
              <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:gap-1 [&>button]:grow sm:[&>button]:grow-0">
                <Button size="sm" variant="tonal" icon="description" onClick={async () => setView(reportView(await fullReport(last)))}>Ver informe</Button>
                {rs.length > 1 && <Button size="sm" variant="tonal" icon="timeline" onClick={async () => setView(evolutionView(a.id, a.provinces, await fullReports(rs)))}>Evolución</Button>}
                <Button size="sm" variant="text" icon="refresh" onClick={() => { setRun({ tab: 'new' }); nav('/competencia') }}>Actualizar</Button>
              </div>
            </div>
          )
        })}
      </div>
    </Card>
    </div>
  )
}
