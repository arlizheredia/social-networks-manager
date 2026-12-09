/** Lector de datos de una publicación de la extensión: solo toma lo que es de esa publicación. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const src = readFileSync('extension/publisher.js', 'utf8')
const grab = (a: string, b: string) => { const i = src.indexOf(a); return src.slice(i, src.indexOf(b, i)) }
type R = Record<string, string | boolean>
const make = (html: string, finalUrl: string) => new Function('fetch', 'readPostTab', 'shrinkImage', 'sleep',
  `${grab('const NAMED', 'function b64')}\n${grab('const meta = (html, k)', '\n};') + '\n};'}\n${grab('const POSTINFO_HOST', 'async function readPostTab')}\nreturn postinfo`,
)(async () => ({ url: finalUrl, text: async () => html }), async () => null, async (u: string) => u, async () => {}) as (url: string, deep: boolean) => Promise<R>

// como la página real de un enlace /share/p/: otras publicaciones antes y después, y la de este enlace con su id numérico
const other = (id: string, t: number, name: string) => `{"owning_profile":{"__typename":"User","name":"${name}","id":"1"},"post_id":"${id}","creation_time":${t},"x":"${'a'.repeat(5000)}"}`
const html = `<html><head>
<meta property="og:title" content="Kanasta 24" />
<meta property="og:description" content="&#x1f384; &#xbf;Te acuerdas de esas Nochebuenas?" />
<meta property="og:url" content="https://www.facebook.com/kanasta24/posts/-te-acuerdas-de-esas-nochebuenas/122154535077057389/" />
<meta property="og:image" content="https://scontent.xx.fbcdn.net/v/x.jpg?a=1&amp;b=2" />
</head><body><script>${other('111111111111', 1795722273, 'Otra página')}
{"owning_profile":{"__typename":"User","name":"Kanasta 24","id":"61581721673070"},"post_id":"122154535077057389","creation_time":1796303949}
${other('222222222222', 1796767078, 'Otra página')}</script></body></html>`

describe('Datos de una publicación (extensión)', () => {
  it('enlace corto /share/p/: autor y fecha de esa publicación, no de otras de la página', async () => {
    const postinfo = make(html, 'https://www.facebook.com/kanasta24/posts/pfbid02zttaBm3kD9SjcuNBoJxoXLe6okovSttYhA67bmie7DsdTpuEQw9pwhTBEuLDYMmsl?rdid=x')
    const r = await postinfo('https://www.facebook.com/share/p/1AD5Fwfkex', false)
    expect(r).toMatchObject({ ok: true, author: 'Kanasta 24', date: '2026-12-03T13:19:09.000Z', description: '🎄 ¿Te acuerdas de esas Nochebuenas?', image: 'https://scontent.xx.fbcdn.net/v/x.jpg?a=1&b=2' })
  })
  it('sin identificador de la publicación no inventa autor ni fecha', async () => {
    const postinfo = make(html.replace(/122154535077057389/g, '999'), 'https://www.facebook.com/share/p/1AD5Fwfkex')
    const r = await postinfo('https://www.facebook.com/share/p/1AD5Fwfkex', false)
    expect(r.author).toBe('')
    expect(r.date).toBe('')
  })
})
