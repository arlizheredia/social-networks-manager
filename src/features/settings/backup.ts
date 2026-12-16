/** Copia de seguridad única de toda la app (publicación + comentarios). */
import { DB } from '@/features/comments/db'
import { getPrefs, setPrefs } from '@/features/comments/prefs'
import { loadTR } from '@/features/comments/tracking'
import { cleanGroups, cleanHistory, cleanSettings, cleanTemplates, getPub, setPub, usePublisher } from '@/features/publisher/store'
import { groupKey } from '@/features/publisher/fb'
import { download } from '@/lib/util'
import { restoreAutos, useAutos } from '@/features/comments/auto/store'
import { useInfluencers, type Influencer } from '@/features/competition/influencers'
import { allCompReports, saveCompReport, setComp, useCompetition, type SavedCompReport } from '@/features/competition/store'

/** Todos los datos de la app (difusiones, grupos, plantillas, seguimientos y comentarios, competencia e informes). */
export async function collectBackup() {
  const p = getPub()
  return {
    app: 'social-networks-manager', kind: 'backup', version: 1, exportedAt: new Date().toISOString(),
    publisher: { groups: p.groups, history: p.history, templates: p.templates, settings: p.settings },
    comments: { prefs: getPrefs(), db: await DB.exportAll() },
    influencers: useInfluencers.getState().list,
    automations: { list: useAutos.getState().list, raffles: useAutos.getState().raffles, ignored: useAutos.getState().ignored },
    competition: await (async () => { const reports = await allCompReports(); const c = useCompetition.getState(); return { competitors: c.competitors, brand: c.brand, provinces: c.provinces, reports } })(),
  }
}

export async function exportBackup() {
  const data = await collectBackup()
  download(`social-networks-manager-copia-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`, JSON.stringify(data), 'application/json')
}

type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

/** Restaura fusionando (nunca borra lo existente). Acepta también copias de Facebook Publisher y Social Comments Analyzer. */
export async function importBackup(file: File) { await mergeBackup(JSON.parse(await file.text())) }

