// Papers from arXiv with one click: search, download, and which of them this project already has.
import { app } from 'electron'
import type { Paper } from '@shared/api'
import { paperId } from '@shared/papers'
import { answer, Problem, tell } from '../bus'
import { Adding, libraryIds } from '../shelf/adding'
import { door } from '../shelf/door'
import { Cancelled, fetchBook } from '../shelf/download'
import { workspace } from '../workspace'
import { arxiv, type Found, LIMITED, refusedBy, Turns } from './arxiv'

/** Only arXiv itself, only encrypted. It gets no cookies back. */
export const allowed = (url: URL): boolean => url.protocol === 'https:' && !url.port && ['arxiv.org', 'export.arxiv.org'].includes(url.hostname)
const pass = door('papers', allowed)
const get = ((url: string, init?: RequestInit) => pass(url, { ...init, credentials: 'omit' })) as typeof fetch
const turns = new Turns()
/** For the PDF: the same pause before each request as for a search. */
const polite = (async (url: string, init?: RequestInit) => {
  await turns.pace()
  const reply = await get(url, init)
  if (refusedBy(reply, turns)) throw new Problem(LIMITED)
  return reply
}) as typeof fetch
const adding = new Adding('papers', 'paper', changed)

type Now = Pick<Paper, 'state' | 'progress'>
/** Papers of this project that are here or loading, by id without version. */
async function here(folder: string): Promise<Map<string, Now & { book?: string }>> {
  const ids = await libraryIds(), saved = await adding.saved(folder)
  const list = new Map<string, Now & { book?: string }>()
  for (const [id, book] of Object.entries(saved)) if (paperId(id) === id && ids.has(book)) list.set(id, { state: 'added', book })
  for (const [id, { progress }] of adding.loading(folder)) list.set(id, { state: 'loading', ...(progress === undefined ? {} : { progress }) })
  return list
}
const nowOf = ({ state, progress }: Now): Now => ({ state, ...(progress === undefined ? {} : { progress }) })

const telling = new Set<string>()
/** Tells the window, at most a few times a second. Only about the project that is open. */
function changed(folder: string, id: string): void {
  const what = `${folder}\n${id}`
  if (telling.has(what)) return
  telling.add(what)
  setTimeout(() => {
    telling.delete(what)
    void here(folder).then((list) => { if (workspace().folder === folder) tell('papers:changed', { id, ...nowOf(list.get(id) ?? { state: 'free' }) }) }).catch(() => {})
  }, 200)
}

/** "OptNet: Differentiable Optimization (Brandon Amos, 2017)". A name on a disk has room for 255 bytes. */
export function fileTitle({ title, authors, year }: Pick<Found, 'title' | 'authors' | 'year'>): string {
  const short = (text: string, bytes: number): string => {
    if (Buffer.byteLength(text) <= bytes) return text
    let cut = text
    while (Buffer.byteLength(cut) > bytes) cut = cut.slice(0, -1)
    return cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut
  }
  return `${short(title, 150)} (${authors[0] ? `${short(authors[0], 50)}, ` : ''}${year})`
}

export function startPapers(): void {
  const source = arxiv(get, turns, app.getVersion())
  /** Adds the paper. When you have it already, it is opened where you were. */
  async function add(wanted: string): Promise<void> {
    const id = paperId(String(wanted))
    if (!id) throw new Problem('This is not a paper on arXiv.')
    const { folder } = workspace()
    const book = (await here(folder)).get(id)?.book
    if (book) { tell('open:place', { bookId: book, page: 0 }); return }
    await adding.add(folder, id, (half, options) => {
      const work = turns.take(async () => {
        if (options.signal.aborted) throw new Cancelled() // while it waited for its turn
        const paper = await source.paper(id)
        const sum = await fetchBook({ url: `https://arxiv.org/pdf/${paper.id}`, kind: 'pdf', most: 100_000_000 }, half, { ...options, wait: 3000, fetcher: polite })
        return { sum, title: fileTitle(paper), kind: 'pdf' as const }
      })
      // Cancel works at once, also while the paper waits.
      return new Promise((done, fail) => { options.signal.addEventListener('abort', () => fail(new Cancelled()), { once: true }); work.then(done, fail) })
    })
  }
  answer('papers:find', async ({ query }) => {
    const found = await source.find(String(query))
    const list = await Promise.resolve().then(() => here(workspace().folder)).catch(() => new Map<string, Now>()) // no project yet: a shared path is being opened
    return found.map((paper): Paper => ({ ...paper, ...nowOf(list.get(paperId(paper.id)!) ?? { state: 'free' }) }))
  })
  answer('papers:here', async () => [...await here(workspace().folder)].map(([id, now]) => ({ id, ...nowOf(now) })))
  answer('papers:add', ({ id }) => add(id))
  answer('papers:cancel', ({ id }) => adding.stop(workspace().folder, paperId(String(id)) ?? ''))
}
