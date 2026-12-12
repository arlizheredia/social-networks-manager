/**
 * IA de la app: una sola instalación local, gratuita y sin claves, compartida por todos los módulos. Dos niveles:
 *  - «Ligera» (≈ 620 MB, cualquier ordenador): multilingual-e5-small (búsqueda por significado) + Qwen2.5 0.5B (redacción).
 *  - «Recomendada» (≈ 1,6 GB; mejor con tarjeta gráfica): EmbeddingGemma 300M + Qwen3 1.7B, bastante mejores entendiendo
 *    preguntas, buscando y redactando en español.
 * Se elige cuál usar; si el elegido no está instalado se usa el otro, así que la app nunca se queda sin IA. Los modelos se
 * guardan en la caché del navegador («transformers-cache») con la dirección de su descarga normal.
 */
import { isLite } from '@/store/settings'
import { create } from 'zustand'
import { getMany, setMany } from 'idb-keyval'
import { createStore } from '@/lib/idbStore'

/**
 * EmbeddingGemma a la escala de e5 (estimada a partir de los rangos típicos de cada modelo: sin relación, e5 ≈ 0,78 y
 * EmbeddingGemma ≈ 0,4; muy parecidos, e5 ≈ 0,9 y EmbeddingGemma ≈ 0,7). Si la búsqueda por significado resulta
 * demasiado amplia o estricta con la IA recomendada, se ajusta aquí.
 */
const CALIB_GEMMA: [number, number] = [0.62, 0.4]
const LIB = (v: string) => 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@' + v
export type AITier = 'ligera' | 'recomendada'
export interface AIModel { id: string; name: string; role: 'Búsqueda por significado' | 'Redacción'; mb: number }
export interface TierDef {
  id: AITier; name: string; desc: string
  /** Versión de Transformers.js (la ligera conserva la de siempre; la recomendada necesita una más reciente). */
  lib: string
  sem: AIModel & {
    dtype: string
    /** Prefijos de la consulta y de los textos que espera el modelo. */
    query: string; passage: string
    /** El modelo da el vector final («sentence_embedding», con sus capas de proyección) en vez de promediar las palabras. */
    pooled: boolean
    /** Escala común de parecido: la de e5 (los umbrales de la app están ajustados a ella). parecido ≈ a + b·coseno. */
    calib: [number, number]
  }
  llm: AIModel & { gpu: string; cpu: string; mbCpu: number; /** Qwen3: sin el modo de razonamiento («/no_think») */ noThink?: boolean }
}
export const AI_TIERS: Record<AITier, TierDef> = {
  ligera: {
    id: 'ligera', name: 'Ligera', desc: 'Funciona en cualquier ordenador, también sin tarjeta gráfica.', lib: LIB('3.5.1'),
    sem: { id: 'Xenova/multilingual-e5-small', name: 'multilingual-e5-small', role: 'Búsqueda por significado', mb: 120, dtype: 'q8', query: 'query: ', passage: 'passage: ', pooled: false, calib: [0, 1] },
    llm: { id: 'onnx-community/Qwen2.5-0.5B-Instruct', name: 'Qwen2.5-0.5B-Instruct', role: 'Redacción', mb: 510, mbCpu: 510, gpu: 'q4f16', cpu: 'q8' },
  },
  recomendada: {
    id: 'recomendada', name: 'Recomendada', desc: 'Entiende mejor las preguntas, busca con más precisión y redacta mejor. Va fluida con tarjeta gráfica; sin ella, lenta.', lib: LIB('3.8.1'),
    sem: { id: 'onnx-community/embeddinggemma-300m-ONNX', name: 'EmbeddingGemma-300M', role: 'Búsqueda por significado', mb: 200, dtype: 'q4', query: 'task: search result | query: ', passage: 'title: none | text: ', pooled: true, calib: CALIB_GEMMA },
    llm: { id: 'onnx-community/Qwen3-1.7B-ONNX', name: 'Qwen3-1.7B', role: 'Redacción', mb: 1430, mbCpu: 1740, gpu: 'q4f16', cpu: 'q8', noThink: true },
  },
}
const TIER_IDS = Object.keys(AI_TIERS) as AITier[]
const ALL_MODELS = TIER_IDS.flatMap((t) => [AI_TIERS[t].sem, AI_TIERS[t].llm])
const modelLabel = (id: string) => { const m = ALL_MODELS.find((x) => x.id === id); return m ? `${m.name} (${m.role.toLowerCase()})` : id }
const tierOfModel = (id: string) => TIER_IDS.find((t) => AI_TIERS[t].sem.id === id || AI_TIERS[t].llm.id === id)
const CACHE = 'transformers-cache'
const HF_BASE = 'https://huggingface.co/'
const hfUrl = (model: string, file: string) => HF_BASE + model + '/resolve/main/' + file
export const AI_PACK = {
  name: (t: AITier) => (t === 'ligera' ? 'snm-ia-pack.zip' : 'snm-ia-pack-recomendada.zip'),
  manifest: 'sca-ia.json',
  /** Paquete publicado (solo el de la IA ligera): el de la recomendada se exporta desde un equipo que ya la tenga. */
  url: 'https://github.com/arlizheredia/social-comments-analyzer/releases/latest/download/sca-ia-pack.zip',
}
/** Tamaño de un nivel en MB (con o sin tarjeta gráfica). */
export const tierMb = (t: AITier, gpu = true) => AI_TIERS[t].sem.mb + (gpu ? AI_TIERS[t].llm.mb : AI_TIERS[t].llm.mbCpu)
const TIER_KEY = 'snm.ai.tier'
const wantedTier = (): AITier => { try { const v = localStorage.getItem(TIER_KEY); return v === 'ligera' || v === 'recomendada' ? v : 'recomendada' } catch { return 'recomendada' } }
const ONNX_DTYPE: Record<string, string> = {
  'model.onnx': 'fp32', 'model_fp16.onnx': 'fp16', 'model_q4.onnx': 'q4', 'model_q4f16.onnx': 'q4f16',
  'model_quantized.onnx': 'q8', 'model_int8.onnx': 'int8', 'model_uint8.onnx': 'uint8', 'model_bnb4.onnx': 'bnb4',
}

