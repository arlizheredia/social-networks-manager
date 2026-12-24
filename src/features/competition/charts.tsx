/**
 * Gráficos del panel de competencia: araña (la marca frente a sus principales competidores) y anillo (opinión).
 * Color con significado: la marca en el azul de la paleta y cada competidor en su color (--viz-cmp-1…3, validados:
 * ΔE ≥ 8 entre todos con cualquier daltonismo y ≥ 15 con visión normal, en claro y oscuro). Además del color, cada
 * competidor tiene su trazo (discontinuo, punteado…) y su nombre en la leyenda, para no depender solo del color.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import type { RadarData } from './radar'

const SERIES = ['var(--viz-1)', 'var(--viz-cmp-1)', 'var(--viz-cmp-2)', 'var(--viz-cmp-3)']
const DASH = ['', '7 4', '2 3', '10 3 2 3']

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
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
/** Para animar la entrada (crece desde el centro); en modo ligero el CSS anula la transición. */
function useShown() {
  const [shown, setShown] = useState(false)
  useEffect(() => { const t = requestAnimationFrame(() => setShown(true)); return () => cancelAnimationFrame(t) }, [])
  return shown
}

function Tip({ x, y, w, children }: { x: number; y: number; w: number; children: ReactNode }) {
  const left = x > w / 2
  return (
    <div role="tooltip" className="pointer-events-none absolute z-10 w-max max-w-64 rounded-xl bg-[var(--viz-ink)] px-3 py-2 text-xs leading-5 text-[var(--viz-surface)] shadow-3"
      style={{ left: left ? x - 14 : x + 14, top: y, transform: `translate(${left ? '-100%' : '0'}, -50%)` }}>{children}</div>
  )
}

/** Muestra del trazo de una serie (para la leyenda y la información). */
const Swatch = ({ i, hidden }: { i: number; hidden?: boolean }) => (
  <svg width="22" height="10" aria-hidden className={cn('shrink-0', hidden && 'opacity-30')}>
    <line x1="1" x2="21" y1="5" y2="5" stroke={SERIES[i]} strokeWidth={i ? 2 : 3} strokeDasharray={DASH[i] || undefined} strokeLinecap="round" />
    <circle cx="11" cy="5" r={i ? 2.5 : 3.5} fill={SERIES[i]} />
  </svg>
)

