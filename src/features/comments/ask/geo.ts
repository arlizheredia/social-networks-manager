/**
 * Provincias y municipios de Cuba que nombra un comentario («¿llegan a Holguín?», «yo en Bayamo», «soy santiaguera»).
 * Las cinco provincias del oriente se reconocen también por sus municipios; las demás, por su nombre y su gentilicio.
 */
import { MUNICIPALITIES, PROVINCE_ALIASES, type Province } from '@/features/competition/data'
import { normL } from '../text'

/** Las provincias de Cuba, de occidente a oriente (las cinco del oriente son las que atiende la marca). */
export const CUBA_PROVINCES = ['Pinar del Río', 'Artemisa', 'La Habana', 'Mayabeque', 'Matanzas', 'Cienfuegos', 'Villa Clara', 'Sancti Spíritus', 'Ciego de Ávila', 'Camagüey',
  'Las Tunas', 'Holguín', 'Granma', 'Santiago de Cuba', 'Guantánamo', 'Isla de la Juventud'] as const
export type CubaProvince = (typeof CUBA_PROVINCES)[number]

/** Nombres, abreviaturas y gentilicios (ya en minúsculas y sin tildes). */
const NAMES: Record<CubaProvince, string[]> = {
  'Pinar del Río': ['pinar del rio', 'pinar', 'pinareno', 'pinarena', 'pinarenos'],
  Artemisa: ['artemisa', 'artemiseno', 'artemisena'],
  'La Habana': ['la habana', 'habana', 'havana', 'habanero', 'habanera', 'habaneros'],
  Mayabeque: ['mayabeque'],
  Matanzas: ['matanzas', 'matancero', 'matancera', 'matanceros'],
  Cienfuegos: ['cienfuegos', 'cienfueguero', 'cienfueguera'],
  'Villa Clara': ['villa clara', 'santa clara', 'villaclareno', 'villaclarena'],
  'Sancti Spíritus': ['sancti spiritus', 'spiritus', 'espirituano', 'espirituana'],
  'Ciego de Ávila': ['ciego de avila', 'avileno', 'avilena'],
  Camagüey: ['camaguey', 'camagueyano', 'camagueyana', 'camagueyanos'],
  'Las Tunas': ['tunero', 'tunera', 'tuneros'],
  Holguín: ['holguinero', 'holguinera', 'holguineros'],
  Granma: ['granmense', 'bayames', 'bayamesa', 'manzanillero', 'manzanillera'],
  'Santiago de Cuba': ['santiaguero', 'santiaguera', 'santiagueros'],
  Guantánamo: ['guantanamero', 'guantanamera', 'guantanameros', 'baracoense'],
  'Isla de la Juventud': ['isla de la juventud', 'isla de pinos', 'nueva gerona', 'pinero', 'pinera'],
}
/** Municipios que también son palabras corrientes o nombres de otros sitios: solo con «en …», «de …», «a …». */
const AMBIG = new Set(['colombia', 'mella', 'yara', 'guisa', 'moa', 'cueto', 'banes', 'antilla', 'guama', 'jobabo', 'amancio', 'pilon', 'songo-la maya', 'el salvador', 'mayari', 'gibara', 'niquero'])

const clean = (s: string) => ' ' + normL(s).replace(/[^a-z0-9ñ]+/g, ' ').trim() + ' '
const k = (s: string) => clean(s).trim()

interface Term { prov: CubaProvince; muni?: string; key: string; ambig: boolean }
const TERMS: Term[] = (() => {
  const out: Term[] = []
  for (const p of CUBA_PROVINCES) {
    for (const n of NAMES[p]) out.push({ prov: p, key: n, ambig: false })
    const east = MUNICIPALITIES[p as Province]
    if (east) {
      for (const a of PROVINCE_ALIASES[p as Province] || []) out.push({ prov: p, key: k(a), ambig: false })
      for (const m of east) { const key = k(m); out.push({ prov: p, muni: m, key, ambig: AMBIG.has(key) || key.length < 5 }) }
    }
  }
  // los nombres largos primero: «santiago de cuba» antes que «santiago», «pinar del rio» antes que «pinar»
  return out.sort((a, b) => b.key.length - a.key.length)
})()

export interface Place { prov: CubaProvince; muni?: string }

/** Provincias (y municipio, si lo dice) que nombra un texto. Cada provincia una sola vez. */
export function placesIn(text: string): Place[] {
  let t = clean(text)
  if (t.length < 4) return []
  const out = new Map<CubaProvince, Place>()
  for (const term of TERMS) {
    const at = t.indexOf(' ' + term.key + ' ')
    if (at < 0) continue
    // un municipio ambiguo cuenta solo si va tras «en», «de», «a», «para», «desde» o «por» («vivo en Moa», «para Banes»)
    if (term.ambig && !/ (en|de|a|para|desde|por|hasta) $/.test(t.slice(0, at + 1))) continue
    const cur = out.get(term.prov)
    if (!cur || (!cur.muni && term.muni)) out.set(term.prov, { prov: term.prov, ...(term.muni ? { muni: term.muni } : {}) })
    // (lo ya reconocido no vuelve a contar como parte de otro nombre: «santiago de cuba» no da también «cuba»)
    t = t.slice(0, at) + ' ' + '_'.repeat(term.key.length) + ' ' + t.slice(at + term.key.length + 2)
  }
  return [...out.values()]
}

/** Las provincias de la pregunta o del texto, en el orden oficial. */
export const provincesIn = (text: string): CubaProvince[] => {
  const got = new Set(placesIn(text).map((p) => p.prov))
  return CUBA_PROVINCES.filter((p) => got.has(p))
}
