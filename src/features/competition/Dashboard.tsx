/**
 * Panel de análisis de la competencia (solo en pantalla: los informes exportados no llevan gráficos).
 * Color con significado: la marca en el azul de la paleta validada y la competencia en gris neutro (validado:
 * ΔE ≥ 14 con daltonismo y contraste ≥ 3:1 en claro y oscuro); los «por confirmar», con contorno discontinuo.
 * Cada gráfico tiene información al pasar el ratón y una vista de tabla.
 */
import { SITE_DIMS, type SiteDim, type SiteRow } from './siteAudit'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BrandIcon, Icon } from '@/components/ui'
import { DataTable, ViewToggle } from '@/components/charts/Charts'
import { Donut, RadarChart, radarReading } from './charts'
import { radarData } from './radar'
import { cn } from '@/lib/cn'
import { PROVINCES } from './data'
import type { CompModel, CompRow } from './analyze'
import { SOCIAL_TXT, type SocialStudy } from './social'

type Kind = CompRow['kind']
const fill = (k: Kind) => (k === 'marca' ? 'var(--viz-1)' : k === 'competidor' ? 'var(--viz-rival)' : 'transparent')
const stroke = (k: Kind) => (k === 'marca' ? 'var(--viz-surface)' : k === 'competidor' ? 'var(--viz-surface)' : 'var(--viz-rival)')
const hrs = (h: number) => (h <= 48 ? `${h} h` : `${Math.round(h / 24)} días`)
const usd = (v: number) => `${v % 1 ? v.toFixed(2) : v} USD`
const short = (s: string, n = 18) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const nice = (v: number) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= v) || v }

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  // 0 hasta medir: los gráficos no se dibujan con un ancho supuesto (en móvil desbordaría la pantalla)
  const [w, setW] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    setW(Math.round(ref.current.getBoundingClientRect().width))
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Información al pasar el ratón (posicionada dentro de la tarjeta). */
function useTip() {
  const [tip, setTip] = useState<{ x: number; y: number; h?: number; body: ReactNode } | null>(null)
  // en la mitad de abajo del gráfico se abre hacia arriba (si no, las últimas filas quedan cortadas por el borde)
  const up = !!tip?.h && tip.y > tip.h * 0.5
  const box = tip && (
    <div role="tooltip" className="pointer-events-none absolute z-10 max-w-64 rounded-xl bg-[var(--viz-ink)] px-3 py-2 text-xs leading-5 text-[var(--viz-surface)] shadow-3"
      style={{ left: Math.max(4, tip.x + 12), top: up ? tip.y - 12 : Math.max(4, tip.y - 8), transform: [tip.x > 380 ? 'translateX(calc(-100% - 24px))' : '', up ? 'translateY(-100%)' : ''].filter(Boolean).join(' ') || undefined }}>{tip.body}</div>
  )
  return [box, setTip] as const
}

/** Tarjeta del panel con título, subtítulo y conmutador «Gráfico / Tabla». */
function Panel({ title, sub, table, children, className, tableFirst }: { title: string; sub?: string; table?: { head: string[]; rows: (string | number)[][] }; children: ReactNode; className?: string; tableFirst?: boolean }) {
  // vista inicial: el gráfico (o la tabla, si se pide con tableFirst)
  const [asTable, setAsTable] = useState(!!table && !!tableFirst)
  return (
    <section className={cn('relative min-w-0 rounded-3xl border border-outline-2 bg-surface p-4 sm:p-5', className)}>
      <div className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1"><h3 className="text-[15px] font-medium text-text">{title}</h3>{sub && <p className="text-xs text-text-2">{sub}</p>}</div>
        {table && <ViewToggle table={asTable} onChange={setAsTable} />}
      </div>
      {asTable && table ? <DataTable inline head={table.head} rows={table.rows} /> : children}
    </section>
  )
}

/* ---------- Indicadores ---------- */
function Kpi({ label, value, sub, tone, extra, icon, brand }: { label: string; value: string; sub?: string; tone?: 'good' | 'bad'; extra?: ReactNode; icon?: string; brand?: boolean }) {
  return (
    <div className={cn('rounded-2xl px-4 py-3', brand ? 'bg-[var(--viz-1-wash)] ring-1 ring-[var(--viz-1)]/25' : 'bg-surface-2')}>
      <div className="flex items-center gap-1.5 text-xs text-text-2">{icon && <Icon name={icon} className={cn('!text-[16px]', brand ? 'text-[var(--viz-1)]' : 'text-text-3')} />}<span className="min-w-0 truncate">{label}</span></div>
      <div className="mt-0.5 text-2xl leading-8 font-medium text-text tabular-nums">{value}</div>
      {sub && <div className={cn('text-xs', tone === 'good' ? 'text-success' : tone === 'bad' ? 'text-error' : 'text-text-2')}>{tone && <Icon name={tone === 'good' ? 'arrow_downward' : 'arrow_upward'} className="!text-[14px] align-[-2px]" />}{sub}</div>}
      {extra}
    </div>
  )
}

