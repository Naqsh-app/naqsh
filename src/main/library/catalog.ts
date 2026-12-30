// Books you do not have yet, from Open Library. Only what the catalogue really holds is returned, so nobody can make up a book.
//
// Which copies we call free: the catalogue must say that the edition's text is public ("ebook_access": "public", which means
// anyone may read all of it, without a loan or an account) AND name a provider with "access": "open-access" and an https
// page to read it. That is so for the public domain (Project Gutenberg, Standard Ebooks, scans) and for openly licensed
// books (OpenStax and others). Books to borrow, previews, copies for print-disabled readers and sound recordings are not
// offered as free, and neither is a copy the catalogue does not describe.
import type { CatalogBook } from '@shared/api'
import { Problem } from '../bus'
import { asCatalog, onShelf } from '../shelf/match'

interface Provider { access?: string; format?: string; url?: string; provider_name?: string }
interface Edition { ebook_access?: string; providers?: Provider[] }
export interface Doc { key?: string; title?: string; subtitle?: string; author_name?: string[]; first_publish_year?: number; ebook_access?: string; cover_i?: number; editions?: { docs?: Edition[] } }
const FIELDS = 'key,title,subtitle,author_name,first_publish_year,ebook_access,cover_i,editions,editions.key,editions.ebook_access,editions.providers'
const LIMIT = 10

export function freeLinkOf(doc: Doc): string | undefined {
  for (const edition of doc.editions?.docs ?? []) {
    if (edition.ebook_access !== 'public') continue
    const providers = edition.providers ?? []
    if (providers.some((p) => /librivox/i.test(`${p.provider_name} ${p.url}`))) continue // a sound recording
    const open = providers.filter((p) => p.access === 'open-access' && p.format !== 'audio' && /^https:\/\//.test(p.url ?? ''))
    // A page made by a publisher or by volunteers reads better than a scan, and a web page is better than a direct download.
    const best = open.sort((a, b) => Number(a.provider_name === 'ia') - Number(b.provider_name === 'ia') || Number(a.format !== 'web') - Number(b.format !== 'web'))[0]
    if (best) return best.url!.replace(/\?view=theater&wrapper=false$/, '')
  }
  return undefined
}
export function toBook(doc: Doc, free = freeLinkOf(doc)): CatalogBook | null {
  if (!doc.title?.trim() || !/^\/(?:works|books)\/OL\d+[WM]$/.test(doc.key ?? '')) return null
  return { title: doc.title.trim() + (doc.subtitle ? `: ${doc.subtitle.trim()}` : ''), authors: (doc.author_name ?? []).slice(0, 6), link: `https://openlibrary.org${doc.key}`,
    ...(doc.first_publish_year ? { year: doc.first_publish_year } : {}), ...(free ? { freeLink: free } : {}),
    ...(doc.cover_i && doc.cover_i > 0 ? { cover: `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` } : {}) }
}
/** Plain words only: the search has its own signs and operators. */
export const plainQuery = (query: string): string =>
  query.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}' ]+/gu, ' ').replace(/\b(?:AND|OR|NOT|TO)\b/g, (w) => w.toLowerCase()).replace(/\s+/g, ' ').trim().slice(0, 200)

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>
export function catalog(get: Fetch, version: string, now: () => number = Date.now): (query: string) => Promise<CatalogBook[]> {
  const cache = new Map<string, { at: number; books: Promise<CatalogBook[]> }>()
  const ask = async (q: string): Promise<Doc[]> => {
    let reply: Response
    try {
      reply = await get(`https://openlibrary.org/search.json?${new URLSearchParams({ q, fields: FIELDS, limit: String(LIMIT) })}`,
        { headers: { 'User-Agent': `NAQSH/${version} (desktop reading app)`, Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) })
    } catch (error) {
      throw new Problem((error as Error).name === 'TimeoutError' ? 'Open Library does not answer right now. Try again in a minute.' : 'Open Library cannot be reached. Are you online?')
    }
    if (!reply.ok) throw new Problem(reply.status === 429 ? 'Open Library asks us to wait a little. Try again in a minute.' : 'Open Library has a problem right now. Try again in a minute.')
    const body = await reply.json().catch(() => null) as { docs?: Doc[] } | null
    if (!body || !Array.isArray(body.docs)) throw new Problem('Open Library sent an answer we cannot read. Try again in a minute.')
    return body.docs
  }
  const find = async (query: string, incomplete: () => void): Promise<CatalogBook[]> => {
    let words = plainQuery(query)
    let docs = await ask(words)
    if (!docs.length && /[:;(,]/.test(query)) { // a subtitle or an edition can be too much
      const short = plainQuery(query.split(/[:;(,]/)[0]!)
      if (short && short !== words) { words = short; docs = await ask(words) }
    }
    // The catalogue shows one edition of each book. When another edition is the public one, ask for that.
    const free = new Map(docs.map((d) => [d.key, freeLinkOf(d)]))
    if (docs.some((d) => d.ebook_access === 'public' && !free.get(d.key))) {
      for (const doc of await ask(`${words} ebook_access:public`).catch((): Doc[] => { incomplete(); return [] })) if (!free.get(doc.key)) free.set(doc.key, freeLinkOf(doc))
    }
    return docs.flatMap((doc) => toBook(doc, free.get(doc.key)) ?? [])
  }
  return (query) => {
    const key = plainQuery(query).toLowerCase()
    if (!key) return Promise.resolve([])
    const old = cache.get(key)
    if (old && now() - old.at < 3_600_000) return old.books
    const books = find(query, () => cache.delete(key))
    cache.set(key, { at: now(), books })
    books.catch(() => cache.delete(key)) // ask again next time
    if (cache.size > 200) cache.delete(cache.keys().next().value!)
    return books
  }
}

const plainTitle = (title: string): string => plainQuery(title.split(':')[0]!).toLowerCase()
/** Books of our shelf that fit the search come first. The same title in the catalogue is left out. */
export function shelfFirst(query: string, found: CatalogBook[]): CatalogBook[] {
  const shelf = onShelf(query).map(asCatalog)
  const titles = new Set(shelf.map((b) => plainTitle(b.title)))
  return [...shelf, ...found.filter((b) => !titles.has(plainTitle(b.title)))]
}
