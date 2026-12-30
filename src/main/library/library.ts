// The books of one open project: which there are, reading them one at a time, and asking the index.
// Copied books live in books/. Linked ones stay where they are and are only read; .naqsh/library.json lists them.
// The index with their text is kept with the settings of the app, not in the project. So a project that you share does not
// carry the text of your linked books, and a project from someone else cannot bring an index of its own.
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, type FSWatcher } from 'node:fs'
import { constants, copyFile, mkdir, rm, stat, unlink } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { setImmediate as breathe } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'
import { app, shell } from 'electron'
import type { Book, Hit, Place, Section } from '@shared/api'
import { Problem, tell } from '../bus'
import { own, watchTree, whyNot } from '../contained'
import { replace } from '../replace'
import { readJson, refused, saveJson } from '../workspace'
import { filedAs, findBooks, hashFile, type Found } from './files'
import { kindOf, titleFromFile } from './names'
import { searchBooks, type SearchOptions } from './search'
import { bookRows, dropOld, forget, openStore, saveFailure, sectionsOf, textOf, type BookRow } from './store'
import { termKey } from './terms'
import type { Job, Report } from './worker'
import workerFile from './worker?modulePath'

interface Entry extends Book { problem?: string; missing?: boolean } // problem: why it failed, for the user. missing: there is no file that may be opened
interface Linked { id: string; file: string }
const SILENCE = 120_000 // a book that gives no sign of life for this long has hung the reader
const MOST = 20 * 60_000 // and one that is still busy after this long is not a normal book. The others should not wait for it
const QUIET = 2000 // a file in books/ that changed less than this ago may still be downloading
const short = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16)
/** Which files were linked on this computer, as "id path". Not in the index: that is made new when a project moves, and thrown away after a while. */
const oursFile = (): string => join(app.getPath('userData'), 'links.json')

export class Library {
  private readonly books = new Map<string, Entry>()
  private linked: Linked[] = []
  private ours = new Set<string>()
  private readonly db: DatabaseSync
  private readonly folder: string
  private readonly index: string
  private worker: Worker | null = null
  private reading: string | null = null
  private since = 0 // when reading this book began
  private alarm: NodeJS.Timeout | null = null
  private watcher: FSWatcher | null = null
  private later: NodeJS.Timeout | null = null
  private telling: NodeJS.Timeout | null = null
  private scanning: Promise<void> = Promise.resolve()
  private closed = false
  private version = 0 // grows when the searchable books change

  constructor(private readonly project: string) {
    this.folder = join(project, 'books')
    this.index = join(app.getPath('userData'), 'index', `${short(project)}.db`)
    this.db = openStore(this.index)
    try { dropOld(dirname(this.index)) } catch (error) { console.error('[library] old indexes were not removed:', error) }
  }
  /** opened: this folder was opened on this computer before. */
  async start(_opened = false): Promise<void> {
    const saved = await readJson<{ linked?: Linked[] }>(join(this.project, '.naqsh', 'library.json'), {})
    this.linked = (Array.isArray(saved?.linked) ? saved.linked : []).filter((l) => /^[0-9a-f]{16}$/.test(String(l?.id)) && typeof l.file === 'string' && isAbsolute(l.file) && kindOf(l.file))
    const ours = await readJson<unknown>(oursFile(), []).catch(() => [])
    this.ours = new Set(Array.isArray(ours) ? ours : [])
    const old = own(this.project, '.naqsh', 'index.db') // where the index was until version 0.4. A file in the project proves nothing, so its links count again only when you add them
    for (const end of ['', '-wal', '-shm']) await rm(old + end, { force: true }).catch(() => {})
    if (this.closed) return
    await this.scan(true)
    if (this.closed) return
    void this.scan() // now with the files we have never seen
    this.watch()
  }
  private watch(): void {
    this.watcher?.close()
    this.watcher = null
    if (whyNot(this.project, 'books')) return
    try {
      this.watcher = watchTree(this.folder, () => this.scanSoon(400))
      this.watcher.on('error', () => {})
    } catch { /* new files are found when the project is opened again */ }
  }
  /** After books/ became a link, or is a real folder again. */
  lookAgain(): void { if (!this.closed) { this.watch(); this.scanSoon(0) } }
  close(): void {
    this.closed = true
    this.watcher?.close()
    for (const timer of [this.alarm, this.later, this.telling]) if (timer) clearTimeout(timer)
    const worker = this.worker
    this.worker = null
    void worker?.terminate()
    this.db.close()
  }
  list(): Book[] {
    return [...this.books.values()].map(({ missing: _, ...book }) => book).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
  }
  fileOf(id: string): string | null { const book = this.books.get(id); return book && !book.missing && !this.away(book) ? book.file : null }
  /** Why a book in books/ may not be opened now: a link may have come in since we looked. Null: it may. */
  private away({ file, linked }: Book): string | null { return linked ? null : whyNot(this.project, file) }
  /** Tells the window, at most a few times a second. */
  private changed(): void {
    this.telling ??= setTimeout(() => { this.telling = null; tell('books:changed', this.list()) }, 120)
  }

