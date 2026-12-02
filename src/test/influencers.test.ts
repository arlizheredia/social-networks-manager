import { describe, expect, it, vi } from 'vitest'
vi.mock('idb-keyval', () => ({ createStore: () => 's', get: async () => undefined, set: async () => {}, del: async () => {}, entries: async () => [], clear: async () => {}, keys: async () => [], getMany: async () => [], setMany: async () => {} }))
const { profileOf, followersIn, candidatesFromHits, collabCode, suggestCollab, searchInfluencers, useInfluencers, provincesIn, mergeCandidates } = await import('@/features/competition/influencers')
const { compHtml } = await import('@/features/competition/html')

const hit = (url: string, title: string, snippet: string, province?: string) => ({ query: 'q', pos: 0, url, title, snippet, province: province as never })

describe('Influencers · fase 1: candidatos', () => {
  it('reconoce el perfil en enlaces de cada red', () => {
    expect(profileOf('https://www.instagram.com/yulicocina/')).toMatchObject({ network: 'instagram', handle: 'yulicocina' })
    expect(profileOf('https://www.instagram.com/p/Cx1/', 'Yuli Cocina (@yulicocina) • Instagram')).toMatchObject({ handle: 'yulicocina' })
    expect(profileOf('https://www.tiktok.com/@elholguinero/video/123')).toMatchObject({ network: 'tiktok', handle: 'elholguinero' })
    expect(profileOf('https://www.youtube.com/@VlogDesdeBayamo/videos')).toMatchObject({ network: 'youtube', handle: 'VlogDesdeBayamo' })
    expect(profileOf('https://t.me/s/combosholguin')).toMatchObject({ network: 'telegram', handle: 'combosholguin' })
    expect(profileOf('https://www.facebook.com/groups/123')).toBeNull()
    expect(profileOf('https://www.facebook.com/SantiagoEnVivo')).toMatchObject({ network: 'facebook', handle: 'santiagoenvivo' })
  })
  it('lee los seguidores que muestra Google o el perfil', () => {
    expect(followersIn('12K seguidores, 300 seguidos')).toBe(12000)
    expect(followersIn('1,2 M Followers')).toBe(1200000)
    expect(followersIn('3.400 suscriptores')).toBe(3400)
    expect(followersIn('sin datos')).toBeNull()
    expect(provincesIn('Cocinando en Bayamo, soy granmense')).toEqual(['Granma'])
  })
  it('puntúa por tema, provincia, audiencia, relación y riesgo; distingue negocios y medios', () => {
    const list = candidatesFromHits([
      hit('https://www.instagram.com/yulicocina/', 'Yuli Cocina (@yulicocina) • Instagram', 'Recetas cubanas y comida en familia desde Holguín. 25K seguidores', 'Holguín'),
      hit('https://www.tiktok.com/@holguinero.miami', 'El Holguinero en Miami (@holguinero.miami) | TikTok', 'Holguinero en Miami, vlogs de comida y familia. 8.500 Followers', 'Holguín'),
      hit('https://www.instagram.com/combosya/', 'Combos Ya (@combosya)', 'Tienda de combos a Cuba con envíos a Holguín', 'Holguín'),
      hit('https://www.facebook.com/HolguinNoticias', 'Holguín Noticias | Facebook', 'Periódico y noticias de Holguín. 120K me gusta', 'Holguín'),
      hit('https://www.instagram.com/politicocuba/', 'Político (@politicocuba)', 'Contra la dictadura en Holguín, patria y vida. 50K seguidores', 'Holguín'),
    ], { rivals: ['Combos Ya'], brand: 'Kanasta24' })
    const by = Object.fromEntries(list.map((x) => [x.handle, x]))
    expect(by.yulicocina).toMatchObject({ followers: 25000, provinces: ['Holguín'] })
    expect(by.yulicocina.topics).toContain('comida')
    expect(by['holguinero.miami']).toMatchObject({ diaspora: true, kind: 'creador' })
    expect(by.combosya.kind).toBe('negocio')
    expect(by.holguinnoticias.kind).toBe('medio')
    expect(by.politicocuba.risk).toContain('contenido político')
    expect(by.yulicocina.score).toBeGreaterThan(by.combosya.score)
    expect(by.yulicocina.score).toBeGreaterThan(by.politicocuba.score)
  })
  it('al volver a encontrarlos conserva estado, código y notas', () => {
    const [a] = candidatesFromHits([hit('https://www.instagram.com/yulicocina/', 'Yuli (@yulicocina)', 'Recetas en Holguín', 'Holguín')], { rivals: [], brand: 'K' })
    const kept = { ...a, status: 'colaborando' as const, code: 'KAN24-YULI', notes: 'hablado' }
    const [b] = mergeCandidates([kept], candidatesFromHits([hit('https://www.instagram.com/yulicocina/', 'Yuli (@yulicocina)', 'Cocina en Bayamo 30K seguidores', 'Granma')], { rivals: [], brand: 'K' }))
    expect(b).toMatchObject({ status: 'colaborando', code: 'KAN24-YULI', notes: 'hablado', followers: 30000 })
    expect(b.provinces).toEqual(['Granma', 'Holguín'])
  })
})

