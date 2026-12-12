import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn'
import { Icon } from './Icon'

type Variant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger'
type Size = 'sm' | 'md' | 'lg'

/*
 * Botones de Material Design 3: relleno (acción principal, una por grupo), tonal (secundaria destacada), contorno,
 * texto (acciones de diálogos, avisos y enlaces de acción) y «danger» (acciones destructivas o de parada).
 * Desactivados: contenedor al 12 % y texto al 38 % del color del texto. Capa de estado (::before) del color del texto:
 * 8 % al pasar el ratón y 10 % al pulsar o con el foco del teclado; los rellenos además se elevan (nivel 1).
 */
const variants: Record<Variant, string> = {
  filled: 'bg-primary text-on-primary hover:shadow-1 disabled:bg-text/12 disabled:text-text/38 disabled:shadow-none',
  tonal: 'bg-secondary-container text-on-secondary-container hover:shadow-1 disabled:bg-text/12 disabled:text-text/38 disabled:shadow-none',
  outlined: 'border border-outline text-primary disabled:border-text/12 disabled:text-text/38',
  text: 'text-primary disabled:text-text/38',
  danger: 'bg-error text-on-primary hover:shadow-1 disabled:bg-text/12 disabled:text-text/38 disabled:shadow-none',
}
/** Alto, texto e icono; márgenes de MD3: 24 px a los lados (16 px en el lado del icono) en el tamaño normal. */
const sizes: Record<Size, { base: string; pad: string; padIcon: string }> = {
  sm: { base: 'h-8 text-[13px] gap-1.5 [&_.ms]:text-[18px]', pad: 'px-3', padIcon: 'pl-2.5 pr-3' },
  md: { base: 'h-10 text-sm gap-2 [&_.ms]:text-[18px]', pad: 'px-6', padIcon: 'pl-4 pr-6' },
  lg: { base: 'h-12 text-[15px] gap-2 [&_.ms]:text-[20px]', pad: 'px-7', padIcon: 'pl-5 pr-7' },
}
const STATE = 'relative isolate before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:rounded-[inherit] before:bg-current before:opacity-0 before:transition-opacity hover:before:opacity-[.08] focus-visible:before:opacity-[.1] active:before:opacity-[.1] disabled:before:opacity-0'

/** Con React 19, `ref` es una prop más (sin forwardRef). */
export interface ButtonProps extends ComponentProps<'button'> {
  variant?: Variant
  size?: Size
  icon?: string
}

export function Button({ variant = 'filled', size = 'md', icon, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex max-w-full shrink-0 items-center justify-center rounded-full font-medium whitespace-nowrap transition-[background,box-shadow,transform] duration-150 active:scale-[.97] disabled:cursor-not-allowed disabled:active:scale-100',
        STATE,
        variants[variant],
        sizes[size].base, icon ? sizes[size].padIcon : sizes[size].pad,
        className,
      )}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      {/* en pantallas muy estrechas el texto largo se recorta con «…» en lugar de desbordar */}
      {typeof children === 'string' ? <span className="min-w-0 truncate">{children}</span> : children}
    </button>
  )
}

export function IconButton({
  icon, label, className, active, size = 'md', ...rest
}: ComponentProps<'button'> & { icon: string; label: string; active?: boolean; size?: 'sm' | 'md' }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full text-text-2 transition-[background,color,transform] duration-150 hover:bg-text/8 focus-visible:bg-text/10 active:bg-text/10 active:scale-90 disabled:opacity-[.38] disabled:hover:bg-transparent disabled:active:scale-100',
        size === 'sm' ? 'size-8 [&_.ms]:text-[18px]' : 'size-10',
        active && 'bg-secondary-container text-on-secondary-container',
        className,
      )}
      {...rest}
    >
      <Icon name={icon} />
    </button>
  )
}