  // ---------- which books are there ----------
  private scanSoon(wait: number): void {
    if (this.closed) return
    if (this.later) clearTimeout(this.later)
    this.later = setTimeout(() => { this.later = null; void this.scan() }, wait)
  }
  /** Looks at the folder and the linked files. quick: only files we know, so that opening a project does not wait. */
  private scan(quick = false): Promise<void> {
    this.scanning = this.scanning.then(() => this.look(quick)).catch((error: unknown) => { if (!this.closed) console.error('[library]', error) })
    return this.scanning
  }
  private async look(quick: boolean): Promise<void> {
    if (this.closed) return
    const rows = new Map(bookRows(this.db).map((row) => [row.id, row]))
    const seen = new Set<string>()
    let waiting = false
    const away = whyNot(this.project, 'books')
    // Then they stay in the list with the reason, and their text is kept for when the real folder is back.
    if (away) for (const book of [...this.books.values()]) if (!book.linked) { seen.add(book.id); this.put(book.id, book.file, false, rows.get(book.id), away) }
    for (const found of away ? [] : await findBooks(this.folder)) {
      if (this.closed) return
      if (found.link) { // it could lead to any file of yours, so it is shown but not read
        const id = short(found.path)
        seen.add(id)
        this.put(id, found.path, false, undefined, 'This is only a link to a file in another place. Add that file itself.')
        continue
      }
      let id = this.known(found)
      if (!id) {
        if (quick) continue
        if (Math.abs(Date.now() - found.mtime) < QUIET) { waiting = true; continue } // a disk from a camera or another time zone can say tomorrow
        id = await hashFile(found.path).catch(() => null)
        if (!id || this.closed) continue
        this.remember(found, id)
        this.changed() // many large books take minutes: show the ones we have
      }
      if (seen.has(id)) continue // the same book twice
      seen.add(id)
      this.put(id, found.path, false, rows.get(id))
    }
    for (const { id, file } of [...this.linked]) {
      if (seen.has(id)) continue
      const problem = await this.refused(id, file)
      if (this.closed) return
      seen.add(id)
      this.put(id, file, true, rows.get(id), problem)
      if (!quick) this.changed()
    }
    if (!quick) {
      const linked = new Set(this.linked.map((l) => l.id)) // may have grown in the meantime
      for (const id of [...this.books.keys()]) if (!seen.has(id) && !linked.has(id)) { this.books.delete(id); if (this.reading === id) this.stopReading() }
      for (const id of rows.keys()) if (!this.books.has(id)) forget(this.db, id)
    }
    if (waiting) this.scanSoon(QUIET + 100)
    this.version++
    this.changed()
    this.next()
  }
  /** Why a linked book is not opened. The list of links lies in the project, so in a project from someone else it could name any file
   *  of yours. Only a link that was made on this computer counts. Whoever knows a file and where it lies may still not have the AI
   *  read it without you. Null: it may be read. */
  private async refused(id: string, file: string): Promise<string | null> {
    const ours = this.ours.has(`${id} ${file}`) || this.db.prepare('select 1 from files where path=? and id=?').get(file, id)
    // Nothing is even looked up: only asking for a file on another computer already tells that computer who you are.
    if (!ours) return `This link was not made on this computer: ${file}. To read it here, add the book again.`
    const info = await stat(file).catch(() => null)
    return info?.isFile() ? null : `The file is not there any more: ${file}`
  }
  private async trust(links: Linked[]): Promise<void> {
    for (const { id, file } of links) this.ours.add(`${id} ${file}`)
    await saveJson(oursFile(), [...this.ours]).catch((error) => console.error('[library] links were not remembered:', error))
  }
  private known(found: Found): string | null {
    const row = this.db.prepare('select id from files where path=? and size=? and mtime=?').get(found.path, found.size, found.mtime) as { id: string } | undefined
    return row?.id ?? null
  }
  private remember(found: Found, id: string): void {
    try { this.db.prepare('insert or replace into files values(?,?,?,?)').run(found.path, found.size, found.mtime, id) } catch (error) { console.error('[library]', error) } // a full disk: it is looked at again next time
  }
  private put(id: string, file: string, linked: boolean, row: BookRow | undefined, missing: string | null = null): void {
    const old = this.books.get(id)
    const base = { id, file, linked, kind: kindOf(file) ?? 'pdf' as const }
    let book: Entry
    if (row) book = { ...base, title: row.title, ...(row.author ? { author: row.author } : {}), pages: row.pages, offset: row.offset, status: row.status, ...(row.problem ? { problem: row.problem } : {}) }
    else if (this.reading === id && old) book = { ...old, ...base }
    else book = { ...base, title: titleFromFile(file), pages: 0, offset: null, status: 'waiting' }
    this.books.set(id, missing ? { ...book, status: 'failed', missing: true, problem: missing } : book)
  }

