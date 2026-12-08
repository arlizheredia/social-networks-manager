import { esc } from '@/lib/util'
import { normL } from './text'
import { platName } from './text'
import type { ReportModel } from './report'
import type { Comment } from './types'
import { ASPECTS } from './aspects'
import { fmtIndex } from './recommend'
import { badge, callout, cover, kicker, kpiRow, pctOf, rep } from '@/lib/reportUi'
import { refRegistry } from '@/lib/refs'

/* Referencias del informe que se está generando: cada publicación citada lleva su llamada [n] a la lista final. */
let R = refRegistry()
const citePost = (url?: string, label = '') => (url ? R.cite(url, label ? `Publicación: ${label.replace(/\s+/g, ' ').trim().slice(0, 90)}` : 'Publicación') : '')

const n = (x: number) => (x ?? 0).toLocaleString('es')
/** Publicación o reel del comentario, como referencia (con enlace si se conoce). */
const postRef = (c: Comment) => {
  const l = (c._post || '').replace(/\s+/g, ' ').trim()
  if (!l) return ''
  const t = esc(l.length > 90 ? l.slice(0, 87).replace(/\s+\S*$/, '') + '…' : l)
  return `<br><span class="muted">En: ${c._postUrl ? `<a href="${esc(c._postUrl)}">${t}</a>${citePost(c._postUrl, l)}` : t}</span>`
}
const quote = (c: Comment, ref = true) => `<blockquote>«${esc(c.text.length > 280 ? c.text.slice(0, 277) + '…' : c.text)}» — <b>${esc(c.authorName || 'Anónimo')}</b>${c.reactions ? ` <span class="muted">· ${n(c.reactions)} ${c.reactions === 1 ? 'reacción' : 'reacciones'}</span>` : ''}${ref ? postRef(c) : ''}</blockquote>`

/**
 * HTML del informe (se usa igual en pantalla, Word, PDF y página web). Orden: resumen → cómo evoluciona → qué opinan
 * de la marca → comparaciones con la competencia → quién participa y qué queda por responder → conclusiones y
 * recomendaciones → referencias. Cada comentario se cita una sola vez; los apartados sin datos no salen y la
 * numeración no deja huecos.
 */
