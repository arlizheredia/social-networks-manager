import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { endJob, requestStop, startJob, stopRequested, useStop } from '@/lib/stop'
import { BrandIcon, Button, Card, CardHead, Chip, Dialog, Empty, Field, Icon, IconButton, Input, MenuItem, Popover, Select, Textarea, confirmBox, toast } from '@/components/ui'
import { cn } from '@/lib/cn'
import { collapseRows } from '@/lib/motion'
import { useExtension } from '@/features/extension/bridge'
import { getPrefs, usePrefs } from '@/features/comments/prefs'
import { countTxt } from '@/features/comments/tracking'
import { PROVINCES, type Province } from './data'
import { useCompetition } from './store'
import {
  addInfluencerByUrl, applyInfluencersImport, contactsFrom, dismissSame, networksOf, sameInfluencerSuggestions, splitInfluencer, totalFollowers, unifyInfluencers, editInfluencer, FIELD_TXT, refreshInfluencer, fmtFollowers, clearInfluencers, parseInfluencersImport, objective, collabCode, collabResult, contactsOf, reclassifyAll, CONTACT_TXT, displayName, exportInfluencers, profileLine, measureCollab, NET_TXT, removeInfluencer, searchInfluencers, rescueInfluencer, qualityTxt, LOW_ER, INACTIVE, STATUS_TXT, suggestCollab, updateInfluencer, useInfluencers,
  type CollabResult, type Influencer, type InfStatus, type Net, type InfEdit,
} from './influencers'

const NETS: Net[] = ['facebook', 'instagram', 'tiktok', 'telegram']
const STATUSES: InfStatus[] = ['revisar', 'contactado', 'colaborando', 'descartado']
const brandName = () => { const p = getPrefs().report; return p.client || p.terms.split(',')[0]?.trim() || 'la marca' }