export interface AIState {
  checked: boolean
  /** Nivel elegido por el usuario y nivel en uso (el elegido si está instalado; si no, el otro que lo esté). */
  want: AITier
  tier: AITier
  /** Niveles instalados en este navegador. */
  have: Record<AITier, boolean>
  /** No se pudo comprobar si los modelos están (el almacenamiento del navegador dio error): no significa que falten. */
  scanFailed?: boolean
  /** El nivel en uso está instalado (la IA se puede usar). */
  installed: boolean
  busy: boolean
  mode: '' | 'net' | 'file'
  pct: number
  mb: [number, number]
  step: string
  error: string
  /** Tarea en curso (redactar, buscar…) para mostrar el progreso. */
  task: { label: string; pct: number | null } | null
}
export const useAI = create<AIState>(() => ({ checked: false, want: wantedTier(), tier: wantedTier(), have: { ligera: false, recomendada: false }, installed: false, busy: false, mode: '', pct: 0, mb: [0, 0], step: '', error: '', task: null }))
const setAI = useAI.setState

/** Formatos (dtype) de cada modelo que hay en la caché. */
const types: Record<string, string[]> = {}
/** Nivel en uso: el elegido si está instalado; si no, el otro que lo esté (la app nunca se queda sin IA). */
const pickTier = (want: AITier, have: Record<AITier, boolean>): AITier => (have[want] ? want : TIER_IDS.find((t) => have[t]) ?? want)
export const tierDef = () => AI_TIERS[useAI.getState().tier]

/** Un nivel está instalado si en la caché están tokenizer.json, config.json y algún modelo ONNX de cada uno de sus modelos. */
export async function scanCache() {
  try {
    const urls = (await (await caches.open(CACHE)).keys()).map((r) => decodeURIComponent(r.url))
    const has = (m: string, re: RegExp) => urls.some((u) => u.includes('/' + m + '/') && re.test(u))
    const t = (m: string) => [...new Set(urls.filter((u) => u.includes('/' + m + '/'))
      .map((u) => (u.match(/\/onnx\/(model[a-z0-9_]*\.onnx)(\?|$)/) || [])[1]).filter((f) => f && ONNX_DTYPE[f]).map((f) => ONNX_DTYPE[f]))]
    const base = (m: string) => has(m, /\/tokenizer\.json(\?|$)/) && has(m, /\/config\.json(\?|$)/)
    for (const m of ALL_MODELS) types[m.id] = t(m.id)
    const ok = (m: AIModel) => base(m.id) && types[m.id].length > 0
    const have = Object.fromEntries(TIER_IDS.map((x) => [x, ok(AI_TIERS[x].sem) && ok(AI_TIERS[x].llm)])) as Record<AITier, boolean>
    const want = wantedTier(), tier = pickTier(want, have)
    setAI({ checked: true, have, want, tier, installed: have[tier], scanFailed: false })
    return have[tier]
  } catch (e) {
    console.error('[Social Networks Manager] No se pudo comprobar la IA en el almacenamiento del navegador:', e)
    setAI({ checked: true, scanFailed: true })
    return useAI.getState().installed
  }
}