/* ---------- Mapa de posicionamiento: precio de entrada × plazo de entrega ---------- */
function PositionMap({ rows }: { rows: CompRow[] }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const [tipBox, setTip] = useTip()
  const [hover, setHover] = useState<string | null>(null)
  const pts = rows.filter((r) => r.minPrice?.currency === 'USD' && r.hours > 0)
  if (pts.length < 2) return <p className="py-6 text-center text-sm text-text-2">Hacen falta al menos dos con precio de combo y plazo de entrega conocidos.</p>
  const H = 300, L = 52, R = 16, T = 18, B = 38, w = W - L - R, h = H - T - B
  const maxX = nice(Math.max(...pts.map((p) => p.minPrice!.value)) * 1.12), maxY = nice(Math.max(...pts.map((p) => p.hours)) * 1.1)
  const x = (v: number) => L + (v / maxX) * w, y = (v: number) => T + (v / maxY) * h // arriba = más rápido
  const med = (a: number[]) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)] }
  const mx = med(pts.map((p) => p.minPrice!.value)), my = med(pts.map((p) => p.hours))
  const r = (p: CompRow) => Math.min(14, 6 + p.provinces * 1.6)
  const ticksX = (W < 480 ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => f * maxX), ticksY = [0, 0.5, 1].map((f) => f * maxY)
  // etiquetas sin solaparse: primero la marca y los de más amenaza; las que no caben quedan en la información y la tabla
  // los puntos también son obstáculos; si un lado está ocupado se prueba el otro
  const boxes: [number, number, number, number][] = pts.map((p) => { const cx = x(p.minPrice!.value), cy = y(p.hours), rr = r(p); return [cx - rr, cy - rr, cx + rr, cy + rr] })
  const side = new Map<string, 'L' | 'R'>()
  const hit = (b: [number, number, number, number]) => b[0] < L || b[2] > L + w || boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])
  ;[...pts].sort((a, b) => Number(b.kind === 'marca') - Number(a.kind === 'marca') || (b.threat || 0) - (a.threat || 0)).forEach((p) => {
    const cx = x(p.minPrice!.value), cy = y(p.hours), rr = r(p), tw = Math.min(18, p.name.length) * 6.2
    const R_: [number, number, number, number] = [cx + rr + 4, cy - 7, cx + rr + 4 + tw, cy + 7], L_: [number, number, number, number] = [cx - rr - 4 - tw, cy - 7, cx - rr - 4, cy + 7]
    const pref = cx > L + w - 110 ? ['L', 'R'] as const : ['R', 'L'] as const
    for (const sd of pref) { const b = sd === 'R' ? R_ : L_; if (!hit(b)) { boxes.push(b); side.set(p.name, sd); break } }
  })
  const showLabel = new Set(side.keys())
  return (
    <div ref={ref} className="relative w-full overflow-hidden" style={{ minHeight: H }} onMouseLeave={() => { setTip(null); setHover(null) }}>
      {W > 0 && <svg width={W} height={H} role="img" aria-label="Mapa de posicionamiento: precio del combo de entrada frente al plazo de entrega">
        {/* cuadrante ideal (barato y rápido) */}
        <rect x={L} y={T} width={x(mx) - L} height={y(my) - T} fill="var(--viz-1-wash)" />
        {ticksX.map((t, i) => <g key={'x' + t}><line x1={x(t)} x2={x(t)} y1={T} y2={T + h} stroke="var(--viz-grid)" /><text x={x(t)} y={H - 20} textAnchor={i === ticksX.length - 1 ? 'end' : 'middle'} className="fill-[var(--viz-ink-2)] text-[11px]">{Math.round(t)}</text></g>)}
        {ticksY.map((t) => <g key={'y' + t}><line x1={L} x2={L + w} y1={y(t)} y2={y(t)} stroke="var(--viz-grid)" /><text x={L - 8} y={y(t) + 4} textAnchor="end" className="fill-[var(--viz-ink-2)] text-[11px]">{t ? hrs(Math.round(t)) : '0'}</text></g>)}
        <line x1={x(mx)} x2={x(mx)} y1={T} y2={T + h} stroke="var(--viz-axis)" strokeDasharray="4 4" />
        <line x1={L} x2={L + w} y1={y(my)} y2={y(my)} stroke="var(--viz-axis)" strokeDasharray="4 4" />
        <text x={L + 6} y={T + 14} className="fill-[var(--viz-1)] text-[11px] font-medium">Barato y rápido</text>
        <text x={L + w - 6} y={T + 14} textAnchor="end" className="fill-[var(--viz-ink-2)] text-[11px]">Caro y rápido</text>
        <text x={L + 6} y={T + h - 6} className="fill-[var(--viz-ink-2)] text-[11px]">Barato y lento</text>
        <text x={L + w - 6} y={T + h - 6} textAnchor="end" className="fill-[var(--viz-ink-2)] text-[11px]">Caro y lento</text>
        <text x={L + w / 2} y={H - 4} textAnchor="middle" className="fill-[var(--viz-ink-2)] text-[11px]">Combo de entrada (USD) →</text>
        <text transform={`translate(12 ${T + h / 2}) rotate(-90)`} textAnchor="middle" className="fill-[var(--viz-ink-2)] text-[11px]">↑ Entrega más rápida</text>
        {/* la marca encima de todos */}
        {[...pts].sort((a, b) => Number(a.kind === 'marca') - Number(b.kind === 'marca')).map((p) => {
          const cx = x(p.minPrice!.value), cy = y(p.hours), rr = r(p) + (hover === p.name ? 2 : 0), right = side.get(p.name) === 'L'
          return (
            <g key={p.name} onMouseMove={(e) => { const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setHover(p.name); setTip({ x: e.clientX - b.left, y: e.clientY - b.top, h: b.height, body: <><b>{p.name}</b>{p.kind === 'por confirmar' && ' · sin confirmar'}<br />Combo de entrada: {usd(p.minPrice!.value)}<br />«{short(p.minPrice!.product, 34)}»<br />Entrega: {hrs(p.hours)} · {p.provinces} provincia{p.provinces === 1 ? '' : 's'}{p.threat != null ? <><br />Amenaza: {p.threat}</> : null}</> }) }}>
              <circle cx={cx} cy={cy} r={rr + 8} fill="transparent" />
              <circle cx={cx} cy={cy} r={rr} fill={fill(p.kind)} stroke={stroke(p.kind)} strokeWidth={2} strokeDasharray={p.kind === 'por confirmar' ? '3 2' : undefined} fillOpacity={p.kind === 'competidor' ? 0.85 : 1} />
              {showLabel.has(p.name) && <text x={right ? cx - rr - 4 : cx + rr + 4} y={cy + 4} textAnchor={right ? 'end' : 'start'} className={cn('text-[11px]', p.kind === 'marca' ? 'fill-[var(--viz-ink)] font-medium' : 'fill-[var(--viz-ink-2)]')}>{short(p.name)}</text>}
            </g>
          )
        })}
      </svg>}
      {tipBox}
      <p className="mt-1 text-xs text-text-2">El tamaño del punto indica en cuántas provincias tiene presencia. Las líneas discontinuas marcan las medianas ({usd(mx)} · {hrs(my)}).</p>
    </div>
  )
}