/* ---------- Araña ---------- */
export function RadarChart({ data }: { data: RadarData }) {
  const [ref, W] = useWidth<HTMLDivElement>()
  const shown = useShown()
  const [off, setOff] = useState<Set<number>>(new Set())
  const [focus, setFocus] = useState<number | null>(null)
  const [axisTip, setAxisTip] = useState<{ a: number; x: number; y: number } | null>(null)
  const N = data.axes.length, narrow = W < 420
  const H = narrow ? Math.min(W, 340) : 400
  const pad = narrow ? 74 : 92, R = Math.max(60, Math.min(W / 2 - pad, H / 2 - 34)), cx = W / 2, cy = H / 2 + 4
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / N
  const pt = (i: number, v: number) => [cx + Math.cos(ang(i)) * R * (v / 100), cy + Math.sin(ang(i)) * R * (v / 100)] as const
  const poly = (vals: (number | null)[]) => vals.map((v, i) => pt(i, v ?? 0).join(',')).join(' ')
  // la marca encima; el resaltado (al pasar por la leyenda), encima de todo
  const order = data.series.map((_, i) => i).filter((i) => !off.has(i)).sort((a, b) => (a === focus ? 1 : b === focus ? -1 : a === 0 ? 1 : b === 0 ? -1 : b - a))
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top
    const d = Math.hypot(x - cx, y - cy)
    if (d > R + 40) { setAxisTip(null); return }
    let a = Math.round(((Math.atan2(y - cy, x - cx) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI)) / ((2 * Math.PI) / N)) % N
    if (a < 0) a += N
    const [px, py] = pt(a, 100)
    setAxisTip({ a, x: px, y: py })
  }
  return (
    <div>
      <div ref={ref} className="relative w-full" style={{ minHeight: H }} onMouseLeave={() => setAxisTip(null)}>
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label={`Gráfico de araña: ${data.series.map((s) => s.name).join(', ')} en ${data.axes.map((a) => a.label).join(', ')}`} onMouseMove={onMove}>
            {/* anillos y radios */}
            {[25, 50, 75, 100].map((r) => <polygon key={r} points={poly(data.axes.map(() => r))} fill={r === 100 ? 'var(--viz-1-wash)' : 'none'} fillOpacity={r === 100 ? 0.35 : undefined} stroke="var(--viz-grid)" strokeWidth={r === 100 ? 1.5 : 1} />)}
            {data.axes.map((_, i) => { const [x, y] = pt(i, 100); return <line key={i} x1={cx} y1={cy} x2={x} y2={y} stroke={axisTip?.a === i ? 'var(--viz-axis)' : 'var(--viz-grid)'} strokeWidth={axisTip?.a === i ? 1.5 : 1} /> })}
            {[50, 100].map((r) => <text key={r} x={cx - 5} y={cy - R * (r / 100) + 12} textAnchor="end" className="fill-[var(--viz-ink-2)] text-[10px]">{r}</text>)}
            {/* series: crecen desde el centro al aparecer */}
            <g style={{ transform: `scale(${shown ? 1 : 0.05})`, transformOrigin: `${cx}px ${cy}px`, transition: 'transform 700ms cubic-bezier(.2,.8,.2,1)' }}>
              {order.map((i) => {
                const s = data.series[i], dim = focus != null && focus !== i
                return (
                  <g key={s.name} style={{ opacity: dim ? 0.25 : 1, transition: 'opacity 160ms' }}>
                    <polygon points={poly(s.values)} fill={SERIES[i]} fillOpacity={i === 0 ? 0.2 : focus === i ? 0.14 : 0.05}
                      stroke={SERIES[i]} strokeWidth={i === 0 ? 2.5 : 2} strokeDasharray={DASH[i] || undefined} strokeLinejoin="round" />
                    {s.values.map((v, k) => { if (v == null) return null; const [x, y] = pt(k, v); return <circle key={k} cx={x} cy={y} r={i === 0 ? 4.5 : 3.5} fill={SERIES[i]} stroke="var(--viz-surface)" strokeWidth={2} /> })}
                  </g>
                )
              })}
            </g>
            {/* nombres de los ejes, fuera del último anillo */}
            {data.axes.map((a, i) => {
              const [x, y] = pt(i, 100), c = Math.cos(ang(i)), sn = Math.sin(ang(i))
              const anchor = Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end'
              const lx = x + c * 12, ly = y + sn * 14 + (Math.abs(sn) > 0.9 ? (sn > 0 ? 8 : -2) : 4)
              const b = data.series[0].values[i]
              // el nombre del eje y, en la misma línea, el valor de la marca
              return (
                <text key={a.key} x={lx} y={ly} textAnchor={anchor} className={cn('text-[12px]', axisTip?.a === i ? 'fill-[var(--viz-ink)] font-medium' : 'fill-[var(--viz-ink-2)]')}>
                  {a.label}{!narrow && <tspan dx={6} className="fill-[var(--viz-1)] text-[11px] font-medium tabular-nums">{b == null ? '—' : b}</tspan>}
                </text>
              )
            })}
          </svg>
        )}
        {axisTip && (
          <Tip x={axisTip.x} y={axisTip.y} w={W}>
            <div className="mb-1 font-medium">{data.axes[axisTip.a].label}</div>
            <div className="mb-1.5 opacity-75">{data.axes[axisTip.a].hint}</div>
            {data.series.map((s, i) => !off.has(i) && (
              <div key={s.name} className="flex items-center gap-2"><Swatch i={i} /><span className="min-w-0 flex-1 truncate">{s.name}</span><b className="tabular-nums">{s.values[axisTip.a] ?? '—'}</b><span className="opacity-75">{s.raw[axisTip.a]}</span></div>
            ))}
          </Tip>
        )}
      </div>
      {/* leyenda: pulsar oculta o muestra; pasar el ratón resalta */}
      <div className="mt-2 flex flex-wrap justify-center gap-1.5">
        {data.series.map((s, i) => (
          <button key={s.name} type="button" aria-pressed={!off.has(i)} onClick={() => setOff((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else if (n.size < data.series.length - 1) n.add(i); return n })}
            onMouseEnter={() => setFocus(i)} onMouseLeave={() => setFocus(null)} onFocus={() => setFocus(i)} onBlur={() => setFocus(null)}
            className={cn('inline-flex max-w-56 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors', off.has(i) ? 'border-outline-2 text-text-3' : 'border-outline-2 bg-surface-2 text-text hover:bg-text/8', i === 0 && !off.has(i) && 'font-medium')}>
            <Swatch i={i} hidden={off.has(i)} /><span className="truncate">{s.name}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Dónde gana y dónde pierde la marca frente al mejor de sus competidores. */
export function radarReading(d: RadarData) {
  const b = d.series[0], rivals = d.series.slice(1)
  const wins: string[] = [], loses: { axis: string; who: string }[] = []
  d.axes.forEach((a, i) => {
    const bv = b.values[i]
    const best = rivals.map((r) => ({ r, v: r.values[i] })).filter((x) => x.v != null).sort((p, q) => q.v! - p.v!)[0]
    if (bv == null || !best) return
    if (bv >= best.v!) wins.push(a.label.toLowerCase())
    else if (best.v! - bv >= 15) loses.push({ axis: a.label.toLowerCase(), who: best.r.name })
  })
  return { wins, loses }
}

/* ---------- Anillo ---------- */
export function Donut({ parts, center, sub }: { parts: { label: string; value: number; color: string }[]; center: string; sub: string }) {
  const shown = useShown()
  const [hover, setHover] = useState<number | null>(null)
  const total = parts.reduce((a, p) => a + p.value, 0)
  const S = 200, r = 78, w = 26, c = 2 * Math.PI * r
  // 2 px de separación entre tramos; cada tramo empieza donde terminó el anterior (desde arriba, en el sentido del reloj)
  let acc = 0
  const segs = parts.map((p, i) => { const len = total ? (p.value / total) * c : 0, s = { i, p, len, off: acc }; acc += len; return s }).filter((s) => s.len > 0)
  const gap = segs.length > 1 ? 2 : 0
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0)
  const h = hover != null ? parts[hover] : null
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-center sm:gap-8">
      <div className="relative shrink-0" style={{ width: S, height: S }}>
        <svg width={S} height={S} viewBox={`0 0 ${S} ${S}`} style={{ transform: `rotate(${shown ? 0 : -60}deg) scale(${shown ? 1 : 0.85})`, opacity: shown ? 1 : 0, transition: 'transform 700ms cubic-bezier(.2,.8,.2,1), opacity 400ms' }} role="img" aria-label={parts.map((p) => `${p.label}: ${pct(p.value)} %`).join(', ')}>
          <g transform={`rotate(-90 ${S / 2} ${S / 2})`}>
            {segs.map((s) => (
              <circle key={s.p.label} cx={S / 2} cy={S / 2} r={r} fill="none" stroke={s.p.color} strokeWidth={hover === s.i ? w + 6 : w}
                strokeDasharray={`${Math.max(0, s.len - gap)} ${c}`} strokeDashoffset={-s.off}
                style={{ transition: 'stroke-width 150ms' }}
                onMouseEnter={() => setHover(s.i)} onMouseLeave={() => setHover(null)} />
            ))}
          </g>
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <div className="text-3xl leading-9 font-medium text-text tabular-nums">{h ? `${pct(h.value)} %` : center}</div>
            <div className="max-w-28 text-xs text-text-2">{h ? h.label : sub}</div>
          </div>
        </div>
      </div>
      <ul className="w-full max-w-64 space-y-2">
        {parts.map((p, i) => (
          <li key={p.label} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
            className={cn('flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-[13px] transition-colors', hover === i && 'bg-surface-2')}>
            <i className="size-3 shrink-0 rounded-full" style={{ background: p.color }} />
            <span className="flex-1 text-text">{p.label}</span>
            <span className="text-xs text-text-2 tabular-nums">{p.value.toLocaleString('es')}</span>
            <b className="w-11 text-right font-medium text-text tabular-nums">{pct(p.value)} %</b>
          </li>
        ))}
      </ul>
    </div>
  )
}
