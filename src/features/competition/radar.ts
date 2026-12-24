/**
 * Gráfico de araña: la marca frente a sus principales competidores en los aspectos que deciden la compra, cada uno de
 * 0 a 100 respecto al mejor del grupo (100 = el mejor en ese aspecto). Solo entran los aspectos con dato de la marca
 * y de al menos un competidor; sin dato, el punto queda en el centro y se indica «sin dato».
 */
import type { CompModel, CompRow } from './analyze'

export interface RadarAxis { key: string; label: string; hint: string }
export interface RadarSeries { name: string; kind: CompRow['kind']; values: (number | null)[]; raw: string[] }
export interface RadarData { axes: RadarAxis[]; series: RadarSeries[] }

const hrs = (h: number) => (h <= 48 ? `${h} h` : `${Math.round(h / 24)} días`)
const usd = (v: number) => `${v % 1 ? v.toFixed(2) : v} USD`
const clamp = (v: number) => Math.max(0, Math.min(100, Math.round(v)))

type Metric = RadarAxis & { val: (r: CompRow) => number | null; score: (v: number, all: number[]) => number; raw: (v: number) => string }

export function radarData(m: CompModel, rivals = 3): RadarData | null {
  const rows = m.comparison || []
  const brand = rows.find((r) => r.kind === 'marca')
  if (!brand) return null
  const picks = [brand, ...rows.filter((r) => r.kind === 'competidor').sort((a, b) => (b.threat || 0) - (a.threat || 0)).slice(0, rivals)]
  if (picks.length < 2) return null
  const nProv = Math.max(1, m.provinces?.length || 0)
  const site = (r: CompRow) => { const s = m.siteCompare?.rows.find((x) => (r.kind === 'marca' ? x.isBrand : !x.isBrand && x.name.toLowerCase() === r.name.toLowerCase())); return s ? s.total : null }
  const rec = (r: CompRow) => { const i = r.kind === 'marca' ? m.brandRec?.index : m.rivalRec?.find((x) => x.name.toLowerCase() === r.name.toLowerCase())?.index; return i == null ? null : i }
  const metrics: Metric[] = [
    { key: 'precio', label: 'Precio', hint: 'Combo de entrada más barato (en USD): 100 es el más barato del grupo', val: (r) => (r.minPrice?.currency === 'USD' && r.minPrice.value > 0 ? r.minPrice.value : null), score: (v, all) => (Math.min(...all) / v) * 100, raw: usd },
    { key: 'rapidez', label: 'Rapidez', hint: 'Plazo de entrega: 100 es el más rápido del grupo', val: (r) => (r.hours > 0 ? r.hours : null), score: (v, all) => (Math.min(...all) / v) * 100, raw: hrs },
    { key: 'cobertura', label: 'Cobertura', hint: `Provincias del análisis donde entrega (de ${nProv})`, val: (r) => r.provinces, score: (v) => (v / nProv) * 100, raw: (v) => `${v} de ${nProv} provincias` },
    { key: 'pagos', label: 'Formas de pago', hint: 'Cuántas formas de pago acepta: 100 es el que más acepta', val: (r) => (r.payments.length ? r.payments.length : null), score: (v, all) => (v / Math.max(...all)) * 100, raw: (v) => `${v} forma${v === 1 ? '' : 's'} de pago` },
    { key: 'oferta', label: 'Oferta', hint: 'Combos con precio publicados: 100 es el que más publica', val: (r) => (r.combosRead ? r.combosRead : null), score: (v, all) => (v / Math.max(...all)) * 100, raw: (v) => `${v} combo${v === 1 ? '' : 's'} con precio` },
    { key: 'sitio', label: 'Sitio web', hint: 'Puntuación de la portada del sitio (0 a 100)', val: site, score: (v) => v, raw: (v) => `${v} de 100` },
    { key: 'reputacion', label: 'Reputación', hint: 'Índice de recomendación de sus opiniones en Facebook (de −100 a 100)', val: rec, score: (v) => (v + 100) / 2, raw: (v) => `índice ${v > 0 ? '+' : ''}${v}` },
  ]
  const used = metrics.filter((mt) => { const vs = picks.map(mt.val); return vs[0] != null && vs.slice(1).some((v) => v != null) })
  if (used.length < 3) return null
  return {
    axes: used.map(({ key, label, hint }) => ({ key, label, hint })),
    series: picks.map((r) => ({
      name: r.name, kind: r.kind,
      values: used.map((mt) => { const v = mt.val(r); const all = picks.map(mt.val).filter((x): x is number => x != null); return v == null ? null : clamp(mt.score(v, all)) }),
      raw: used.map((mt) => { const v = mt.val(r); return v == null ? 'sin dato' : mt.raw(v) }),
    })),
  }
}
