/**
 * Actualización de un análisis de competencia: la lanza el usuario («Actualizar») o el programador automático según
 * la periodicidad del análisis (semanal, cada 2 semanas o mensual). El usuario solo tiene que abrir el informe.
 */
import { useEffect } from 'react'
import { alertBox, toast } from '@/components/ui'
import { useExtension } from '@/features/extension/bridge'
import { useTR } from '@/features/comments/tracking'
import { SITE_AUDIT_VERSION, versionAtLeast } from './siteAudit'
import { waitOnline } from '@/lib/retry'
import { rememberDuration } from '@/lib/eta'
import { storageReady } from '@/lib/lazyStorage'
import { create } from 'zustand'
import { influencersStale, searchInfluencers } from './influencers'
import { getPrefs } from '@/features/comments/prefs'
import { buildCompetitionModel, headlineOf, tracksInRange, type CompModel } from './analyze'
import { runResearch, startWebResearch } from './components'
import { markRunning, readRunning } from './running'
import { readRivalReviews, rivalRecOf } from './rivalReviews'
import { brandRecSummary, brandReviewsUrl, readBrandReviews, useBrandReviews, useBrandReviewsScheduler } from './brandReviews'
import { checkStop, endJob, isStop, startJob, stopRequested } from '@/lib/stop'
import { fullReport, analysisName, EVERY_TXT, loadCompHistory, nextRunAt, runsOf, saveCompReport, setRun, useCompetition, useCompHistory, useCompRun, type Analysis, type SavedCompReport, commitCompetitors } from './store'

const ymd = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const setStep = (v: string | null, p?: number) => setRun((st) => ({ step: v, pct: v == null ? 0 : p == null ? st.pct : Math.max(st.pct, Math.min(99, Math.round(p))) }))

