/**
 * Automatizaciones propuestas para responder comentarios en Meta. La app las simula y las mide con los comentarios
 * extraídos; no publica ni activa nada en Meta: las aprobadas se configuran allí a mano.
 */
export type AutoStatus = 'propuesta' | 'prueba' | 'aprobada' | 'descartada'
export type AutoPriority = 'Alta' | 'Media' | 'Baja'
/**
 * Dónde se activa. Las de sorteo dependen de las publicaciones marcadas como sorteo y de su fecha de cierre; las de
 * mensajes privados no responden comentarios y por eso no se miden.
 */
export type AutoScope = 'todas' | 'fuera-sorteos' | 'salvo-sorteos-abiertos' | 'sorteos-abiertos' | 'sorteos-cerrados' | 'publicaciones' | 'mensajes'

/** Máximo de palabras clave por automatización (regla del equipo). */
export const MAX_KEYWORDS = 10

export interface Automation {
  id: string
  /** Código de la convención: K24-NN. */
  code: string
  name: string
  priority: AutoPriority
  status: AutoStatus
  purpose: string
  importance: string
  scope: AutoScope
  /** Publicaciones concretas (solo con scope «publicaciones»). */
  postIds?: string[]
  keywords: string[]
  publicReply: string
  privateReply: string
  notes: string
  measure: string
  /** De carácter general (comprar, información, agradecer…): las nuevas se colocan delante de ellas. */
  general?: boolean
  /** inicial: importada de un archivo · usuario: creada a mano · detectada: propuesta a partir de los comentarios */
  origin: 'inicial' | 'usuario' | 'detectada'
  createdAt?: string
  /** Última edición del usuario (sin fecha: tal como vino del archivo). */
  updatedAt?: string
  approvedAt?: string
}

export const SCOPE_TXT: Record<AutoScope, string> = {
  todas: 'En todas las publicaciones',
  'fuera-sorteos': 'En todas, menos en las de sorteo',
  'salvo-sorteos-abiertos': 'En todas, menos en los sorteos abiertos',
  'sorteos-abiertos': 'Solo en sorteos, mientras están abiertos',
  'sorteos-cerrados': 'Solo en sorteos, desde que cierran',
  publicaciones: 'Solo en las publicaciones elegidas',
  mensajes: 'En mensajes privados (no en comentarios)',
}
export const STATUS_TXT: Record<AutoStatus, string> = { propuesta: 'Propuesta', prueba: 'En prueba', aprobada: 'Aprobada', descartada: 'Descartada' }

/** Publicación de sorteo: lo que marca el usuario (si no, se deduce de su nombre y su texto). */
export interface RaffleCfg { on: boolean; /** cuándo cerró (AAAA-MM-DD o con hora) */ closed?: string }
