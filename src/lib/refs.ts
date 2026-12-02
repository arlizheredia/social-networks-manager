/**
 * Referencias de Internet de un informe: cada fuente (sitio, página, publicación o perfil) tiene un número; en el
 * texto aparece como llamada [n] que enlaza con la sección final «Referencias», donde se ve la dirección completa.
 * Una misma dirección conserva su número aunque se cite varias veces.
 */
import { esc } from './util'

export interface WebRef { url: string; title: string }
const isUrl = (u?: string) => /^https?:\/\/\S+$/i.test(String(u || '').trim())
/** Dirección comparable: sin «www.», sin barra final ni «#…» (la misma página cuenta una vez). */
const keyOf = (u: string) => u.trim().replace(/#.*$/, '').replace(/^(https?:\/\/)www\./i, '$1').replace(/\/$/, '').toLowerCase()

export function refRegistry() {
  const list: WebRef[] = []
  const idx = new Map<string, number>()
  /** Llamada [n] a la fuente (vacía si no es una dirección web). */
  const cite = (url?: string, title = '') => {
    if (!isUrl(url)) return ''
    const k = keyOf(url!)
    let n = idx.get(k)
    if (!n) { list.push({ url: url!.trim(), title: title.trim() }); n = list.length; idx.set(k, n) }
    else if (title && !list[n - 1].title) list[n - 1].title = title.trim()
    return `<sup class="ref"><a href="#ref-${n}">[${n}]</a></sup>`
  }
  /** Llamadas a varias fuentes seguidas ([1][3]). */
  const citeAll = (refs: (WebRef | undefined)[] = []) => refs.filter(Boolean).map((r) => cite(r!.url, r!.title)).join('')
  /** Sección final con todas las fuentes citadas, en el orden en que aparecen. */
  const section = (heading: string, consulted?: string | number) => {
    if (!list.length) return ''
    const when = consulted ? new Date(consulted).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
    return [`<h2>${esc(heading)}</h2>`, `<p class="muted">Fuentes de Internet de las que sale la información de este informe${when ? `, consultadas hasta el ${esc(when)}` : ''}. Los números entre corchetes del texto remiten a esta lista.</p>`,
      '<ol class="refs">' + list.map((r, i) => `<li id="ref-${i + 1}"><a name="ref-${i + 1}"></a>${r.title ? esc(r.title) + '. ' : ''}<a href="${esc(r.url)}">${esc(r.url)}</a></li>`).join('') + '</ol>'].join('\n')
  }
  return { cite, citeAll, section, list }
}
