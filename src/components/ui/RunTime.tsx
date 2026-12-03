import { useEffect, useState } from 'react'
import { cn } from '@/lib/cn'
import { fmtClock, fmtDur, fmtEnd, remaining } from '@/lib/eta'
import { Icon } from './Icon'

/** Reloj de un proceso en curso: lo que lleva, lo que le queda (aproximado) y a qué hora termina. */
export function RunTime({ startedAt, pct, expected, left, className }: {
  startedAt: number; pct: number
  /** Lo que suele tardar en total (de las veces anteriores o calculado). */
  expected?: number | null
  /** Lo que le queda, si el proceso lo sabe mejor (p. ej. grupos pendientes × pausa). */
  left?: number | null
  className?: string
}) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  const rest = left ?? remaining(startedAt, pct, expected ?? null, now)
  return (
    <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-2 tabular-nums', className)} aria-live="off">
      <Icon name="schedule" className="!text-[16px]" />
      <span>Lleva {fmtClock(now - startedAt)}</span>
      {rest != null && pct < 100 ? <span>· quedan ~{fmtDur(Math.max(rest, 5000))} · termina hacia las {fmtEnd(now + rest, now)}</span> : <span>· calculando el tiempo restante…</span>}
    </p>
  )
}