/** Elige el nivel de IA que se usará (si no está instalado, se sigue usando el otro hasta instalarlo). */
export async function chooseTier(t: AITier) {
  try { localStorage.setItem(TIER_KEY, t) } catch { /* */ }
  setAI({ want: t })
  await scanCache()
}

/* ---------- Motor en segundo plano ---------- */
interface Pending { res: (v: unknown) => void; rej: (e: Error) => void; onProgress?: (p: ProgressEv) => void; onStep?: (a: number, b: number) => void }
interface ProgressEv { status: string; file: string; loaded: number; total: number }
const W = { w: null as Worker | null, lib: '', seq: 0, pend: new Map<number, Pending>() }
const loaded = { llm: false, sem: false }

/** El motor carga Transformers.js una vez: si el nivel en uso necesita otra versión, se abre un motor nuevo. */
function worker(lib: string) {
  if (W.w && W.lib !== lib && !W.pend.size) { try { W.w.terminate() } catch { /* */ } W.w = null; loaded.llm = loaded.sem = false }
  if (W.w) return W.w
  W.lib = lib
  W.w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  W.w.onmessage = (e) => {
    const m = e.data, hd = W.pend.get(m.id)
    if (!hd) return
    if (m.type === 'progress') hd.onProgress?.(m.p)
    else if (m.type === 'step') hd.onStep?.(m.a, m.b)
    else { W.pend.delete(m.id); m.type === 'done' ? hd.res(m.result) : hd.rej(new Error(m.error)) }
  }
  W.w.onerror = (e) => {
    const err = Object.assign(new Error('El motor de IA se detuvo' + (e.message ? ': ' + e.message : ' (posible falta de memoria)')), { workerCrash: true })
    try { W.w?.terminate() } catch { /* */ }
    for (const hd of W.pend.values()) hd.rej(err)
    W.pend.clear(); W.w = null; loaded.llm = loaded.sem = false
  }
  return W.w
}

/**
 * Memoria: el modelo de IA ocupa cientos de MB mientras el motor está abierto. Cuando lleva un rato sin trabajo (3 min;
 * 40 s en modo ligero) se cierra y la memoria se libera; la siguiente tarea lo vuelve a abrir desde la caché del
 * navegador (unos segundos, sin descargar nada).
 */
let idleTimer: ReturnType<typeof setTimeout> | undefined
function releaseWhenIdle() {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => {
    if (W.pend.size || !W.w) return
    try { W.w.terminate() } catch { /* */ }
    W.w = null; loaded.llm = loaded.sem = false
  }, isLite() ? 40_000 : 180_000)
}

/** Para el motor (si una tarea se atasca): se cierra y las tareas en curso fallan; la siguiente lo vuelve a abrir. */
/** Si la IA se atascó con la tarjeta gráfica (WebGPU), en el resto de la sesión usa el procesador (más lento, estable). */
let gpuStuck = false
function stopEngine(reason: string) {
  gpuStuck = true
  try { W.w?.terminate() } catch { /* */ }
  W.w = null; loaded.llm = loaded.sem = false
  const err = Object.assign(new Error(reason), { name: 'TimeoutError' })
  for (const hd of W.pend.values()) hd.rej(err)
  W.pend.clear()
}

function call<T>(msg: Record<string, unknown>, opts: { onProgress?: Pending['onProgress']; onStep?: Pending['onStep']; signal?: AbortSignal; /** tiempo máximo: si se pasa, se para el motor */ timeoutMs?: number } = {}) {
  clearTimeout(idleTimer)
  const lib = (msg.lib as string) || tierDef().lib
  const w = worker(lib)
  return new Promise<T>((res0, rej0) => {
    let limit: ReturnType<typeof setTimeout> | undefined
    const res = (v: T) => { clearTimeout(limit); res0(v); if (!W.pend.size) releaseWhenIdle() }
    const rej = (e: unknown) => { clearTimeout(limit); rej0(e); if (!W.pend.size) releaseWhenIdle() }
    // una redacción que no termina (el motor atascado, p. ej. con WebGPU) no puede dejar el proceso esperando para siempre
    if (opts.timeoutMs) limit = setTimeout(() => stopEngine('La IA tardó demasiado y se detuvo.'), opts.timeoutMs)
    const id = ++W.seq
    W.pend.set(id, { res: res as (v: unknown) => void, rej, onProgress: opts.onProgress, onStep: opts.onStep })
    opts.signal?.addEventListener('abort', () => { if (W.pend.delete(id)) { w.postMessage({ type: 'skip', id }); rej(Object.assign(new Error('Cancelado'), { name: 'AbortError' })) } }, { once: true })
    w.postMessage({ ...msg, id, lib })
  })
}

