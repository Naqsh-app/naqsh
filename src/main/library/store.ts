// The index of one project. It holds nothing that cannot be read again from the books, so a damaged or old one is simply made
// new, and one that nobody opened for half a year is thrown away. The worker writes books, the main thread searches.
import { mkdirSync, readdirSync, rmSync, statSync, utimesSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Section } from '@shared/api'
import type { ReadBook } from './read'
import { stems } from './words'

const VERSION = 1 // raise it when the tables or the way pages are read change
const TABLES = `
  create table if not exists files(path text primary key, size int, mtime real, id text);
  create table if not exists books(id text primary key, title text, author text, pages int, offset int, readable int, status text, problem text, sections text);
  create table if not exists pages(id integer primary key, book text, page int, part int, text text, heads text, names text, chapter text, section text, age int, teach text);
  create index if not exists pages_book on pages(book, page, part);
  create table if not exists acronyms(book text, short text, long text, times int);
  create virtual table if not exists words using fts5(heads, teach, rest, content='', contentless_delete=1);`

export interface BookRow { id: string; title: string; author: string; pages: number; offset: number | null; readable: number; status: 'ready' | 'no-text' | 'failed'; problem: string | null }

const remove = (file: string): void => { for (const end of ['', '-wal', '-shm', '-journal']) rmSync(file + end, { force: true }) }
/** Projects move and disappear. Their indexes would stay for ever. */
export function dropOld(folder: string, now = Date.now()): void {
  for (const name of readdirSync(folder)) if (/^[0-9a-f]{16}\.db$/.test(name) && now - statSync(join(folder, name)).mtimeMs > 180 * 86_400_000) remove(join(folder, name))
}

export function openStore(file: string): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true })
  const start = (): DatabaseSync => {
    const db = new DatabaseSync(file)
    try {
      db.exec('pragma busy_timeout=8000')
      const { user_version: version } = db.prepare('pragma user_version').get() as { user_version: number }
      if (version && version !== VERSION) throw new Error('made by another version')
      db.exec('pragma journal_mode=wal; pragma synchronous=normal')
      db.exec(TABLES + `pragma user_version=${VERSION}`)
      db.prepare('select count(*) from books').get()
      utimesSync(file, new Date(), new Date()) // in use
      return db
    } catch (error) { db.close(); throw error }
  }
  try { return start() } catch (error) {
    console.warn('[library] the index is made new:', error instanceof Error ? error.message : error)
    remove(file)
    return start()
  }
}

export function transaction(db: DatabaseSync, run: () => void): void {
  db.exec('begin immediate')
  try { run(); db.exec('commit') } catch (error) { db.exec('rollback'); throw error }
}
function clear(db: DatabaseSync, id: string): void {
  db.prepare('delete from words where rowid in (select id from pages where book=?)').run(id)
  for (const table of ['pages', 'acronyms']) db.prepare(`delete from ${table} where book=?`).run(id)
  db.prepare('delete from books where id=?').run(id)
}
export const forget = (db: DatabaseSync, id: string): void => transaction(db, () => clear(db, id))

export function saveBook(db: DatabaseSync, id: string, book: ReadBook): BookRow {
  // A scan has no text at all, or only a cover page added by a library.
  const status = book.readable < Math.max(1, 0.04 * book.pages) ? 'no-text' : 'ready'
  transaction(db, () => {
    clear(db, id)
    db.prepare('insert into books values(?,?,?,?,?,?,?,?,?)').run(id, book.title, book.author, book.pages, book.offset, book.readable, status, null, JSON.stringify(book.sections))
    const page = db.prepare('insert into pages(book,page,part,text,heads,names,chapter,section,age,teach) values(?,?,?,?,?,?,?,?,?,?)')
    const words = db.prepare('insert into words(rowid,heads,teach,rest) values(?,?,?,?)')
    for (const row of book.rows) {
      const { lastInsertRowid } = page.run(id, row.page, row.part, row.text, row.heads.join('\n'), row.names.join('\n'), row.chapter, row.section, row.age, row.teach)
      if (row.teach || row.rest) words.run(lastInsertRowid, stems([...row.heads, ...row.names].join('\n')).join(' '), row.teach, row.rest)
    }
    const times = new Map<string, number>()
    for (const pair of book.acronyms) times.set(pair.join('\n'), (times.get(pair.join('\n')) ?? 0) + 1)
    const acronym = db.prepare('insert into acronyms values(?,?,?,?)')
    for (const [pair, count] of times) acronym.run(id, ...(pair.split('\n') as [string, string]), count)
  })
  return { id, title: book.title, author: book.author, pages: book.pages, offset: book.offset, readable: book.readable, status, problem: null }
}
export function saveFailure(db: DatabaseSync, id: string, title: string, problem: string): BookRow {
  try {
    transaction(db, () => {
      clear(db, id)
      db.prepare("insert into books values(?,?,'',0,null,0,'failed',?,'[]')").run(id, title, problem)
    })
  } catch (error) { console.error('[library]', error) } // a full disk: the book is tried again when the project is opened next time
  return { id, title, author: '', pages: 0, offset: null, readable: 0, status: 'failed', problem }
}
export const bookRows = (db: DatabaseSync): BookRow[] =>
  db.prepare('select id,title,author,pages,offset,readable,status,problem from books').all() as unknown as BookRow[]
export function sectionsOf(db: DatabaseSync, id: string): Section[] {
  const row = db.prepare('select sections from books where id=?').get(id) as { sections: string } | undefined
  return row ? (JSON.parse(row.sections) as Section[]) : []
}
export function textOf(db: DatabaseSync, id: string, page: number): string | null {
  const rows = db.prepare('select text from pages where book=? and page=? order by part').all(id, page) as { text: string }[]
  return rows.length ? rows.map((r) => r.text).join('\n') : null
}