/** Añade lo de una copia a lo que hay: nunca borra ni sustituye lo existente (solo agrega lo que falta). */
export async function mergeBackup(j: Any) {
  let comp: Any | null = null
  let groups: unknown = null, history: unknown = null, templates: unknown = null, settings: unknown = null, db: Any | null = null, prefs: Any | null = null
  if (j.app === 'social-networks-manager') { ({ groups, history, templates, settings } = j.publisher || {}); db = j.comments?.db; prefs = j.comments?.prefs; comp = j.competition || null }
  else if (j.kind === 'backup' && Array.isArray(j.posts)) { db = j; prefs = { team: j.team, replies: j.replies } }
  else if (Array.isArray(j.groups) || j.app === 'Facebook Publisher') { groups = j.groups; history = j.history; templates = j.templates; settings = j.settings }
  else throw new Error('No es una copia de seguridad reconocida.')

  const p = getPub()
  if (groups) { const keys = new Set(p.groups.map((g) => groupKey(g.url))); setPub({ groups: [...p.groups, ...cleanGroups(groups).filter((g) => !keys.has(groupKey(g.url)))] }) }
  if (history) { const ids = new Set(p.history.map((h) => h.id)); setPub((s) => ({ history: [...s.history, ...cleanHistory(history).filter((h) => !ids.has(h.id))].sort((a, b) => b.date - a.date) })) }
  if (templates) { const ids = new Set(p.templates.map((t) => t.id)); setPub((s) => ({ templates: [...s.templates, ...cleanTemplates(templates).filter((t) => !ids.has(t.id))] })) }
  // los ajustes actuales no se sustituyen (solo si la app aún no tenía ninguno guardado: copia en un navegador nuevo)
  if (settings && !p.groups.length && !p.history.length) setPub({ settings: cleanSettings(settings) })
  if (prefs) {
    const cur = getPrefs()
    const team = [...cur.team]
    ;(prefs.team || []).forEach((m: Any) => { if (m?.name && !team.some((x) => x.name.toLowerCase() === String(m.name).toLowerCase())) team.push({ name: m.name, ...(m.id ? { id: m.id } : {}) }) })
    // respuestas guardadas: se añaden las que faltan (no se sustituyen las actuales); los datos del informe solo si
    // aún no hay ninguno
    const replies = [...(cur.replies || [])]
    ;(Array.isArray(prefs.replies) ? prefs.replies : []).forEach((r: Any) => { const k = JSON.stringify(r); if (!replies.some((x) => JSON.stringify(x) === k)) replies.push(r as (typeof replies)[number]) })
    setPrefs({ team, replies, ...(prefs.report && !cur.report?.client && !cur.report?.author ? { report: prefs.report } : {}) })
  }
  if (db) {
    // solo lo que falta: lo que ya hay (quizá más reciente) no se pisa con la copia
    const has = async (store: string, key: string) => !!key && !!(await DB.get(store, key))
    for (const x of db.posts || []) if (!(await has('posts', x?.id))) await DB.put('posts', x)
    for (const x of db.trackings || []) if (!(await has('trackings', x?.id))) await DB.put('trackings', x)
    for (const pc of db.pcomments || []) {
      const cur = await DB.pc(pc.postId)
      const m = new Map(cur.comments.map((c) => [String(c.id || c.text), c]))
      ;(pc.comments || []).forEach((c: Any) => m.set(String(c.id || c.text), c))
      await DB.put('pcomments', { ...cur, ...pc, comments: [...m.values()] })
    }
    for (const r of db.results || []) {
      if (await has('results', r?.key)) continue
      if (Array.isArray(r.comments)) await DB.saveResult(r, r.comments)
      else await DB.put('results', r)
    }
    await loadTR()
  }
  // competencia: fichas (sin duplicar por nombre), perfil de la marca e informes del historial
  if (comp) {
    const cur = useCompetition.getState()
    const names = new Set(cur.competitors.map((c) => c.name.toLowerCase()))
    setComp({ competitors: [...cur.competitors, ...(comp.competitors || []).filter((c: Any) => c?.name && !names.has(String(c.name).toLowerCase()))], ...(comp.brand && !Object.values(cur.brand.coverage).some(Boolean) ? { brand: comp.brand } : {}) })
    // informes: solo los que faltan (los que ya hay, quizá recreados después, no se pisan)
    const have = new Set((await allCompReports()).map((r) => r.id))
    for (const r of (comp.reports || []) as SavedCompReport[]) if (r?.id && r.model && !have.has(r.id)) await saveCompReport(r)
  }
  restoreAutos(j.automations)
  // influencers: solo los que faltan
  if (Array.isArray(j.influencers)) {
    const cur = useInfluencers.getState().list, ids = new Set(cur.map((x) => x.id))
    const add = (j.influencers as Influencer[]).filter((x) => x?.id && !ids.has(x.id))
    if (add.length) useInfluencers.setState({ list: [...cur, ...add] })
  }
}

/**
 * «Borrar los datos de publicación»: solo grupos, historial de difusiones, plantillas y archivos (lo que dice el botón).
 * Antes borraba también la competencia, los informes, los influencers y los ajustes. Se hace antes una copia
 * automática, por si hay que recuperarlo (Ajustes › Datos › Copias automáticas).
 */
export async function wipeAll() {
  try { const { takeSnapshot } = await import('./snapshots'); await takeSnapshot() } catch { /* sin copia: se borra igual */ }
  await usePublisher.persist.clearStorage()
  try { localStorage.removeItem('snm.publisher') } catch { /* */ }
  await new Promise<void>((r) => { const q = indexedDB.deleteDatabase('snm-media'); q.onsuccess = q.onerror = q.onblocked = () => r() })
  location.reload()
}