/** Ejecuta una tarea recuperándose de caídas del motor (casi siempre por falta de memoria). */
async function run<T>(msg: Record<string, unknown>, opts: Parameters<typeof call>[1] = {}, max = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try { return await call<T>(msg, opts) } catch (e) {
      if (!(e as { workerCrash?: boolean }).workerCrash) throw e
      if (attempt >= max) throw new Error('La IA se quedó sin memoria en este equipo. Cierra otras pestañas o programas y vuelve a intentarlo.')
      await new Promise((r) => setTimeout(r, 1500 * attempt))
    }
  }
}

async function llmTries(t: TierDef = tierDef()) {
  let device = 'wasm'
  try { const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu; if (!gpuStuck && gpu && (await gpu.requestAdapter())) device = 'webgpu' } catch { /* */ }
  if (!useAI.getState().checked) await scanCache()
  const have = types[t.llm.id] || []
  const pref = device === 'webgpu' ? ['q4f16', 'q4', 'fp16', 'q8', 'int8', 'uint8', 'bnb4', 'fp32'] : ['q4', 'q8', 'int8', 'uint8', 'bnb4', 'q4f16', 'fp32', 'fp16']
  const cached = pref.filter((d) => have.includes(d))
  const tries = [...cached.map((d) => ({ dtype: d, device: device === 'webgpu' && /f16/.test(d) ? 'webgpu' : device })), ...(cached.length ? [] : [{ dtype: device === 'webgpu' ? t.llm.gpu : t.llm.cpu, device }])]
  if (device === 'webgpu') tries.push(...cached.filter((d) => !/f16/.test(d)).map((d) => ({ dtype: d, device: 'wasm' })))
  if (!tries.some((x) => x.dtype === t.llm.cpu && x.device === 'wasm')) tries.push({ dtype: t.llm.cpu, device: 'wasm' })
  return tries
}
/** EmbeddingGemma no admite fp16: se usa su formato (q4) o el que haya en la caché. */
const semTries = (t: TierDef = tierDef()) => { const have = types[t.sem.id] || []; return [{ dtype: have.includes(t.sem.dtype) ? t.sem.dtype : have.find((d) => !/f16/.test(d)) || t.sem.dtype }] }
/** ¿Hay tarjeta gráfica utilizable (WebGPU)? (para el tamaño de la descarga y el aviso de la IA recomendada) */
export async function hasGpu() {
  try { const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu; return !!(gpu && (await gpu.requestAdapter())) } catch { return false }
}

function progressAgg(onPct: (a: number, b: number) => void) {
  const files: Record<string, [number, number]> = {}
  return (p: ProgressEv) => {
    if (p.status !== 'progress' || !p.total) return
    files[p.file] = [p.loaded, p.total]
    const a = Object.values(files).reduce((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0])
    onPct(a[0], a[1])
  }
}

/* ---------- Instalación ---------- */
/** Instala un nivel de IA desde Internet y lo deja elegido. */
export async function installFromInternet(tier: AITier = useAI.getState().want) {
  const st = useAI.getState()
  if (st.busy) return
  if (!navigator.onLine) throw new Error('Sin conexión: conéctate a Internet para instalar la IA.')
  const t = AI_TIERS[tier]
  setAI({ busy: true, mode: 'net', pct: 0, error: '', step: 'Preparando la descarga…', mb: [0, 0] })
  try {
    await scanCache()
    if (!useAI.getState().have[tier]) {
      try { await navigator.storage?.persist?.() } catch { /* */ }
      const gpu = await hasGpu()
      const semB = t.sem.mb * 1e6, llmB = (gpu ? t.llm.mb : t.llm.mbCpu) * 1e6, total = semB + llmB
      const upd = (done: number) => setAI({ pct: Math.min(99, Math.floor((done / total) * 100)), mb: [done / 1e6, total / 1e6] })
      setAI({ step: `Descargando ${modelLabel(t.sem.id)}` })
      await run({ type: 'load', kind: 'sem', model: t.sem.id, task: 'feature-extraction', tries: semTries(t), lib: t.lib }, { onProgress: progressAgg((a, b) => upd((a / b) * semB)) })
      setAI({ step: `Descargando ${modelLabel(t.llm.id)}` })
      await run({ type: 'load', kind: 'llm', model: t.llm.id, task: 'text-generation', tries: await llmTries(t), lib: t.lib }, { onProgress: progressAgg((a, b) => upd(semB + (a / b) * llmB)) })
      loaded.llm = loaded.sem = false
    }
    await chooseTier(tier)
    if (!useAI.getState().have[tier]) throw new Error('La descarga terminó, pero faltan archivos de los modelos. Vuelve a intentarlo.')
    setAI({ pct: 100 })
  } catch (e) {
    setAI({ error: (e as Error).message || String(e) })
    throw e
  } finally {
    setAI({ busy: false, mode: '', step: '' })
  }
}

