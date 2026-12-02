import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './Icon'

/** Tras publicar una versión nueva, las partes de la app que se cargan aparte cambian de nombre: hay que recargar. */
const staleChunk = (e: unknown) => /dynamically imported module|Importing a module script failed|Failed to fetch|ChunkLoadError/i.test(String((e as Error)?.message || e))

/**
 * Si una sección falla al pintarse, se muestra un aviso con «Reintentar» en lugar de dejar la app en blanco; la barra de
 * navegación y lo que sigue en segundo plano (publicaciones, seguimientos) no se ven afectados. Sigue siendo un componente
 * de clase: React 19 no tiene todavía una forma con funciones para capturar errores al pintar.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown }
  static getDerivedStateFromError(error: unknown) { return { error } }
  componentDidCatch(error: unknown, info: ErrorInfo) { console.error('[Social Networks Manager] Error en la sección:', error, info.componentStack) }
  render() {
    const { error } = this.state
    if (error == null) return this.props.children
    const stale = staleChunk(error)
    return (
      <div role="alert" className="mx-auto my-10 flex max-w-lg flex-col items-center gap-3 rounded-3xl border border-outline-2 bg-surface p-6 text-center">
        <span className="grid size-12 place-items-center rounded-full bg-error-container text-error"><Icon name={stale ? 'system_update' : 'error'} /></span>
        <h2 className="text-lg">{stale ? 'Hay una versión nueva de la app' : 'Algo falló en esta sección'}</h2>
        <p className="text-sm text-text-2">{stale ? 'Recarga la página para usarla. Tu trabajo está guardado.' : 'Tu trabajo está guardado y lo que está en marcha sigue funcionando. Prueba de nuevo; si se repite, recarga la página.'}</p>
        {!stale && <p className="max-w-full truncate font-mono text-xs text-text-3">{String((error as Error)?.message || error)}</p>}
        <div className="flex flex-wrap justify-center gap-2">
          {!stale && <Button variant="tonal" icon="refresh" onClick={() => this.setState({ error: null })}>Reintentar</Button>}
          <Button variant={stale ? 'filled' : 'text'} icon="restart_alt" onClick={() => location.reload()}>Recargar la página</Button>
        </div>
      </div>
    )
  }
}
