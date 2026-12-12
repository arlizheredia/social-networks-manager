import { useEffect, useRef, useState } from 'react'
import { Banner, Button, Dialog, Icon, toast, confirmBox } from '@/components/ui'
import { cn } from '@/lib/cn'
import { download } from '@/lib/util'
import { AI_PACK, AI_TIERS, chooseTier, exportPack, hasGpu, installFromFile, installFromFolder, installFromInternet, tierMb, uninstall, useAI, type AITier } from './engine'

const fmtMb = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(1).replace('.', ',')} GB` : `${Math.round(mb)} MB`)

/** Panel único de la IA de la app: elegir el nivel (ligera o recomendada), instalar (Internet o archivo), exportar y desinstalar. */
export function AIPanel() {
  const { have, tier, want, busy, pct, mb, step, error, mode } = useAI()
  const fileRef = useRef<HTMLInputElement>(null)
  const dirRef = useRef<HTMLInputElement>(null)
  const [exporting, setExporting] = useState<number | null>(null)
  const [gpu, setGpu] = useState<boolean | null>(null)
  useEffect(() => { hasGpu().then(setGpu) }, [])
  // acordeón: un nivel abierto a la vez; al abrir, el que está en uso (o la recomendada si no hay ninguno instalado)
  const [openT, setOpenT] = useState<AITier | null>(() => (have.ligera || have.recomendada ? tier : 'recomendada'))

  const net = async (t: AITier) => {
    try { await installFromInternet(t); toast(`IA ${AI_TIERS[t].name.toLowerCase()} instalada: ya puedes usar todas las funciones`, 'auto_awesome') }
    catch (e) { toast((e as Error).message) }
  }
  const file = async (f?: File) => {
    if (!f) return
    try { await installFromFile(f); toast('IA instalada desde el archivo, sin usar Internet', 'auto_awesome') }
    catch (e) { toast((e as Error).message) }
  }
  const folder = async (list: FileList | null) => {
    if (!list?.length) return
    try { await installFromFolder([...list]); toast('IA instalada desde la carpeta, sin usar Internet', 'auto_awesome') }
    catch (e) { toast((e as Error).message) }
  }
  const exp = async (t: AITier) => {
    setExporting(0)
    try { download(AI_PACK.name(t), await exportPack((x) => setExporting(Math.round(x * 100)), t), 'application/zip'); toast('Paquete de IA exportado') }
    catch (e) { toast((e as Error).message) }
    finally { setExporting(null) }
  }
  const del = async (t: AITier) => {
    const other = (Object.keys(AI_TIERS) as AITier[]).find((x) => x !== t && have[x])
    if (await confirmBox(`¿Desinstalar la IA ${AI_TIERS[t].name.toLowerCase()}?`, `Se borrarán sus modelos de este navegador (≈ ${fmtMb(tierMb(t, gpu !== false))}).${other ? ` La app pasará a usar la IA ${AI_TIERS[other].name.toLowerCase()}.` : ' Podrás volver a instalarla cuando quieras.'}`, 'Desinstalar', true)) { await uninstall(t); toast('IA desinstalada') }
  }

  return (
    <div className="space-y-4">
      <p className="leading-6 text-text-2">
        Una sola IA para toda la app: busca comentarios por significado, responde preguntas sobre ellos, prepara informes, sugiere respuestas, redacta el mensaje para WhatsApp y mejora el texto de tus publicaciones.
        Es <b className="font-medium text-text">gratuita, funciona sin conexión</b> y nada sale de tu navegador. Elige el nivel:
      </p>
      {want !== tier && have[tier] && !busy && (
        <Banner tone="info" icon="info">Elegiste la IA {AI_TIERS[want].name.toLowerCase()}, pero aún no está instalada: mientras tanto se usa la {AI_TIERS[tier].name.toLowerCase()}.</Banner>
      )}
      <div className="space-y-3">
        {(['recomendada', 'ligera'] as AITier[]).map((t) => {
          const d = AI_TIERS[t], inUse = have[t] && tier === t
          return (
            <div key={t} className={cn('overflow-hidden rounded-2xl border', inUse ? 'border-primary bg-primary-container/30' : 'border-outline-2')}>
              <button type="button" aria-expanded={openT === t} onClick={() => setOpenT(openT === t ? null : t)} className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-text/5">
                <Icon name={t === 'recomendada' ? 'rocket_launch' : 'bolt'} className="text-primary" />
                <span className="font-medium">IA {d.name.toLowerCase()}</span>
                {t === 'recomendada' && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-on-primary">Recomendada</span>}
                {inUse ? <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">En uso</span>
                  : have[t] ? <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-text-2">Instalada</span> : null}
                <span className="ml-auto text-xs text-text-2">≈ {fmtMb(tierMb(t, gpu !== false))}</span>
                <Icon name="expand_more" className={cn('text-text-2 transition-transform duration-200', openT === t && 'rotate-180')} />
              </button>
              {openT === t && <div className="px-4 pb-4">
              <p className="text-[13px] text-text-2">{d.desc}</p>
              <div className="mt-2 space-y-1 text-xs">
                {[d.sem, d.llm].map((m) => (
                  <div key={m.id} className="flex items-center gap-2">
                    <Icon name={m.role === 'Redacción' ? 'edit_note' : 'manage_search'} className="!text-[16px] text-text-2" />
                    <span className="font-medium">{m.name}</span>
                    <span className="text-text-2">· {m.role} · <a href={`https://huggingface.co/${m.id}`} target="_blank" rel="noopener">{m.id}</a></span>
                  </div>
                ))}
              </div>
              {t === 'recomendada' && gpu === false && !have[t] && (
                <p className="mt-2 flex items-start gap-1.5 text-xs text-warn"><Icon name="warning" className="!text-[16px]" />Este navegador no tiene tarjeta gráfica compatible (WebGPU): la IA recomendada funcionará, pero lenta. En este equipo conviene la ligera.</p>
              )}
              {!busy && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {!have[t] && <Button size="sm" icon="cloud_download" variant={t === 'recomendada' ? 'filled' : 'tonal'} onClick={() => net(t)}>Instalar desde Internet</Button>}
                  {have[t] && !inUse && <Button size="sm" icon="check" onClick={() => chooseTier(t).then(() => toast(`Ahora se usa la IA ${d.name.toLowerCase()}`, 'auto_awesome'))}>Usar esta</Button>}
                  {have[t] && <Button size="sm" variant="outlined" icon="ios_share" onClick={() => exp(t)} disabled={exporting != null}>{exporting != null ? `Preparando… ${exporting} %` : 'Exportar paquete para otro equipo'}</Button>}
                  {have[t] && <Button size="sm" variant="text" icon="delete" onClick={() => del(t)}>Desinstalar</Button>}
                </div>
              )}
              </div>}
            </div>
          )
        })}
      </div>
      {busy ? (
        <div className="rounded-2xl bg-surface-2 p-4">
          <div className="mb-2 flex items-center gap-2 font-medium"><Icon name="downloading" className="text-primary" />{mode === 'file' ? 'Instalando sin Internet' : 'Instalando la IA'}… {pct} %</div>
          <div className="h-2 overflow-hidden rounded-full bg-primary-container"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} /></div>
          <div className="mt-2 text-xs text-text-2">{step}{mb[1] ? ` · ${Math.round(mb[0])} de ${Math.round(mb[1])} MB` : ''}. Puedes seguir usando la app mientras tanto.</div>
        </div>
      ) : (
        <div>
          {error && <Banner tone="err" className="mb-3">{error}</Banner>}
          <div className="mb-2 px-1 text-xs font-medium tracking-wide text-text-2 uppercase">Sin Internet</div>
          <div className="divide-y divide-outline-2 overflow-hidden rounded-2xl border border-outline-2">
            <Option flat icon="folder_zip" title="Desde un archivo .zip" text="El paquete de IA (ligera o recomendada), tal como se exporta o se descarga." onClick={() => fileRef.current?.click()} />
            <Option flat icon="folder_open" title="Desde una carpeta" text="El paquete descomprimido o los modelos de Hugging Face." onClick={() => dirRef.current?.click()} />
          </div>
          <p className="mt-2 px-1 text-xs text-text-2">¿No tienes el paquete? <a href={AI_PACK.url}>Descarga el de la IA ligera</a>. El de la recomendada se crea con «Exportar paquete» en un equipo que ya la tenga instalada.</p>
        </div>
      )}
      <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => { file(e.target.files?.[0]); e.target.value = '' }} />
      {/* webkitdirectory: el navegador permite elegir una carpeta completa */}
      <input ref={dirRef} type="file" hidden multiple {...{ webkitdirectory: '', directory: '' }} onChange={(e) => { folder(e.target.files); e.target.value = '' }} />
    </div>
  )
}

