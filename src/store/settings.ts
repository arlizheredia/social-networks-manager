import { syncAcrossTabs } from '@/lib/lazyStorage'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type ThemeMode = 'system' | 'light' | 'dark'
/** Modo ligero para equipos de pocas prestaciones: automático (según el equipo), activado o desactivado. */
export type LiteMode = 'auto' | 'on' | 'off'

/** ¿Equipo de pocas prestaciones? (4 núcleos o menos, o 4 GB de memoria o menos) */
export function lowEndDevice() {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : null
  if (!nav) return false
  return (nav.hardwareConcurrency || 8) <= 4 || (nav.deviceMemory ?? 8) <= 4
}
/** ¿Está activo el modo ligero? (sin animaciones ni desenfoques, de una pestaña en una y sin IA automática) */
export const isLite = () => { const m = useSettings.getState().lite; return m === 'on' || (m === 'auto' && lowEndDevice()) }
function applyLite(m: LiteMode) {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('lite', m === 'on' || (m === 'auto' && lowEndDevice()))
}

interface SettingsState {
  theme: ThemeMode
  setTheme: (t: ThemeMode) => void
  cycleTheme: () => void
  welcomeDismissed: boolean
  dismissWelcome: () => void
  lite: LiteMode
  setLite: (m: LiteMode) => void
}

function applyTheme(t: ThemeMode) {
  const root = document.documentElement
  if (t === 'system') delete root.dataset.theme
  else root.dataset.theme = t
  try { localStorage.setItem('snm.theme', t) } catch { /* sin almacenamiento */ }
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      theme: 'system',
      setTheme: (theme) => { applyTheme(theme); set({ theme }) },
      cycleTheme: () => {
        const order: ThemeMode[] = ['system', 'light', 'dark']
        get().setTheme(order[(order.indexOf(get().theme) + 1) % order.length])
      },
      welcomeDismissed: false,
      dismissWelcome: () => set({ welcomeDismissed: true }),
      lite: 'auto',
      setLite: (lite) => { applyLite(lite); set({ lite }) },
    }),
    { name: 'snm.settings', onRehydrateStorage: () => (s) => { if (s) { applyTheme(s.theme); applyLite(s.lite || 'auto') } } },
  ),
)
// con la app en varias pestañas, los cambios de una se ven en las demás
syncAcrossTabs('snm.settings', useSettings)