/* ---------- Escalera de precios: todos los combos de cada uno ---------- */
function PriceLadder({ ladder, median }: { ladder: NonNullable<NonNullable<CompModel['combos']>['ladder']>; median: number | null }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const [tipBox, setTip] = useTip()
  const rows = [...ladder].sort((a, b) => Number(b.kind === 'marca') - Number(a.kind === 'marca') || Math.min(...a.combos.map((c) => c.price)) - Math.min(...b.combos.map((c) => c.price))).slice(0, 10)
  const L = W < 480 ? 96 : Math.min(150, Math.max(100, W * 0.22)), R = 16, rowH = 30, T = 8, H = T + rows.length * rowH + 26, w = W - L - R
  const max = nice(Math.max(...rows.flatMap((r) => r.combos.map((c) => c.price))) * 1.05)
  const x = (v: number) => L + (v / max) * w
  const narrow = W < 480
  const ticks = (narrow ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]).map((f) => f * max)
  return (
    <div ref={ref} className="relative w-full overflow-hidden" style={{ minHeight: H }} onMouseLeave={() => setTip(null)}>
      {W > 0 && <svg width={W} height={H} role="img" aria-label="Escalera de precios de los combos">
        {ticks.map((t, i) => <g key={t}><line x1={x(t)} x2={x(t)} y1={T} y2={H - 22} stroke="var(--viz-grid)" /><text x={x(t)} y={H - 6} textAnchor={i === ticks.length - 1 ? 'end' : i === 0 ? 'start' : 'middle'} className="fill-[var(--viz-ink-2)] text-[11px]">{Math.round(t)} USD</text></g>)}
        {median != null && <g><line x1={x(median)} x2={x(median)} y1={T} y2={H - 22} stroke="var(--viz-axis)" strokeDasharray="4 4" /><text x={x(median) + 4} y={T + 10} className="fill-[var(--viz-ink-2)] text-[10px]">mediana {usd(median)}</text></g>}
        {rows.map((r, i) => {
          const cy = T + i * rowH + rowH / 2, ps = r.combos.map((c) => c.price), lo = Math.min(...ps), hi = Math.max(...ps)
          return (
            <g key={r.who}>
              <text x={L - 10} y={cy + 4} textAnchor="end" className={cn('text-[12px]', r.kind === 'marca' ? 'fill-[var(--viz-ink)] font-medium' : 'fill-[var(--viz-ink-2)]')}>{short(r.who, W < 480 ? 13 : 20)}</text>
              <line x1={x(lo)} x2={x(hi)} y1={cy} y2={cy} stroke={r.kind === 'marca' ? 'var(--viz-1)' : 'var(--viz-rival)'} strokeWidth={2} strokeLinecap="round" opacity={0.5} />
              {r.combos.map((c, k) => (
                <g key={k} onMouseMove={(e) => { const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setTip({ x: e.clientX - b.left, y: e.clientY - b.top, h: b.height, body: <><b>{r.who}</b><br />«{short(c.name, 34)}»<br />{usd(c.price)}{c.weightLb ? ` · ${c.weightLb} lb` : ''}{c.perLb != null ? ` · ${c.perLb} USD/lb` : ''}</> }) }}>
                  <circle cx={x(c.price)} cy={cy} r={12} fill="transparent" />
                  <circle cx={x(c.price)} cy={cy} r={5} fill={fill(r.kind)} stroke={r.kind === 'por confirmar' ? 'var(--viz-rival)' : 'var(--viz-surface)'} strokeWidth={2} strokeDasharray={r.kind === 'por confirmar' ? '2 2' : undefined} />
                </g>
              ))}
            </g>
          )
        })}
      </svg>}
      {tipBox}
    </div>
  )
}

