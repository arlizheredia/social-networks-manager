/** Comentarios de clientes guardados (de todos los seguimientos o de uno), para medir las automatizaciones. */
import { DB, postLabel, type PComments } from '../db'
import { getPrefs } from '../prefs'
import { useTR } from '../tracking'
import { customerItems, looksRaffle, type Excluded, type Item, type RawItem } from './measure'

export interface AutoPost { id: string; label: string; url: string; raffle: boolean; n: number }
export interface AutoData { at: number; items: Item[]; excluded: Excluded; posts: AutoPost[] }

export async function loadAutoData(): Promise<AutoData> {
  const { posts } = useTR.getState(), byId = new Map(posts.map((p) => [p.id, p]))
  const pcs = (await DB.all<PComments>('pcomments')).filter((x) => x.comments?.length)
  const raw: RawItem[] = pcs.flatMap((pc) => pc.comments.map((c) => ({ c, postId: pc.postId, postAuthor: pc.postAuthor || byId.get(pc.postId)?.author })))
  const { items, excluded } = customerItems(raw, getPrefs().team)
  const n = new Map<string, number>()
  items.forEach((x) => n.set(x.postId, (n.get(x.postId) || 0) + 1))
  return {
    at: Date.now(), items, excluded,
    posts: pcs.map((pc) => {
      const p = byId.get(pc.postId)
      return { id: pc.postId, label: p ? postLabel(p) : pc.title || pc.url || pc.postId, url: p?.url || pc.url || '', raffle: looksRaffle([p?.name, p?.title, p?.text, pc.title].filter(Boolean).join(' ')), n: n.get(pc.postId) || 0 }
    }).sort((a, b) => b.n - a.n),
  }
}
