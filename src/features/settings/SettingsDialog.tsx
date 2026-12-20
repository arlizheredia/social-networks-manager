import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { Button, Chip, Dialog, Icon, NumberField, Select, Toggle, confirmBox, toast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { lowEndDevice, useSettings, type LiteMode, type ThemeMode } from '@/store/settings'
import { AIPanel } from '@/features/ai/AIDialog'
import { ExtensionPanel } from '@/features/extension/ExtensionDialog'
import { SAFE, clamp, setLock, updateSettings, usePublisher } from '@/features/publisher/store'
import { hhmm } from '@/features/publisher/logic'
import { DEF_AGE_DAYS, MIN_AGE_DAYS, setPrefs, usePrefs } from '@/features/comments/prefs'
import { exportBackup, importBackup, wipeAll } from './backup'
import { listExtBackups, restoreExtBackup, storageStatus, BACKUP_EXT_VERSION, type ExtBackupMeta } from './snapshots'
import { chooseFolder, folderStatus, folderSupported, forgetFolder, listSnapshots, regrantFolder, restoreSnapshot, takeSnapshot, type SnapshotMeta } from './snapshots'
import { restoreTracking, useTR } from '@/features/comments/tracking'
import { restoreCompetitor, useCompetition } from '@/features/competition/store'
import { restoreInfluencer, useInfluencers } from '@/features/competition/influencers'
import { setPlanOff, usePlanOff } from '@/features/competition/plan'
import { AI_EXT_VERSION, aiSample, REASON_TXT, refreshAiStatus, resetGoogleStats, setGoogleAi, useGoogleAi, type ModeStats } from '@/features/competition/googleMode'
import { versionAtLeast } from '@/features/competition/siteAudit'
import { useExtension } from '@/features/extension/bridge'
import { download } from '@/lib/util'

type Tab = 'general' | 'ia' | 'extension' | 'publicar' | 'comentarios' | 'datos'
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'general', label: 'General', icon: 'tune' },
  { id: 'ia', label: 'IA de la app', icon: 'auto_awesome' },
  { id: 'extension', label: 'Extensión', icon: 'extension' },
  { id: 'publicar', label: 'Publicar', icon: 'send' },
  { id: 'comentarios', label: 'Comentarios', icon: 'forum' },
  { id: 'datos', label: 'Tus datos', icon: 'shield' },
]

function Row({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-outline-2 py-3 last:border-0">
      <div className="min-w-[min(100%,12rem)] flex-1"><div className="text-text">{title}</div>{sub && <div className="text-xs text-text-2">{sub}</div>}</div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  )
}
const Num = (p: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; onOutOfRange?: (typed: number, fixed: number) => void }) => (
  <NumberField value={p.value} min={p.min} max={p.max} step={p.step} onChange={p.onChange} onOutOfRange={p.onOutOfRange} />
)

/** Copias también en una carpeta del equipo: sobreviven aunque se borren los datos del navegador. */
function FolderBackup() {
  const [st, setSt] = useState<Awaited<ReturnType<typeof folderStatus>>>(null)
  const load = useEffectEvent(() => { folderStatus().then(setSt, () => setSt(null)) })
  useEffect(() => { load() }, [])
  if (!folderSupported()) return <p className="mb-2 text-xs text-text-2">Para guardar las copias también en una carpeta de tu equipo (y no perderlas si se borran los datos del navegador), usa Chrome o Edge de escritorio. Mientras, usa «Exportar» de vez en cuando.</p>
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast(ok); load() } catch (e) { if ((e as Error).name !== 'AbortError') toast('No se pudo: ' + (e as Error).message) } }
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-xl bg-surface-2 p-2 text-xs">
      <Icon name="folder" className="!text-[18px] text-primary" />
      <span className="min-w-0 flex-1 text-text-2">{!st ? 'Guárdalas también en una carpeta de tu equipo: así no se pierden aunque se borren los datos del navegador.'
        : st.granted ? `Se guardan también en la carpeta «${st.name}»${st.lastAt ? ` · última: ${new Date(st.lastAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}` : ''}.`
          : `Carpeta «${st.name}»: el navegador pide permiso de nuevo para seguir guardando en ella.`}</span>
      {!st && <Button size="sm" variant="tonal" icon="create_new_folder" onClick={() => run(chooseFolder, 'Copia guardada en la carpeta elegida')}>Elegir carpeta</Button>}
      {st && !st.granted && <Button size="sm" variant="tonal" icon="lock_open" onClick={() => run(async () => { if (!(await regrantFolder())) throw new Error('permiso denegado') }, 'Permiso concedido: copia guardada en la carpeta')}>Permitir</Button>}
      {st && <Button size="sm" variant="text" onClick={() => run(forgetFolder, 'Ya no se guardan copias en esa carpeta')}>Dejar de usarla</Button>}
    </div>
  )
}