/* ---------- Barras horizontales con la marca destacada ---------- */
function HBars({ rows, unit, note }: { rows: { label: string; value: number; kind: Kind; shown?: string }[]; unit: string; note?: string }) {
  const [tipBox, setTip] = useTip()
  const ref = useRef<HTMLDivElement>(null)
  if (!rows.length) return <p className="py-4 text-center text-sm text-text-2">Sin datos.</p>
  const max = Math.max(...rows.map((r) => r.value))
  return (
    <div ref={ref} className="relative space-y-1.5" onMouseLeave={() => setTip(null)}>
      {rows.map((r) => (
        <div key={r.label} className="grid grid-cols-[minmax(80px,38%)_1fr_auto] items-center gap-2.5 text-[13px]"
          onMouseMove={(e) => { const b = ref.current!.getBoundingClientRect(); setTip({ x: e.clientX - b.left, y: e.clientY - b.top, h: b.height, body: <><b>{r.label}</b>{r.kind === 'por confirmar' && ' · sin confirmar'}<br />{r.shown ?? r.value} {unit}</> }) }}>
          <span className={cn('truncate', r.kind === 'marca' ? 'font-medium text-text' : 'text-text-2')} title={r.label}>{r.label}</span>
          <span className="h-3.5 overflow-hidden rounded-r-[4px] bg-[var(--viz-grid)]/45">
            <span className="anim-fill block h-full rounded-r-[4px]" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: fill(r.kind) === 'transparent' ? 'transparent' : fill(r.kind), border: r.kind === 'por confirmar' ? '2px dashed var(--viz-rival)' : undefined }} />
          </span>
          <span className={cn('text-xs tabular-nums', r.kind === 'marca' ? 'font-medium text-[var(--viz-1)]' : 'text-text-2')}>{r.shown ?? r.value}</span>
        </div>
      ))}
      {note && <p className="pt-1 text-xs text-text-2">{note}</p>}
      {tipBox}
    </div>
  )
}