describe('Influencers · fases 2 y 3', () => {
  it('busca en Google, lee los perfiles y guarda los candidatos ordenados', async () => {
    const send = vi.fn(async (cmd: string, job: { queries?: string[]; sites?: { key: string; urls: string[] }[] }) => {
      if (cmd === 'search') return { ok: true, results: (job.queries || []).slice(0, 2).map((q, i) => ({ query: q, pos: i, url: i ? 'https://www.tiktok.com/@cocinaentunas' : 'https://www.instagram.com/yulicocina/', title: i ? 'Cocina en Las Tunas (@cocinaentunas)' : 'Yuli (@yulicocina)', snippet: 'Les mando combos de comida a Cuba a mi familia en Las Tunas' })) }
      if (cmd === 'sites') return { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: 'Perfil', text: '15K Followers. Comida cubana y familia desde Las Tunas.' }] })) }
      return { ok: false }
    })
    useInfluencers.setState({ list: [], lastSearch: null })
    const r = await searchInfluencers({ provinces: ['Las Tunas'], brand: 'Kanasta24', rivals: [], send: send as never, onStep: () => {} })
    expect(r.found).toBe(2)
    const list = useInfluencers.getState().list
    // «cocinaentunas» no tiene señales de persona (solo personas); «yulicocina» sí (nombre de pila)
    expect(list.map((x) => x.handle).sort()).toEqual(['yulicocina'])
    expect(list.every((x) => x.followers === 15000 && x.profileAt)).toBe(true)
    expect(useInfluencers.getState().lastSearch?.key).toBe('Las Tunas')
  })
  it('sugiere la colaboración y crea el código', () => {
    const [x] = candidatesFromHits([hit('https://www.tiktok.com/@holguinero.miami', 'El Holguinero (@holguinero.miami)', 'Holguinero en Miami', 'Holguín')], { rivals: [], brand: 'K' })
    expect(suggestCollab(x, 'Kanasta24')).toMatch(/familia en Holguín/)
    expect(collabCode('Kanasta24', x)).toBe('KAN24-HOLGUINE')
  })
  it('el informe de competencia no incluye el apartado de influencers', () => {
    const m = { brand: 'Kanasta24', provinces: ['Holguín'], summary: [], threats: [], prices: [], provinceRows: [], payEco: { zelle: [], byCompetitor: [], brandHasZelle: false }, social: { total: 0, pos: 0, neg: 0, neu: 0, posPct: 0, negPct: 0, authors: [], themes: [], strong: [], improve: [], reading: [] }, coverageQs: [], evidence: [], proposals: [], recommendations: [], pending: [], conclusions: [], annexes: [], detected: [], network: 'Facebook', period: 'x', mainRec: '', from: '', to: '', author: '', generatedAt: '', sources: { tracks: [], comments: 0 },
      comparison: [],
      influencers: { lastSearch: Date.now(), total: 1, byProvince: [{ province: 'Holguín', items: [{ name: 'Yuli Cocina' }] }], collabs: [] } }
    const html = compHtml(m as never)
    expect(html).not.toContain('Influencers por provincia')
    expect(html).not.toContain('Yuli Cocina')
  })
})

describe('Influencers · perfil legible y exportación', () => {
  it('Facebook: nombre, foto, biografía y categoría sin los restos de la interfaz', async () => {
    const { parseProfile } = await import('@/features/competition/influencers')
    const text = 'Número de notificaciones no leídas 20+\nNatali Pérez Ortiz (Tu amiga Naty)\n30 mil seguidores • 2510 seguidos\nCARPE DIEM.🥰ALEA IACTA EST.🥰\nGracias por seguir mi pagina\nCreador digital · Universidad de Oriente UO · Ortiz.nataliperez\nEnviar mensaje\nSeguir\nPublicaciones'
    const p = parseProfile('facebook', { title: 'Facebook', text, meta: { h1: 'Natali Pérez Ortiz (Tu amiga Naty)', avatar: 'https://scontent.xx.fbcdn.net/a.jpg', ogImage: '' } })
    expect(p).toMatchObject({ name: 'Natali Pérez Ortiz (Tu amiga Naty)', avatar: 'https://scontent.xx.fbcdn.net/a.jpg', category: 'Creador digital', followers: 30000 })
    expect(p.bio).toBe('CARPE DIEM.🥰ALEA IACTA EST.🥰 Gracias por seguir mi pagina')
    const j = parseProfile('facebook', { title: '', text: 'Joiker Fashion\n48 mil seguidores • 57 seguidos\nEstilista Integral, con más de 30 años de experiencia.\nSalón de belleza · €\nEnviar mensaje' })
    expect(j).toMatchObject({ name: 'Joiker Fashion', category: 'Salón de belleza', followers: 48000 })
  })
  it('Instagram, YouTube y Telegram: de la descripción de la página', async () => {
    const { parseProfile } = await import('@/features/competition/influencers')
    expect(parseProfile('instagram', { title: '', text: '', meta: { ogTitle: 'Yuli Cocina (@yulicocina) • Instagram photos and videos', ogDesc: '25K Followers, 300 Following, 120 Posts - Yuli Cocina (@yulicocina) on Instagram: "Recetas cubanas desde Holguín"', ogImage: 'https://x/img.jpg' } }))
      .toMatchObject({ name: 'Yuli Cocina', bio: 'Recetas cubanas desde Holguín', followers: 25000, avatar: 'https://x/img.jpg' })
    expect(parseProfile('youtube', { title: '', text: '12 K suscriptores', meta: { ogTitle: 'Vlog desde Bayamo - YouTube', ogDesc: 'Vida en Cuba y comida' } })).toMatchObject({ name: 'Vlog desde Bayamo', followers: 12000 })
  })
  it('un titular de Google no se usa como nombre', async () => {
    const { candidatesFromHits, displayName } = await import('@/features/competition/influencers')
    const [a] = candidatesFromHits([{ query: 'q', pos: 0, url: 'https://www.facebook.com/joikerfashion/posts/123', title: 'Entrevista con una de las creadoras de contenido con más ...', snippet: '' }], { rivals: [], brand: 'K' })
    expect(a.name).toBe('Joikerfashion')
    expect(displayName({ name: 'Santiago de Cuba #creadoradecontenido #cubahoy ...', handle: 'tuamiganaty' })).toBe('Tuamiganaty')
  })
  it('exporta la lista a Excel (CSV) con la misma información que la ficha', async () => {
    const { influencerRows, candidatesFromHits } = await import('@/features/competition/influencers')
    const list = candidatesFromHits([{ query: 'q', pos: 0, url: 'https://www.instagram.com/yulicocina/', title: 'Yuli (@yulicocina)', snippet: 'Recetas en Holguín 25K seguidores', province: 'Holguín' as never }], { rivals: [], brand: 'K' })
    const { head, rows } = influencerRows(list, 'Kanasta24')
    expect(head).toEqual(['Nombre', 'Red', 'Usuario', 'Enlace', 'Puntos', 'Perfil', 'Descripción', 'Contacto', 'Colaboración sugerida', 'Estado', 'Código'])
    expect(rows[0].slice(0, 4)).toEqual(['Yuli', 'Instagram', '@yulicocina', 'https://www.instagram.com/yulicocina/'])
    expect(String(rows[0][5])).toMatch(/25 K seguidores/)
  })
})

