import type { MouseEvent } from 'react'
import { cn } from '@/lib/cn'

/**
 * Informe en pantalla (HTML ya preparado). Los enlaces internos («[3]» → #ref-3) llevan a esa parte del propio informe:
 * la app usa «#» para sus rutas, así que sin esto un enlace interno cambiaba de pantalla. Los enlaces a sitios web se
 * abren en otra pestaña para no salir de la app.
 */
export function ReportArticle({ html, className }: { html: string; className?: string }) {
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const a = (e.target as HTMLElement).closest('a')
    const href = a?.getAttribute('href') || ''
    if (!a || !href) return
    if (href.startsWith('#')) {
      e.preventDefault()
      const id = decodeURIComponent(href.slice(1))
      const q = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&')
      const el = e.currentTarget.querySelector<HTMLElement>(`[id="${q}"]`) || e.currentTarget.querySelector<HTMLElement>(`a[name="${q}"]`)
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('ref-hit')
      setTimeout(() => el.classList.remove('ref-hit'), 1800)
    } else if (/^https?:/i.test(href)) {
      e.preventDefault()
      window.open(href, '_blank', 'noopener')
    }
  }
  return <article className={cn('report-view rounded-3xl border border-outline-2 bg-surface p-6 sm:p-10', className)} onClick={onClick} dangerouslySetInnerHTML={{ __html: html }} />
}
