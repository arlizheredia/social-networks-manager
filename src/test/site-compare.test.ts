import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { compareSites, scoreSite, totalOf, type SiteAudit } from '@/features/competition/siteAudit'

/* auditHtml de la extensión, cargada tal cual del archivo (con sus ayudantes ent y meta) */
const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (start: string, end: string) => { const i = src.indexOf(start); return src.slice(i, src.indexOf(end, i)) }
const auditHtml = new Function(`${grab('const ent =', 'function b64')}\n${grab('const meta =', '/* Vista previa')}\n${grab('function auditHtml', 'const linksOf')}\nreturn auditHtml`)() as (h: string, u: string, ms: number) => SiteAudit

const SHOP = `<!doctype html><html lang="es"><head><title>Kanasta24 · Combos a domicilio en Cuba</title>
<meta name="viewport" content="width=device-width"><meta name="description" content="Combos de comida a domicilio">
<meta property="og:image" content="https://k24.com/og.jpg"><link rel="icon" href="/f.png">
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;700&display=swap" rel="stylesheet"><style>.b{color:#e30613}.c{background:#e30613}.d{color:#1d3557}</style>
<script src="https://www.googletagmanager.com/gtag/js"></script></head><body>
<h1>Combos de comida a domicilio</h1><h2>Ofertas</h2><img src="a.jpg" alt="Combo"><img src="b.jpg" loading="lazy">
<a href="/combos">Ver combos</a><button>Añadir al carrito</button><a href="/cart">Carrito</a><a href="https://wa.me/1555">WhatsApp</a>
<a href="https://facebook.com/k24">Facebook</a><a href="https://instagram.com/k24">Instagram</a>
<p>Combo familiar $49.99 · Combo pollo 35 USD · Envío gratis desde 60 USD</p><p>Opiniones de clientes ★★★★★</p><p>Garantía de entrega. Pago seguro. Preguntas frecuentes.</p>
</body></html>`

describe('La extensión mide la portada de un sitio', () => {
  it('detecta móvil, compra, contacto, confianza, marketing y estilo', () => {
    const a = auditHtml(SHOP, 'https://k24.com/', 900)
    expect(a).toMatchObject({ https: true, mobile: true, lang: 'es', description: true, ogImage: true, favicon: true, cart: true, whatsapp: true, reviews: true, promo: true, images: 2, imgAlt: 50, lazy: 1 })
    expect(a.cta).toBeGreaterThanOrEqual(2)
    expect(a.trust).toBeGreaterThanOrEqual(3)
    expect(a.social).toEqual(['facebook', 'instagram'])
    expect(a.tracking).toEqual(['Google Analytics'])
    expect(a.fonts).toEqual(['Poppins'])
    expect(a.colors[0]).toBe('#e30613')
    expect(a.prices).toBeGreaterThanOrEqual(2)
    expect(a.h1).toBe('Combos de comida a domicilio')
  })
  it('un sitio pobre puntúa bajo', () => {
    const a = auditHtml('<html><head><title>Tienda</title></head><body><p>Bienvenidos</p></body></html>', 'http://tienda.com/', 4000)
    expect(a).toMatchObject({ https: false, mobile: false, cart: false, whatsapp: false, reviews: false, cta: 0 })
    expect(totalOf(scoreSite(a))).toBeLessThan(15)
  })
})

describe('Comparativa del sitio oficial con la competencia', () => {
  const good = auditHtml(SHOP, 'https://rival.com/', 800)
  const poor = auditHtml('<html lang="es"><head><title>Kanasta24</title></head><body><h1>Kanasta24</h1><p>Combos para Cuba. Escríbenos.</p></body></html>', 'https://kanasta24.com/', 3200)
  it('dice qué mejorar en el sitio de la marca, con quién de la competencia ya lo hace', () => {
    const c = compareSites({ name: 'Kanasta24', audit: poor, combos: 1 }, [{ name: 'Rival Uno', audit: good, combos: 12 }, { name: 'Sin sitio', audit: null }])!
    expect(c.rows.map((r) => r.name)).toEqual(['Kanasta24', 'Rival Uno'])
    expect(c.rows[1].total).toBeGreaterThan(c.rows[0].total)
    expect(c.improve[0]).toMatch(/teléfono/)
    // los botones de compra no se recomiendan en el informe
    expect(c.improve.some((x) => /botones de compra/.test(x))).toBe(false)
    expect(c.improve.some((x) => /catálogo de combos con precio en el sitio: 1 frente a 12/.test(x))).toBe(true)
    expect(c.improve.some((x) => /Acelerar la carga/.test(x))).toBe(true)
    expect(c.ideas[0]).toMatch(/Rival Uno/)
    expect(c.strengths).toEqual([])
  })
  it('reconoce los puntos fuertes de la marca', () => {
    const c = compareSites({ name: 'Kanasta24', audit: good, combos: 12 }, [{ name: 'Rival', audit: poor, combos: 0 }])!
    expect(c.strengths.length).toBeGreaterThan(2)
    expect(c.improve.every((x) => !/teléfono|botones de compra/.test(x))).toBe(true)
  })
  it('sin ningún sitio medido no hay comparativa', () => {
    expect(compareSites({ name: 'K' }, [{ name: 'R' }])).toBeNull()
  })
})