/** Lee el índice de un ZIP sin compresión sin cargarlo entero en memoria. */
async function zipEntries(file: Blob) {
  const tailLen = Math.min(file.size, 66000)
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer())
  let eocd = -1
  for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('El archivo no es un paquete de IA válido.')
  const n = tail.getUint16(eocd + 10, true), cdSize = tail.getUint32(eocd + 12, true), cdOff = tail.getUint32(eocd + 16, true)
  const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer()), dec = new TextDecoder()
  const out: { method: number; size: number; lho: number; name: string; start: number }[] = []
  let q = 0
  for (let i = 0; i < n; i++) {
    if (cd.getUint32(q, true) !== 0x02014b50) throw new Error('El paquete de IA está dañado.')
    const nl = cd.getUint16(q + 28, true), xl = cd.getUint16(q + 30, true), cl = cd.getUint16(q + 32, true)
    out.push({ method: cd.getUint16(q + 10, true), size: cd.getUint32(q + 24, true), lho: cd.getUint32(q + 42, true), name: dec.decode(new Uint8Array(cd.buffer, q + 46, nl)), start: 0 })
    q += 46 + nl + xl + cl
  }
  for (const e of out) {
    const lh = new DataView(await file.slice(e.lho, e.lho + 30).arrayBuffer())
    if (lh.getUint32(0, true) !== 0x04034b50) throw new Error('El paquete de IA está dañado.')
    e.start = e.lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true)
  }
  return out
}

/** Instala desde el paquete .zip (sin Internet): copia cada archivo a la caché con la dirección de la descarga normal. */
export async function installFromFile(file: File) {
  if (useAI.getState().busy) return
  setAI({ busy: true, mode: 'file', pct: 0, error: '', step: 'Leyendo el paquete', mb: [0, file.size / 1e6] })
  try {
    const ents = await zipEntries(file)
    const me = ents.find((e) => e.name === AI_PACK.manifest)
    if (!me) throw new Error('El archivo no es un paquete de IA.')
    const man = JSON.parse(await file.slice(me.start, me.start + me.size).text())
    const all = ((man.files || []) as { model: string; file: string; path: string; size?: number }[]).filter((f) => f?.model && f.file)
    // niveles completos que trae el paquete (el de siempre, el recomendado o los dos)
    const tiers = TIER_IDS.filter((t) => [AI_TIERS[t].sem.id, AI_TIERS[t].llm.id].every((m) => all.some((f) => f.model === m && /\.onnx$/.test(f.file))))
    if (!tiers.length) throw new Error('El paquete no contiene los modelos que usa esta versión de la app.')
    const files = all.filter((f) => tiers.includes(tierOfModel(f.model)!))
    try { await navigator.storage?.persist?.() } catch { /* */ }
    const cache = await caches.open(CACHE), total = files.reduce((s, f) => s + (f.size || 0), 0)
    let done = 0
    for (const f of files) {
      const e = ents.find((x) => x.name === f.path)
      if (!e || e.method !== 0 || (f.size != null && e.size !== f.size)) throw new Error('El paquete de IA está incompleto o dañado (' + f.path + ').')
      setAI({ step: `Copiando ${modelLabel(f.model)}` })
      await cache.put(hfUrl(f.model, f.file), new Response(file.slice(e.start, e.start + e.size), {
        headers: { 'content-type': /\.json$/.test(f.file) ? 'application/json' : 'application/octet-stream', 'content-length': String(e.size) },
      }))
      done += e.size
      setAI({ pct: Math.min(99, Math.floor((done / Math.max(1, total)) * 100)), mb: [done / 1e6, total / 1e6] })
    }
    await chooseTier(tiers.includes('recomendada') ? 'recomendada' : tiers[0])
    if (!useAI.getState().installed) throw new Error('El paquete se copió, pero faltan archivos de los modelos.')
    setAI({ pct: 100 })
  } catch (e) {
    setAI({ error: (e as Error).message || String(e) })
    throw e
  } finally {
    setAI({ busy: false, mode: '', step: '' })
  }
}