const NONE_C: { item: { id: string; name: string }; at: number; why: string }[] = []
const NONE_I: { item: { id: string; name: string; handle: string }; at: number; why: string }[] = []
/** Papelera: lo eliminado (seguimientos, competidores, influencers) se conserva y se puede restaurar. */
export function Trash() {
  const tracks = useTR((s) => s.trash)
  // (una lista vacía fija: devolver «[]» nuevo en cada lectura hace que React vuelva a pintar sin fin)
  const comps = useCompetition((s) => s.trash) || NONE_C
  const infs = useInfluencers((s) => s.trash) || NONE_I
  const day = (t: number | string) => new Date(t).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
  const rows = [
    ...tracks.map((t) => ({ k: 't' + t.id, kind: 'Seguimiento', name: t.name, why: 'eliminado', at: Date.parse(t.deletedAt || '') || 0, restore: () => restoreTracking(t.id) })),
    ...comps.map((t) => ({ k: 'c' + t.item.id, kind: 'Competidor', name: t.item.name, why: t.why, at: t.at, restore: async () => restoreCompetitor(t.item.id) })),
    ...infs.map((t) => ({ k: 'i' + t.item.id, kind: 'Influencer', name: t.item.name || '@' + t.item.handle, why: t.why, at: t.at, restore: async () => restoreInfluencer(t.item.id) })),
  ].sort((a, b) => b.at - a.at)
  return (
    <div className="mb-4 rounded-2xl border border-outline-2 p-3">
      <div className="font-medium">Papelera</div>
      <div className="mb-2 text-xs text-text-2">Lo que eliminas o la app limpia sola (seguimientos con sus comentarios, competidores, influencers) no se borra: queda aquí y se puede restaurar.</div>
      {!rows.length ? <p className="text-xs text-text-2">La papelera está vacía.</p> : (
        <ul className="max-h-64 divide-y divide-outline-2 overflow-y-auto">{rows.slice(0, 200).map((r) => (
          <li key={r.k} className="flex flex-wrap items-center gap-2 py-1.5">
            <div className="min-w-0 flex-1"><div className="truncate text-sm">{r.name}</div><div className="text-xs text-text-2">{r.kind} · {r.why}{r.at ? ` · ${day(r.at)}` : ''}</div></div>
            <Button variant="text" size="sm" icon="restore_from_trash" onClick={async () => { await r.restore(); toast(`«${r.name}» restaurado`) }}>Restaurar</Button>
          </li>
        ))}</ul>
      )}
    </div>
  )
}

/**
 * Copias en la extensión: Chrome puede borrar los datos de la página (con el disco casi lleno), pero no los de la
 * extensión. Con el estado de la protección del navegador y el espacio libre.
 */