  // ---------- reading them, one at a time ----------
  private next(): void {
    if (this.closed || this.reading) return
    const book = [...this.books.values()].find((b) => b.status === 'waiting')
    if (!book) { this.stopReading(); return } // the reader gives its memory back
    const away = this.away(book)
    if (away) { this.put(book.id, book.file, false, undefined, away); this.changed(); this.next(); return }
    this.reading = book.id
    this.since = Date.now()
    this.books.set(book.id, { ...book, status: 'reading', progress: 0 })
    this.changed()
    if (!this.worker) {
      const worker = new Worker(workerFile, { workerData: { index: this.index }, resourceLimits: { maxOldGenerationSizeMb: 2048 } })
      worker.on('message', (report: Report) => { if (worker === this.worker) this.heard(report) })
      worker.on('error', (error) => { console.error('[library] the reader stopped:', error); if (worker === this.worker) this.gaveUp() })
      worker.on('exit', () => { if (worker === this.worker) this.gaveUp() })
      this.worker = worker
    }
    this.watchdog()
    this.worker.postMessage({ id: book.id, file: book.file, kind: book.kind } satisfies Job)
  }
  private watchdog(): void {
    if (this.alarm) clearTimeout(this.alarm)
    this.alarm = setTimeout(() => this.gaveUp(), SILENCE)
  }
  private heard(report: Report): void {
    if (this.closed || report.id !== this.reading) return
    const book = this.books.get(report.id)
    if ('progress' in report) {
      if (Date.now() - this.since > MOST) { this.gaveUp(); return }
      this.watchdog()
      if (book) this.books.set(report.id, { ...book, progress: report.progress })
    } else {
      this.quiet()
      if (book) this.put(report.id, book.file, book.linked, report.row)
      this.version++
      this.next()
    }
    this.changed()
  }
  private quiet(): void { if (this.alarm) clearTimeout(this.alarm); this.alarm = null; this.reading = null }
  private stopReading(): void { const worker = this.worker; this.worker = null; void worker?.terminate(); this.quiet() }
  /** The reader hung or crashed. That book failed; the others go on with a new reader. */
  private gaveUp(): void {
    const id = this.reading, worker = this.worker
    this.worker = null
    if (this.alarm) clearTimeout(this.alarm)
    // Until it is really gone it may still be writing, and hold the index.
    void Promise.resolve(worker?.terminate()).catch(() => {}).then(() => {
      if (this.closed || this.reading !== id) return
      this.quiet()
      const book = id ? this.books.get(id) : undefined
      if (book) this.put(book.id, book.file, book.linked, saveFailure(this.db, book.id, book.title, 'This file could not be read. It may be damaged.'))
      this.changed()
      this.next()
    })
  }