/**
 * Instala desde una carpeta local: el paquete de IA descomprimido o las carpetas de los modelos descargadas
 * de Hugging Face (p. ej. «Qwen2.5-0.5B-Instruct/» y «multilingual-e5-small/», en cualquier subcarpeta).
 * Cada archivo se copia a la caché con la dirección de la descarga normal.
 */
export function modelFilesInFolder(files: File[]) {
  const out: { model: string; file: string; blob: File }[] = []
  for (const f of files) {
    const parts = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).split('/').filter(Boolean)
    for (const model of ALL_MODELS.map((m) => m.id)) {
      const leaf = model.split('/')[1].toLowerCase()
      const i = parts.findIndex((p) => p.toLowerCase() === leaf)
      if (i < 0) continue
      const file = parts.slice(i + 1).join('/')
      // solo los archivos que usa Transformers.js (configuración, tokenizador y modelos ONNX)
      if (file && /\.(json|txt|model|onnx|onnx_data)$/i.test(file) && !/^\.|\/\./.test(file)) out.push({ model, file, blob: f })
      break
    }
  }
  return out
}

export async function installFromFolder(files: File[]) {
  if (useAI.getState().busy) return
  const found = modelFilesInFolder(files)
  const has = (m: string, re: RegExp) => found.some((x) => x.model === m && re.test(x.file))
  const full = (m: string) => has(m, /(^|\/)config\.json$/) && has(m, /(^|\/)tokenizer\.json$/) && has(m, /^onnx\/model[a-z0-9_]*\.onnx$/)
  const tiers = TIER_IDS.filter((t) => full(AI_TIERS[t].sem.id) && full(AI_TIERS[t].llm.id))
  if (!tiers.length) {
    const want = AI_TIERS[useAI.getState().want], missing = [want.sem.id, want.llm.id].filter((m) => !full(m))
    throw new Error(`La carpeta no contiene ${missing.map((m) => '«' + m.split('/')[1] + '»').join(' ni ')} completo (config.json, tokenizer.json y onnx/model*.onnx).`)
  }
  const list = found.filter((x) => tiers.includes(tierOfModel(x.model)!))
  setAI({ busy: true, mode: 'file', pct: 0, error: '', step: 'Leyendo la carpeta', mb: [0, 0] })
  try {
    try { await navigator.storage?.persist?.() } catch { /* */ }
    const cache = await caches.open(CACHE), total = list.reduce((a, x) => a + x.blob.size, 0)
    let done = 0
    for (const x of list) {
      setAI({ step: `Copiando ${modelLabel(x.model)}` })
      await cache.put(hfUrl(x.model, x.file), new Response(x.blob, {
        headers: { 'content-type': /\.json$/.test(x.file) ? 'application/json' : 'application/octet-stream', 'content-length': String(x.blob.size) },
      }))
      done += x.blob.size
      setAI({ pct: Math.min(99, Math.floor((done / Math.max(1, total)) * 100)), mb: [done / 1e6, total / 1e6] })
    }
    await chooseTier(tiers.includes('recomendada') ? 'recomendada' : tiers[0])
    if (!useAI.getState().installed) throw new Error('Los archivos se copiaron, pero faltan partes de los modelos.')
    setAI({ pct: 100 })
  } catch (e) {
    setAI({ error: (e as Error).message || String(e) })
    throw e
  } finally {
    setAI({ busy: false, mode: '', step: '' })
  }
}

let CRC_T: Uint32Array | null = null
function crc32(crc: number, u8: Uint8Array) {
  if (!CRC_T) { CRC_T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0 } }
  let c = (crc ^ 0xffffffff) >>> 0
  for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Crea el paquete con los modelos del nivel en uso para instalarlos en otro equipo sin descargar nada. */
