// Free books with one click: the list, the downloads, and which of them this project already has.
import { stat } from 'node:fs/promises'
import type { ShelfBook } from '@shared/api'
import { answer, Problem, tell } from '../bus'
import { workspace } from '../workspace'
import { Adding, libraryIds } from './adding'
import { BOOKS } from './books'
import { door } from './door'
import { localHost } from './hosts'
import { fetchBook } from './download'
import { sourceOf } from './match'

const adding = new Adding('shelf', 'book', changed)
/** Nothing passes that is not encrypted, and nothing that is this computer or the network around it. */
const secure = door('shelf', (url) => url.protocol === 'https:' && !localHost(url.hostname), true)

/** The library's id of each shelf book in this project: the file we downloaded, or the same file added by hand. */
async function added(folder: string): Promise<Map<string, string>> {
  const ids = await libraryIds(), saved = await adding.saved(folder)
  return new Map(BOOKS.flatMap((b) => { const id = [saved[b.id], b.sha256.slice(0, 16)].find((i) => i && ids.has(i)); return id ? [[b.id, id] as const] : [] }))
}
async function list(): Promise<ShelfBook[]> {
  const { folder } = workspace()
  const have = await added(folder)
  return Promise.all(BOOKS.map(async (b): Promise<ShelfBook> => {
    const now = adding.now(folder, b.id)
    const half = now || have.has(b.id) ? 0 : await stat(adding.half(folder, b.id)).then((s) => s.size, () => 0)
    return { id: b.id, title: b.title, authors: b.authors, field: b.field, level: b.level, why: b.why, licence: b.licence, home: b.home, kind: b.kind, megabytes: Math.max(0.1, Math.round(b.bytes / 1e5) / 10),
      ...(b.pages ? { pages: b.pages } : {}), state: now ? 'loading' : have.has(b.id) ? 'added' : 'free',
      // free with a progress: a part of it is here, and adding continues from there
      ...(now ? { progress: now.progress ?? 0 } : half ? { progress: Math.min(0.99, half / b.bytes) } : {}) }
  }))
}
let telling: NodeJS.Timeout | null = null
function changed(): void {
  telling ??= setTimeout(() => { telling = null; void list().then((books) => tell('shelf:changed', books), () => {}) }, 200)
}

/** Adds the book. When you have it already, it is opened where you were. */
async function add(id: string): Promise<void> {
  const book = sourceOf(id)
  if (!book) throw new Problem('This book is not on the shelf.')
  const { folder } = workspace()
  const here = (await added(folder)).get(id)
  if (here) { tell('open:place', { bookId: here, page: 0 }); return }
  await adding.add(folder, id, async (half, options) => ({ sum: await fetchBook(book, half, { ...options, fetcher: secure }), title: book.title, kind: book.kind }))
}

export function startShelf(): void {
  answer('shelf:list', list)
  answer('shelf:add', ({ id }) => add(id))
  answer('shelf:cancel', ({ id }) => adding.stop(workspace().folder, id))
}