describe('Influencers · contacto y personas', () => {
  it('saca el contacto de la biografía y de los enlaces del perfil', async () => {
    const { contactsFrom } = await import('@/features/competition/influencers')
    const c = contactsFrom('Estilista Integral. WhatsApp +53 52819565 · escríbeme a joiker@gmail.com · Creador digital · Ortiz.nataliperez', ['https://l.facebook.com/l.php?u=x', 'https://www.instagram.com/ortiz.nataliperez/', 'https://wa.me/5352819565', 'https://www.bing.com/', 'https://muse.ai/x'], { network: 'facebook', handle: 'joikerfashion' })
    expect(c.map((x) => `${x.type} ${x.value}`)).toEqual(expect.arrayContaining(['instagram @ortiz.nataliperez', 'whatsapp +5352819565', 'correo joiker@gmail.com']))
    // los enlaces del pie de página o de anuncios no son contactos
    expect(c.some((x) => x.type === 'web')).toBe(false)
    // «ig» dentro de una palabra no es Instagram
    expect(contactsFrom('Creador digital · Universidad de Oriente · tuamiganaty', [], { network: 'facebook', handle: 'tuamiganaty' })).toEqual([])
    expect(contactsFrom('Sígueme IG: @naty.ortiz', []).map((x) => x.value)).toEqual(['@naty.ortiz'])
  })
  it('distingue personas de negocios y medios', async () => {
    const { candidatesFromHits, isPerson } = await import('@/features/competition/influencers')
    const list = candidatesFromHits([
      { query: 'q', pos: 0, url: 'https://www.tiktok.com/@soscomboss', title: 'SOS Combos (@soscomboss)', snippet: 'Combos de comida para su familia en Santiago de Cuba', province: 'Santiago de Cuba' as never },
      { query: 'q', pos: 1, url: 'https://www.facebook.com/eltoquecom', title: 'elTOQUE', snippet: 'Noticias de Cuba', province: 'Santiago de Cuba' as never },
      { query: 'q', pos: 2, url: 'https://www.facebook.com/natalyperez', title: 'Natali Pérez Ortiz', snippet: 'Santiago de Cuba', province: 'Santiago de Cuba' as never },
    ], { rivals: [], brand: 'K' })
    const by = Object.fromEntries(list.map((x) => [x.handle, x]))
    expect(by.soscomboss.kind).toBe('negocio')
    expect(by.eltoquecom.kind).toBe('medio')
    expect(by.natalyperez.kind).toBe('persona')
    expect(isPerson(by.natalyperez)).toBe(true)
    expect(by.natalyperez.score).toBeGreaterThan(by.soscomboss.score)
  })
  it('la foto se guarda en miniatura (data:) cuando la extensión la descarga', async () => {
    const { parseProfile } = await import('@/features/competition/influencers')
    expect(parseProfile('instagram', { title: '', text: '', meta: { ogTitle: 'Yuli (@yuli)', ogImage: 'https://x/a.jpg', avatarData: 'data:image/jpeg;base64,AAA' } }).avatar).toBe('data:image/jpeg;base64,AAA')
  })
})

describe('Influencers · búsqueda más amplia y títulos genéricos', () => {
  it('3 búsquedas agrupadas por provincia (redes, creadores, gentilicios y diáspora)', async () => {
    const { influencerQueries } = await import('@/features/competition/influencers')
    const q = influencerQueries(['Santiago de Cuba'])
    expect(q).toHaveLength(3)
    expect(q[1].q).toMatch(/site:facebook.com OR site:youtube.com/)
    expect(q.map((x) => x.q).join(' ')).toMatch(/santiaguero/)
    expect(q.map((x) => x.q).join(' ')).toMatch(/creador digital/)
  })
  it('un título genérico de la red no es el nombre del perfil', async () => {
    const { parseProfile, displayName } = await import('@/features/competition/influencers')
    expect(parseProfile('tiktok', { title: 'TikTok - Make Your Day', text: '', meta: { ogTitle: 'TikTok - Make Your Day' } }).name).toBe('')
    expect(displayName({ name: 'TikTok - Make Your Day', handle: 'yanelisleyva2020' })).toBe('Yanelisleyva2020')
  })
})