function ExtBackups() {
  const [list, setList] = useState<ExtBackupMeta[] | null>(null)
  const [st, setSt] = useState<Awaited<ReturnType<typeof storageStatus>> | null>(null)
  const [busy, setBusy] = useState(false)
  const ext = useExtension((s) => s.publisher)
  const load = useEffectEvent(() => { listExtBackups().then(setList, () => setList([])); storageStatus().then(setSt, () => setSt(null)) })
  useEffect(() => { load() }, [ext])
  const gb = (n: number) => (n / 1024 ** 3).toFixed(1).replace('.', ',') + ' GB'
  const low = !!st && !st.persisted && st.quota > 0 && st.quota - st.usage < 3 * 1024 ** 3
  const C = (m: ExtBackupMeta) => [`${m.counts.informes || 0} informes`, `${m.counts.competidores || 0} competidores`, `${m.counts.influencers || 0} influencers`, `${m.counts.seguimientos || 0} seguimientos`, `${m.counts.difusiones || 0} difusiones`].join(' · ')
  return (
    <div className="mb-3 rounded-xl bg-surface-2 p-3 text-sm">
      <div className="font-medium">Copias en la extensión</div>
      <p className="m-0 text-xs text-text-2">El navegador puede borrar los datos de la app (por ejemplo, si el disco está casi lleno), pero no los de la extensión: cada copia automática se guarda también allí (las 6 más recientes y siempre la que tiene más datos). Si al abrir la app faltan datos que están en una copia, se ofrece restaurarlos.</p>
      {st && <p className={cn('m-0 mt-1 text-xs', low || !st.persisted ? 'text-warn' : 'text-text-2')}>{st.persisted ? 'Los datos de la app están protegidos del borrado automático del navegador.' : 'El navegador no ha protegido los datos de la app: puede borrarlos si falta espacio.'}{st.quota ? ` Espacio disponible para la app: ${gb(Math.max(0, st.quota - st.usage))}.` : ''}{low ? ' Queda poco: libera espacio en el disco.' : ''}</p>}
      {!versionAtLeast(ext, BACKUP_EXT_VERSION) ? <p className="m-0 mt-1 text-xs text-warn">Necesita la extensión de Chrome {BACKUP_EXT_VERSION} o superior.</p>
        : list == null ? <p className="m-0 mt-1 text-xs text-text-2">Cargando…</p> : !list.length ? <p className="m-0 mt-1 text-xs text-text-2">Aún no hay copias en la extensión: se guarda una con la próxima copia automática (o con «Hacer una copia ahora»).</p> : (
        <ul className="m-0 mt-1 divide-y divide-outline-2 p-0">{list.map((m) => (
          <li key={m.at} className="flex flex-wrap items-center gap-2 py-1.5">
            <div className="min-w-0 flex-1"><div>{new Date(m.at).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}{m.origin && m.origin !== location.origin ? <span className="text-xs text-text-2"> · de {m.origin.replace(/^https?:\/\//, '')}</span> : null}</div><div className="text-xs text-text-2">{C(m)}</div></div>
            <Button variant="text" size="sm" icon="settings_backup_restore" disabled={busy} onClick={async () => {
              if (!(await confirmBox('¿Restaurar esta copia de la extensión?', 'Se añadirá lo que falte (informes, competidores, influencers, seguimientos…). No se borra ni se sustituye nada de lo que tienes ahora.', 'Restaurar'))) return
              setBusy(true); try { await restoreExtBackup(m.at); toast('Copia restaurada: se añadió lo que faltaba') } catch (e) { toast('No se pudo restaurar: ' + (e as Error).message) } finally { setBusy(false) }
            }}>Restaurar</Button>
          </li>
        ))}</ul>
      )}
    </div>
  )
}

/** Copias automáticas: cada 6 horas con la app abierta (las 10 más recientes); restaurar solo añade lo que falta. */
function Snapshots() {
  const [list, setList] = useState<SnapshotMeta[] | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useEffectEvent(() => { listSnapshots().then(setList, () => setList([])) })
  useEffect(() => { load() }, [])
  const C = (m: SnapshotMeta) => [`${m.counts.difusiones} difusiones`, `${m.counts.grupos} grupos`, `${m.counts.seguimientos} seguimientos`, `${m.counts.informes} informes`, `${m.counts.competidores} competidores`, `${m.counts.influencers} influencers`].join(' · ')
  return (
    <div className="mb-4 rounded-2xl border border-outline-2 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1"><div className="font-medium">Copias automáticas</div><div className="text-xs text-text-2">Cada 6 horas con la app abierta se guarda una copia de todo (difusiones, grupos, plantillas, seguimientos, comentarios, competencia, informes e influencers); se conservan las 10 más recientes. Restaurar solo añade lo que falte: no borra ni sustituye nada.</div></div>
        <Button variant="outlined" size="sm" icon="backup" disabled={busy} onClick={async () => { setBusy(true); try { const m = await takeSnapshot(); toast(m ? 'Copia guardada' : 'No hay datos que copiar todavía'); load() } finally { setBusy(false) } }}>Hacer una copia ahora</Button>
      </div>
      <FolderBackup />
      <ExtBackups />
      {list == null ? <p className="text-xs text-text-2">Cargando…</p> : !list.length ? <p className="text-xs text-text-2">Aún no hay copias automáticas: la primera se hace al minuto de abrir la app.</p> : (
        <ul className="divide-y divide-outline-2">{list.map((m) => (
          <li key={m.key} className="flex flex-wrap items-center gap-2 py-2">
            <div className="min-w-0 flex-1"><div className="text-sm">{new Date(m.at).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}</div><div className="text-xs text-text-2">{C(m)}</div></div>
            <Button variant="text" size="sm" icon="settings_backup_restore" disabled={busy} onClick={async () => {
              if (!(await confirmBox('¿Restaurar esta copia?', 'Se añadirá lo que falte (difusiones, grupos, seguimientos, informes…). No se borra ni se sustituye nada de lo que tienes ahora.', 'Restaurar'))) return
              setBusy(true); try { await restoreSnapshot(m.key); toast('Copia restaurada: se añadió lo que faltaba') } catch (e) { toast('No se pudo restaurar: ' + (e as Error).message) } finally { setBusy(false) }
            }}>Restaurar</Button>
          </li>
        ))}</ul>
      )}
    </div>
  )
}

export function SettingsDialog({ open, onClose, initial = 'general' }: { open: boolean; onClose: () => void; initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial)
  const { theme, setTheme, lite, setLite } = useSettings()
  const { settings: st, lock } = usePublisher()
  const prefs = usePrefs()
  const fileRef = useRef<HTMLInputElement>(null)
  const locked = !!lock && lock > Date.now()

  return (
    <Dialog open={open} onClose={onClose} title="Ajustes" icon={<Icon name="settings" className="text-primary" />} wide actions={<Button onClick={onClose}>Listo</Button>}>
      <div className="flex flex-col gap-4 sm:flex-row">
        <nav className="flex shrink-0 gap-1 overflow-x-auto sm:w-48 sm:flex-col" aria-label="Secciones de ajustes">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={cn('flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-left text-sm font-medium', tab === t.id ? 'bg-secondary-container text-on-secondary-container' : 'text-text-2 hover:bg-text/8')}>
              <Icon name={t.icon} className="!text-[20px]" />{t.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1">
          {tab === 'general' && (
            <>
              <Row title="Tema" sub="Claro, oscuro o según el sistema">
                {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => <Chip key={t} selected={theme === t} onClick={() => setTheme(t)}>{{ light: 'Claro', dark: 'Oscuro', system: 'Sistema' }[t]}</Chip>)}
              </Row>
              <Row title="Modo ligero" sub={`Para equipos de pocas prestaciones: sin animaciones ni efectos, la extensión abre las pestañas de una en una y la IA solo trabaja cuando se la pides. Automático: ${lowEndDevice() ? 'este equipo lo necesita (activo)' : 'este equipo no lo necesita'}.`}>
                {(['auto', 'on', 'off'] as LiteMode[]).map((m) => <Chip key={m} selected={lite === m} onClick={() => setLite(m)}>{{ auto: 'Automático', on: 'Activado', off: 'Desactivado' }[m]}</Chip>)}
              </Row>
              <Row title="Notificaciones del sistema" sub="Aviso al terminar una publicación automática o un seguimiento con la app en segundo plano">
                <Toggle label="Notificaciones del sistema" checked={st.sysNotify} onChange={(v) => { updateSettings({ sysNotify: v }); if (v && 'Notification' in window) Notification.requestPermission() }} />
              </Row>
              <Row title="Sonido al terminar la pausa"><Toggle label="Sonido al terminar la pausa" checked={st.sound} onChange={(v) => updateSettings({ sound: v })} /></Row>
              <Row title="Modo IA de Google" sub="Automático: las preguntas abiertas (descubrir competidores, su búsqueda en profundidad, opiniones, influencers por provincia, si la IA recomienda tu marca) se hacen en el modo IA de Google y se leen sus fuentes; si no está disponible o no responde, esa búsqueda se hace normal. Las búsquedas de perfiles, dentro de un sitio y de posiciones van siempre en modo normal.">
                <GoogleAiToggle />
              </Row>
              <GoogleAiStatus />
              <Row title="Modo pruebas en Competencia" sub="Cada búsqueda en Internet vuelve a leer todo de todos los competidores, sin esperar a que les toque y sin tiempo máximo. Para probar cambios seguidos; tarda más. Solo en este equipo.">
                <PlanOffToggle />
              </Row>
              <h3 className="mt-5 mb-1 text-base">Informes</h3>
              <p className="mb-2 text-xs text-text-2">Se usan en todos los informes (comentarios y difusión en grupos), que se exportan en hoja Carta con Arial a 12 pt.</p>
              <Row title="Cliente o marca"><input className="h-10 w-64 rounded-xl border border-outline bg-surface px-3" value={prefs.report.client} onChange={(e) => setPrefs({ report: { ...prefs.report, client: e.target.value } })} /></Row>
              <Row title="Elaborado por"><input className="h-10 w-64 rounded-xl border border-outline bg-surface px-3" value={prefs.report.author} onChange={(e) => setPrefs({ report: { ...prefs.report, author: e.target.value } })} /></Row>
            </>
          )}
          {tab === 'ia' && <AIPanel />}
          {tab === 'extension' && <ExtensionPanel />}
          {tab === 'publicar' && (
            <>
              <h3 className="mb-1 text-base">Protección de la cuenta</h3>
              <p className="mb-2 text-xs text-text-2">Límites que reducen el riesgo de bloqueos. Puedes hacerlos más estrictos, pero no desactivarlos.</p>
              <Row title="Pausa media entre grupos (segundos)" sub={`Varía al azar entre el 60 % y el 160 %, con un descanso de ${SAFE.BREAK_MIN[0]} a ${SAFE.BREAK_MIN[1]} min cada ${SAFE.BREAK_EVERY[0]} a ${SAFE.BREAK_EVERY[1]} grupos. Mínimo ${SAFE.MIN_PAUSE} s.`}>
                <Num value={st.pause} min={SAFE.MIN_PAUSE} max={SAFE.MAX_PAUSE} step={10} onChange={(v) => updateSettings({ pause: clamp(v, SAFE.MIN_PAUSE, SAFE.MAX_PAUSE, 120) })} onOutOfRange={(n) => { if (n < SAFE.MIN_PAUSE) toast(`La pausa mínima es de ${SAFE.MIN_PAUSE} segundos`) }} />
              </Row>
              <Row title="Máximo de grupos por día" sub={`Hasta ${SAFE.MAX_DAY}, y como mucho ${SAFE.MAX_HOUR} por hora. Cada grupo, una vez cada 24 h.`}>
                <Num value={st.dayCap} min={1} max={SAFE.MAX_DAY} onChange={(v) => updateSettings({ dayCap: v })} />
              </Row>
              {locked && (
                <Row title={<span className="text-error">Bloqueo de seguridad activo</span>} sub={`Nuevas publicaciones bloqueadas hasta ${hhmm(lock!)}.`}>
                  <Button variant="outlined" size="sm" onClick={async () => { if (await confirmBox('¿Quitar el bloqueo de seguridad?', 'Hazlo solo si comprobaste en Facebook que tu cuenta no tiene avisos ni restricciones.', 'Quitar bloqueo', true)) { setLock(null); toast('Bloqueo quitado') } }}>Quitar bloqueo</Button>
                </Row>
              )}
              <h3 className="mt-5 mb-1 text-base">Publicación asistida</h3>
              <Row title="Cómo abrir cada grupo">
                <Select value={st.mode} onChange={(e) => updateSettings({ mode: e.target.value as typeof st.mode })}>
                  <option value="side">Ventana lateral</option><option value="tab">Pestaña nueva</option><option value="share">Diálogo «Compartir» de Facebook</option>
                </Select>
              </Row>
              <Row title="Mostrar el enlace en el texto publicado"><Toggle label="Mostrar el enlace en el texto publicado" checked={st.appendUrl} onChange={(v) => updateSettings({ appendUrl: v })} /></Row>
              <Row title="Al terminar una publicación">
                <Select value={st.clearAfter} onChange={(e) => updateSettings({ clearAfter: e.target.value as typeof st.clearAfter })}>
                  <option value="ask">Preguntar</option><option value="always">Vaciar el formulario</option><option value="never">Conservarlo</option>
                </Select>
              </Row>
              <h3 className="mt-5 mb-1 text-base">Publicación automática (extensión)</h3>
              <Row title="Publicar automáticamente" sub="Usa la extensión y tu sesión de Facebook">
                <Toggle label="Publicar automáticamente" checked={st.autoMode} onChange={async (v) => {
                  if (v && !(await confirmBox('¿Activar la publicación automática?', 'Facebook no permite publicar de forma automatizada y puede haber bloqueos temporales de la cuenta. Los límites de seguridad seguirán activos. ', 'Activar, asumo el riesgo', true))) return
                  updateSettings({ autoMode: v })
                }} />
              </Row>
              <Row title="Modo prueba" sub="Prepara la publicación en el primer grupo pero no pulsa «Publicar»"><Toggle label="Modo prueba" checked={st.autoTest} onChange={(v) => updateSettings({ autoTest: v })} /></Row>
              <Row title="Cómo se difunde en cada grupo" sub={st.autoVia === 'share' ? 'Como a mano: se abre la publicación, «Compartir» › «Grupo», se busca el grupo por su nombre, se escribe el texto y se publica. Si adjuntas fotos o vídeos, o no hay publicación de Facebook, se escribe en el grupo.' : 'Se abre cada grupo y se escribe la publicación con el texto, el enlace y los archivos.'}>
                <Chip selected={st.autoVia === 'share'} onClick={() => updateSettings({ autoVia: 'share' })}>Compartiendo la publicación</Chip>
                <Chip selected={st.autoVia === 'group'} onClick={() => updateSettings({ autoVia: 'group' })}>Escribiendo en el grupo</Chip>
              </Row>
              <Row title="Cerrar la ventana de Facebook al terminar"><Toggle label="Cerrar la ventana de Facebook al terminar" checked={st.autoClose} onChange={(v) => updateSettings({ autoClose: v })} /></Row>
              <Row title="Dónde trabaja la publicación automática">
                <Select value={st.autoWin} onChange={(e) => updateSettings({ autoWin: e.target.value as typeof st.autoWin })}>
                  <option value="minimized">Ventana minimizada (predeterminada)</option><option value="nofocus">Ventana pequeña sin quitarte el foco</option><option value="tab">Pestaña en segundo plano</option><option value="focused">Ventana en primer plano</option>
                </Select>
              </Row>
              <Row title="Reintentos automáticos" sub="Ante fallos de conexión o de carga">
                <Num value={st.retries} min={0} max={50} onChange={(v) => updateSettings({ retries: v })} /> <span className="text-text-2">cada</span>
                <Num value={st.retryEvery} min={5} max={600} step={5} onChange={(v) => updateSettings({ retryEvery: v })} /> <span className="text-text-2">s</span>
              </Row>
            </>
          )}
          {tab === 'comentarios' && (
            <>
              <h3 className="mb-1 text-base">Informe de comentarios</h3>
              <Row title="Enfoque por defecto" sub="La IA buscará los comentarios sobre este tema">
                <input className="h-10 w-64 rounded-xl border border-outline bg-surface px-3" value={prefs.report.focus} onChange={(e) => setPrefs({ report: { ...prefs.report, focus: e.target.value } })} />
              </Row>
              <h3 className="mt-5 mb-1 text-base">Extracción con la extensión</h3>
              <Row title="Ventana de trabajo">
                <Select value={prefs.extract.win} onChange={(e) => setPrefs({ extract: { ...prefs.extract, win: e.target.value as typeof prefs.extract.win } })}>
                  <option value="small">En segundo plano (recomendada)</option><option value="minimized">Minimizada</option><option value="normal">A la vista</option>
                </Select>
              </Row>
              <Row title="Ritmo prudente" sub="Pausas largas de vez en cuando para parecer una persona"><Toggle label="Ritmo prudente" checked={prefs.extract.careful} onChange={(v) => setPrefs({ extract: { ...prefs.extract, careful: v } })} /></Row>
              <Row title="Dejar abiertas las pestañas al terminar"><Toggle label="Dejar abiertas las pestañas al terminar" checked={prefs.extract.keep} onChange={(v) => setPrefs({ extract: { ...prefs.extract, keep: v } })} /></Row>
              <Row title="Tiempo máximo por publicación (min)"><Num value={prefs.extract.maxMin} min={2} max={180} onChange={(v) => setPrefs({ extract: { ...prefs.extract, maxMin: v } })} /></Row>
              <Row title="Pausa entre publicaciones (s)"><Num value={prefs.extract.gap} min={0} max={120} onChange={(v) => setPrefs({ extract: { ...prefs.extract, gap: v } })} /></Row>
              <Row title="Dejar de seguir publicaciones de más de (días)" sub={`Dentro de un seguimiento, las publicaciones más antiguas ya no se extraen (sus comentarios guardados se conservan). Por defecto ${DEF_AGE_DAYS}; mínimo ${MIN_AGE_DAYS}.`}>
                <Num value={prefs.extract.maxAgeDays ?? DEF_AGE_DAYS} min={MIN_AGE_DAYS} max={365} onChange={(v) => setPrefs({ extract: { ...prefs.extract, maxAgeDays: Math.min(365, Math.max(MIN_AGE_DAYS, Math.round(v) || DEF_AGE_DAYS)) } })} />
              </Row>
              <Row title="Reintentos ante fallos"><Num value={prefs.extract.retries} min={1} max={10} onChange={(v) => setPrefs({ extract: { ...prefs.extract, retries: v } })} /></Row>
            </>
          )}
          {tab === 'datos' && (
            <>
              <p className="mb-3 text-text-2">Todo se guarda solo en este navegador: no hay servidor y nunca se piden contraseñas de tus redes.</p>
              <Row title="Copia de seguridad" sub="Grupos, historial, plantillas, seguimientos, comentarios y preferencias. También importa copias de Facebook Publisher y Social Comments Analyzer.">
                <Button variant="outlined" size="sm" icon="download" onClick={() => exportBackup()}>Exportar</Button>
                <Button variant="outlined" size="sm" icon="upload" onClick={() => fileRef.current?.click()}>Restaurar</Button>
                <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { await importBackup(f); toast('Copia restaurada') } catch (err) { toast('No se pudo restaurar: ' + (err as Error).message) } }} />
              </Row>
              <Snapshots />
              <Trash />
              <Row title={<span className="text-error">Borrar los datos de publicación</span>} sub="Grupos, historial, plantillas y archivos. Los seguimientos de comentarios se borran desde el Historial.">
                <Button variant="danger" size="sm" onClick={async () => { if (await confirmBox('¿Borrar los datos de publicación?', 'Se borrarán tus grupos, el historial de difusiones, las plantillas y los archivos (no los seguimientos, la competencia ni los informes). Antes se guarda una copia automática por si hay que recuperarlos.', 'Borrar', true)) wipeAll() }}>Borrar</Button>
              </Row>
            </>
          )}
        </div>
      </div>
    </Dialog>
  )
}

/** Interruptor del modo IA de Google (se guarda en este navegador). */
function GoogleAiToggle() {
  const on = useGoogleAi((s) => s.on)
  return <Toggle label="Modo IA de Google" checked={on} onChange={setGoogleAi} />
}
/** Estado del modo IA, lo que aporta cada modo y una respuesta real guardada para mejorar el lector. */
function GoogleAiStatus() {
  const { on, status, stats } = useGoogleAi()
  const ext = useExtension((s) => s.publisher)
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (on) void refreshAiStatus() }, [on, ext])
  if (!on) return null
  const ready = versionAtLeast(ext, AI_EXT_VERSION)
  const per = (m: ModeStats) => (m.queries ? `${m.queries} consulta${m.queries === 1 ? '' : 's'} · ${Math.round((m.hits / m.queries) * 10) / 10} fuentes y ${Math.round((m.domains / m.queries) * 10) / 10} sitios distintos por consulta` : 'sin consultas aún')
  const fb = Object.entries(stats.fallbacks)
  return (
    <div className="mt-3 mb-3 rounded-xl border border-outline-2 p-3 text-xs text-text-2">
      <p className="m-0">{!ready ? `Necesita la extensión ${AI_EXT_VERSION} o superior (tienes ${ext || 'ninguna'}): mientras tanto, todo va en búsqueda normal.`
        : status?.state === 'off' ? `En pausa hasta ${new Date(status.offUntil).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}: ${REASON_TXT[status.reason] || status.reason}. Mientras tanto, búsqueda normal.`
          : status?.reason ? `Disponible (la última vez ${REASON_TXT[status.reason] || status.reason}).` : 'Disponible: se usa en las preguntas abiertas.'}</p>
      <p className="m-0 mt-1">Desde el {new Date(stats.since).toLocaleDateString('es')} · modo IA: {per(stats.ai)} · normal: {per(stats.normal)} · sitios nuevos encontrados: {stats.newSites.ai} con el modo IA y {stats.newSites.normal} con la normal{fb.length ? ` · pasaron a normal: ${fb.map(([k, v]) => `${v} (${REASON_TXT[k] || k})`).join(', ')}` : ''}.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="text" icon={busy ? 'progress_activity' : 'download'} disabled={!ready || busy} title="Hace una pregunta de prueba al modo IA y guarda la página y lo leído (para mejorar el lector si Google cambia la página)" onClick={async () => {
          setBusy(true)
          try { const r = await aiSample(); if (!r) toast('No se pudo preguntar al modo IA'); else { download(`modo-ia-${r.at.slice(0, 10)}.json`, JSON.stringify(r, null, 1), 'application/json'); toast(`Respuesta guardada: ${(r.results as unknown[] | undefined)?.length || 0} fuentes leídas`) } } finally { setBusy(false) }
        }}>Guardar una respuesta del modo IA</Button>
        <Button variant="text" icon="restart_alt" onClick={resetGoogleStats}>Reiniciar la comparación</Button>
      </div>
    </div>
  )
}

/** Interruptor del modo pruebas de Competencia (se guarda en este navegador). */
function PlanOffToggle() {
  const off = usePlanOff((s) => s.off)
  return <Toggle label="Modo pruebas en Competencia" checked={off} onChange={setPlanOff} />
}