export function reportHtml(m: ReportModel) {
  R = refRegistry()
  const H: string[] = []
  let sec = 0, sub = 0
  const h2 = (t: string) => { sec++; sub = 0; return `<h2>${sec}. ${esc(t)}</h2>` }
  const h3 = (t: string) => `<h3>${sec}.${++sub} ${esc(t)}</h3>`
  const section = (title: string, parts: [string, string][], intro = '') => {
    const ok = parts.filter(([, body]) => body)
    if (!ok.length && !intro) return
    H.push(h2(title)); if (intro) H.push(intro)
    ok.forEach(([t, body]) => H.push(h3(t), body))
  }
  // cada comentario se cita una sola vez en todo el informe
  const shown = new Set<string>(), said = new Set<string>()
  const tkey = (t: string) => normL(t).replace(/[^a-z0-9ñ]/g, '').slice(0, 120)
  const q1 = (c: Comment) => (shown.has(c.id) || said.has(tkey(c.text)) ? '' : (shown.add(c.id), said.add(tkey(c.text)), quote(c)))
  const table = (head: string[], rows: string[][]) => `<table><thead><tr>${head.map((x) => `<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((x) => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table>`

  // portada y cifras clave
  H.push(cover(`Informe de comentarios${m.focus ? ` sobre ${m.focus.name}` : ''}`, [`${m.period}${m.client ? ` · ${m.client}` : ''}`, m.author ? `Elaborado por ${m.author}` : '',
    `Generado el ${new Date(m.generatedAt).toLocaleString('es', { dateStyle: 'long', timeStyle: 'short' })}`]))
  const S = m.cur.s, others = m.cur.list.filter((c) => !c.isTeam).length || S.total
  const cmpN = m.rivals.reduce((a, r) => a + r.n, 0)
  H.push(kpiRow([
    { v: n(m.cur.list.length), l: `comentarios de ${n(m.cur.authorsN)} persona${m.cur.authorsN === 1 ? '' : 's'}` },
    { v: `${pctOf(S.pos, others)} %`, l: 'a favor', tone: S.pos >= S.neg ? 'good' : undefined },
    { v: `${pctOf(S.neg, others)} %`, l: 'en contra', tone: S.neg > S.pos ? 'bad' : undefined },
    ...(m.rec?.n ? [{ v: fmtIndex(m.rec.index), l: `índice de recomendación${m.rec.level ? ` · ${m.rec.level.label.toLowerCase()}` : ''}`, tone: m.rec.level?.tone === 'good' ? 'good' as const : m.rec.level?.tone === 'bad' ? 'bad' as const : undefined }] : []),
    ...(m.questions.length ? [{ v: n(m.questions.length), l: 'preguntas sin responder', tone: 'bad' as const }] : []),
    ...(cmpN ? [{ v: n(cmpN), l: 'comparan con la competencia', tone: 'bad' as const }] : []),
  ]))

  // 1. resumen y la recomendación principal
  H.push(h2('Resumen ejecutivo'), ...m.summary.map((x) => `<p>${esc(x)}</p>`))
  if (m.recommendations[0]) H.push(callout(`${kicker('Recomendación principal')}<p class="big">${esc(m.recommendations[0])}</p>`))

  // 2. cómo evoluciona: frente al periodo anterior, por día y por publicación
  const d = (x: number | undefined, good: 'up' | 'down') => x == null ? '' : x === 0 ? ' <span class="muted">(=)</span>' : ` <span class="${(x > 0) === (good === 'up') ? 'pos' : 'neg'}">(${x > 0 ? '▲ +' : '▼ '}${n(x)})</span>`
  section('Evolución', [
    // (las cifras del periodo ya están arriba: la tabla solo sale si hay con qué comparar o un enfoque)
    [m.prev ? 'Frente al periodo anterior' : 'Indicadores', m.prev || m.focus ? table(['Indicador', 'Actual', ...(m.prev ? ['Anterior', 'Cambio'] : [])], m.cmp.map((r) => [esc(r.k), `<b>${r.a == null ? '—' : n(r.a)}</b>`,
      ...(m.prev ? [r.b == null ? '—' : n(r.b), `<span class="${r.tone === 'up' ? 'pos' : r.tone === 'down' ? 'neg' : ''}">${esc(r.D)}</span>`] : [])]))
      + (m.prev ? `<p class="muted">Actual: los comentarios del periodo${m.tracks.length ? ` en ${m.tracks.length === 1 ? `el seguimiento «${esc(m.tracks[0].name)}»` : `${m.tracks.length} seguimientos`}` : ''}. Comparado con ${esc(m.prevName)}.</p>` : '') : ''],
    ['Evolución por día', m.evolution.length > 1 ? '<p class="muted">Del más reciente al más antiguo; entre paréntesis, el cambio respecto al día anterior.</p>' + table(['Día', 'Comentarios', 'Positivos', 'Negativos'],
      m.evolution.map((e) => [`${e.base ? '<b>' : ''}${esc(e.name)}${e.base ? '</b> <span class="muted">(último día)</span>' : ''}`, n(e.total) + d(e.dTotal, 'up'), n(e.pos) + d(e.dPos, 'up'), n(e.neg) + d(e.dNeg, 'down')])) : ''],
    ['Por publicación', m.posts.length > 1 || (m.posts[0] && m.posts[0].url) ? table(['Publicación', 'Red', 'Comentarios', 'Positivos', 'Negativos'],
      m.posts.map((p) => [p.url ? `<a href="${esc(p.url)}">${esc(p.label)}</a>${citePost(p.url, p.label)}` : esc(p.label), esc(platName(p.platform)), n(p.total), `<span class="pos">${n(p.pos)}</span>`, `<span class="neg">${n(p.neg)} (${p.negPct} %)</span>`])) : ''],
  ])

  // 3. índice de recomendación: cuánto recomiendan la marca quienes cuentan su experiencia y qué hacer para subirlo
  const rc = m.rec
  if (rc?.n) {
    const P = (x: number) => `${pctOf(x, rc.n)} %`
    const vsPrev = m.recPrev?.n && m.recPrev.index != null && rc.index != null ? ` Frente a ${esc(m.prevName)}: ${fmtIndex(m.recPrev.index)} (${rc.index === m.recPrev.index ? 'sin cambios' : rc.index > m.recPrev.index ? `<span class="pos">▲ +${rc.index - m.recPrev.index}</span>` : `<span class="neg">▼ −${m.recPrev.index - rc.index}</span>`}).` : ''
    const ex = (l: Comment[]) => { for (const c of l) { const h = q1(c); if (h) return h } return '' }
    const pro = m.cur.list.filter((c) => rc.groups?.get(c.id) === 'promotor'), det = m.cur.list.filter((c) => rc.groups?.get(c.id) === 'detractor')
    const todo = [
      rc.toThank.length ? `<li><b>Agradecer y pedir la recomendación</b> a ${n(rc.toThank.length)} promotor${rc.toThank.length === 1 ? '' : 'es'} sin respuesta (que recomienden ${esc(m.brand)} en la página).</li>` : '',
      rc.toRecover.length ? `<li><b>Recuperar</b> a ${n(rc.toRecover.length)} detractor${rc.toRecover.length === 1 ? '' : 'es'} sin respuesta: contestar en público y resolver por privado.</li>` : '',
      rc.toAsk.length ? `<li><b>Preguntar qué mejorar</b> a ${n(rc.toAsk.length)} pasivo${rc.toAsk.length === 1 ? '' : 's'} sin respuesta.</li>` : '',
      rc.ambassadors.length ? `<li><b>Posibles embajadores</b> (recomiendan más de una vez): ${rc.ambassadors.map((a) => `${esc(a.name)} (${n(a.n)})`).join(', ')}.</li>` : '',
    ].filter(Boolean)
    section('Índice de recomendación', [
      ['Resultado', `<p class="big"><b>${fmtIndex(rc.index)}</b> ${rc.level ? badge(rc.level.label, rc.level.tone) : ''}</p>`
        + `<p>De ${n(rc.n)} comentario${rc.n === 1 ? '' : 's'} de experiencia, ${n(rc.pro)} recomiendan (${P(rc.pro)}) y ${n(rc.det)} desaconsejan o se quejan (${P(rc.det)}).${vsPrev}</p>`
        + table(['Grupo', 'Comentarios', '%', 'Quiénes son'], [
          ['<span class="pos">Promotores</span>', n(rc.pro), P(rc.pro), 'Recomiendan, repiten compra o cuentan su experiencia con entusiasmo'],
          ['Pasivos', n(rc.pas), P(rc.pas), 'Experiencia correcta pero tibia, o con lo bueno y lo malo'],
          ['<span class="neg">Detractores</span>', n(rc.det), P(rc.det), 'Experiencia mala, queja o desaconsejan la marca'],
        ])
        + (rc.small ? `<p class="muted">Orientativo: con menos de 20 comentarios de experiencia el índice cambia mucho de un periodo a otro.</p>` : '')],
      ['Por fuente', rc.bySource?.reviews ? table(['Fuente', 'Opiniones', 'Promotores', 'Detractores', 'Índice'], ([['Reseñas de la pestaña Opiniones (recomienda / no recomienda)', rc.bySource.reviews], ['Comentarios de las publicaciones', rc.bySource.comments]] as const).filter(([, x]) => x).map(([l, x]) => [esc(l), n(x!.n), n(x!.pro), n(x!.det), `<b>${fmtIndex(x!.index)}</b>`])) : ''],
      ['Por red social', rc.byNet.length > 1 ? table(['Red', 'Comentarios de experiencia', 'Promotores', 'Detractores', 'Índice'], rc.byNet.map((x) => [esc(platName(x.platform)), n(x.n), n(x.pro), n(x.det), `<b>${fmtIndex(x.index)}</b>`])) : ''],
      ['Evolución por mes', rc.trend.length ? table(['Mes', 'Comentarios de experiencia', 'Promotores', 'Detractores', 'Índice'], rc.trend.map((x) => [esc(x.label), n(x.n), n(x.pro), n(x.det), `<b>${fmtIndex(x.index)}</b>`])) : ''],
      ['Qué hace recomendar y qué no', (rc.whyPro.length || rc.whyDet.length ? `<p>${rc.whyPro.length ? `Lo que más mencionan los promotores: <span class="pos">${esc(rc.whyPro.map((x) => x.name).join(', '))}</span>.` : ''} ${rc.whyDet.length ? `Lo que más mencionan los detractores: <span class="neg">${esc(rc.whyDet.map((x) => x.name).join(', '))}</span>.` : ''}</p>` : '')
        + (() => { const a = ex(pro), b = ex(det); return (a ? callout(kicker('Recomienda') + a, 'good') : '') + (b ? callout(kicker('Desaconseja') + b, 'bad') : '') })()],
      ['Para subirlo', todo.length ? callout(`<ul>${todo.join('')}</ul>`) : ''],
    ], '<p class="muted">Cuenta las reseñas de la pestaña Opiniones (si se siguen) y los comentarios que relatan una experiencia de compra o recomiendan la marca (no los saludos ni las preguntas de compra); índice = % de promotores − % de detractores, de −100 a +100. Es una estimación a partir de lo escrito, no una encuesta.</p>')
  }

  // 4. qué opinan de la marca: por aspecto (con un ejemplo de cada uno), lo que más se repite y lo más destacado
  const VERD = { fortaleza: ['Fortaleza', 'good'], mixto: ['A mejorar', 'warn'], debil: ['Punto débil', 'bad'] } as const
  const missing = ASPECTS.filter((x) => !m.aspects.brand.some((a) => a.key === x.key)).map((x) => x.short)
  const RANK = { positivo: 0, negativo: 1, neutral: 2 } as const, SIGN = { positivo: '+', negativo: '−', neutral: '·' } as const
  const aspects = m.aspects.brand.length ? table(['Aspecto', 'Menciones', 'Positivas', 'Negativas', 'Valoración'], m.aspects.brand.map((a) => [esc(a.name), n(a.n), `<span class="pos">${n(a.pos)}</span>`, `<span class="neg">${n(a.neg)}</span>`, badge(VERD[a.verdict][0], VERD[a.verdict][1])]))
    + m.aspects.brand.map((a) => { const c = (a.verdict === 'fortaleza' ? a.posEx : a.negEx)[0] || a.posEx[0] || a.negEx[0]; return c ? `<p><b>${esc(a.name)}</b></p>${q1(c)}` : '' }).join('')
    + (missing.length ? `<p class="muted">Sin comentarios sobre ${esc(missing.join(', '))} en este periodo.</p>` : '') : ''
  section(`Qué opinan de ${m.brand}`, [
    ['Por aspecto', aspects],
    ['Lo que más se repite', m.opinions.length ? [...m.opinions].filter((o) => !said.has(tkey(o.t)) && !!said.add(tkey(o.t))).sort((a, b) => RANK[a.s] - RANK[b.s]).slice(0, 8).map((o) => `<p class="${o.s === 'positivo' ? 'pos' : o.s === 'negativo' ? 'neg' : ''}"><b>${SIGN[o.s]}</b>&nbsp; «${esc(o.t)}»${o.n > 1 ? ` <span class="muted">(${o.n} personas)</span>` : ''}</p>`).join('') : ''],
    ['Comentarios destacados', (() => {
      // (después de «Lo que más se repite»: sin repetir lo ya citado)
      const take = (l: Comment[]) => { const out: string[] = []; for (const c of l) { if (out.length >= 3) break; const h = q1(c); if (h) out.push(h) } return out }
      const pos = take(m.highlightsPos), neg = take(m.highlightsNeg)
      return (pos.length ? callout(kicker('A favor') + pos.join(''), 'good') : '') + (neg.length ? callout(kicker('En contra') + neg.join(''), 'bad') : '')
    })()],
  ])

  // 5. comparaciones con la competencia (sin los competidores descartados en Competencia)
  if (m.rivals.length) section('Comparaciones con la competencia', [
    ['En qué se los compara', m.aspects.rivals.length ? table(['Aspecto', 'A favor de la competencia', 'En contra de la competencia', 'Competidores'], m.aspects.rivals.map((r) => [esc(r.name), `<span class="neg">${n(r.favor)}</span>`, `<span class="pos">${n(r.against)}</span>`, esc(r.rivals.join(', ') || '—')])) : ''],
    ['Qué dicen', m.rivals.map((r) => `<p><b>${esc(r.name)}</b> · ${n(r.n)} ${r.n === 1 ? 'comentario' : 'comentarios'}</p>${r.samples.slice(0, 1).map(q1).join('')}`).join('')],
  ], '<p class="muted">Detectado por nombres propios y comparaciones al hablar de compras; no incluye los competidores descartados. Revísalo antes de actuar.</p>')

  // 6. quién participa (una sola tabla: los que más comentan, a favor y en contra) y lo que queda por responder
  const people = new Map<string, { c: number; pos: number; neg: number }>()
  m.topAuthors.forEach((a) => people.set(a.name, { c: a.count, pos: 0, neg: 0 }))
  m.fans.forEach(([a, k]) => people.set(a, { ...(people.get(a) || { c: k, pos: 0, neg: 0 }), pos: k }))
  m.critics.forEach(([a, k]) => people.set(a, { ...(people.get(a) || { c: k, pos: 0, neg: 0 }), neg: k }))
  const tone = (x: { pos: number; neg: number }) => (x.pos > x.neg ? badge('Habla bien', 'good') : x.neg > x.pos ? badge('Critica', 'bad') : x.pos ? badge('Dividido', 'warn') : '—')
  section('Participación', [
    ['Quién participa', people.size ? table(['Persona', 'Comentarios', 'A favor', 'En contra', 'Tono'], [...people].sort((a, b) => b[1].c - a[1].c).slice(0, 10).map(([a, x]) => [esc(a), n(x.c), x.pos ? n(x.pos) : '—', x.neg ? n(x.neg) : '—', tone(x)])) : ''],
    ['Preguntas sin responder', m.questions.length ? callout(m.questions.map(q1).join('') || `<p>${n(m.questions.length)} preguntas ya citadas arriba.</p>`, 'bad') : ''],
  ])

  // 7. conclusiones y recomendaciones (la principal ya está en el resumen)
  section('Conclusiones y recomendaciones', [
    ['Conclusiones', m.conclusions.length ? '<ul>' + m.conclusions.map((x) => `<li>${esc(x)}</li>`).join('') + '</ul>' : ''],
    ['Recomendaciones', m.recommendations.length > 1 ? callout('<ol>' + m.recommendations.slice(1).map((x) => `<li>${esc(x)}</li>`).join('') + '</ol>') : ''],
  ])
  // al final, todas las publicaciones analizadas (también las que no se citaron en el texto)
  m.posts.forEach((p) => citePost(p.url, p.label))
  H.push(R.section(`${sec + 1}. Referencias`, m.generatedAt))
  return rep(H.join('\n'))
}

export const reportPlainText = (html: string) => {
  const d = document.createElement('div'); d.innerHTML = html.replace(/<\/(h1|h2|p|li|tr|blockquote)>/g, '</$1>\n')
  return (d.textContent || '').replace(/\n{3,}/g, '\n\n').trim()
}
