/**
 * Elementos visuales de los informes (pantalla, PDF, Word y página web): portada, cifras clave, recuadros y etiquetas.
 * Son tablas y párrafos con clases (estilos en docexport.ts y en index.css), así se ven también en Word.
 */
import { esc } from './util'

export type Tone = 'good' | 'bad' | 'warn' | 'info'
/** Portada: título y una línea por cada dato (periodo, cliente, autor, fecha). */
export const cover = (title: string, lines: string[]) =>
  `<table class="cover"><tr><td><h1>${esc(title)}</h1>${lines.filter(Boolean).map((l, i, a) => `<p class="meta${i === a.length - 1 && a.length > 1 ? ' small' : ''}">${esc(l)}</p>`).join('')}</td></tr></table>`
/** Fila de cifras clave: valor grande y explicación (verde si favorece, rojo si no). */
export const kpiRow = (k: { v: string; l: string; tone?: 'good' | 'bad' }[]) =>
  k.length ? `<table class="kpis"><tr>${k.slice(0, 6).map((x) => `<td><p class="kpi-v${x.tone ? ' ' + x.tone : ''}">${esc(x.v)}</p><p class="kpi-l">${esc(x.l)}</p></td>`).join('')}</tr></table>` : ''
/** Recuadro destacado: «info» (azul), «good» (verde), «bad» (rojo). El contenido ya va en HTML. */
export const callout = (body: string, tone: 'info' | 'good' | 'bad' = 'info') => `<table class="callout ${tone}"><tr><td>${body}</td></tr></table>`
/** Etiqueta de color («Amenaza alta», «Fortaleza»…). */
export const badge = (t: string, tone: Tone = 'info') => `<span class="badge ${tone}">${esc(t)}</span>`
/** «Sí» en verde y «No» en rojo (celda de tabla). */
export const yesNo = (b: boolean) => ({ html: b ? '<span class="pos">✓ Sí</span>' : '<span class="neg">✗ No</span>' })
/** Pequeño título en mayúsculas dentro de un recuadro. */
export const kicker = (t: string) => `<p class="kicker">${esc(t)}</p>`
/** Todo el informe dentro de «rep»: tablas con encabezado de color y títulos de sección marcados. */
export const rep = (html: string) => `<div class="rep">${html}</div>`
/** Porcentaje entero (0 si no hay total). */
export const pctOf = (a: number, total: number) => (total ? Math.round((a / total) * 100) : 0)