  // ---------- changes by the user ----------
  private saveLinks(): Promise<void> { return saveJson(join(this.project, '.naqsh', 'library.json'), { linked: this.linked }) }
  /** Files, or folders with books in them. */
  async add(paths: string[], link: boolean): Promise<void> {
    const files: Found[] = []
    let folder = false
    for (const path of paths) {
      const info = await stat(path).catch(() => null)
      if (info?.isDirectory()) { folder = true; files.push(...await findBooks(path)) }
      else if (info?.isFile() && kindOf(path)) files.push({ path, size: info.size, mtime: info.mtimeMs })
    }
    if (!files.length) throw new Problem(folder ? 'There are no PDF or EPUB files in this folder.' : 'Only PDF and EPUB files can be added.')
    let unread = 0
    const made: Linked[] = []
    for (const found of files) {
      if (this.closed) return
      if (found.path.startsWith(this.folder + sep)) continue // already in books/, the scan finds it
      // A file that is linked already keeps its id, also when it changed since (you marked something in it): your notes and the path point to that id.
      const again = link ? this.linked.find((l) => l.file === found.path && this.books.get(l.id)?.file === l.file) : undefined
      const id = again?.id ?? this.known(found) ?? await hashFile(found.path).catch(() => null)
      if (this.closed) return
      if (!id) { unread++; continue }
      this.remember(found, id)
      const old = this.books.get(id)
      if (old && !old.missing) continue
      const file = link ? found.path : await this.copy(found.path, id)
      for (const l of this.linked) if (l.file === file && l.id !== id) this.books.delete(l.id) // a link we did not trust, or an older content
      this.linked = this.linked.filter((l) => l.id !== id && l.file !== file)
      if (link) this.linked.push({ id, file })
      // Only an id that belongs to the content counts in other projects too. One that came with a project may be anything.
      if (link && !this.ours.has(`${id} ${file}`) && (!again || await hashFile(file).catch(() => null) === id)) made.push({ id, file })
      this.put(id, file, link, bookRows(this.db).find((row) => row.id === id))
      if (link || old) await this.saveLinks()
      if (this.closed) return
      this.changed()
      this.next()
    }
    if (made.length) await this.trust(made)
    await this.scan()
    if (unread) throw new Problem(unread === files.length ? 'These files cannot be opened.' : `${unread} of ${files.length} files could not be opened. The others were added.`)
  }
  private async copy(from: string, id: string): Promise<string> {
    own(this.project, 'books')
    const end = extname(from)
    const name = basename(from, end)
    let to = join(this.folder, name + end)
    for (let n = 2; existsSync(to); n++) to = join(this.folder, `${name} ${n}${end}`)
    const part = join(this.folder, `.${randomUUID().slice(0, 13)}.tmp`) // not a book until it is complete. Short, because names of books are often as long as a name can be
    try {
      await mkdir(this.folder, { recursive: true })
      await copyFile(from, part, constants.COPYFILE_FICLONE | constants.COPYFILE_EXCL)
      const info = await stat(part)
      this.remember({ path: to, size: info.size, mtime: info.mtimeMs }, id)
      await replace(part, to)
    } catch (error) {
      await unlink(part).catch(() => {})
      throw (error as NodeJS.ErrnoException).code === 'ENOSPC' ? new Problem('There is not enough space on this disk to copy the book. Link it instead.') : refused('The book was not added.', error)
    }
    return to
  }
  async remove(id: string): Promise<void> {
    this.need(id)
    for (const found of await findBooks(own(this.project, 'books'))) if ((found.link ? short(found.path) : this.known(found)) === id) {
      try { await shell.trashItem(found.path) } catch { throw new Problem('This book could not be moved to the trash.') }
    }
    this.linked = this.linked.filter((l) => l.id !== id)
    await this.saveLinks()
    await this.scan()
  }

  // ---------- questions ----------
  private need(id: string): Entry {
    const book = this.books.get(id)
    if (!book) throw new Problem('This book is not in the library any more.')
    return book
  }
  sections(id: string): Section[] { this.need(id); return sectionsOf(this.db, id) }
  text(id: string, page: number): string {
    const book = this.need(id)
    const text = textOf(this.db, id, page)
    if (text !== null) return text
    if (book.status === 'waiting' || book.status === 'reading') throw new Problem(`"${book.title}" is still being read. Try again in a moment.`)
    if (book.status === 'failed') throw new Problem(book.problem ?? 'This book could not be read.')
    throw new Problem(`"${book.title}" has the pages 1 to ${book.pages}.`)
  }
  search(queries: string[], options: SearchOptions = {}): Hit[] {
    const where = new Map([...this.books.values()].map((b) => [b.id, filedAs(b.file, b.linked ? '' : this.folder)]))
    return searchBooks(this.db, where, queries, options)
  }

  private found = new Map<string, Place | null>()
  private foundFor = -1
  /** For terms without a page: the page of your books that teaches them, when there is one. */
  async teaching(terms: string[]): Promise<Map<string, Place>> {
    if (this.foundFor !== this.version) { this.found.clear(); this.foundFor = this.version }
    const places = new Map<string, Place>()
    let searched = 0
    for (const term of terms) {
      const key = termKey(term)
      let place = this.found.get(key)
      if (place === undefined && searched++ < 60) {
        await breathe() // each search takes some milliseconds; let the window in between
        if (this.closed) return places
        const hit = this.search([term], { limit: 3 }).find((h) => h.teaches)
        place = hit ? { bookId: hit.bookId, page: hit.page, ...(hit.quote ? { quote: hit.quote } : {}) } : null
        this.found.set(key, place)
      }
      if (place) places.set(key, place)
    }
    return places
  }
}