/** Actualiza un análisis. Con `auto` (lanzada por el programador) avisa al terminar; con `bg`, empieza en segundo plano. */
export async function updateAnalysis(a: Analysis, opts: { auto?: boolean; bg?: boolean } = {}) {
  if (useCompRun.getState().step) { if (!opts.auto) toast('Ya se está actualizando un análisis'); return false }
  const { competitors, brand, ignored, webSearch } = useCompetition.getState()
  const withWeb = webSearch && !!useExtension.getState().publisher
  const t0 = Date.now()
  setRun({ active: a.id, bg: !!opts.bg, done: null, web: withWeb, startedAt: t0 })
  startJob('competencia')
  // anotada mientras dura: si se recarga la página, se reanuda sola al volver
  markRunning({ kind: 'analysis', id: a.id, at: t0, auto: !!opts.auto })
  if (withWeb && !versionAtLeast(useExtension.getState().publisher)) toast(`Para comparar el sitio de tu marca con los de la competencia, actualiza la extensión de Chrome a la versión ${SITE_AUDIT_VERSION} o superior (Ajustes › Extensión).`, 'extension')
  setStep(opts.auto ? 'Actualización automática: preparando…' : 'Preparando…', 0)
  try {
    // búsqueda en Internet (Google, anuncios, Telegram) con las provincias del análisis
    let bp = brand, cs = competitors
    let webInfo: CompModel['webInfo']
    // sin conexión: se espera a que vuelva (hasta 30 min) antes de buscar en Internet; el análisis sigue solo
    if (withWeb && !navigator.onLine) { setStep('Sin conexión a Internet: el análisis sigue solo cuando vuelva…', 1); await waitOnline(30 * 60_000, () => stopRequested('competencia')) }
    checkStop('competencia')
    if (withWeb) {
      try {
        const r = await runResearch((x, p) => setStep(x || 'Buscando en Internet…', p == null ? undefined : p * 0.34), { maxAgeMs: 12 * 3600_000, provinces: a.provinces })
        bp = r.brandProfile; cs = r.competitors
        if (!r.reused) webInfo = { found: r.found, refreshed: r.refreshed, blocked: r.blocked, error: r.error }
        if (r.error && !opts.auto) toast(`Búsqueda en Internet: ${r.error} Se usan las fichas guardadas.`)
      } catch (e) { if (isStop(e)) throw e; if (!opts.auto) toast(`No se pudo buscar en Internet: ${(e as Error).message}. Se usan las fichas guardadas.`) }
    }
    // detenido durante la búsqueda: lo leído ya está guardado en las fichas; no se hace el informe
    checkStop('competencia')
    // influencers por provincia: se buscan de nuevo cada 14 días (o si cambian las provincias)
    if (withWeb) setStep('Buscando influencers…', 34)
    if (withWeb && !webInfo?.blocked && influencersStale(a.provinces)) {
      // su propio tramo del progreso (34–40 %): el porcentaje avanza con cada fase de la búsqueda
      try { await searchInfluencers({ provinces: a.provinces, brand: getPrefs().report.client || analysisName(a.provinces), rivals: useCompetition.getState().competitors.map((c) => c.name), onStep: (x, p) => setStep(x || 'Buscando influencers…', p == null ? undefined : 34 + Math.min(100, p) * 0.06) }) }
      catch (e) { if (isStop(e)) throw e /* si no, sin influencers nuevos: se usa la lista guardada */ }
    }
    checkStop('competencia')
    // opiniones de la página de Facebook de la marca: siempre que se pueda, antes del informe (si no, las últimas guardadas)
    if (useExtension.getState().publisher && brandReviewsUrl() && Date.now() - useBrandReviews.getState().okAt > 3600_000) {
      setStep('Leyendo las opiniones de la página de Facebook…', withWeb ? 39 : 1)
      const rr = await readBrandReviews({ maxWaitMs: 10 * 60_000 })
      if (!rr.ok && !rr.pending && !opts.auto) toast(`No se pudieron leer las opiniones de la página de Facebook: ${rr.error} El informe usa las últimas guardadas.`, 'reviews')
      checkStop('competencia')
    }
    // opiniones de la página de Facebook de cada competidor confirmado (una vez por semana cada uno)
    const ses = useTR.getState().sessions
    if (withWeb && !webInfo?.blocked && !(ses.known && !ses.facebook)) {
      const rv = await readRivalReviews(useCompetition.getState().competitors, {
        budgetMs: 12 * 60_000, stopped: () => stopRequested('competencia'),
        onStep: (x, p) => setStep(x, 39 + (p ?? 0) * 0.01),
        // cada ficha se guarda en cuanto se lee (frente a lo último guardado: lo cambiado a mano se conserva)
        save: (c) => { const b = useCompetition.getState().competitors; commitCompetitors(b.map((y) => (y.id === c.id ? c : y)), b) },
      })
      if (rv.halt && !opts.auto) toast(`Opiniones de la competencia en Facebook: ${rv.halt} Se leerán en la próxima actualización.`, 'reviews')
      cs = useCompetition.getState().competitors
      checkStop('competencia')
    }
    // comentarios desde el inicio del análisis hasta hoy, de los seguimientos con actividad en ese periodo
    const lo = a.since, hi = ymd(Date.now())
    const tids = tracksInRange(lo, hi).map((t) => t.id)
    const m = await buildCompetitionModel({ from: lo, to: hi, provinces: a.provinces, tids, competitors: cs, brandProfile: bp, ignored, webInfo, onStep: (x, p) => { checkStop('competencia'); setStep(x || 'Terminando…', p == null ? undefined : withWeb ? 40 + p * 0.6 : p) }, onCompetitors: (list) => commitCompetitors(list, cs) })
    checkStop('competencia')
    m.brandRec = await brandRecSummary().catch(() => null)
    m.rivalRec = rivalRecOf(useCompetition.getState().competitors)
    await saveCompReport({ id: 'r' + Date.now().toString(36), analysisId: a.id, createdAt: Date.now(), from: lo, to: hi, provinces: a.provinces, brand: m.brand, author: m.author, headline: headlineOf(m), model: m, sig: recreateSig() })
    setRun({ done: { id: a.id, at: Date.now(), model: m, ms: Date.now() - t0 } })
    // lo que tardó: para estimar las próximas actualizaciones
    rememberDuration(withWeb ? 'competencia-web' : 'competencia', Date.now() - t0)
    // copia de todo al terminar (también en la extensión): un informe nuevo no se pierde aunque el navegador borre los datos
    void import('@/features/settings/snapshots').then((x) => x.takeSnapshot()).catch(() => {})
    const fc = m.fichas?.created.length || 0
    toast(`${opts.auto ? 'Actualización automática: análisis' : 'Análisis'} «${analysisName(a.provinces)}» actualizado${fc ? ` · la IA creó ${fc} ficha${fc === 1 ? '' : 's'} de competidor${fc === 1 ? '' : 'es'}` : ''}`, 'radar',
      opts.auto ? { label: 'Ver informe', onClick: () => { setRun({ model: m, done: null, tab: 'new' }); location.hash = '#/competencia' } } : undefined)
    return true
  } catch (e) {
    // detenido por el usuario: lo leído hasta ahora (fichas, sitios, influencers) ya está guardado
    if (isStop(e) || stopRequested('competencia')) { toast('Actualización detenida: lo leído hasta ahora se conserva.', 'stop_circle'); return false }
    toast('No se pudo actualizar el análisis: ' + (e as Error).message); return false
  }
  finally { endJob('competencia'); markRunning(null); setStep(null); setRun({ active: null }); if (refreshPending) { refreshPending = false; refreshReportsSoon() } }
}

