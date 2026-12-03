/**
 * Competidores que aparecen en el análisis de comentarios (seguimientos, «Analizar y responder» e informe de
 * comentarios): si se detecta un posible competidor de la marca que aún no tiene ficha, se crea su ficha en
 * Competencia › Competidores como «por confirmar» y se avisa al usuario.
 * Sin la IA (rápido y sin bloquear): nombres de tiendas, sitios y páginas de venta que nombran los comentarios.
 * Los descartados no se vuelven a crear y las fichas que ya existen no cambian (sus menciones las suma el análisis
 * de la competencia, para no contarlas dos veces).
 */
import { toast } from '@/components/ui/Toast'
import { brandKeys } from '@/features/comments/normalize'
import type { Comment } from '@/features/comments/types'
import { countTxt } from '@/features/comments/tracking'
import { autoFillCompetitors } from './discover'
import { applyConfirmed, setComp, setRun, useCompetition, type Competitor } from './store'

export const COMPETITORS_LINK = '#/competencia'
let busy: Promise<string[]> | null = null

/** Crea las fichas de los posibles competidores nuevos; devuelve sus nombres. */
export async function competitorsFromComments(comments: Comment[], o: { notify?: boolean; where?: string } = {}): Promise<string[]> {
  if (!comments.length || !brandKeys().length) return []
  // un análisis a la vez: el siguiente espera al anterior (así no se crean fichas repetidas)
  while (busy) await busy.catch(() => [])
  busy = (async () => {
    const st = useCompetition.getState()
    const r = await autoFillCompetitors(comments, st.competitors, { ignored: st.ignored, provinces: st.provinces, ai: false, status: 'pendiente', origin: 'comentarios' })
    const fresh = r.competitors.filter((c) => r.created.includes(c.name))
    if (!fresh.length) return []
    // se añaden a lo que haya en ese momento (el usuario o el análisis pueden haber cambiado la lista mientras tanto)
    setComp((s) => {
      const keys = new Set(s.competitors.flatMap((c) => [c.name, ...c.aliases]).map((n) => n.toLowerCase()))
      const add: Competitor[] = fresh.filter((c) => !keys.has(c.name.toLowerCase()))
      // si el usuario ya lo confirmó alguna vez, llega confirmado
      return add.length ? { competitors: applyConfirmed([...s.competitors, ...add], s.confirmed || []) } : {}
    })
    const names = fresh.map((c) => c.name)
    if (o.notify !== false) notifyNew(names, o.where)
    return names
  })()
  try { return await busy } catch { return [] } finally { busy = null }
}

function notifyNew(names: string[], where = 'los comentarios') {
  const list = names.slice(0, 3).map((n) => `«${n}»`).join(', ') + (names.length > 3 ? ` y ${names.length - 3} más` : '')
  const text = names.length === 1 ? `Posible competidor detectado en ${where}: ${list}. Se creó su ficha por confirmar.` : `${countTxt(names.length, 'posible competidor detectado', 'posibles competidores detectados')} en ${where}: ${list}. Se crearon sus fichas por confirmar.`
  toast(text, 'storefront', { label: 'Revisar', href: COMPETITORS_LINK, onClick: () => setRun({ tab: 'comps' }) })
  try {
    if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      const n = new Notification('Posible competidor detectado', { body: text, tag: 'snm-rivals' })
      n.onclick = () => { window.focus(); setRun({ tab: 'comps' }); location.hash = COMPETITORS_LINK; n.close() }
    }
  } catch { /* sin notificaciones del sistema */ }
}
