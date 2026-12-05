/**
 * Añadir un competidor a mano: con su nombre (y, si se sabe, su sitio o una de sus redes) se crea la ficha confirmada
 * y, en segundo plano, se busca en Internet y se rellena sola (sitio, provincias, pagos, plazos, combos y precios,
 * redes sociales y logo). Si ya existe con otro nombre o por su sitio, no se duplica.
 */
import { create } from 'zustand'
import { toast } from '@/components/ui'
import { useExtension } from '@/features/extension/bridge'
import { isSameCompetitor } from './discover'
import { profileLink, profilesFrom } from './social'
import { confirmCompetitor, newCompetitor, setComp, upsertCompetitor, useCompetition, type Competitor } from './store'
import { researchCompetitor } from './websearch'

/** Fichas que se están completando: id → paso actual (para mostrarlo en la lista). */
export const useFilling = create<Record<string, string>>(() => ({}))
const setFilling = (id: string, step: string | null) => useFilling.setState((s) => { const n = { ...s }; if (step == null) delete n[id]; else n[id] = step; return n }, true)

const asUrl = (v: string) => { const t = v.trim(); if (!t) return ''; try { return new URL(/^https?:\/\//i.test(t) ? t : 'https://' + t).href } catch { return '' } }

/** Crea la ficha y la completa en segundo plano. Devuelve la ficha creada o la que ya existía. */
export function addCompetitor(name: string, link = ''): { competitor: Competitor; existed: boolean } | null {
  const nm = name.trim(), url = asUrl(link)
  if (!nm && !url) return null
  const prof = url ? profileLink(url) : null
  const host = url && !prof ? new URL(url).hostname.replace(/^www\./, '') : ''
  const st = useCompetition.getState()
  const same = st.competitors.find((c) => isSameCompetitor(c, nm || host, host || nm))
  if (same) {
    if (same.status === 'pendiente') confirmCompetitor(same.id)
    return { competitor: same, existed: true }
  }
  // si estaba descartado, deja de estarlo: el usuario lo añade a propósito
  if (st.ignored.some((x) => isSameCompetitor({ name: x, aliases: [], url: '' }, nm, host))) setComp((s) => ({ ignored: s.ignored.filter((x) => !isSameCompetitor({ name: x, aliases: [], url: '' }, nm, host)) }))
  const label = nm || (prof ? prof.handle : host.split('.')[0].replace(/^./, (x) => x.toUpperCase()))
  const c = newCompetitor(label, {
    status: 'confirmado', source: 'manual', detectedAt: Date.now(), mentions: 0,
    ...(url && !prof ? { url: new URL(url).origin } : {}),
    ...(prof ? { refUrls: [url], socials: profilesFrom([url]) } : {}),
  })
  upsertCompetitor(c)
  confirmCompetitor(c.id)
  void fill(c.id)
  return { competitor: c, existed: false }
}

/**
 * «Completar ahora» (diagnóstico de la ficha): busca de nuevo al competidor (su nombre, su sitio, el catálogo de su
 * tienda y, si falta algo, dentro de su sitio) y lee sus redes y sus últimas publicaciones. Devuelve la ficha nueva.
 */
export async function completeNow(id: string) {
  await fill(id, { quiet: true })
  if (!useCompetition.getState().competitors.some((x) => x.id === id) || !useExtension.getState().publisher) return useCompetition.getState().competitors.find((x) => x.id === id)
  setFilling(id, 'Leyendo sus redes sociales…')
  try {
    const { runSocialResearch } = await import('./components')
    await runSocialResearch((step, p) => setFilling(id, `${step || 'Redes sociales…'}${p != null ? ` ${Math.round(p)} %` : ''}`), [id])
  } catch (e) { toast(`No se pudieron leer sus redes: ${(e as Error).message}`) }
  finally { setFilling(id, null) }
  const c = useCompetition.getState().competitors.find((x) => x.id === id)
  if (c) toast(`Ficha de «${c.name}» revisada: mira el diagnóstico para ver qué se leyó y qué sigue faltando.`, 'fact_check')
  return c
}

/** Busca al competidor en Internet y rellena su ficha (lo que el usuario haya corregido no se toca). */
export async function fill(id: string, opts: { quiet?: boolean } = {}) {
  const c0 = useCompetition.getState().competitors.find((x) => x.id === id)
  if (!c0) return
  if (!useExtension.getState().publisher) { toast(`Ficha de «${c0.name}» creada. Para rellenarla sola desde Internet, instala la extensión de Chrome (Ajustes › Extensión).`, 'extension'); return }
  setFilling(id, 'Buscando en Internet…')
  try {
    const r = await researchCompetitor(c0, (step, p) => setFilling(id, `${step}${p != null ? ` ${Math.round(p)} %` : ''}`))
    const cur = useCompetition.getState().competitors.find((x) => x.id === id)
    if (!cur) return
    // lo encontrado, sin pisar lo que el usuario haya cambiado mientras tanto
    const man = new Set(cur.manual || [])
    const next = { ...r.competitor, ...Object.fromEntries([...man].map((k) => [k, (cur as unknown as Record<string, unknown>)[k]])), status: cur.status } as Competitor
    upsertCompetitor(next)
    const got = [next.url && 'sitio', next.provinces.length && 'provincias', next.payments.length && 'pagos', next.deliveryHours && 'plazo de entrega', (next.combos?.length || next.prices.length) && 'combos y precios', next.socials?.length && 'redes sociales'].filter(Boolean)
    if (opts.quiet) return
    toast(r.error && !r.hits && !r.pages ? `No se encontró información de «${next.name}»: ${r.error} Puedes completar su ficha a mano.`
      : `Ficha de «${next.name}» completada${got.length ? `: ${got.join(', ')}` : ''}. Sus redes se leerán en la próxima actualización del análisis.`, 'storefront')
  } catch (e) { toast(`No se pudo completar la ficha de «${c0.name}»: ${(e as Error).message}`) }
  finally { setFilling(id, null) }
}