/**
 * Reanuda la actualización o la búsqueda que se interrumpió al recargar o cerrar la página. Espera a que se carguen
 * los datos guardados, los seguimientos y la extensión; lo ya leído se conserva y no se vuelve a leer.
 */
export async function resumeInterrupted() {
  const r = readRunning()
  if (!r) return false
  const wait = (ms: number) => new Promise((res) => setTimeout(res, ms))
  for (let i = 0; i < 20 && (!storageReady('snm.competition') || !useTR.getState().loaded || !useExtension.getState().publisher); i++) await wait(1000)
  // sin los datos guardados no se reanuda (se intentará en la próxima carga)
  if (!storageReady('snm.competition') || !useTR.getState().loaded) return false
  const run = useCompRun.getState()
  if (run.step || run.research) return false
  if (r.kind === 'research') {
    toast('Se reanuda la búsqueda en Internet que se interrumpió al recargar la página (lo ya leído se conserva).', 'travel_explore')
    await startWebResearch()
    return true
  }
  const a = useCompetition.getState().analyses.find((x) => x.id === r.id)
  if (!a) { markRunning(null); return false }
  toast(`Se reanuda la actualización del análisis «${analysisName(a.provinces)}» que se interrumpió al recargar la página (lo ya leído se conserva).`, 'radar')
  await updateAnalysis(a, { auto: r.auto, bg: !location.hash.startsWith('#/competencia') })
  return true
}

/* ---------- Rehacer los informes cuando cambian las fichas (p. ej. al confirmar un competidor) ---------- */
let refreshTimer: ReturnType<typeof setTimeout> | undefined
let refreshPending = false

/** Rehace en breve el último informe de cada análisis (agrupa varias confirmaciones seguidas en una sola vez). */
export function refreshReportsSoon(delay = 1500) {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => { void refreshReports() }, delay)
}

/**
 * Rehace el último informe de cada análisis con las fichas actuales: mismo periodo y provincias, sin volver a buscar
 * en Internet (se conserva lo que encontró esa actualización). Sustituye al informe (no cuenta como una actualización
 * nueva), así el panel y lo que se exporta ya incluyen al competidor confirmado. Si hay otra actualización en curso,
 * se hace al terminar esa.
 */