/** Opción de instalación: fila amplia con icono, título, descripción y flecha. */
function Option({ icon, title, text, onClick, badge, primary, flat }: { icon: string; title: string; text: string; onClick: () => void; badge?: string; primary?: boolean; flat?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'group flex w-full items-center gap-4 px-4 py-4 text-left transition-colors',
        flat ? 'hover:bg-text/5' : 'rounded-2xl',
        primary && 'bg-primary-container/60 text-on-primary-container hover:bg-primary-container',
      )}
    >
      <span className={cn('grid size-11 shrink-0 place-items-center rounded-full', primary ? 'bg-primary text-on-primary' : 'bg-secondary-container text-on-secondary-container')}>
        <Icon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 font-medium text-text">
          {title}
          {badge && <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-medium text-on-primary">{badge}</span>}
        </span>
        <span className="mt-0.5 block text-[13px] text-text-2">{text}</span>
      </span>
      <Icon name="chevron_right" className="text-text-2 transition-transform group-hover:translate-x-0.5" />
    </button>
  )
}

export function AIDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="IA de la app" icon={<Icon name="auto_awesome" fill className="text-primary" />} actions={<Button onClick={onClose}>Listo</Button>}>
      <AIPanel />
    </Dialog>
  )
}

/** Aviso compacto para las funciones que necesitan la IA. */
export function NeedsAI({ what }: { what: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Banner tone="info" icon="auto_awesome" action={<Button size="sm" variant="text" onClick={() => setOpen(true)}>Instalar IA</Button>}>
        {what} necesita la IA de la app (gratuita y local). Se instala una sola vez.
      </Banner>
      <AIDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}