describe('Influencers · añadir a mano y resumen de la búsqueda', () => {
  it('añade un perfil por su enlace y lee su perfil público', async () => {
    const { addInfluencerByUrl, useInfluencers, displayName } = await import('@/features/competition/influencers')
    useInfluencers.setState({ list: [] })
    const send = vi.fn(async (cmd: string, job: { sites?: { key: string; urls: string[] }[] }) => cmd === 'sites'
      ? { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: 'Joiker Fashion', text: 'Joiker Fashion\n48 mil seguidores • 57 seguidos\nEstilista Integral. WhatsApp +53 52819565\nSalón de belleza · €\nEnviar mensaje', meta: { h1: 'Joiker Fashion', avatarData: 'data:image/jpeg;base64,AAA' } }] })) }
      : { ok: false })
    const x = await addInfluencerByUrl('https://www.facebook.com/joikerfashion', { provinces: ['Santiago de Cuba'], brand: 'K', rivals: [], send: send as never })
    expect(displayName(x)).toBe('Joiker Fashion')
    expect(x).toMatchObject({ followers: 48000, avatar: 'data:image/jpeg;base64,AAA', provinces: ['Santiago de Cuba'], category: 'Salón de belleza' })
    expect(x.contacts?.some((c) => c.type === 'whatsapp')).toBe(true)
    expect(useInfluencers.getState().list.map((y) => y.id)).toContain(x.id)
    await expect(addInfluencerByUrl('https://example.com/x', { provinces: [], brand: 'K', rivals: [] })).rejects.toThrow(/no es de un perfil/)
  })
  it('la búsqueda guarda un resumen con los resultados que no son perfiles', async () => {
    const { searchInfluencers, useInfluencers } = await import('@/features/competition/influencers')
    useInfluencers.setState({ list: [], lastSearch: null })
    const send = vi.fn(async (cmd: string, job: { queries?: string[] }) => cmd === 'search'
      ? { ok: true, results: [{ query: job.queries![0], pos: 0, url: 'https://www.instagram.com/yuli/', title: 'Yuli (@yuli)', snippet: 'Recetas cubanas y comida en familia en Santiago de Cuba. 12K seguidores' }, { query: job.queries![0], pos: 1, url: 'https://www.facebook.com/groups/123/posts/9', title: 'Grupo de Santiago', snippet: '' }] }
      : { ok: true, sites: [] })
    const r = await searchInfluencers({ provinces: ['Santiago de Cuba'], brand: 'K', rivals: [], send: send as never, onStep: () => {} })
    expect(r.summary).toMatchObject({ results: 2, profiles: 1, added: 1 })
    expect(useInfluencers.getState().lastSearch?.summary?.others.map((o) => o.title)).toEqual(['Grupo de Santiago'])
  })
})

describe('Influencers · solo personas y búsqueda desde cero', () => {
  it('los negocios y medios no entran; un creador con categoría de negocio sí', async () => {
    const { searchInfluencers, useInfluencers } = await import('@/features/competition/influencers')
    useInfluencers.setState({ list: [], lastSearch: null })
    const send = vi.fn(async (cmd: string, job: { queries?: string[]; sites?: { key: string; urls: string[] }[] }) => cmd === 'search'
      ? { ok: true, results: [
        { query: job.queries![0], pos: 0, url: 'https://www.tiktok.com/@soscomboss', title: 'SOS Combos (@soscomboss)', snippet: 'Combos a Santiago de Cuba' },
        { query: job.queries![0], pos: 1, url: 'https://www.facebook.com/eltoquecom', title: 'elTOQUE', snippet: 'Noticias' },
        { query: job.queries![0], pos: 2, url: 'https://www.facebook.com/joikerfashion', title: 'Joiker Fashion', snippet: 'Santiago de Cuba' },
      ] }
      : { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: '', text: s.urls[0].includes('joiker') ? 'Joiker Fashion\n48 mil seguidores • 57 seguidos\nEstilista Integral. Ahora iniciando en el mundo de la creación de contenido\nSalón de belleza · €\nEnviar mensaje' : '' }] })) })
    await searchInfluencers({ provinces: ['Santiago de Cuba'], brand: 'K', rivals: [], send: send as never, onStep: () => {} })
    const list = useInfluencers.getState().list
    expect(list.map((x) => x.handle)).toEqual(['joikerfashion'])
    expect(list[0].kind).toBe('creador')
  })
  it('antes de buscar se borra la caché (perfiles leídos y clasificación) pero no los candidatos', async () => {
    const { clearSearchCache, useInfluencers, candidatesFromHits } = await import('@/features/competition/influencers')
    const [a, b, c] = candidatesFromHits([1, 2, 3].map((i) => ({ query: 'q', pos: i, url: `https://www.instagram.com/p${i}x/`, title: `P${i} (@p${i}x)`, snippet: '' })), { rivals: [], brand: 'K' })
    useInfluencers.setState({ list: [{ ...a, profileAt: 1, aiAt: 1 }, { ...b, status: 'colaborando', code: 'K-P2', profileAt: 1 }, { ...c, manual: true }], lastSearch: { at: 1, key: 'x' } })
    clearSearchCache()
    const st = useInfluencers.getState()
    expect(st.lastSearch).toBeNull()
    expect(st.list.map((x) => x.handle).sort()).toEqual(['p1x', 'p2x', 'p3x'])
    expect(st.list.find((x) => x.handle === 'p1x')).toMatchObject({ status: 'revisar', profileAt: undefined, aiAt: undefined })
    expect(st.list.find((x) => x.handle === 'p2x')).toMatchObject({ code: 'K-P2', profileAt: undefined })
  })
})

describe('Influencers · solo personas (estricto)', () => {
  it('cuentas que no son personas no entran: restaurantes, páginas genéricas y usuarios sin nombre', async () => {
    const { candidatesFromHits, isPerson, profileOf } = await import('@/features/competition/influencers')
    expect(profileOf('https://www.instagram.com/popular/santiago-de-cuba/')).toBeNull()
    const list = candidatesFromHits([
      { query: 'q', pos: 0, url: 'https://www.instagram.com/lindonrestaurante/', title: 'Lindon (@lindonrestaurante)', snippet: 'Comida en Santiago de Cuba' },
      { query: 'q', pos: 1, url: 'https://www.instagram.com/reel7/', title: 'Reel7', snippet: '' },
      { query: 'q', pos: 2, url: 'https://www.tiktok.com/@yanelisleyva2020', title: 'TikTok - Make Your Day', snippet: 'Santiago de Cuba' },
      { query: 'q', pos: 3, url: 'https://www.facebook.com/harry.landy.smith', title: 'Harry Landy Smith', snippet: 'Guantánamo' },
    ], { rivals: [], brand: 'K' })
    const by = Object.fromEntries(list.map((x) => [x.handle, x]))
    expect(isPerson(by.lindonrestaurante)).toBe(false)
    expect(isPerson(by.reel7)).toBe(false)
    expect(isPerson(by.yanelisleyva2020)).toBe(true)
    expect(isPerson(by['harry.landy.smith'])).toBe(true)
  })
})