export async function refreshReports() {
  if (useCompRun.getState().step) { refreshPending = true; return }
  if (!useCompHistory.getState().loaded) await loadCompHistory()
  const todo = useCompetition.getState().analyses.map((a) => ({ a, last: runsOf(useCompHistory.getState().list, a)[0] })).filter((x): x is { a: Analysis; last: SavedCompReport } => !!x.last)
  if (!todo.length) return
  let ok = 0
  for (const [i, { a, last }] of todo.entries()) {
    if (useCompRun.getState().step) { refreshPending = true; break }
    const { competitors, brand, ignored } = useCompetition.getState()
    const old = last.model as CompModel
    setRun({ active: a.id, bg: true, done: null, web: false, startedAt: Date.now() })
    const label = `Actualizando el informe «${analysisName(a.provinces)}» con las fichas confirmadas`
    setStep(`${label}…`, 0)
    startJob('competencia')
    let halt = false
    try {
      const m = await buildCompetitionModel({ from: last.from, to: last.to, provinces: a.provinces, tids: tracksInRange(last.from, last.to).map((t) => t.id), competitors, brandProfile: brand, ignored, webInfo: old?.webInfo,
        onStep: (x, p) => { checkStop('competencia'); setStep(todo.length > 1 ? `${label} (${i + 1} de ${todo.length}): ${x || 'terminando…'}` : x || `${label}…`, p) }, onCompetitors: (list) => commitCompetitors(list, competitors) })
      checkStop('competencia')
      m.brandRec = old?.brandRec
      m.rivalRec = rivalRecOf(useCompetition.getState().competitors)
      await saveCompReport({ ...last, brand: m.brand, author: m.author, headline: headlineOf(m), model: m, sig: recreateSig() })
      // si ese informe estaba abierto tras su actualización, se muestra el nuevo
      if (useCompRun.getState().model === old) setRun({ model: m })
      ok++
    } catch (e) {
      if (isStop(e) || stopRequested('competencia')) { halt = true; toast('Actualización de los informes detenida: se conservan los informes anteriores.', 'stop_circle') }
      else toast(`No se pudo actualizar el informe «${analysisName(a.provinces)}»: ${(e as Error).message}`)
    } finally { endJob('competencia'); setStep(null); setRun({ active: null }) }
    if (halt) return
  }
  if (ok) toast(ok === 1 ? 'Informe de la competencia actualizado con las fichas confirmadas' : `${ok} informes de la competencia actualizados con las fichas confirmadas`, 'radar')
  if (refreshPending && !useCompRun.getState().step) { refreshPending = false; refreshReportsSoon() }
}

/** Análisis a los que les toca actualizarse (el que más tiempo lleva esperando, primero). */
export function dueAnalyses(now = Date.now()) {
  const { analyses } = useCompetition.getState(), list = useCompHistory.getState().list
  return analyses.map((a) => ({ a, at: nextRunAt(a, list) })).filter((x) => x.at <= now).sort((x, y) => x.at - y.at).map((x) => x.a)
}

/** Análisis que el usuario dejó «para más tarde» en esta sesión: no se vuelve a preguntar hasta esa hora. */
const SNOOZE = new Map<string, number>()
const SNOOZE_MS = 3 * 3600_000
let asking = false

/**
 * Programador: mientras la app está abierta, comprueba cada pocos minutos si a algún análisis le toca actualizarse.
 * Antes de empezar avisa al usuario; la actualización comienza solo si la acepta (de una en una, sin interrumpir otra
 * actualización ni una búsqueda en curso). Si la deja para más tarde, se vuelve a preguntar pasadas unas horas.
 */
const compBusy = () => { const r = useCompRun.getState(); return !!(r.step || r.research) }
export function useAnalysisScheduler() {
  // opiniones de la página de Facebook de la marca: en segundo plano siempre que se pueda
  useBrandReviewsScheduler(compBusy)
  useEffect(() => {
    let alive = true
    const tick = async () => {
      if (!alive) return
      if (!useCompHistory.getState().loaded) await loadCompHistory()
      if (!useTR.getState().loaded || !navigator.onLine) return
      const run = useCompRun.getState()
      if (run.step || run.research || asking) return
      const now = Date.now()
      const due = dueAnalyses(now).find((a) => (SNOOZE.get(a.id) ?? 0) <= now)
      if (!due) return
      asking = true
      try {
        const ok = await alertBox('radar', 'Actualización automática del análisis',
          `Le toca actualizarse al análisis de la competencia «${analysisName(due.provinces)}» (${EVERY_TXT[due.every ?? 'week'].toLowerCase()}).\n\nBusca información nueva de los competidores y analiza los comentarios desde el inicio del análisis; puede tardar unos minutos y la app se puede seguir usando mientras tanto.`,
          { ok: 'Aceptar', cancel: 'Más tarde' })
        if (!alive) return
        if (!ok) { SNOOZE.set(due.id, Date.now() + SNOOZE_MS); toast('Actualización pospuesta: se volverá a proponer en unas horas. También puedes actualizarlo desde Competencia.', 'schedule'); return }
        const r = useCompRun.getState()
        if (r.step || r.research) { toast('Hay otra actualización en curso; el análisis se actualizará cuando termine.'); return }
        await updateAnalysis(due, { auto: true })
      } finally { asking = false }
    }
    // lo que se interrumpió al recargar la página, primero
    const resume = setTimeout(() => { void resumeInterrupted() }, 3000)
    const first = setTimeout(tick, 20_000)          // tras abrir la app, cuando ya cargó todo
    const every = setInterval(tick, 5 * 60_000)     // y cada 5 minutos
    return () => { alive = false; clearTimeout(resume); clearTimeout(first); clearInterval(every) }
  }, [])
}