/* ---------- Sitios: puntuación de cada aspecto (escala de un solo tono) ---------- */
function SiteMatrix({ rows }: { rows: SiteRow[] }) {
  const cols = [...SITE_DIMS.map((d) => ({ id: d.id as string, label: d.label, hint: d.hint })), { id: 'total', label: 'Total', hint: 'media de los aspectos' }]
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-separate border-spacing-[2px] text-[13px]">
        <thead><tr><th className="text-left font-medium text-text-2" />{cols.map((c) => <th key={c.id} title={c.hint} className="px-1 pb-1 text-center text-xs font-medium text-text-2">{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.name + r.url}>
            <td className={cn('max-w-40 truncate pr-2', r.isBrand ? 'font-medium text-text' : 'text-text-2')} title={r.url}>{r.name}</td>
            {cols.map((c) => { const v = c.id === 'total' ? r.total : r.scores[c.id as SiteDim]; return (
              <td key={c.id} title={`${r.name} · ${c.label}: ${v} de 100`} className={cn('h-8 rounded-[4px] text-center tabular-nums', c.id === 'total' && 'font-medium')}
                style={{ background: `color-mix(in oklab, var(--viz-1) ${Math.round(8 + v * 0.62)}%, var(--viz-surface))`, color: v >= 76 ? 'var(--viz-on-fill)' : 'var(--viz-ink)' }}>{v}</td>
            ) })}
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

/* ---------- Matriz de capacidades ---------- */
const ABBR: Record<string, string> = { 'Las Tunas': 'LT', Granma: 'GR', Holguín: 'HO', 'Santiago de Cuba': 'SC', Guantánamo: 'GT' }
const CAPS: { key: string; label: string; test: (r: CompRow) => boolean }[] = [
  ...PROVINCES.map((p) => ({ key: p, label: ABBR[p], test: (r: CompRow) => !!r.provList?.includes(p) })),
  { key: 'Zelle', label: 'Zelle', test: (r) => r.zelle },
  { key: 'Tarjeta', label: 'Tarjeta', test: (r) => r.payments.some((p) => /visa|mastercard|american|tarjeta|paypal/i.test(p)) },
  { key: 'Contra entrega', label: 'C. entrega', test: (r) => r.payments.includes('Pago contra entrega') },
  { key: 'Combos públicos', label: 'Combos', test: (r) => r.publicPrices },
  { key: 'Reseñas', label: 'Reseñas', test: (r) => r.rating != null },
]
function CapMatrix({ rows }: { rows: CompRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-[3px] text-center text-xs">
        <thead><tr><th className="text-left font-normal text-text-2" />{CAPS.map((c) => <th key={c.key} title={c.key} className="px-1 font-medium text-text-2">{c.label}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.name}>
            <td className={cn('max-w-36 truncate pr-2 text-left', r.kind === 'marca' ? 'font-medium text-text' : 'text-text-2')} title={r.name}>{r.name}{r.kind === 'por confirmar' && <span className="text-text-3"> ·?</span>}</td>
            {CAPS.map((c) => { const ok = c.test(r); return (
              <td key={c.key} title={`${r.name} · ${c.key}: ${ok ? 'sí' : 'no'}`} className={cn('h-8 min-w-9 rounded-lg', ok ? (r.kind === 'marca' ? 'bg-[var(--viz-1)] text-[var(--viz-on-fill)]' : 'bg-[var(--viz-rival-wash)] text-[var(--viz-ink)]') : 'text-text-3')}>
                {ok ? <Icon name="check" className="!text-[16px]" /> : '—'}
              </td>) })}
          </tr>
        ))}</tbody>
      </table>
      <p className="mt-1 text-xs text-text-2">Provincias: {PROVINCES.map((p) => `${ABBR[p]} ${p}`).join(' · ')}.</p>
    </div>
  )
}

/* ---------- Redes sociales: seguidores de cada competidor por red (escala de un solo tono, logarítmica) ---------- */
const NETS = ['facebook', 'instagram', 'tiktok'] as const
const kfmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.0', '')} M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.0', '')} K` : String(Math.round(n)))
function FollowersMatrix({ rows }: { rows: SocialStudy['byCompetitor'] }) {
  const val = (r: SocialStudy['byCompetitor'][number], n: string) => { const ps = r.profiles.filter((p) => p.network === n); return ps.length ? Math.max(...ps.map((p) => p.followers ?? 0)) : null }
  const max = Math.max(1, ...rows.flatMap((r) => NETS.map((n) => val(r, n) || 0)))
  const pct = (v: number) => (v <= 0 ? 0 : Math.log10(v + 1) / Math.log10(max + 1))
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-[2px] text-[13px]">
        <thead><tr><th />{NETS.map((n) => <th key={n} className="px-1 pb-1 text-center text-xs font-medium text-text-2"><span className="inline-flex items-center gap-1"><BrandIcon brand={n} size={12} />{SOCIAL_TXT[n]}</span></th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.name}>
            <td className="max-w-40 truncate pr-2 text-text-2" title={r.name}>{r.name}{r.pending && <span className="text-text-3"> ·?</span>}</td>
            {NETS.map((n) => { const v = val(r, n), k = v ? pct(v) : 0; return (
              <td key={n} title={`${r.name} · ${SOCIAL_TXT[n]}: ${v == null ? 'sin perfil' : v ? `${v.toLocaleString('es')} seguidores` : 'seguidores sin leer'}`} className="h-8 min-w-20 rounded-[4px] text-center tabular-nums"
                style={v ? { background: `color-mix(in oklab, var(--viz-1) ${Math.round(8 + k * 70)}%, var(--viz-surface))`, color: k >= 0.75 ? 'var(--viz-on-fill)' : 'var(--viz-ink)' } : undefined}>
                {v == null ? <span className="text-text-3">—</span> : v ? kfmt(v) : <span className="text-text-3">perfil</span>}
              </td>) })}
          </tr>
        ))}</tbody>
      </table>
      <p className="mt-1 text-xs text-text-2">Más intenso es más seguidores (escala logarítmica) · «—»: sin perfil en esa red.</p>
    </div>
  )
}

/* ---------- Publicaciones y reels con más impacto, por red ---------- */
function TopPosts({ top }: { top: SocialStudy['top'] }) {
  const [net, setNet] = useState<(typeof NETS)[number]>(() => NETS.find((n) => top.some((t) => t.network === n)) || 'facebook')
  const rows = top.filter((t) => t.network === net).slice(0, 10)
  const max = Math.max(1, ...rows.map((r) => r.reach))
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1">{NETS.filter((n) => top.some((t) => t.network === n)).map((n) => (
        <button key={n} type="button" onClick={() => setNet(n)} aria-pressed={net === n}
          className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs', net === n ? 'bg-secondary-container text-on-secondary-container' : 'text-text-2 hover:bg-text/8')}>
          <BrandIcon brand={n} size={12} />{SOCIAL_TXT[n]} · {top.filter((t) => t.network === n).length}
        </button>))}</div>
      <ol className="space-y-1.5">{rows.map((r) => (
        <li key={r.url} className="grid grid-cols-[minmax(80px,34%)_1fr] items-center gap-2 text-[13px]" title={`${r.who}${r.dynamics.length ? ` · ${r.dynamics.join(', ')}` : ''}\n${r.text}`}>
          <a href={r.url} target="_blank" rel="noopener" className="truncate text-text-2 no-underline hover:underline">{r.who}</a>
          <span className="flex min-w-0 items-center gap-2"><span className="anim-fill h-3 shrink-0 rounded-r-[4px] bg-[var(--viz-rival)]" style={{ width: `${Math.max(2, (r.reach / max) * 60)}%` }} /><span className="truncate text-xs text-text-2">{r.metrics || kfmt(r.reach)}</span></span>
        </li>))}</ol>
    </div>
  )
}

/** Panel completo. */
export function CompDashboard({ m }: { m: CompModel }) {
  const rows = m.comparison || [], C = m.combos, brandRow = rows.find((r) => r.kind === 'marca')
  const rivals = rows.filter((r) => r.kind !== 'marca')
  const bEntry = C?.cheapest.find((x) => x.kind === 'marca')?.combo
  const vsMed = bEntry && bEntry.currency === 'USD' && C?.medianMin ? Math.round(((bEntry.price - C.medianMin) / C.medianMin) * 100) : null
  const legend = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-2">
      <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-[var(--viz-1)]" />{m.brand}</span>
      <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-[var(--viz-rival)]" />Competencia</span>
      {rows.some((r) => r.kind === 'por confirmar') && <span className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-full border-2 border-dashed border-[var(--viz-rival)]" />Sin confirmar</span>}
    </div>
  )
  const S = m.socialStudy
  const socialComps = (S?.byCompetitor || []).filter((b) => b.profiles.length)
  const bestByComp = (S?.byCompetitor || []).filter((b) => b.content.best).sort((a, z) => z.content.best!.reach - a.content.best!.reach)
  const offers = (S?.byCompetitor || []).filter((b) => b.offers.combos > 0).sort((a, z) => z.offers.combos - a.offers.combos)
  const radar = radarData(m)
  const reading = radar ? radarReading(radar) : null
  const perLb = (C?.ladder || []).map((l) => ({ who: l.who, kind: l.kind, v: Math.min(...l.combos.map((c) => c.perLb ?? Infinity)) })).filter((x) => isFinite(x.v)).sort((a, b) => a.v - b.v)
  return (
    <div className="mb-6 min-w-0 space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 basis-full sm:basis-auto sm:flex-1"><h2 className="text-xl">Panel de análisis</h2><p className="text-xs text-text-2">Solo en pantalla: el informe que se exporta no lleva gráficos.</p></div>
        {legend}
      </div>
      {/* en primer lugar: la marca frente a sus principales competidores */}
      {radar && (
        <Panel title={`${m.brand} frente a sus principales competidores`} sub="Cada aspecto de 0 a 100 respecto al mejor del grupo (100 = el mejor). Pasa el ratón por un eje para ver los valores; pulsa un nombre para ocultarlo."
          table={{ head: ['Aspecto', ...radar.series.map((x) => x.name)], rows: radar.axes.map((a, i) => [a.label, ...radar.series.map((x) => (x.values[i] == null ? 'sin dato' : `${x.values[i]} · ${x.raw[i]}`))]) }}>
          <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
            <RadarChart data={radar} />
            {reading && (reading.wins.length > 0 || reading.loses.length > 0) && (
              <div className="space-y-3 text-[13px]">
                {reading.wins.length > 0 && <div className="rounded-2xl bg-success-container/60 p-3"><div className="mb-0.5 flex items-center gap-1 font-medium text-success"><Icon name="trending_up" className="!text-[18px]" />Dónde gana</div><p className="text-text">{reading.wins.join(', ').replace(/^./, (c) => c.toUpperCase())}.</p></div>}
                {reading.loses.length > 0 && <div className="rounded-2xl bg-error-container/60 p-3"><div className="mb-0.5 flex items-center gap-1 font-medium text-error"><Icon name="trending_down" className="!text-[18px]" />Dónde pierde</div>
                  <ul className="space-y-0.5 text-text">{reading.loses.map((l) => <li key={l.axis}>{l.axis.replace(/^./, (c) => c.toUpperCase())}: le gana <b className="font-medium">{l.who}</b></li>)}</ul></div>}
              </div>
            )}
          </div>
        </Panel>
      )}
      {/* indicadores */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Kpi icon="groups" label="Competidores analizados" value={String(rivals.length)} sub={rivals.some((r) => r.kind === 'por confirmar') ? `${rivals.filter((r) => r.kind === 'por confirmar').length} sin confirmar` : undefined} />
        <Kpi icon="sell" label="Combo más barato en el oriente" value={C?.floor ? usd(C.floor.combo.price) : '—'} sub={C?.floor ? short(C.floor.who, 22) : undefined} />
        <Kpi icon="equalizer" label="Mediana del combo de entrada" value={C?.medianMin != null ? usd(C.medianMin) : '—'} sub="de la competencia en el oriente" />
        <Kpi icon="scale" label="Mejor precio por libra" value={C?.bestPerLb?.combo.perLb != null ? `${C.bestPerLb.combo.perLb} USD/lb` : '—'} sub={C?.bestPerLb ? short(C.bestPerLb.who, 22) : undefined} />
        <Kpi icon="storefront" brand label={`Combo de entrada de ${short(m.brand, 14)}`} value={bEntry ? (bEntry.currency === 'USD' ? usd(bEntry.price) : `${bEntry.price} ${bEntry.currency}`) : '—'} sub={vsMed != null ? `${vsMed > 0 ? '+' : ''}${vsMed} % frente a la mediana` : bEntry ? undefined : 'sin combos con precio'} tone={vsMed != null ? (vsMed > 0 ? 'bad' : 'good') : undefined}
          extra={bEntry && <div className="mt-1 text-xs text-text-2" title={/^https?:\/\//.test(bEntry.url || '') ? `Precio tomado de ${bEntry.url}` : 'Precio guardado en la ficha'}>«{short(bEntry.name, 40)}»</div>} />
        <Kpi icon="sentiment_satisfied" brand label="Opinión positiva" value={m.social.total ? `${m.social.posPct} %` : '—'} sub={m.social.total ? `${m.social.negPct} % en contra · ${m.social.total} coment.` : 'sin seguimientos'} />
      </div>
      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="Mapa de posicionamiento" sub="Precio del combo de entrada frente al plazo de entrega" className="lg:col-span-2" tableFirst
          table={{ head: ['Marca / competidor', 'Combo de entrada', 'Entrega', 'Provincias', 'Amenaza'], rows: rows.filter((r) => r.minPrice || r.hours).map((r) => [r.name, r.minPrice ? (r.minPrice.currency === 'USD' ? usd(r.minPrice.value) : `${r.minPrice.value} ${r.minPrice.currency}`) : '—', r.hours ? hrs(r.hours) : '—', r.provinces, r.threat ?? '—']) }}>
          <PositionMap rows={rows} />
        </Panel>
        {!!C?.ladder?.length && (
          <Panel title="Escalera de precios" sub={`Cada punto es un combo; la línea, el rango de precios de cada uno. Solo la competencia que entrega en el oriente${C.scope?.excluded.length ? ` (fuera: ${C.scope.excluded.slice(0, 3).join(', ')}${C.scope.excluded.length > 3 ? '…' : ''})` : ''}`} className="lg:col-span-2"
            table={{ head: ['Marca / competidor', 'Combo', 'Precio', 'Peso', 'USD/lb'], rows: C.ladder.flatMap((l) => l.combos.map((c) => [l.who, c.name, usd(c.price), c.weightLb ? `${c.weightLb} lb` : '—', c.perLb != null ? c.perLb.toFixed(2) : '—'])) }}>
            <PriceLadder ladder={C.ladder} median={C.medianMin} />
          </Panel>
        )}
        <Panel title="Nivel de amenaza" sub="Presencia, pago, rapidez, confianza, reputación y menciones" table={{ head: ['Competidor', 'Amenaza'], rows: rivals.map((r) => [r.name, r.threat ?? 0]) }}>
          <HBars unit="puntos" rows={[...rivals].sort((a, b) => (b.threat || 0) - (a.threat || 0)).slice(0, 8).map((r) => ({ label: r.name, value: r.threat || 0, kind: r.kind }))} />
        </Panel>
        <Panel title="Precio por libra" sub="El combo con mejor precio por libra de cada uno · menos es mejor" table={{ head: ['Marca / competidor', 'USD/lb'], rows: perLb.map((p) => [p.who, p.v.toFixed(2)]) }}>
          <HBars unit="USD/lb" note={perLb.length ? undefined : 'Sin combos con peso conocido.'} rows={perLb.slice(0, 8).map((p) => ({ label: p.who, value: p.v, kind: p.kind, shown: `${p.v}` }))} />
        </Panel>
        <Panel title="Matriz de capacidades" sub="Presencia por provincia, formas de pago, oferta pública y reseñas" className="lg:col-span-2"
          table={{ head: ['Marca / competidor', ...CAPS.map((c) => c.key)], rows: rows.map((r) => [r.name, ...CAPS.map((c) => (c.test(r) ? 'Sí' : 'No'))]) }}>
          <CapMatrix rows={rows.slice(0, 10)} />
        </Panel>
        {!!C?.top.length && (
          <Panel title="Qué llevan los combos" sub={`Combos que incluyen cada producto (de ${C.total})`} table={{ head: ['Producto', 'Combos'], rows: C.top.map((t) => [t.product, t.count]) }}>
            <HBars unit={`de ${C.total} combos`} rows={C.top.slice(0, 8).map((t) => ({ label: t.product, value: t.count, kind: 'competidor' as Kind }))} />
          </Panel>
        )}
        {m.social.total > 0 && (
          <Panel title={`Opinión sobre ${m.brand}`} sub={`${m.social.total} comentarios en Facebook`} table={{ head: ['Opinión', 'Comentarios', '%'], rows: [['A favor', m.social.pos, m.social.posPct], ['Neutrales', m.social.neu, 100 - m.social.posPct - m.social.negPct], ['En contra', m.social.neg, m.social.negPct]] }}>
            <Donut center={`${m.social.posPct} %`} sub="a favor" parts={[{ label: 'A favor', value: m.social.pos, color: 'var(--viz-pos)' }, { label: 'Neutrales', value: m.social.neu, color: 'var(--viz-neu)' }, { label: 'En contra', value: m.social.neg, color: 'var(--viz-neg)' }]} />
            {!!C?.demanded.length && <p className="mt-3 text-xs text-text-2">Lo que más piden: {C.demanded.slice(0, 5).map((d) => `${d.product.toLowerCase()} (${d.count})`).join(', ')}.</p>}
          </Panel>
        )}
        {!!m.fieldDigital?.opportunities.length && (
          <Panel title="Oportunidades y acciones" sub="Del comparativo en terreno y digital · las de prioridad alta primero" className="lg:col-span-2"
            table={{ head: ['Prioridad', 'Ámbito', 'Oportunidad', 'Acción propuesta'], rows: m.fieldDigital.opportunities.map((o) => [o.prioridad, `${o.area} · ${o.canal.toLowerCase()}`, o.hallazgo, o.accion]) }}>
            <ul className="space-y-2 text-[13px]">{m.fieldDigital.opportunities.slice(0, 6).map((o) => (
              <li key={o.hallazgo} className="flex gap-2">
                <span className={cn('mt-0.5 h-fit shrink-0 rounded-md px-1.5 text-[11px] font-medium', o.prioridad === 'alta' ? 'bg-error-container text-error' : 'bg-surface-3 text-text-2')}>{o.prioridad === 'alta' ? 'Alta' : 'Media'}</span>
                <span className="min-w-0"><span className="text-text-2">{o.area} · {o.canal.toLowerCase()}: </span>{o.hallazgo} <b className="font-medium">→ {o.accion}</b></span>
              </li>
            ))}</ul>
          </Panel>
        )}
        {m.siteCompare && (
          <Panel title="Sitio oficial frente a la competencia" sub="Portada de cada sitio, de 0 a 100 en lo que influye en la compra · más intenso es mejor" className="lg:col-span-2"
            table={{ head: ['Sitio', ...SITE_DIMS.map((d) => d.label), 'Total'], rows: m.siteCompare.rows.map((r) => [r.name, ...SITE_DIMS.map((d) => r.scores[d.id]), r.total]) }}>
            <SiteMatrix rows={m.siteCompare.rows} />
            {!!m.siteCompare.improve.length && <div className="mt-3 text-[13px]"><div className="mb-1 font-medium">Qué mejorar primero en el sitio de {m.brand}</div>
              <ol className="list-decimal space-y-0.5 pl-5 text-text-2">{m.siteCompare.improve.slice(0, 3).map((x) => <li key={x}>{x}</li>)}</ol></div>}
          </Panel>
        )}
        {!!S?.dynamics.length && (
          <Panel title="Dinámicas que más actividad generan" sub="Actividad media de las publicaciones de la competencia según su tipo (reacciones, comentarios, compartidos y reproducciones)"
            table={{ head: ['Dinámica', 'Publicaciones', 'Actividad media', 'Máxima'], rows: S.dynamics.map((d) => [d.label, d.posts, Math.round(d.avgReach), Math.round(d.maxReach)]) }}>
            <HBars unit="de actividad media" rows={S.dynamics.slice(0, 8).map((d) => ({ label: d.label, value: d.avgReach, kind: 'competidor' as Kind, shown: `${kfmt(d.avgReach)} · ${d.posts} publ.` }))} />
          </Panel>
        )}
        {!!S?.top.length && (
          <Panel title="Publicaciones y reels con más impacto" sub="Las de más actividad de cada red (hasta 10) · el nombre abre la publicación"
            table={{ head: ['Red', 'Competidor', 'Actividad', 'Dinámicas', 'Enlace'], rows: S.top.map((t) => [SOCIAL_TXT[t.network], t.who, t.metrics || kfmt(t.reach), t.dynamics.join(', '), t.url]) }}>
            <TopPosts top={S.top} />
          </Panel>
        )}
        {!!socialComps.length && (
          <Panel title="Seguidores en redes sociales" sub="Seguidores de cada competidor en Facebook, Instagram y TikTok"
            table={{ head: ['Competidor', ...NETS.map((n) => SOCIAL_TXT[n])], rows: socialComps.map((r) => [r.name, ...NETS.map((n) => { const ps = r.profiles.filter((p) => p.network === n); return ps.length ? (ps.map((p) => p.followers).find((f) => f != null) ?? 'sí') : '—' })]) }}>
            <FollowersMatrix rows={socialComps.slice(0, 10)} />
          </Panel>
        )}
        {!!bestByComp.length && (
          <Panel title="Su publicación con más impacto" sub="La publicación o reel de más actividad de cada competidor y la dinámica que mejor le funciona"
            table={{ head: ['Competidor', 'Actividad', 'Publicaciones leídas', 'Mejor dinámica', 'Enlace'], rows: bestByComp.map((b) => [b.name, Math.round(b.content.best!.reach), b.content.posts, b.content.bestDynamic?.label || '—', b.content.best!.url]) }}>
            <HBars unit="de actividad" rows={bestByComp.slice(0, 8).map((b) => ({ label: b.name, value: b.content.best!.reach, kind: (b.pending ? 'por confirmar' : 'competidor') as Kind, shown: `${kfmt(b.content.best!.reach)}${b.content.bestDynamic ? ` · ${b.content.bestDynamic.label.toLowerCase()}` : ''}` }))} />
          </Panel>
        )}
        {!!offers.length && (
          <Panel title="Ofertas publicadas" sub="Combos leídos en el sitio de cada competidor y promociones que anuncia"
            table={{ head: ['Competidor', 'Combos', 'Combo de entrada', 'Promociones', 'Anuncios activos'], rows: offers.map((b) => [b.name, b.offers.combos, b.offers.entry || '—', b.offers.promos.join('; ') || '—', b.offers.ads]) }}>
            <HBars unit="combos" rows={offers.slice(0, 8).map((b) => ({ label: b.name, value: b.offers.combos, kind: (b.pending ? 'por confirmar' : 'competidor') as Kind, shown: `${b.offers.combos}${b.offers.promos.length ? ` · ${b.offers.promos.length} promo.` : ''}` }))} />
          </Panel>
        )}
      </div>
      {!brandRow && null}
    </div>
  )
}