describe('Influencers · relacionados con la marca', () => {
  it('busca primero a quien habla de la marca y excluye las cuentas de la propia marca', async () => {
    const { searchInfluencers, useInfluencers, brandQueries } = await import('@/features/competition/influencers')
    expect(brandQueries('Kanasta24').map((x) => x.q)[0]).toBe('"Kanasta24" (site:tiktok.com OR site:instagram.com)')
    useInfluencers.setState({ list: [], lastSearch: null })
    const send = vi.fn(async (cmd: string, job: { queries?: string[] }) => cmd === 'search'
      ? { ok: true, results: [
        { query: job.queries![0], pos: 0, url: 'https://www.tiktok.com/@yulimiami', title: 'Yuli en Miami (@yulimiami)', snippet: 'Le mandé un combo de Kanasta24 a mi mamá en Holguín · 5.000 seguidores' },
        { query: job.queries![0], pos: 1, url: 'https://www.tiktok.com/@kanasta24oficial', title: 'Kanasta24 (@kanasta24oficial)', snippet: 'Combos a Cuba' },
      ] }
      : { ok: true, sites: [] })
    await searchInfluencers({ provinces: ['Holguín'], brand: 'Kanasta24', rivals: [], send: send as never, onStep: () => {} })
    const job = send.mock.calls[0][1] as { queries: string[]; parallel: number; pages: number }
    expect(job.queries[0]).toBe('"Kanasta24" (site:tiktok.com OR site:instagram.com)')
    expect(job).toMatchObject({ parallel: 1, pages: 1 })
    const list = useInfluencers.getState().list
    expect(list.map((x) => x.handle)).toEqual(['yulimiami'])
    expect(list[0]).toMatchObject({ brandMention: true, provinces: ['Holguín'] })
  })
})

describe('Influencers · directorios (Modash, Heepsy)', () => {
  it('lee los perfiles enlazados en los listados, con la provincia y el tema de la página', async () => {
    const { candidatesFromDirectories, directoryPages } = await import('@/features/competition/influencers')
    const meta = directoryPages(['Santiago de Cuba'])
    expect(meta.map((m) => m.url)).toEqual(expect.arrayContaining(['https://www.modash.io/find-influencers/cuba/food', 'https://www.modash.io/find-influencers/cuba/santiago-de-cuba']))
    const list = candidatesFromDirectories([
      { url: 'https://www.modash.io/find-influencers/cuba/santiago-de-cuba', title: 'Top 7 Santiago De Cuba Influencers', social: ['https://www.instagram.com/lauh_pallares', 'https://www.tiktok.com/@clauu_lora', 'https://www.tiktok.com/@modash.io'] },
      { url: 'https://www.modash.io/find-influencers/cuba/food', title: 'Top 5 Cuban Food Influencers', social: ['https://www.instagram.com/aleperz__'] },
    ], meta, { rivals: [], brand: 'K' })
    const by = Object.fromEntries(list.map((x) => [x.handle, x]))
    expect(Object.keys(by).sort()).toEqual(['aleperz__', 'clauu_lora', 'lauh_pallares'])
    expect(by.lauh_pallares).toMatchObject({ provinces: ['Santiago de Cuba'], dirs: ['Modash'], name: 'Lauh Pallares' })
    expect(by.aleperz__.topics).toContain('comida')
  })
})

describe('Influencers · descripción y relación con el objetivo', () => {
  it('Instagram: categoría y biografía del encabezado del perfil; wa.link es WhatsApp', async () => {
    const { parseProfile, contactsFrom } = await import('@/features/competition/influencers')
    const text = 'soyroxanadiaz\nSeguir\nEnviar mensaje\n6248 publicaciones\n1,9 M seguidores\n7330 seguidos\nRoxana Diaz\nArtista\nMamá•Esposa•Actriz•Empresaria... Ceo de @adv4x4 Networker- Business\nInformación de Farmasi aquí👇🏻\nwa.link/0k769x\nsoyroxanadiaz\nDestacadas\nPUBLICACIONES'
    const p = parseProfile('instagram', { title: '', text, meta: { ogTitle: 'Roxana Diaz (@soyroxanadiaz) • Instagram' } })
    expect(p).toMatchObject({ name: 'Roxana Diaz', category: 'Artista', followers: 1900000 })
    expect(p.bio).toBe('Mamá•Esposa•Actriz•Empresaria... Ceo de @adv4x4 Networker- Business Información de Farmasi aquí👇🏻 soyroxanadiaz')
    expect(contactsFrom(p.bio, p.links).map((c) => `${c.type} ${c.value}`)).toContain('whatsapp wa.link/0k769x')
  })
  it('solo entran los relacionados con combos de comida y ayuda a las familias (o con la marca)', async () => {
    const { candidatesFromHits, relevant } = await import('@/features/competition/influencers')
    const [a, b, c] = candidatesFromHits([
      { query: 'q', pos: 0, url: 'https://www.instagram.com/laangelinacastro/', title: 'Angelina Castro (@laangelinacastro)', snippet: 'Cubana. Vida en Cuba' },
      { query: 'q', pos: 1, url: 'https://www.instagram.com/mamaenmiami/', title: 'Yanet Pérez (@mamaenmiami)', snippet: 'Le mando comida a mi familia en Holguín cada mes' },
      { query: 'q', pos: 2, url: 'https://www.tiktok.com/@yulitips', title: 'Yuli (@yulitips)', snippet: 'Hoy le mandé un combo de Kanasta24 a mi abuela' },
    ], { rivals: [], brand: 'Kanasta24' })
    expect(relevant(a)).toBe(false)
    expect(relevant(b)).toBe(true)
    expect(b.topics).toContain('ayuda a la familia')
    expect(relevant(c)).toBe(true)
  })
})