export async function exportPack(onProgress?: (x: number) => void, tier: AITier = useAI.getState().tier): Promise<Blob> {
  await scanCache()
  if (!useAI.getState().have[tier]) throw new Error('Esa IA no está instalada en este navegador.')
  const cache = await caches.open(CACHE)
  const entries: { model: string; file: string; path: string; blob: Blob; crc: number }[] = []
  for (const r of await cache.keys()) {
    const u = decodeURIComponent(r.url).split('?')[0]
    for (const m of [AI_TIERS[tier].sem.id, AI_TIERS[tier].llm.id]) {
      const pre = HF_BASE + m + '/resolve/main/'
      if (u.startsWith(pre)) { const blob = await (await cache.match(r))!.blob(); entries.push({ model: m, file: u.slice(pre.length), path: m + '/' + u.slice(pre.length), blob, crc: 0 }) }
    }
  }
  const total = entries.reduce((s, e) => s + e.blob.size, 0)
  let doneB = 0
  for (const e of entries) {
    for (let o = 0; o < e.blob.size; o += 8 << 20) {
      e.crc = crc32(e.crc, new Uint8Array(await e.blob.slice(o, o + (8 << 20)).arrayBuffer()))
      doneB += Math.min(8 << 20, e.blob.size - o); onProgress?.(doneB / total)
      await new Promise((r) => setTimeout(r))
    }
  }
  const man = { app: 'Social Networks Manager', kind: 'sca-ia-pack', version: 1, tier, created: new Date().toISOString(), files: entries.map((e) => ({ model: e.model, file: e.file, path: e.path, size: e.blob.size })) }
  const manBytes = new TextEncoder().encode(JSON.stringify(man, null, 2))
  const items = [{ path: AI_PACK.manifest, blob: new Blob([manBytes]), crc: crc32(0, manBytes) }, ...entries]
  const enc = new TextEncoder(), parts: BlobPart[] = [], cds: BlobPart[] = []
  let off = 0, cdSize = 0
  for (const it of items) {
    const name = enc.encode(it.path), size = it.blob.size
    const lh = new DataView(new ArrayBuffer(30))
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true)
    lh.setUint32(14, it.crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, name.length, true)
    parts.push(lh.buffer, name, it.blob)
    const ch = new DataView(new ArrayBuffer(46))
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true)
    ch.setUint32(16, it.crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true)
    cds.push(ch.buffer, name)
    cdSize += 46 + name.length
    off += 30 + name.length + size
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, items.length, true); end.setUint16(10, items.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, off, true)
  return new Blob([...parts, ...cds, end.buffer], { type: 'application/zip' })
}

/** Desinstala un nivel (por defecto, el que está en uso); si queda el otro, la app pasa a usarlo. */
export async function uninstall(tier: AITier = useAI.getState().tier) {
  const ids = [AI_TIERS[tier].sem.id, AI_TIERS[tier].llm.id]
  try {
    const cache = await caches.open(CACHE)
    await Promise.all((await cache.keys()).filter((r) => ids.some((m) => decodeURIComponent(r.url).includes('/' + m + '/'))).map((r) => cache.delete(r)))
  } catch { /* */ }
  W.w?.terminate(); W.w = null; loaded.llm = loaded.sem = false
  setAI({ pct: 0 })
  await scanCache()
}

/* ---------- Uso ---------- */
export class AINotInstalled extends Error { constructor() { super('Primero instala la IA de la app (Ajustes › IA de la app).') } }
/**
 * ¿Puede la IA trabajar sola en los procesos automáticos (resúmenes, clasificar competidores e influencers…)?
 * En modo ligero (equipos de pocas prestaciones) solo trabaja cuando el usuario la pide.
 */
export const aiAuto = () => useAI.getState().installed && !isLite()
const ensure = () => { if (!useAI.getState().installed) throw new AINotInstalled() }

/** Redacta con el modelo de lenguaje. onProgress recibe 0..1 */
export async function generate(system: string, user: string, opts: { signal?: AbortSignal; onProgress?: (x: number) => void; maxTokens?: number; temperature?: number; /** tiempo máximo (por defecto 2 min; 3 min en modo ligero) */ timeoutMs?: number } = {}) {
  ensure()
  const t = tierDef()
  const MAX = opts.maxTokens ?? 420
  // Qwen3 razona antes de responder si no se le dice «/no_think»: aquí solo se quiere la respuesta (más rápida)
  const out = await run<string>({
    type: 'gen', model: t.llm.id, tries: await llmTries(t),
    messages: [{ role: 'system', content: system }, { role: 'user', content: t.llm.noThink ? user + ' /no_think' : user }],
    opts: { max_new_tokens: MAX + (t.llm.noThink ? 8 : 0), do_sample: true, temperature: opts.temperature ?? 0.7, top_p: 0.9, repetition_penalty: 1.1 },
  }, { signal: opts.signal, onStep: (a, b) => opts.onProgress?.(Math.min(0.97, a / b)), timeoutMs: opts.timeoutMs ?? ((isLite() ? 180_000 : 120_000) * (t.id === 'recomendada' ? 1.5 : 1)) })
  return stripThink(out)
}
/** Quita el razonamiento («<think>…</think>») que algunos modelos escriben antes de la respuesta. */
export const stripThink = (s: string) => String(s || '').replace(/<think>[\s\S]*?<\/think>\s*/g, '').replace(/^[\s\S]*<\/think>\s*/, '').replace(/<think>[\s\S]*$/, '').trim()

