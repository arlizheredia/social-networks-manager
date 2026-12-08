/** Estado de la lectura de las opiniones de la página de Facebook de la marca, con «Leer ahora». */
import { Button, Icon, toast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { brandReviewsUrl, readBrandReviews, useBrandReviews } from './brandReviews'
import { useCompetition } from './store'
import { useTR } from '@/features/comments/tracking'

const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000)
  return m < 2 ? 'ahora mismo' : m < 60 ? `hace ${m} min` : m < 48 * 60 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`
}

export function BrandReviewsStatus({ className }: { className?: string }) {
  const st = useBrandReviews()
  useCompetition((s) => s.brand.socials); useTR((s) => s.posts.length)
  const url = brandReviewsUrl()
  const read = async () => {
    const r = await readBrandReviews()
    toast(r.ok ? `Opiniones leídas: ${r.n} reseña${r.n === 1 ? '' : 's'}` : r.pending ? 'La lectura de las opiniones sigue en segundo plano.' : `No se pudieron leer las opiniones: ${r.error}`, 'reviews')
  }
  const stale = !st.okAt || Date.now() - st.okAt > 3 * 864e5
  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-xs', className)}>
      <Icon name="reviews" className={cn('!text-[16px]', st.error && stale ? 'text-warn' : 'text-text-2')} />
      <span className={cn(st.error && stale ? 'text-warn' : 'text-text-2')}>
        {!url ? 'Opiniones de Facebook: falta la página de Facebook de la marca (Competencia › Marca, redes sociales).'
          : st.running ? 'Leyendo las opiniones de la página de Facebook…'
            : <>Opiniones de la página de Facebook: {st.okAt ? `leídas ${ago(st.okAt)} · ${st.n} reseña${st.n === 1 ? '' : 's'}` : 'aún no leídas'}{st.error ? ` · último intento ${ago(st.tryAt)}: ${st.error}` : ''}</>}
      </span>
      {url && !st.running && <Button size="sm" variant="text" icon="refresh" onClick={read}>Leer ahora</Button>}
    </div>
  )
}