/* ---------- Recrear un informe con lo guardado (rápido, sin Internet) ---------- */
/**
 * Versión de la estructura del informe: al cambiarla (secciones nuevas, criterios…), los informes guardados se
 * recrean solos al abrirlos.
 */
export const REPORT_V = 8
/** Informes que se están recreando (id → true), para mostrarlo en la vista. */
export const useRecreating = create<Record<string, boolean>>(() => ({}))
/** Huella de los datos con que se recrea: fichas de competidores, descartados, marca y redes leídas. */
export function recreateSig() {
  const st = useCompetition.getState()
  const comps = (st.competitors || []).map((c) => [c.id, c.name, c.status, (c.provinces || []).join(','), (c.payments || []).length, c.deliveryHours || 0, c.combos?.length || 0, (c.prices || []).length, (c.socials || []).length, (c.socialsRejected || []).length, c.url || ''].join('|')).sort()
  return JSON.stringify([REPORT_V, comps, (st.ignored || []).slice().sort(), st.brand?.analyzedAt || 0, (st.brand?.manual || []).length, st.socialPosts?.at || 0, st.socialPosts?.posts.length || 0])
}
/**
 * Recrea un informe guardado con las fichas y los datos almacenados (mismo periodo y provincias), sin buscar en
 * Internet ni usar la IA: quita los competidores que ya no están, aplica los confirmados y la estructura actual del
 * informe. Solo se rehace si cambió algo desde la última vez (o con `force`). Devuelve el informe (nuevo o el mismo).
 */
export async function recreateReport(r0: SavedCompReport, force = false): Promise<SavedCompReport> {
  // solo con las fichas ya leídas sin errores: si el navegador no pudo leerlas, recrearlo lo dejaría sin competidores
  // y se guardaría encima del bueno
  if (!storageReady('snm.competition') || !useCompetition.getState().competitors.length) return r0
  const sig = recreateSig()
  if (!force && r0.sig === sig) return r0
  if (useRecreating.getState()[r0.id]) return r0
  useRecreating.setState({ [r0.id]: true })
  try {
    const r = await fullReport(r0)
    // sin el informe guardado completo (no se pudo leer) no se recrea: se conserva tal cual
    if (r.model == null) return r0
    const old = r.model as CompModel
    const { competitors, brand, ignored } = useCompetition.getState()
    const m = await buildCompetitionModel({ from: r.from, to: r.to, provinces: r.provinces, tids: tracksInRange(r.from, r.to).map((t) => t.id), competitors, brandProfile: brand, ignored, webInfo: old?.webInfo, quick: true })
    // conserva la fecha del informe original (es el mismo informe, recreado)
    if (old?.generatedAt) m.generatedAt = old.generatedAt
    m.brandRec = old?.brandRec
    m.rivalRec = old?.rivalRec
    const next: SavedCompReport = { ...r, brand: m.brand, author: m.author, headline: headlineOf(m), model: m, sig }
    await saveCompReport(next)
    if (useCompRun.getState().model === old) setRun({ model: m })
    return next
  } catch (e) { console.error('[Social Networks Manager] No se pudo recrear el informe:', e); return r0 }
  finally { useRecreating.setState((s) => { const n = { ...s }; delete n[r0.id]; return n }, true) }
}
