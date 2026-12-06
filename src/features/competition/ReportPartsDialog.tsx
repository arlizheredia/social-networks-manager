/** Ventana «Elegir secciones»: grupos y apartados del informe que se exportan (las fijas, marcadas y sin poder quitarse). */
import { useState } from 'react'
import { Button, Chip, Dialog, Icon } from '@/components/ui'
import { cn } from '@/lib/cn'
import { REPORT_PARTS } from './html'
import { isRemembered, leavesOf, presetOf, presetOmit, PRESETS, remember, toggle } from './reportParts'

export function ReportPartsDialog({ open, omit, present, onClose, onApply }: { open: boolean; omit: string[]; present: Set<string> | null; onClose: () => void; onApply: (omit: string[]) => void }) {
  const [sel, setSel] = useState(omit)
  const [keep, setKeep] = useState(isRemembered)
  const [was, setWas] = useState(open)
  if (open !== was) { setWas(open); if (open) { setSel(omit); setKeep(isRemembered()) } }
  const empty = (id: string) => !!present && !present.has(id)
  const box = (checked: boolean, mixed: boolean, disabled: boolean, onChange: (v: boolean) => void) => (
    <input type="checkbox" className="size-4 shrink-0 accent-[var(--primary)]" checked={checked} disabled={disabled} ref={(el) => { if (el) el.indeterminate = mixed }} onChange={(e) => onChange(e.target.checked)} />
  )
  const preset = presetOf(sel)
  return (
    <Dialog open={open} onClose={onClose} title="Secciones del informe" icon={<Icon name="checklist" className="text-primary" />}
      actions={<>
        <Button variant="text" onClick={onClose}>Cancelar</Button>
        <Button onClick={() => { remember(keep ? sel : null); onApply(sel); onClose() }}>Aplicar</Button>
      </>}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-text-2">Selección rápida:</span>
          {PRESETS.map((p) => <Chip key={p.id} selected={preset === p.id} onClick={() => setSel(presetOmit(p.id))}>{p.label}</Chip>)}
        </div>
        <ul className="m-0 grid list-none gap-1 p-0">
          {REPORT_PARTS.map((g) => {
            const leaves = leavesOf(g.id), on = leaves.filter((x) => !sel.includes(x)).length
            const all = g.fixed || on === leaves.length, mixed = !g.fixed && on > 0 && on < leaves.length
            const groupEmpty = !g.fixed && leaves.every(empty)
            return (
              <li key={g.id} className="rounded-xl border border-outline-2 p-2">
                <label className={cn('flex items-center gap-2 font-medium', groupEmpty && 'opacity-60')}>
                  {box(all, mixed, !!g.fixed, (v) => setSel(toggle(sel, leaves, v)))}
                  <span className="flex-1">{g.title}</span>
                  {g.fixed && <span className="inline-flex items-center gap-1 text-xs font-normal text-text-2"><Icon name="lock" className="!text-[14px]" />siempre va</span>}
                  {groupEmpty && <span className="text-xs font-normal text-text-2">sin datos en este informe</span>}
                </label>
                {g.children && (
                  <ul className="m-0 mt-1 grid list-none gap-0.5 py-0 pr-0 pl-6">
                    {g.children.map((c) => (
                      <li key={c.id}>
                        <label className={cn('flex items-center gap-2', empty(c.id) && 'opacity-60')}>
                          {box(!sel.includes(c.id), false, false, (v) => setSel(toggle(sel, [c.id], v)))}
                          <span className="flex-1">{c.title}</span>
                          {empty(c.id) && <span className="text-xs text-text-2">sin datos</span>}
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
        <p className="m-0 text-xs text-text-2">La numeración se rehace sola; los anexos de una sección quitada tampoco van, y las referencias solo listan las fuentes citadas en lo que se exporta.</p>
        <label className="flex items-center gap-2">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Recordar esta selección (si no, cada informe empieza con todo)
        </label>
      </div>
    </Dialog>
  )
}
