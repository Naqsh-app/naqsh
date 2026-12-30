// One click, for the books of the shelf and for papers: download to a half file, put it into books/, and remember which book of the library it became.
import { createHash } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { BookKind } from '@shared/api'
import { handle } from '../bus'
import { own } from '../contained'
import { readJson, refused, saveJson, workspace } from '../workspace'
import { Cancelled, type Options, shelve } from './download'

export interface Running { stop: AbortController; progress?: number }
export interface Fetched { sum: string; title: string; kind: BookKind } // title: the name of the file in books/
export type Fetch = (half: string, options: Pick<Options, 'signal' | 'progress' | 'mark' | 'what' | 'check'>) => Promise<Fetched>

export const libraryIds = async (): Promise<Set<string>> => {
  const reply = await handle('books:list', undefined)
  return new Set('value' in reply ? (reply.value as { id: string }[]).map((b) => b.id) : [])
}
const key = (folder: string, id: string): string => `${folder}\n${id}`
/** Not in the project: a half that came with a project from someone else has no mark here, so it is not taken for the beginning of the book. */
const markOf = (half: string): string => join(app.getPath('userData'), 'shelf', `${createHash('sha256').update(half).digest('hex').slice(0, 16)}.json`)

export class Adding {
  private readonly running = new Map<string, Running>() // by project and book: a download goes on when you open another project
  private saving: Promise<void> = Promise.resolve()
  /** place: the folder for halves in .naqsh, and the name of the file that remembers. changed: called when a download begins, moves or ends. */
  constructor(private readonly place: 'shelf' | 'papers' | 'web', private readonly what: 'book' | 'paper' | 'file', private readonly changed: (folder: string, id: string) => void) {}

  now(folder: string, id: string): Running | undefined { return this.running.get(key(folder, id)) }
  /** Everything that is loading for this project. */
  loading(folder: string): [id: string, now: Running][] { return [...this.running].filter(([k]) => k.startsWith(`${folder}\n`)).map(([k, now]) => [k.slice(folder.length + 1), now]) }
  stop(folder: string, id: string): void { this.now(folder, id)?.stop.abort() }
  half(folder: string, id: string): string { return own(folder, '.naqsh', this.place, `${id.replace(/[^\w.-]/g, '_')}.part`) }

  private file(folder: string): string { return join(folder, '.naqsh', `${this.place}.json`) } // our id: library id
  /** The file may come from someone else, so it can hold anything. Only names of books in the library count. */
  async saved(folder: string): Promise<Record<string, string>> {
    const saved = await readJson<unknown>(this.file(folder), {})
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, string> : {}
  }
  /** One after the other, so two books that finish together are both remembered. */
  private remember(folder: string, id: string, inLibrary: string): Promise<void> {
    const next = this.saving.then(async () => saveJson(this.file(folder), { ...await this.saved(folder), [id]: inLibrary }))
    this.saving = next.catch(() => {})
    return next
  }

  async add(folder: string, id: string, fetch: Fetch): Promise<void> {
    if (this.now(folder, id)) return
    const now: Running = { stop: new AbortController() }
    this.running.set(key(folder, id), now)
    this.changed(folder, id)
    const open = (): boolean => workspace().folder === folder
    try {
      const half = this.half(folder, id)
      const check = (): void => { this.half(folder, id); own(folder, 'books') } // a download takes a while, and a link can come in meanwhile
      const { sum, title, kind } = await fetch(half, { mark: markOf(half), what: this.what, check, signal: now.stop.signal, progress: (done) => { now.progress = done; this.changed(folder, id) } })
      const inLibrary = sum.slice(0, 16) // the library names a book by the start of its checksum
      await this.remember(folder, id, inLibrary)
      const have = open() && (await libraryIds()).has(inLibrary)
      check()
      if (have) await rm(half, { force: true })
      else await shelve(half, join(folder, 'books'), title, kind)
      // The library notices the file by itself after a moment. Until then the button would offer the book again.
      for (let n = 0; n < 60 && open() && !(await libraryIds()).has(inLibrary); n++) await new Promise((next) => setTimeout(next, 250))
    } catch (error) {
      if (!(error instanceof Cancelled)) throw refused(`The ${this.what} was not added.`, error)
    } finally {
      this.running.delete(key(folder, id))
      this.changed(folder, id)
    }
  }
}
