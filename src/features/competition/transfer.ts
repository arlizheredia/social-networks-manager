/**
 * Exportar e importar todos los datos de Competencia: competidores (con su papelera), ficha de la marca, análisis y sus
 * informes, descartados y confirmados, publicaciones leídas de la competencia, referentes, búsquedas hechas e
 * influencers (con su papelera). Importar solo añade lo que falta: nunca borra ni sustituye lo que ya hay.
 */
import { download } from '@/lib/util'
import { allCompReports, saveCompReport, setComp, useCompetition, type Competitor, type SavedCompReport } from './store'
import { useInfluencers, type Influencer } from './influencers'
import { postKey, type SocialPost } from './social'

type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const KIND = 'competencia'

/** Todos los datos de Competencia, en un objeto. */
export async function collectCompetition() {
  const c = useCompetition.getState(), i = useInfluencers.getState()
  return {
    app: 'social-networks-manager', kind: KIND, version: 1, exportedAt: new Date().toISOString(),
    competition: { competitors: c.competitors, brand: c.brand, provinces: c.provinces, analyses: c.analyses, ignored: c.ignored, confirmed: c.confirmed, trash: c.trash || [],
      socialPosts: c.socialPosts || null, webQueries: c.webQueries || {}, socialRefs: c.socialRefs || [], adLibrary: c.adLibrary, telegram: c.telegram, webSearch: c.webSearch, proposals: c.proposals || [], siteTasks: c.siteTasks || [], diaSerp: c.diaSerp || null, analytics: c.analytics || [], askedQuestions: c.askedQuestions || [] },
    reports: await allCompReports(),
    influencers: { list: i.list, gone: i.gone, notSame: i.notSame, trash: i.trash || [], rejected: i.rejected || [], lastSearch: i.lastSearch || null },
  }
}

/** Descarga los datos de Competencia en un archivo. */
export async function exportCompetition() {
  const data = await collectCompetition()
  download(`competencia-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`, JSON.stringify(data), 'application/json')
  return { competidores: data.competition.competitors.length, informes: data.reports.length, influencers: data.influencers.list.length }
}

const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const uniq = <T,>(a: T[]) => [...new Set(a)]

/** Añade lo que falta de un archivo exportado (también acepta la copia de seguridad completa de la app). */
export async function importCompetition(j: Any) {
  if (j?.app !== 'social-networks-manager') throw new Error('No es un archivo de Social Networks Manager.')
  // la copia completa de la app guarda la competencia con otra forma: se adapta
  const comp: Any = j.kind === KIND ? j.competition : j.competition ? { ...j.competition } : null
  const reports: SavedCompReport[] = (j.kind === KIND ? j.reports : j.competition?.reports) || []
  const inf: Any = j.kind === KIND ? j.influencers : Array.isArray(j.influencers) ? { list: j.influencers } : null
  if (!comp && !reports.length && !inf) throw new Error('El archivo no tiene datos de Competencia.')
  const out = { competidores: 0, informes: 0, influencers: 0, analisis: 0 }
  if (comp) {
    const cur = useCompetition.getState()
    const ids = new Set(cur.competitors.map((c) => c.id)), names = new Set(cur.competitors.flatMap((c) => [c.name, ...c.aliases]).map(norm))
    const add = ((comp.competitors || []) as Competitor[]).filter((c) => c?.id && c?.name && !ids.has(c.id) && !names.has(norm(c.name)))
    out.competidores = add.length
    const aIds = new Set(cur.analyses.map((a) => a.id)), addA = (comp.analyses || []).filter((a: Any) => a?.id && !aIds.has(a.id))
    out.analisis = addA.length
    const posts = [...(cur.socialPosts?.posts || []), ...((comp.socialPosts?.posts || []) as SocialPost[])]
    const seenP = new Set<string>()
    const brandEmpty = !cur.brand.analyzedAt && !cur.brand.urls?.length && !Object.values(cur.brand.coverage || {}).some(Boolean)
    setComp((s) => ({
      competitors: [...s.competitors, ...add],
      analyses: [...s.analyses, ...addA],
      ignored: uniq([...s.ignored, ...(comp.ignored || [])]),
      confirmed: uniq([...(s.confirmed || []), ...(comp.confirmed || [])]),
      trash: [...(s.trash || []), ...((comp.trash || []) as NonNullable<typeof s.trash>).filter((t) => !(s.trash || []).some((x) => x.item.id === t.item?.id))],
      socialRefs: [...(s.socialRefs || []), ...((comp.socialRefs || []) as NonNullable<typeof s.socialRefs>).filter((r) => !(s.socialRefs || []).some((x) => x.url === r.url))],
      webQueries: { ...(comp.webQueries || {}), ...(s.webQueries || {}) },
      siteTasks: [...(s.siteTasks || []), ...((comp.siteTasks || []) as NonNullable<typeof s.siteTasks>).filter((x) => x?.id && !(s.siteTasks || []).some((y) => y.id === x.id))],
      analytics: [...(s.analytics || []), ...((comp.analytics || []) as NonNullable<typeof s.analytics>).filter((x) => x?.at && !(s.analytics || []).some((y) => y.at === x.at))].sort((a, b) => a.at - b.at).slice(-12),
      diaSerp: s.diaSerp || comp.diaSerp || null,
      askedQuestions: [...(s.askedQuestions || []), ...((comp.askedQuestions || []) as NonNullable<typeof s.askedQuestions>).filter((x) => x?.q && !(s.askedQuestions || []).some((y) => y.q === x.q))].slice(-120),
      proposals: [...(s.proposals || []), ...((comp.proposals || []) as NonNullable<typeof s.proposals>).filter((x) => x?.id && !(s.proposals || []).some((y) => y.id === x.id))],
      ...(posts.length ? { socialPosts: { at: Math.max(s.socialPosts?.at || 0, comp.socialPosts?.at || 0), v: s.socialPosts?.v ?? comp.socialPosts?.v, error: s.socialPosts?.error || '', posts: posts.filter((p) => !seenP.has(postKey(p.url)) && !!seenP.add(postKey(p.url))).slice(0, 1000) } } : {}),
      ...(brandEmpty && comp.brand ? { brand: comp.brand } : {}),
      ...(!s.provinces.length && comp.provinces?.length ? { provinces: comp.provinces } : {}),
    }))
  }
  if (reports.length) {
    const have = new Set((await allCompReports()).map((r) => r.id))
    for (const r of reports) if (r?.id && r.model && !have.has(r.id)) { await saveCompReport(r); out.informes++ }
  }
  if (inf) {
    const cur = useInfluencers.getState(), ids = new Set(cur.list.map((x) => x.id))
    const add = ((inf.list || []) as Influencer[]).filter((x) => x?.id && !ids.has(x.id))
    out.influencers = add.length
    useInfluencers.setState((s) => ({
      list: [...s.list, ...add],
      gone: uniq([...s.gone, ...(inf.gone || [])]),
      notSame: uniq([...s.notSame, ...(inf.notSame || [])]),
      trash: [...(s.trash || []), ...((inf.trash || []) as NonNullable<typeof s.trash>).filter((t) => !(s.trash || []).some((x) => x.item.id === t.item?.id))],
      // candidatos que no pasaron y el resumen de la última búsqueda: solo lo que falta
      rejected: [...(s.rejected || []), ...((inf.rejected || []) as Influencer[]).filter((x) => x?.id && !ids.has(x.id) && !(s.rejected || []).some((y) => y.id === x.id))].slice(0, 300),
      lastSearch: s.lastSearch || inf.lastSearch || null,
    }))
  }
  return out
}