describe('Influencers · objetivo configurable y criterio base', () => {
  it('el objetivo sale del enfoque de Ajustes; sin enfoque, el objetivo por defecto', async () => {
    const { objective, candidatesFromHits, relevant } = await import('@/features/competition/influencers')
    const { setPrefs, getPrefs } = await import('@/features/comments/prefs')
    const prev = getPrefs().report
    setPrefs({ report: { ...prev, client: 'Belleza Total', terms: 'Belleza Total', focus: 'maquillaje y cuidado de la piel' } })
    const o = objective()
    expect(o.keywords).toEqual(expect.arrayContaining(['maquillaje', 'cuidado', 'piel']))
    expect(o.fromSettings).toBe(true)
    const [beauty, food] = candidatesFromHits([
      { query: 'q', pos: 0, url: 'https://www.instagram.com/lauramakeup/', title: 'Laura Pérez (@lauramakeup)', snippet: 'Tutoriales de maquillaje en Holguín' },
      { query: 'q', pos: 1, url: 'https://www.instagram.com/yuli/', title: 'Yuli Díaz (@yuli)', snippet: 'Recetas de cocina' },
    ], { rivals: [], brand: 'Belleza Total' })
    expect(relevant(beauty)).toBe(true)
    expect(relevant(food)).toBe(false)
    setPrefs({ report: prev })
    expect(objective().fromSettings).toBe(false)
  })
  it('siempre cuentan quienes promueven la ayuda a las familias cubanas o el envío de comida y combos a Cuba', async () => {
    const { candidatesFromHits, relevant } = await import('@/features/competition/influencers')
    const { setPrefs, getPrefs } = await import('@/features/comments/prefs')
    const prev = getPrefs().report
    setPrefs({ report: { ...prev, focus: 'maquillaje' } })
    const [a, b] = candidatesFromHits([
      { query: 'q', pos: 0, url: 'https://www.tiktok.com/@mariamiami', title: 'María Gómez (@mariamiami)', snippet: 'Les enseño cómo comprar comida desde el exterior para la familia' },
      { query: 'q', pos: 1, url: 'https://www.tiktok.com/@pepe.cuba', title: 'Pepe Ruiz (@pepe.cuba)', snippet: 'Hoy mandé un combo de comida para Cuba' },
    ], { rivals: [], brand: 'K' })
    expect(a.topics).toContain('compra desde el exterior')
    expect(relevant(a)).toBe(true)
    expect(relevant(b)).toBe(true)
    setPrefs({ report: prev })
  })
})

describe('Influencers · perfiles no disponibles y foto de TikTok', () => {
  it('un perfil cuya página no está disponible se quita y no se vuelve a añadir', async () => {
    const { searchInfluencers, useInfluencers, parseProfile } = await import('@/features/competition/influencers')
    expect(parseProfile('instagram', { title: 'Instagram', text: 'Esta página no está disponible.\nEs posible que el enlace que seleccionaste no funcione.' }).unavailable).toBe(true)
    expect(parseProfile('tiktok', { title: '', text: 'No se puede encontrar esta cuenta' }).unavailable).toBe(true)
    useInfluencers.setState({ list: [], lastSearch: null, gone: [] })
    const send = vi.fn(async (cmd: string, job: { queries?: string[]; sites?: { key: string; urls: string[] }[] }) => cmd === 'search'
      ? { ok: true, results: [{ query: job.queries![0], pos: 0, url: 'https://www.instagram.com/lorena_bravet/', title: 'Lorena Bravet (@lorena_bravet)', snippet: 'Recetas de comida en familia' }] }
      : { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: s.urls[0].includes('lorena') ? [{ url: s.urls[0], title: 'Instagram', text: 'Esta página no está disponible.' }] : [] })) })
    const r = await searchInfluencers({ provinces: ['Santiago de Cuba'], brand: 'K', rivals: [], send: send as never, onStep: () => {} })
    expect(useInfluencers.getState().list.map((x) => x.handle)).not.toContain('lorena_bravet')
    expect(useInfluencers.getState().gone.length).toBe(1)
    expect(r.summary.gone).toBe(1)
  })
  it('TikTok: la foto sale de los datos del perfil (avatarLarger)', async () => {
    const { parseProfile } = await import('@/features/competition/influencers')
    const p = parseProfile('tiktok', { title: 'Joni (@jonisantiagogonzalez) | TikTok', text: '', meta: { ogTitle: 'Joni (@jonisantiagogonzalez) | TikTok', avatar: 'https://p16-common-sign.tiktokcdn-us.com/x.jpeg', avatarData: 'data:image/jpeg;base64,AAA' } })
    expect(p.avatar).toBe('data:image/jpeg;base64,AAA')
    expect(p.unavailable).toBe(false)
  })
})

describe('Influencers · audiencia mínima y provincia', () => {
  it('se descartan los de pocos seguidores (o sin el dato) y los que no tienen provincia', async () => {
    const { candidatesFromHits, enoughReach, MIN_FOLLOWERS } = await import('@/features/competition/influencers')
    const [a, b, c] = candidatesFromHits([
      { query: 'q', pos: 0, url: 'https://www.instagram.com/thalu_lh/', title: 'Thalu (@thalu_lh)', snippet: 'Recetas en Holguín · 800 seguidores' },
      { query: 'q', pos: 1, url: 'https://www.instagram.com/yuli2/', title: 'Yuli (@yuli2)', snippet: 'Recetas cubanas · 20K seguidores' },
      { query: 'q', pos: 2, url: 'https://www.instagram.com/yuli3/', title: 'Yuli (@yuli3)', snippet: 'Recetas en Bayamo · 20K seguidores' },
    ], { rivals: [], brand: 'K' })
    expect(MIN_FOLLOWERS).toBe(1000)
    expect(enoughReach(a)).toBe(false)  // pocos seguidores
    expect(enoughReach(b)).toBe(false)  // sin provincia
    expect(enoughReach(c)).toBe(true)
  })
})