/* Caché persistente de vectores: repetir una búsqueda o un informe no repite el cálculo */
let embStore_: ReturnType<typeof createStore> | null = null
const embStore = () => (embStore_ ||= createStore('snm-emb', 'v'))
const memo = new Map<string, Float32Array>()
/** Vectores en memoria: como mucho unos pocos miles (los más recientes); el resto sigue en la caché del navegador. */
const memoSet = (k: string, v: Float32Array) => {
  memo.set(k, v)
  const max = isLite() ? 800 : 4000
  if (memo.size > max) { let n = memo.size - max; for (const key of memo.keys()) { memo.delete(key); if (--n <= 0) break } }
}

/**
 * Vectores normalizados con el modelo de búsqueda del nivel en uso (cada modelo con sus prefijos de consulta y texto).
 * Para compararlos usa `sim` (misma escala con cualquier modelo), no el producto escalar.
 */
export async function embed(texts: string[], kind: 'query' | 'passage', onProg?: (a: number, b: number) => void): Promise<Float32Array[]> {
  ensure()
  const sem = tierDef().sem
  const out: Float32Array[] = new Array(texts.length)
  // (los vectores de un modelo no valen para otro: la clave lleva el modelo)
  const mk = (t: string) => sem.id + '|' + kind + '|' + t
  let todo: number[] = []
  texts.forEach((t, i) => { const v = memo.get(mk(t)); if (v) out[i] = v; else todo.push(i) })
  const pk = (j: number) => sem.id + '|' + kind + '|' + texts[j].slice(0, 512)
  if (todo.length) {
    const got = await getMany<Float32Array | undefined>(todo.map(pk), embStore()).catch(() => [])
    todo = todo.filter((j, n) => { const v = got[n]; if (v?.length) { out[j] = v; memoSet(mk(texts[j]), v); return false } return true })
  }
  if (!todo.length) { onProg?.(texts.length, texts.length); return out }
  const done = texts.length - todo.length
  const pre = kind === 'query' ? sem.query : sem.passage
  const vs = await run<number[][]>({ type: 'embed', model: sem.id, tries: semTries(), pooled: sem.pooled, texts: todo.map((j) => pre + texts[j].slice(0, 512)) },
    { onStep: (a) => onProg?.(done + a, texts.length) }, 2)
  const save: [string, Float32Array][] = []
  todo.forEach((j, n) => { const f = Float32Array.from(vs[n]); out[j] = f; memoSet(mk(texts[j]), f); save.push([pk(j), f]) })
  setMany(save, embStore()).catch(() => {})
  return out
}

export const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s }
/**
 * Parecido entre dos vectores en una escala común (la de multilingual-e5-small, a la que están ajustados los umbrales
 * de la app: 0,84 «se parece», 0,86 «es lo mismo»…), sea cual sea el modelo de búsqueda en uso.
 */
export const sim = (a: Float32Array, b: Float32Array) => { const [k0, k1] = tierDef().sem.calib; return k0 + k1 * dot(a, b) }

/** Ejecuta una tarea de IA mostrando su progreso en el indicador global. */
export async function withTask<T>(label: string, fn: (progress: (x: number | null) => void) => Promise<T>): Promise<T> {
  setAI({ task: { label, pct: null } })
  try { return await fn((x) => setAI({ task: { label, pct: x == null ? null : Math.round(x * 100) } })) } finally { setAI({ task: null }) }
}

/** Extrae JSON de la respuesta del modelo (tolera texto alrededor y bloques ```). */
export function parseJsonLoose<T = unknown>(txt: string): T | null {
  const s = String(txt).replace(/^```\w*\n?|```$/g, '').trim()
  const m = s.match(/\{[\s\S]*\}|\[[\s\S]*\]/)
  try { return JSON.parse(m ? m[0] : s) as T } catch { return null }
}