/** Candidatos de la última búsqueda que no pasaron las reglas, con su motivo: se pueden rescatar a la lista. */
function RejectedList() {
  const rejected = useInfluencers((s) => s.rejected) || []
  const [open, setOpen] = useState(false)
  if (!rejected.length) return null
  return (
    <Card filled>
      <div className="flex flex-wrap items-center gap-2">
        <Icon name="filter_alt_off" className="!text-[20px] text-text-2" />
        <p className="m-0 mr-auto text-sm"><b>Candidatos que no pasaron ({rejected.length})</b> · negocios, medios, pocos seguidores, sin provincia o con riesgo. Si alguno te sirve, rescátalo.</p>
        <Button variant="text" icon={open ? 'expand_less' : 'expand_more'} onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Ver'}</Button>
      </div>
      {open && (
        <ul className="m-0 mt-2 grid list-none gap-1 p-0 text-sm">
          {rejected.slice(0, 150).map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-2">
              <BrandIcon brand={x.network} size={12} />
              <a href={x.url} target="_blank" rel="noopener" className="font-medium">{displayName(x)}</a>
              <span className="text-xs text-text-2">@{x.handle}{x.followers != null ? ` · ${fmtFollowers(x.followers)} seguidores` : ''}{x.provinces.length ? ` · ${x.provinces.join(', ')}` : ''}</span>
              <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs">{x.why}</span>
              <span className="flex-1" />
              <Button variant="text" icon="person_add" onClick={() => { rescueInfluencer(x.id); toast(`«${displayName(x)}» rescatado a la lista`, 'person_add') }}>Rescatar</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

/** Pestaña Influencers: candidatos por provincia, su estado, código y la medición de cada colaboración. */
export function InfluencersTab() {
  const { list, busy, pct, lastSearch } = useInfluencers()
  const stopping = useStop((s) => s.stopping.includes('influencers'))
  const competitors = useCompetition((s) => s.competitors)
  const analyses = useCompetition((s) => s.analyses)
  const ext = useExtension((s) => s.publisher)
  const [prov, setProv] = useState<Province | 'todas'>('todas')
  const [status, setStatus] = useState<InfStatus | 'activos'>('activos')
  const [net, setNet] = useState<Net | 'todas'>('todas')
  const [aboutBrand, setAboutBrand] = useState(false)
  const [measure, setMeasure] = useState<Influencer | null>(null)
  const [editing, setEditing] = useState<Influencer | null>(null)
  const [imp, setImp] = useState(false)
  const [addUrl, setAddUrl] = useState(''), [adding, startAdd] = useTransition()
  const addOne = (u = addUrl) => {
    if (!u.trim()) return
    startAdd(async () => {
      try { const x = await addInfluencerByUrl(u, { provinces, brand: brandName(), rivals: competitors.map((c) => c.name) }); setAddUrl(''); setStatus('activos'); toast(`«${displayName(x)}» añadido (${x.score} pts)`, 'person_add') }
      catch (e) { toast((e as Error).message) }
    })
  }
  const sum = lastSearch?.summary
  // se vuelve a pintar al cambiar los ajustes de informes o la ficha de la marca; objective() ya guarda su resultado
  usePrefs((p) => p.report); useCompetition((s) => s.brand)
  const goal = objective()
  // solo personas: al abrir, los negocios y medios guardados se quitan de la lista
  useEffect(() => { reclassifyAll() }, [])
  // provincias de los análisis (o todo el oriente)
  const provinces = useMemo(() => { const s = new Set(analyses.flatMap((a) => a.provinces)); return PROVINCES.filter((p) => !s.size || s.has(p)) }, [analyses])
  // chips de provincia: las de los análisis y todas en las que hay influencers
  const provChips = useMemo(() => PROVINCES.filter((p) => provinces.includes(p) || list.some((x) => x.provinces.includes(p))), [provinces, list])
  const shown = list.filter((x) => (!aboutBrand || x.brandMention) && (net === 'todas' || networksOf(x).includes(net)) && (prov === 'todas' || x.provinces.includes(prov)) && (status === 'activos' ? x.status !== 'descartado' : x.status === status))
  const go = async () => {
    if (useInfluencers.getState().busy) return
    useInfluencers.setState({ busy: 'Preparando…', pct: 0 })
    startJob('influencers')
    try {
      // cada búsqueda vuelve a leer los perfiles (sin caché); la lista de candidatos se conserva
      const r = await searchInfluencers({ provinces, brand: brandName(), rivals: competitors.map((c) => c.name), fresh: true })
      if (stopRequested('influencers')) { toast(`Búsqueda de influencers detenida: se conservan los candidatos encontrados (${r.found}).`, 'stop_circle'); return }
      toast([`${countTxt(r.found, 'candidato encontrado', 'candidatos encontrados')}`, r.blocked ? 'Google pidió una verificación: repite la búsqueda más tarde' : r.error].filter(Boolean).join(' · '), 'campaign')
    } catch (e) { toast(stopRequested('influencers') ? 'Búsqueda de influencers detenida: se conservan los candidatos encontrados.' : 'No se pudo buscar: ' + (e as Error).message) } finally { endJob('influencers'); useInfluencers.setState({ busy: null, pct: 0 }) }
  }
  const counts = Object.fromEntries(STATUSES.map((s) => [s, list.filter((x) => x.status === s).length])) as Record<InfStatus, number>
  return (
    <div className="space-y-4">
      <Card>
        <CardHead title="Influencers por provincia" sub="Personas que pueden colaborar con tu marca: creadores de contenido (también de la diáspora con raíces en la provincia) y clientes que ya la recomiendan; los negocios y los medios no entran. Se buscan en los comentarios de tus seguimientos y en Internet por provincia y red; después se lee su perfil público y la IA los clasifica. Se puntúan de 0 a 100 por tema, provincia, audiencia, relación con la marca y riesgo." />
        {/* objetivo de la búsqueda: de la configuración (cliente o marca y enfoque de los informes) y de la ficha de la marca */}
        <p className="mb-2 text-sm"><b className="font-medium">Objetivo:</b> personas relacionadas con <b className="font-medium">{goal.brand || 'tu marca'}</b>{goal.terms.length > 1 ? ` (${goal.terms.slice(1).join(', ')})` : ''}{goal.keywords.length > 0 && <> o con <span className="text-text-2">{goal.keywords.join(', ')}</span></>}, y quienes promueven la ayuda a las familias cubanas, la compra de comida desde el exterior o el envío de combos a Cuba.
          <span className="ml-1 text-xs text-text-2">Hablar de esto sube su puntuación, pero no es obligatorio: también entran los creadores con audiencia en tus provincias.</span>{goal.fromSettings && <span className="ml-1 text-xs text-text-2">Las palabras salen del enfoque de los informes (Ajustes › General › Informes) y del sitio de tu marca.</span>}</p>
        {/* la nota va encima de los botones */}
        <p className="mb-2 text-xs text-text-2">{!ext ? 'Sin la extensión de Chrome solo se usan los comentarios. ' : ''}{lastSearch ? `Última búsqueda: ${new Date(lastSearch.at).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })} · ` : ''}Se repite sola cada 14 días al actualizar un análisis.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button icon={busy ? 'progress_activity' : 'person_search'} disabled={!!busy} onClick={go}>{busy ? `${busy} ${pct} %` : 'Buscar influencers'}</Button>
          {busy && <Button variant="tonal" icon="stop_circle" disabled={stopping} onClick={() => requestStop('influencers')} title="Detiene la búsqueda; los candidatos encontrados se conservan">{stopping ? 'Deteniendo…' : 'Detener'}</Button>}
          {list.length > 0 && <Button variant="text" icon="delete_sweep" className="!text-error" disabled={!!busy} onClick={async () => {
            const collab = list.filter((x) => x.status === 'colaborando' || x.status === 'contactado').length
            if (await confirmBox('¿Borrar todos los influencers?', `Se borrarán los ${list.length} perfiles de la lista${collab ? `, incluidos ${collab} contactados o colaborando (con su código y notas)` : ''}. Los seguimientos de las colaboraciones se conservan. La próxima búsqueda empezará de cero.`, 'Borrar todos', true)) { clearInfluencers(); toast('Lista de influencers borrada') }
          }}>Borrar todos</Button>}
        </div>
        {/* añadir un perfil concreto por su enlace */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="min-w-[min(100%,18rem)] flex-1"><Input icon="link" placeholder="Añadir por enlace: https://www.facebook.com/… · instagram.com/… · tiktok.com/@…" value={addUrl} onChange={(e) => setAddUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addOne() }} /></div>
          <Button variant="tonal" icon={adding ? 'progress_activity' : 'person_add'} disabled={adding || !addUrl.trim()} onClick={() => addOne()}>Añadir</Button>
        </div>
        {sum && (
          <details className="mt-3 rounded-2xl border border-outline-2 px-4 py-2 text-sm">
            <summary className="cursor-pointer text-text-2">Última búsqueda: {countTxt(sum.results, 'resultado', 'resultados')} de la búsqueda · {countTxt(sum.profiles, 'perfil reconocido', 'perfiles reconocidos')} · {countTxt(sum.added, 'nuevo', 'nuevos')}{sum.gone ? ` · ${countTxt(sum.gone, 'quitado', 'quitados')} por no estar disponible` : ''}{sum.blocked ? ' · el buscador pidió una verificación' : ''}</summary>
            {sum.phases && <p className="mt-2 text-xs text-text-2">Candidatos por fuente: {[['comentarios', sum.phases.comments], ['Google', sum.phases.google], ['directorios', sum.phases.dirs], ['mencionados por la competencia', sum.phases.rivals], ['búsqueda dentro de TikTok y Facebook', sum.phases.places]].map(([k, v]) => `${k} ${v}`).join(' · ')}. Perfiles leídos: {sum.phases.read} · clasificados por la IA: {sum.phases.ai} · audiencia medida: {sum.phases.quality}.</p>}
            {sum.rejectedBy && Object.keys(sum.rejectedBy).length > 0 && <p className="mt-1 text-xs text-text-2">No pasaron: {Object.entries(sum.rejectedBy).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v} ${k}`).join(' · ')} (lista abajo, «Candidatos que no pasaron»).</p>}
            {sum.others.length ? <>
              <p className="mt-2 text-xs text-text-2">Resultados que no son un perfil (publicaciones, grupos u otras webs). Si alguno es de un influencer, abre el enlace, copia la dirección de su perfil y añádelo arriba.</p>
              <ul className="mt-1 space-y-1">{sum.others.map((o) => <li key={o.url} className="truncate text-xs"><a href={o.url} target="_blank" rel="noopener">{o.title || o.url}</a> <span className="text-text-3">· {o.url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)}</span></li>)}</ul>
            </> : <p className="mt-2 text-xs text-text-2">Todos los resultados eran perfiles.</p>}
          </details>
        )}
      </Card>
      <RejectedList />
      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          <Chip selected={prov === 'todas'} onClick={() => setProv('todas')}>Todas las provincias</Chip>
          {provChips.map((p) => <Chip key={p} selected={prov === p} onClick={() => setProv(p)}>{p} ({list.filter((x) => x.provinces.includes(p) && x.status !== 'descartado').length})</Chip>)}
        </div>
        {/* por red social (solo las que tienen perfiles) */}
        <div className="mb-3 flex flex-wrap gap-2">
          <Chip selected={net === 'todas'} onClick={() => setNet('todas')}>Todas las redes</Chip>
          {list.some((x) => x.brandMention) && <Chip selected={aboutBrand} icon="sell" onClick={() => setAboutBrand((v) => !v)}>Hablan de {brandName()} ({list.filter((x) => x.brandMention && x.status !== 'descartado').length})</Chip>}
          {NETS.filter((k) => list.some((x) => networksOf(x).includes(k))).map((k) => (
            <Chip key={k} selected={net === k} onClick={() => setNet(k)}><span className="inline-flex items-center gap-1.5"><BrandIcon brand={k} size={14} />{NET_TXT[k]} ({list.filter((x) => networksOf(x).includes(k) && x.status !== 'descartado').length})</span></Chip>
          ))}
        </div>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Chip selected={status === 'activos'} onClick={() => setStatus('activos')}>Activos ({list.length - counts.descartado})</Chip>
          {STATUSES.map((s) => <Chip key={s} selected={status === s} onClick={() => setStatus(s)}>{STATUS_TXT[s]} ({counts[s]})</Chip>)}
          <Popover align="right" wrapClassName="ml-auto" trigger={(o) => <Button size="sm" variant="outlined" icon="import_export" onClick={o}>Importar / exportar</Button>}>
            {(close) => {
              const label = [prov === 'todas' ? '' : prov, net === 'todas' ? '' : NET_TXT[net], status === 'activos' ? '' : STATUS_TXT[status]].filter(Boolean).join(' ')
              const go = (k: 'csv' | 'word' | 'pdf' | 'json') => { close(); exportInfluencers(k, shown, brandName(), label); toast(`Lista exportada: ${countTxt(shown.length, 'perfil', 'perfiles')}`, 'download') }
              return <>
                <MenuItem icon="upload_file" onClick={() => { close(); setImp(true) }}>Importar influencers (JSON, Excel/CSV o lista)</MenuItem>
                <div className="my-1 h-px bg-outline-2" />
                <div className="px-3 pt-1 pb-0.5 text-xs text-text-2">Exportar los {shown.length} de la lista (con los filtros actuales)</div>
                <MenuItem icon="table_view" disabled={!shown.length} onClick={() => go('csv')}>Excel (CSV)</MenuItem>
                <MenuItem icon="description" disabled={!shown.length} onClick={() => go('word')}>Word (.doc), por provincia</MenuItem>
                <MenuItem icon="picture_as_pdf" disabled={!shown.length} onClick={() => go('pdf')}>PDF, por provincia</MenuItem>
                <MenuItem icon="data_object" disabled={!shown.length} onClick={() => go('json')}>JSON (datos completos, para importar en otra copia)</MenuItem>
              </>
            }}
          </Popover>
        </div>
        <SameSuggestions list={list} />
        {!shown.length ? <Empty icon={<Icon name="person_search" />} title={list.length ? 'Nadie con esos filtros' : 'Aún no hay candidatos'}>{list.length ? 'Cambia la provincia o el estado.' : 'Pulsa «Buscar influencers»: se usan los comentarios de tus seguimientos y, con la extensión, una búsqueda en Internet.'}</Empty> : (
          <div className="divide-y divide-outline-2 overflow-hidden rounded-2xl border border-outline-2">
            {shown.slice(0, 80).map((x) => <Row key={x.id} x={x} onMeasure={() => setMeasure(x)} onEdit={() => setEditing(x)} />)}
          </div>
        )}
      </Card>
      <MeasureDialog x={measure} onClose={() => setMeasure(null)} />
      <EditDialog x={editing} onClose={() => setEditing(null)} />
      <ImportDialog open={imp} onClose={() => setImp(false)} />
    </div>
  )
}

function Row({ x, onMeasure, onEdit }: { x: Influencer; onMeasure: () => void; onEdit: () => void }) {
  const brand = brandName()
  const [res, setRes] = useState<CollabResult | null>(null)
  useEffect(() => { let on = true; if (x.trackId) collabResult(x, brand).then((r) => on && setRes(r)); return () => { on = false } }, [x.trackId, x.code, brand])
  const tone = x.score >= 70 ? 'bg-success-container text-success' : x.score >= 45 ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-3 text-text-2'
  return (
    <div data-row-id={x.id} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 py-3 min-[400px]:px-4">
      <Avatar x={x} />
      <div className="min-w-[min(100%,16rem)] flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <a href={x.url} target="_blank" rel="noopener" className="font-medium break-words">{displayName(x)}</a>
          <span className="text-xs text-text-2">{NET_TXT[x.network]} · @{x.handle}</span>
          <span className={cn('rounded-md px-1.5 text-xs font-medium tabular-nums', tone)} title={`Tema ${x.parts.topic} · provincia ${x.parts.province} · audiencia ${x.parts.audience} · relación ${x.parts.relation}`}>{x.score} pts</span>
        </div>
        <a href={x.url} target="_blank" rel="noopener" className="block truncate text-xs">{x.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}</a>
        <div className="text-xs text-text-2">{profileLine(x)}</div>
        {x.quality && <div className="text-xs text-text-2">Audiencia medida ({new Date(x.quality.at).toLocaleDateString('es')}): {qualityTxt(x) || 'sin publicaciones recientes legibles'}{x.quality.flags.filter((f) => f === LOW_ER || f === INACTIVE).map((f) => <span key={f} className="ml-1 rounded-md bg-warn/15 px-1.5 py-0.5 text-text">{f}</span>)}</div>}
        {!!x.alts?.length && <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
          <span className="text-text-2">También en:</span>
          {x.alts.map((y) => <a key={y.id} href={y.url} target="_blank" rel="noopener" title={NET_TXT[y.network]} className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 no-underline"><BrandIcon brand={y.network} size={12} />@{y.handle}{y.followers != null && <span className="text-text-2">· {fmtFollowers(y.followers)}</span>}</a>)}
          {totalFollowers(x) != null && <span className="text-text-2">· {fmtFollowers(totalFollowers(x))} seguidores en total</span>}
        </div>}
        {(x.rivals.length > 0 || x.brandMention || !!x.dirs?.length) && <div className="mt-0.5 flex flex-wrap gap-1 text-[11px] font-medium">
          {(x.dirs || []).map((d) => <span key={d} className="rounded-md bg-secondary-container px-1.5 py-0.5 text-on-secondary-container" title="Aparece en este directorio de influencers">en {d}</span>)}
          {x.brandMention && <span className="rounded-md bg-primary-container px-1.5 py-0.5 text-on-primary-container">{x.kind === 'embajador' ? 'recomienda' : 'habla de'} {brand}</span>}
          {x.rivals.length > 0 && <span className="rounded-md bg-warn-container px-1.5 py-0.5 text-warn">aparece con {x.rivals.slice(0, 2).join(', ')}</span>}
        </div>}
        {/* descripción del perfil: categoría y biografía */}
        {(x.category || x.bio) && <div className="mt-1 text-[13px]">{x.category && <b className="font-medium">{x.category}</b>}{x.category && x.bio ? ' · ' : ''}{x.bio && <span className="line-clamp-2 inline text-text-2">{x.bio}</span>}</div>}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <b className="font-medium">Contacto:</b>
          {contactsOf(x).length ? contactsOf(x).map((c) => (
            <a key={c.type + c.value} href={c.url} target="_blank" rel="noopener" className="inline-flex items-center gap-1 rounded-md bg-surface-2 px-1.5 py-0.5 text-xs no-underline">
              <Icon name={c.type === 'whatsapp' ? 'chat' : c.type === 'telefono' ? 'call' : c.type === 'correo' ? 'mail' : c.type === 'web' ? 'language' : 'alternate_email'} className="!text-[14px]" />{CONTACT_TXT[c.type]} {c.value}
            </a>
          )) : <a href={x.url} target="_blank" rel="noopener" className="text-xs">sin datos públicos · escribir por mensaje en {NET_TXT[x.network]}</a>}
        </div>
        <div className="mt-1 text-[13px]"><b className="font-medium">Colaboración sugerida:</b> {suggestCollab(x, brand)}</div>
        {x.notes && x.notes !== 'Añadido a mano.' && <div className="mt-1 text-[13px]"><b className="font-medium">Notas:</b> <span className="whitespace-pre-line text-text-2">{x.notes}</span></div>}
        {!!x.edited?.length && <div className="mt-0.5 text-[11px] text-text-3">Corregido a mano: {x.edited.map((k) => FIELD_TXT[k]).join(', ')}</div>}
        {x.status !== 'revisar' && x.status !== 'descartado' && (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-text-2">Código:</span>
            <Input className="!h-8 !w-40 font-mono !text-xs" defaultValue={x.code || ''} key={x.code} placeholder={collabCode(brand, x)} onBlur={(e) => { const v = e.target.value.trim().toUpperCase(); if (v !== (x.code || '')) updateInfluencer(x.id, { code: v }) }} />
            {!x.code && <Button size="sm" variant="text" onClick={() => updateInfluencer(x.id, { code: collabCode(brand, x) })}>Usar este</Button>}
            {res && <span className="text-text-2">{countTxt(res.comments, 'comentario', 'comentarios')} · {res.pos} a favor · {res.neg} en contra{x.code ? ` · código usado ${res.codeUses} ${res.codeUses === 1 ? 'vez' : 'veces'}` : ''}</span>}
          </div>
        )}
      </div>
      <div className="flex w-full flex-wrap items-center gap-1 sm:ml-auto sm:w-auto">
        <select aria-label="Estado" className="snm-select h-8 min-w-[8.5rem] flex-1 cursor-pointer rounded-lg border border-outline-2 bg-surface pr-8 pl-2 text-xs text-text sm:flex-none" style={{ backgroundPosition: 'right 8px center', backgroundSize: '16px 16px' }} value={x.status}
          onChange={(e) => { const s = e.target.value as InfStatus; updateInfluencer(x.id, { status: s, ...(s === 'contactado' && !x.code ? { code: collabCode(brand, x) } : {}) }); toast(`«${x.name}»: ${STATUS_TXT[s].toLowerCase()}`) }}>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_TXT[s]}</option>)}
        </select>
        {(x.status === 'contactado' || x.status === 'colaborando') && <Button size="sm" variant="tonal" icon="monitoring" className="grow sm:grow-0" onClick={onMeasure}>Medir</Button>}
        <IconButton size="sm" icon="edit" label="Actualizar datos del perfil" onClick={onEdit} />
        <IconButton size="sm" icon="delete" label="Quitar de la lista" onClick={async () => { if (await confirmBox(`¿Quitar a «${x.name}»?`, 'Se borra de la lista; si vuelve a aparecer en una búsqueda, se añadirá de nuevo (para que no vuelva, márcalo como descartado).', 'Quitar', true)) { await collapseRows([x.id]); removeInfluencer(x.id) } }} />
      </div>
    </div>
  )
}

/** Importar influencers: JSON exportado por la app, Excel/CSV con columna de enlace o una lista de enlaces. */
function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const list = useInfluencers((s) => s.list)
  useEffect(() => { if (open) setText('') }, [open])
  const a = useMemo(() => parseInfluencersImport(text), [text])
  const existing = a.list.filter((x) => list.some((y) => y.id === x.id)).length, nw = a.list.length - existing
  return (
    <Dialog open={open} onClose={onClose} title="Importar influencers" icon={<Icon name="upload_file" className="text-primary" />}
      actions={<><Button variant="text" onClick={onClose}>Cancelar</Button><Button disabled={!a.list.length} onClick={() => { const r = applyInfluencersImport(text); toast(`${countTxt(r.added, 'influencer importado', 'influencers importados')}${r.updated ? ` · ${countTxt(r.updated, 'actualizado', 'actualizados')}` : ''}`, 'upload_file'); onClose() }}>{a.list.length ? `Importar ${a.list.length}` : 'Importar'}</Button></>}>
      <p className="mb-3 text-text-2">Abre o pega un archivo <b className="font-medium">JSON</b> exportado por la app (con todos los datos: estado, código, notas, contactos…), un <b className="font-medium">Excel/CSV</b> con una columna de enlace (el que exporta la app sirve) o una <b className="font-medium">lista</b> con un perfil por línea (<code>Nombre | enlace</code> o solo el enlace). Los que ya están se actualizan; lo importado se conserva aunque no pase los filtros automáticos.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <Button variant="tonal" size="sm" icon="content_paste" onClick={async () => { try { setText(await navigator.clipboard.readText()) } catch { toast('Pulsa Ctrl+V dentro del cuadro de texto') } }}>Pegar del portapapeles</Button>
        <Button variant="outlined" size="sm" icon="upload_file" onClick={() => fileRef.current?.click()}>Abrir archivo</Button>
        <input ref={fileRef} type="file" accept=".json,.csv,.txt,application/json,text/csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); e.target.value = '' }} />
      </div>
      <Textarea className="font-mono text-xs" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Yuli Pérez | https://www.instagram.com/yuli/\nhttps://www.tiktok.com/@alguien'} />
      <div className={cn('mt-2 text-xs', text.trim() && !a.list.length ? 'text-error' : 'text-success')}>
        {!text.trim() ? ' ' : !a.list.length ? 'No se ha detectado ningún perfil de Instagram, TikTok, Facebook o Telegram.'
          : `${countTxt(a.list.length, 'perfil detectado', 'perfiles detectados')} (${a.format === 'json' ? 'JSON' : a.format === 'csv' ? 'Excel/CSV' : 'lista'}) · ${countTxt(nw, 'nuevo', 'nuevos')} · ${countTxt(existing, 'ya está', 'ya están')} (se actualizarán)${a.invalid ? ` · ${countTxt(a.invalid, 'fila sin enlace válido', 'filas sin enlace válido')}` : ''}`}
      </div>
    </Dialog>
  )
}

/** Foto del perfil (o sus iniciales si aún no se ha leído) con el logotipo de la red abajo a la derecha. */
function Avatar({ x }: { x: Influencer }) {
  const [bad, setBad] = useState(false)
  // sin foto guardada (extensión anterior a la 2.3.8), en Facebook se usa la foto pública de la página
  const src = x.avatar || x.alts?.find((a) => a.avatar)?.avatar || (x.network === 'facebook' && !/^\d+$/.test(x.handle) ? `https://graph.facebook.com/${encodeURIComponent(x.handle)}/picture?type=normal` : '')
  const initials = displayName(x).split(/\s+/).filter((w) => /^[\p{L}\d]/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'
  return (
    <span className="relative size-11 shrink-0" title={NET_TXT[x.network]}>
      {src && !bad
        ? <img src={src} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setBad(true)} className="size-11 rounded-full object-cover ring-1 ring-outline-2" />
        : <span className="grid size-11 place-items-center rounded-full bg-secondary-container text-sm font-medium text-on-secondary-container">{initials}</span>}
      <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full bg-surface ring-2 ring-surface"><BrandIcon brand={x.network} size={14} /></span>
    </span>
  )
}

/** Añadir las publicaciones de la colaboración: se crea su seguimiento de comentarios y se mide. */
/** Perfiles que parecen del mismo influencer en distintas redes: se unifican en una ficha con un clic. */
function SameSuggestions({ list }: { list: Influencer[] }) {
  const notSame = useInfluencers((s) => s.notSame)
  const sug = useMemo(() => sameInfluencerSuggestions(list, notSame), [list, notSame])
  if (!sug.length) return null
  const who = (y: Influencer) => <span className="inline-flex items-center gap-1"><BrandIcon brand={y.network} size={13} /><b className="font-medium">{displayName(y)}</b> <span className="text-text-2">@{y.handle}{y.followers != null ? ` · ${fmtFollowers(y.followers)}` : ''}</span></span>
  return (
    <div className="mb-4 rounded-2xl border border-outline-2 bg-surface-2 p-3">
      <div className="mb-2 flex items-center gap-2 text-sm font-medium"><Icon name="join_inner" className="!text-[18px] text-primary" />Posibles perfiles del mismo influencer ({sug.length})</div>
      <p className="mb-2 text-xs text-text-2">Unifícalos para verlos en una sola ficha con todas sus redes, contactos y seguidores. La ficha principal es la de más seguidores; puedes separarlos después.</p>
      <div className="space-y-2">
        {sug.map(({ a, b, why }) => (
          <div key={a.id + b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-surface px-3 py-2 text-sm">
            <div className="min-w-[min(100%,14rem)] flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2">{who(a)}<span className="text-text-3">+</span>{who(b)}</div>
              <div className="text-xs text-text-2">{why}</div>
            </div>
            <div className="flex items-center gap-1">
              <Button size="sm" variant="tonal" icon="join_inner" onClick={() => { const y = unifyInfluencers(a.id, [b.id]); if (y) toast(`«${displayName(y)}» unificado: ${networksOf(y).map((k) => NET_TXT[k]).join(', ')}`, 'join_inner') }}>Unificar</Button>
              <Button size="sm" variant="text" onClick={() => dismissSame(a.id, b.id)}>No es la misma persona</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** En la ficha: sus otras redes (para separarlas) y unificar a mano con otro perfil de la lista. */
function OtherNetworks({ x, onClose }: { x: Influencer; onClose: () => void }) {
  const list = useInfluencers((s) => s.list)
  const [pick, setPick] = useState('')
  const cur = list.find((y) => y.id === x.id) || x
  const options = list.filter((y) => y.id !== x.id).sort((a, b) => displayName(a).localeCompare(displayName(b), 'es'))
  return (
    <Field label="Otras redes de este influencer" hint="Une aquí sus perfiles de otras redes: se ven en una sola ficha con todos sus contactos y seguidores.">
      {!!cur.alts?.length && <div className="mb-2 divide-y divide-outline-2 rounded-xl border border-outline-2">
        {cur.alts.map((y) => (
          <div key={y.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <BrandIcon brand={y.network} size={14} />
            <a href={y.url} target="_blank" rel="noopener" className="min-w-0 flex-1 truncate">{displayName(y)} · @{y.handle}</a>
            <span className="text-xs text-text-2">{y.followers != null ? fmtFollowers(y.followers) : ''}</span>
            <Button size="sm" variant="text" icon="call_split" onClick={() => { splitInfluencer(cur.id, y.id); toast(`@${y.handle} vuelve a ser una ficha aparte`) }}>Separar</Button>
          </div>
        ))}
      </div>}
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Perfil para unificar" className="min-w-0 flex-1 truncate" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Elegir otro perfil de la lista…</option>
          {options.map((y) => <option key={y.id} value={y.id}>{displayName(y)} · {networksOf(y).map((k) => NET_TXT[k]).join(', ')} · @{y.handle}</option>)}
        </Select>
        <Button size="sm" variant="tonal" icon="join_inner" disabled={!pick} onClick={() => { const y = unifyInfluencers(cur.id, [pick]); setPick(''); if (y) { toast(`Unificado: ${networksOf(y).map((k) => NET_TXT[k]).join(', ')}`, 'join_inner'); onClose() } }}>Unificar</Button>
      </div>
    </Field>
  )
}

/** Actualizar los datos del perfil: corregirlos a mano o volver a leerlos de la red con la extensión. */
const contactLines = (x: Influencer) => contactsOf(x).map((c) => `${CONTACT_TXT[c.type]}: ${/^(https?:|mailto:|tel:)/.test(c.url) && c.type === 'web' ? c.url : c.value}`).join('\n')
function EditDialog({ x, onClose }: { x: Influencer | null; onClose: () => void }) {
  const ext = useExtension((s) => s.publisher)
  const [f, setF] = useState({ name: '', followers: '', provinces: [] as Province[], diaspora: false, category: '', bio: '', contacts: '', notes: '' })
  const [busy, startRead] = useTransition()
  const init = useRef(f)
  const load = (y: Influencer) => { const v = { name: displayName(y), followers: y.followers == null ? '' : String(y.followers), provinces: [...y.provinces], diaspora: y.diaspora, category: y.category || '', bio: y.bio || '', contacts: contactLines(y), notes: y.notes === 'Añadido a mano.' ? '' : y.notes || '' }; init.current = v; setF(v) }
  useEffect(() => { if (x) load(x) }, [x])
  if (!x) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>
  const save = () => {
    const raw = f.followers.trim().toLowerCase().replace(/\s/g, '').replace(',', '.')
    const fol = !raw ? null : /k$/.test(raw) ? Math.round(parseFloat(raw) * 1e3) : /m$/.test(raw) ? Math.round(parseFloat(raw) * 1e6) : parseInt(raw.replace(/\D/g, ''), 10)
    if (raw && !Number.isFinite(fol)) { toast('Escribe los seguidores como número (p. ej. 12500, 12,5 K o 1,2 M)'); return }
    // solo lo que se cambió en el formulario (lo demás sigue actualizándose solo)
    const i0 = init.current, patch: InfEdit = {}
    if (f.name.trim() !== i0.name.trim()) patch.name = f.name.trim() || x.name
    if (f.followers.trim() !== i0.followers.trim()) patch.followers = fol
    if (f.provinces.join('|') !== i0.provinces.join('|')) patch.provinces = f.provinces
    if (f.diaspora !== i0.diaspora) patch.diaspora = f.diaspora
    if (f.category.trim() !== i0.category.trim()) patch.category = f.category.trim()
    if (f.bio.trim() !== i0.bio.trim()) patch.bio = f.bio.trim()
    if (f.notes.trim() !== i0.notes.trim()) patch.notes = f.notes.trim()
    // cada línea por separado (un WhatsApp en una línea no convierte en WhatsApp el teléfono de otra)
    if (f.contacts.trim() !== i0.contacts.trim()) patch.contacts = f.contacts.split('\n').map((l) => l.trim()).filter(Boolean)
      .flatMap((l) => contactsFrom(l, l.match(/(https?:\/\/\S+|mailto:\S+|tel:\S+)/g) || [])).filter((c, k, a) => a.findIndex((d) => d.type === c.type && d.value.toLowerCase() === c.value.toLowerCase()) === k)
    if (!Object.keys(patch).length) { onClose(); return }
    const y = editInfluencer(x.id, patch)
    toast(y ? `Perfil de «${displayName(y)}» actualizado (${y.score} pts)` : 'El influencer ya no está en la lista', 'check')
    onClose()
  }
  const reread = (reset = false) => startRead(async () => {
    try { const y = await refreshInfluencer(x.id, { reset }); load(y); toast(`Perfil de «${displayName(y)}» leído de nuevo${reset ? ' (sin las correcciones)' : ''}`, 'refresh') }
    catch (e) { toast((e as Error).message) }
  })
  const togg = (p: Province) => setF({ ...f, provinces: f.provinces.includes(p) ? f.provinces.filter((q) => q !== p) : [...f.provinces, p] })
  return (
    <Dialog open={!!x} onClose={onClose} wide title={`Actualizar el perfil de ${displayName(x)}`} icon={<Icon name="manage_accounts" className="text-primary" />}
      actions={<><Button variant="text" onClick={onClose}>Cancelar</Button><Button icon="save" onClick={save} disabled={busy}>Guardar</Button></>}>
      <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-surface-2 p-3 text-sm">
        <span className="min-w-[12rem] flex-1 text-text-2">{ext ? 'Lee de nuevo su perfil público en ' + NET_TXT[x.network] + ' (nombre, foto, descripción, seguidores y contactos). Lo que corrijas a mano se conserva.' : 'Conecta la extensión de Chrome para volver a leer el perfil desde la red.'}{x.profileAt ? ` Última lectura: ${new Date(x.profileAt).toLocaleDateString('es')}.` : ''}</span>
        <Button size="sm" variant="tonal" icon={busy ? 'progress_activity' : 'refresh'} disabled={!ext || busy} onClick={() => reread(false)}>{busy ? 'Leyendo…' : 'Leer de nuevo'}</Button>
        {!!x.edited?.length && <Button size="sm" variant="text" icon="restart_alt" disabled={!ext || busy} onClick={() => reread(true)}>Usar solo lo de la red</Button>}
      </div>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label="Nombre"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Seguidores" hint={f.followers && /^\d+$/.test(f.followers.trim()) ? fmtFollowers(Number(f.followers)) : 'Número, o con K / M (12,5 K)'}><Input inputMode="decimal" value={f.followers} onChange={(e) => setF({ ...f, followers: e.target.value })} placeholder="Sin dato" /></Field>
      </div>
      <Field label="Categoría" hint="Como la muestra la red: «Creador digital», «Figura pública»…"><Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
      <Field label="Descripción"><Textarea rows={3} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} /></Field>
      <Field label="Provincias">
        <div className="flex flex-wrap gap-1.5">
          {PROVINCES.map((p) => <Chip key={p} selected={f.provinces.includes(p)} onClick={() => togg(p)}>{p}</Chip>)}
          <Chip selected={f.diaspora} onClick={() => setF({ ...f, diaspora: !f.diaspora })}>Diáspora</Chip>
        </div>
      </Field>
      <Field label="Contactos" hint="Uno por línea: «WhatsApp: +53 5xxxxxxx», «Correo: nombre@correo.com», «Instagram: @usuario» o el enlace de su web."><Textarea rows={3} value={f.contacts} onChange={(e) => setF({ ...f, contacts: e.target.value })} /></Field>
      <OtherNetworks x={x} onClose={onClose} />
      <Field label="Notas" className="!mb-0"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="Acuerdos, tarifas, preferencias de contacto…" /></Field>
    </Dialog>
  )
}

function MeasureDialog({ x, onClose }: { x: Influencer | null; onClose: () => void }) {
  const [urls, setUrls] = useState('')
  useEffect(() => { setUrls((x?.postUrls || []).join('\n')) }, [x])
  if (!x) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>
  const save = async () => {
    const list = urls.split(/\s+/).filter(Boolean)
    if (!list.length) { toast('Pega al menos un enlace de una publicación de la colaboración'); return }
    const id = await measureCollab(x, list)
    toast(id ? 'Seguimiento de la colaboración en marcha: sus comentarios, opinión y usos del código aparecen en la ficha y en el informe' : 'No se reconoció ningún enlace')
    onClose()
  }
  return (
    <Dialog open={!!x} onClose={onClose} title={`Medir la colaboración con ${x.name}`} icon={<Icon name="monitoring" className="text-primary" />}
      actions={<><Button variant="text" onClick={onClose}>Cancelar</Button><Button icon="play_arrow" onClick={save}>Medir</Button></>}>
      <p className="mb-3 text-sm text-text-2">Pega los enlaces de las publicaciones de la colaboración (uno por línea). Se añaden a un seguimiento de comentarios «Colaboración · {x.name}» y se extraen sus comentarios: la ficha y el informe muestran cuántos hay, la opinión y cuántas veces se usa el código {x.code ? <b className="font-mono">{x.code}</b> : 'de la colaboración'}.</p>
      <Field label="Enlaces de las publicaciones"><Textarea rows={5} value={urls} onChange={(e) => setUrls(e.target.value)} placeholder="https://www.instagram.com/reel/…" /></Field>
    </Dialog>
  )
}