describe('Influencers · nombre frente a categoría en Instagram', () => {
  it('«Organización de eventos» o «Blog personal» son la categoría, no el nombre', async () => {
    const { parseProfile, contactsFrom } = await import('@/features/competition/influencers')
    const a = parseProfile('instagram', { title: '', text: 'flavia_dotres\n120 publicaciones\n4.6 K seguidores\n300 seguidos\nOrganización de eventos\nWedding Planner 🇨🇺 Mamá | Author | Emprendedora\nTe ayudo a tener la boda de tus sueños', meta: { ogTitle: 'Flavia Dotres (@flavia_dotres) • Instagram' } })
    expect(a).toMatchObject({ name: 'Flavia Dotres', category: 'Organización de eventos' })
    expect(a.bio).toMatch(/^Wedding Planner/)
    const b = parseProfile('instagram', { title: '', text: 'om_francoh\n50 publicaciones\n2.2 K seguidores\n100 seguidos\nBlog personal\n555 <3 GOD, Goals, Growing', meta: {} })
    expect(b.name).not.toBe('Blog personal')
    expect(b.category).toBe('Blog personal')
    expect(contactsFrom('Mira mi trabajo', ['https://a.co/xyz'])).toEqual([])
  })
})

describe('Influencers · importar y exportar', () => {
  it('lo exportado (JSON y Excel/CSV) se vuelve a importar sin perder datos ni duplicar', async () => {
    const { candidatesFromHits, influencerRows, parseInfluencersImport, applyInfluencersImport, useInfluencers } = await import('@/features/competition/influencers')
    const [x] = candidatesFromHits([{ query: 'q', pos: 0, url: 'https://www.instagram.com/yuli/', title: 'Yuli Pérez (@yuli)', snippet: 'Mando combos a Cuba a mi familia en Holguín · 12K seguidores' }], { rivals: [], brand: 'K' })
    const mine = { ...x, status: 'contactado' as const, code: 'KAN24-YULI', notes: 'hablado el lunes' }
    // JSON (como el que exporta la app)
    const json = JSON.stringify({ app: 'social-networks-manager', type: 'influencers', influencers: [mine] })
    const pj = parseInfluencersImport(json)
    expect(pj.format).toBe('json')
    expect(pj.list[0]).toMatchObject({ handle: 'yuli', status: 'contactado', code: 'KAN24-YULI', notes: 'hablado el lunes', followers: 12000, provinces: ['Holguín'] })
    // Excel/CSV (las mismas columnas que exporta la app)
    const { head, rows } = influencerRows([mine], 'K')
    const csv = '﻿' + [head, ...rows].map((r) => r.map((c) => (/[;"]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c))).join(';')).join('\r\n')
    const pc = parseInfluencersImport(csv)
    expect(pc.format).toBe('csv')
    expect(pc.list[0]).toMatchObject({ handle: 'yuli', status: 'contactado', code: 'KAN24-YULI', followers: 12000, provinces: ['Holguín'] })
    // lista de enlaces
    const pl = parseInfluencersImport('Ana Gómez | https://www.tiktok.com/@anagomez\nhttps://www.facebook.com/natalyperez\nesto no es un enlace')
    expect(pl).toMatchObject({ format: 'lista', invalid: 1 })
    expect(pl.list.map((y) => y.handle)).toEqual(['anagomez', 'natalyperez'])
    // aplicar: añade los nuevos y actualiza los que ya están
    useInfluencers.setState({ list: [x], gone: [] })
    const r = applyInfluencersImport(json)
    expect(r).toEqual({ added: 0, updated: 1 })
    expect(useInfluencers.getState().list).toHaveLength(1)
    expect(useInfluencers.getState().list[0]).toMatchObject({ status: 'contactado', code: 'KAN24-YULI', manual: true })
  })
})

describe('Influencers · actualizar los datos del perfil', () => {
  it('corrige a mano y la nueva lectura del perfil no lo sobrescribe', async () => {
    const { addInfluencerByUrl, editInfluencer, refreshInfluencer, useInfluencers, displayName } = await import('@/features/competition/influencers')
    useInfluencers.setState({ list: [], gone: [] })
    const page = (followers: string) => vi.fn(async (cmd: string, job: { sites?: { key: string; urls: string[] }[] }) => cmd === 'sites'
      ? { ok: true, sites: (job.sites || []).map((s) => ({ key: s.key, pages: [{ url: s.urls[0], title: 'Joiker Fashion', text: `Joiker Fashion\n${followers} seguidores • 57 seguidos\nEstilista Integral. WhatsApp +53 52819565\nSalón de belleza · €`, meta: { h1: 'Joiker Fashion' } }] })) }
      : { ok: false })
    const x = await addInfluencerByUrl('https://www.facebook.com/joikerfashion', { provinces: ['Santiago de Cuba'], brand: 'K', rivals: [], send: page('48 mil') as never })
    const y = editInfluencer(x.id, { name: 'Yoiker Fashion Club', provinces: ['Holguín'], notes: 'Cobra 20 USD por historia', contacts: [{ type: 'correo', value: 'yoiker@correo.com', url: 'mailto:yoiker@correo.com' }] })!
    expect(displayName(y)).toBe('Yoiker Fashion Club')
    expect(y.provinces).toEqual(['Holguín'])
    expect(y.edited).toEqual(expect.arrayContaining(['name', 'provinces', 'contacts']))
    expect(y.edited).not.toContain('notes')
    // se vuelve a leer: los seguidores se actualizan; lo corregido se conserva
    const z = await refreshInfluencer(x.id, { send: page('52 mil') as never })
    expect(z).toMatchObject({ name: 'Yoiker Fashion Club', provinces: ['Holguín'], followers: 52000, notes: 'Cobra 20 USD por historia' })
    expect(z.contacts).toEqual([{ type: 'correo', value: 'yoiker@correo.com', url: 'mailto:yoiker@correo.com' }])
    // sin las correcciones: vuelve lo de la red
    const w = await refreshInfluencer(x.id, { reset: true, send: page('52 mil') as never })
    expect(displayName(w)).toBe('Joiker Fashion')
    expect(w.contacts?.some((c) => c.type === 'whatsapp')).toBe(true)
  })
})

describe('Influencers · un influencer en varias redes', () => {
  const base = (id: string, network: 'instagram' | 'tiktok' | 'facebook', handle: string, name: string, extra: object = {}) => ({
    id, name, handle, network, url: `https://${network}.com/${handle}`, provinces: ['Holguín'], diaspora: false, followers: 5000, evidence: [], topics: [], kind: 'creador', risk: [], rivals: [], brandMention: false,
    score: 50, parts: { topic: 0, province: 0, audience: 0, relation: 0, risk: 0 }, status: 'revisar', foundAt: 1, updatedAt: 1, ...extra,
  })
  it('sugiere, unifica y separa los perfiles de la misma persona', async () => {
    const { useInfluencers, sameInfluencerSuggestions, unifyInfluencers, splitInfluencer, contactsOf, networksOf, totalFollowers, mergeCandidates } = await import('@/features/competition/influencers')
    const ig = base('iig', 'instagram', 'yuli.cocina', 'Yuli Cocina', { followers: 20000, bio: 'Recetas cubanas. TikTok: @yulicocina WhatsApp +53 52819565', contacts: [{ type: 'tiktok', value: '@yulicocina', url: 'https://www.tiktok.com/@yulicocina' }, { type: 'whatsapp', value: '+5352819565', url: 'https://wa.me/5352819565' }] })
    const tt = base('itt', 'tiktok', 'yulicocina', 'Yuli en la cocina', { followers: 8000, status: 'contactado', code: 'KAN24-YULI' })
    const fb = base('ifb', 'facebook', 'otra.persona', 'Pedro Pérez')
    useInfluencers.setState({ list: [ig, tt, fb] as never, notSame: [] })
    const sug = sameInfluencerSuggestions(useInfluencers.getState().list)
    expect(sug).toHaveLength(1)
    expect(sug[0]).toMatchObject({ a: { id: 'iig' }, b: { id: 'itt' } })
    expect(sug[0].why).toMatch(/enlaza a @yulicocina/)
    const y = unifyInfluencers('iig', ['itt'])!
    expect(useInfluencers.getState().list.map((x) => x.id).sort()).toEqual(['ifb', 'iig'])
    expect(networksOf(y)).toEqual(['instagram', 'tiktok'])
    expect(totalFollowers(y)).toBe(28000)
    expect(y).toMatchObject({ status: 'contactado', code: 'KAN24-YULI' })
    // el enlace a su propio TikTok ya no cuenta como contacto; el WhatsApp sí
    expect(contactsOf(y).map((c) => c.type)).toEqual(['whatsapp'])
    // una búsqueda que vuelve a encontrar el TikTok lo actualiza dentro de la ficha
    const after = mergeCandidates(useInfluencers.getState().list, [{ ...tt, followers: 9000 } as never])
    expect(after.map((x) => x.id).sort()).toEqual(['ifb', 'iig'])
    expect(after.find((x) => x.id === 'iig')!.alts![0].followers).toBe(9000)
    // separar: vuelve como ficha propia y no se sugiere otra vez
    splitInfluencer('iig', 'itt')
    expect(useInfluencers.getState().list.map((x) => x.id).sort()).toEqual(['ifb', 'iig', 'itt'])
    expect(sameInfluencerSuggestions(useInfluencers.getState().list)).toHaveLength(0)
  })
  it('mismo usuario o mismo nombre completo en otra red', async () => {
    const { sameInfluencerReason } = await import('@/features/competition/influencers')
    expect(sameInfluencerReason(base('a', 'instagram', 'harry_landy', 'Harry') as never, base('b', 'tiktok', 'harry.landy', 'H') as never)).toMatch(/mismo nombre de usuario/)
    expect(sameInfluencerReason(base('a', 'instagram', 'x1', 'Harry Landy Smith') as never, base('b', 'facebook', 'y2', 'Harry Landy Smith') as never)).toMatch(/mismo nombre/)
    expect(sameInfluencerReason(base('a', 'instagram', 'x1', 'Harry Landy Smith') as never, base('b', 'instagram', 'y2', 'Harry Landy Smith') as never)).toBe('')
  })
})

describe('Influencers · nombre del perfil', () => {
  it('no toma como nombre los títulos de los paneles de Facebook («Chats», «Notificaciones»)', async () => {
    const { parseProfile } = await import('@/features/competition/influencers')
    const text = 'Chats\nYoiker Fashion Club\n12 mil seguidores • 300 seguidos\nEstilista en Holguín\nSalón de belleza · €'
    expect(parseProfile('facebook', { title: 'Facebook', text, meta: { h1: 'Chats', ogTitle: 'Yoiker Fashion Club | Facebook' } }).name).toBe('Yoiker Fashion Club')
    expect(parseProfile('facebook', { title: 'Facebook', text: 'Notificaciones\nAlgo', meta: { h1: 'Notificaciones' } }).name).toBe('')
    expect(parseProfile('instagram', { title: 'Chats', text: '', meta: {} }).name).toBe('')
  })
})

describe('Influencers · referencias de Internet en el informe', () => {
  it('la ficha cita su perfil y dónde se encontró, y la lista final las muestra', async () => {
    const { influencerCardHtml } = await import('@/features/competition/influencers')
    const { refRegistry } = await import('@/lib/refs')
    const r = refRegistry()
    const x = { id: 'a', name: 'Yuli Cocina', handle: 'yuli.cocina', network: 'instagram', url: 'https://www.instagram.com/yuli.cocina/', provinces: ['Holguín'], diaspora: false, followers: 20000, evidence: [{ text: 'Recetas', url: 'https://www.modash.io/es/find-influencers/cuba', source: 'directorio' }], topics: [], kind: 'creador', risk: [], rivals: [], brandMention: false, score: 70, parts: { topic: 0, province: 0, audience: 0, relation: 0, risk: 0 }, status: 'revisar', foundAt: 1, updatedAt: 1 }
    const card = influencerCardHtml(x as never, 'Kanasta24', r)
    expect(card).toContain('href="#ref-1">[1]')
    expect(card).toContain('href="#ref-2">[2]')
    const sec = r.section('Referencias', Date.now())
    expect(sec).toContain('<li id="ref-1"><a name="ref-1"></a>Perfil de Yuli Cocina en Instagram. <a href="https://www.instagram.com/yuli.cocina/">')
    expect(sec).toContain('Directorio de influencers')
  })
})
