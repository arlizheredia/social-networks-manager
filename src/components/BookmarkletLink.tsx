import type { ReactNode } from 'react'

/**
 * Botón para arrastrar a la barra de marcadores (marcador con código: «javascript:…»). React 19 bloquea las
 * direcciones «javascript:» en `href` (las cambia por un código que solo lanza un error), así que el marcador
 * guardado no hacía nada: la dirección se pone directamente en el enlace, fuera de React.
 */
export function BookmarkletLink({ code, onClick, className, children, title }: { code: string; onClick?: () => void; className?: string; children: ReactNode; title?: string }) {
  return (
    <a ref={(el) => { if (el && el.getAttribute('href') !== code) el.setAttribute('href', code) }} draggable title={title}
      onClick={(e) => { e.preventDefault(); onClick?.() }} className={className}>{children}</a>
  )
}
