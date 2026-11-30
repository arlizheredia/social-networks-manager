/**
 * Configuración común de las pruebas: el modo ligero «automático» depende del equipo (núcleos y memoria) y en las
 * máquinas de integración continua (GitHub) se activaría y cambiaría el comportamiento probado (p. ej. la IA
 * automática). Las pruebas parten del modo ligero desactivado; las del modo ligero lo cambian ellas mismas.
 */
import { useSettings } from '@/store/settings'
useSettings.setState({ lite: 'off' })
