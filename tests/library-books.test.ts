// Which books a project has: linking, copying, dropping, removing, and a reader that crashes on one of them.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book } from '../src/shared/api'

const profile = mkdtempSync(join(tmpdir(), 'naqsh-books-profile-'))
vi.mock('electron', () => ({ app: { getPath: () => profile }, dialog: {}, shell: { trashItem: async (file: string) => rmSync(file) } }))
// A reader that answers at once, except for books that make it fall over.
vi.mock('../src/main/library/worker?modulePath', async () => {
  const { mkdtempSync, writeFileSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path')
  const file = join(mkdtempSync(join(tmpdir(), 'naqsh-worker-')), 'worker.mjs')
  writeFileSync(file, `import { DatabaseSync } from 'node:sqlite'
    import { basename } from 'node:path'
    import { parentPort, workerData } from 'node:worker_threads'
    let db
    parentPort.on('message', ({ id, file }) => {
      if (file.includes('crash')) process.exit(1)
      if (file.includes('throw')) throw new Error('out of memory')
      if (file.includes('stuck')) { db = new DatabaseSync(workerData.index); db.exec('begin immediate'); throw new Error('stopped in the middle of writing') }
      parentPort.postMessage({ id, progress: 0.5 })
      parentPort.postMessage({ id, row: { id, title: 'Read ' + basename(file), author: '', pages: 3, offset: null, readable: 3, status: 'ready', problem: null } })
    })`)
  return { default: file }
})
const { Library } = await import('../src/main/library/library')
const { dropOld, openStore, saveFailure } = await import('../src/main/library/store')

const libraries: InstanceType<typeof Library>[] = []
afterEach(() => { for (const l of libraries.splice(0)) l.close() })
const project = (): string => { const folder = mkdtempSync(join(tmpdir(), 'naqsh-books-')); for (const d of ['books', '.naqsh', 'elsewhere']) mkdirSync(join(folder, d)); return folder }
const start = async (folder: string, opened = false) => { const library = new Library(folder); libraries.push(library); await library.start(opened); return library }
const settled = async (library: InstanceType<typeof Library>, count: number): Promise<Book[]> => {
  await vi.waitFor(() => { const list = library.list(); expect(list).toHaveLength(count); expect(list.every((b) => b.status === 'ready' || b.status === 'failed')).toBe(true) }, { timeout: 8000, interval: 40 })
  return library.list()
}

describe('the library of a project', () => {
  it('goes on after a book that crashes the reader', async () => {
    const folder = project()
    for (const name of ['a.pdf', 'crash.pdf', 'm.epub', 'throw.pdf', 'z.pdf']) writeFileSync(join(folder, 'elsewhere', name), name)
    const library = await start(folder)
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    await library.add([join(folder, 'elsewhere')], true)
    const books = await settled(library, 5)
    quiet.mockRestore()
    expect(books.map((b) => [b.title, b.status])).toEqual([['crash', 'failed'], ['Read a.pdf', 'ready'], ['Read m.epub', 'ready'], ['Read z.pdf', 'ready'], ['throw', 'failed']])
    expect(books[0]).toMatchObject({ problem: expect.stringContaining('could not be read'), linked: true })
    expect(() => library.text(books[0]!.id, 1)).toThrow('could not be read')
  })
  it('does not wait for a reader that stopped while it was writing, and survives a full disk', async () => {
    const folder = project()
    for (const name of ['a.pdf', 'stuck.pdf', 'z.pdf']) writeFileSync(join(folder, 'elsewhere', name), name)
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const library = await start(folder)
    const began = Date.now()
    await library.add([join(folder, 'elsewhere')], true)
    expect((await settled(library, 3)).map((b) => b.status)).toEqual(['ready', 'ready', 'failed'])
    expect(Date.now() - began).toBeLessThan(6000) // the index would be waited for eight seconds
    const db = openStore(join(folder, 'small.db'))
    db.exec(`pragma max_page_count=${(db.prepare('pragma page_count').get() as { page_count: number }).page_count}`)
    expect(saveFailure(db, 'x'.repeat(100_000), 'A book', 'why')).toMatchObject({ status: 'failed', problem: 'why' })
    db.close(); quiet.mockRestore()
  }, 15_000)
  it('throws away the index of a project that nobody opened for half a year', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'naqsh-index-')); const names = ['0123456789abcdef.db', 'fedcba9876543210.db', 'mine.txt']
    for (const name of names) writeFileSync(join(folder, name), '')
    const old = new Date(Date.now() - 200 * 86_400_000); for (const name of ['0123456789abcdef.db', 'mine.txt']) utimesSync(join(folder, name), old, old)
    dropOld(folder)
    expect(readdirSync(folder)).toEqual(['fedcba9876543210.db', 'mine.txt'])
  })
  it('links without touching and copies into books/', async () => {
    const folder = project(); const file = join(folder, 'elsewhere', 'a.pdf'); writeFileSync(file, 'one'); writeFileSync(join(folder, 'elsewhere', 'b.pdf'), 'two')
    const library = await start(folder)
    await library.add([file], true)
    await library.add([file], false) // already there
    writeFileSync(join(folder, 'books', 'b.pdf'), 'something else')
    await library.add([join(folder, 'elsewhere', 'b.pdf')], false)
    const books = await settled(library, 3)
    const a = books.find((b) => b.linked); const c = books.find((b) => b.file.endsWith('2.pdf'))
    expect(a).toMatchObject({ file, linked: true })
    expect(c).toMatchObject({ file: join(folder, 'books', 'b 2.pdf'), linked: false })
    expect(library.fileOf(a!.id)).toBe(file)
    await library.remove(a!.id)
    expect(existsSync(file)).toBe(true)
    expect(library.fileOf(a!.id)).toBeNull()
    await library.remove(c!.id)
    expect(existsSync(join(folder, 'books', 'b 2.pdf'))).toBe(false)
    expect(JSON.parse(readFileSync(join(folder, '.naqsh', 'library.json'), 'utf8'))).toEqual({ linked: [] })
    await expect(library.add([join(folder, '.naqsh')], true)).rejects.toThrow('no PDF or EPUB')
    await expect(library.add([join(folder, '.naqsh', 'library.json')], true)).rejects.toThrow('Only PDF')
  })
  it('finds a file dropped into books/, waits for downloads, and keeps the id when it is renamed', async () => {
    const folder = project()
    const library = await start(folder)
    writeFileSync(join(folder, 'books', 'new.pdf.part'), 'half')
    writeFileSync(join(folder, 'books', 'new.pdf'), 'half')
    await new Promise((r) => setTimeout(r, 900))
    expect(library.list()).toEqual([])
    writeFileSync(join(folder, 'books', 'new.pdf'), 'the whole book')
    const [book] = await settled(library, 1)
    renameSync(join(folder, 'books', 'new.pdf'), join(folder, 'books', 'better.pdf'))
    await vi.waitFor(() => expect(library.fileOf(book!.id)).toBe(join(folder, 'books', 'better.pdf')), { timeout: 5000 })
  }, 15_000)
  it('keeps a linked book whose disk is not there', async () => {
    const folder = project(); const file = join(folder, 'elsewhere', 'a.pdf'); writeFileSync(file, 'one')
    const first = await start(folder)
    await first.add([file], true); await settled(first, 1)
    renameSync(file, `${file}.away`)
    const again = await start(folder)
    expect(again.list()[0]).toMatchObject({ status: 'failed', problem: expect.stringContaining('not there') })
    expect(again.fileOf(again.list()[0]!.id)).toBeNull()
    renameSync(`${file}.away`, file)
    await again.add([file], true)
    expect((await settled(again, 1))[0]!.status).toBe('ready')
  })
  it('keeps a linked book, and its id, when you marked something in it and then move the project', async () => {
    const folder = project(), away = mkdtempSync(join(tmpdir(), 'naqsh-shelf-')), file = join(away, 'a.pdf'); writeFileSync(file, 'one')
    const first = await start(folder)
    await first.add([away], true); const [{ id }] = await settled(first, 1) as [Book]
    writeFileSync(file, 'one, with a mark')
    await first.add([away], true) // the whole folder again, for a new book in it
    expect((await settled(first, 1))[0]).toMatchObject({ id, status: 'ready' })
    libraries.splice(0); first.close(); renameSync(folder, `${folder} moved`)
    const moved = await start(`${folder} moved`)
    expect((await settled(moved, 1))[0]).toMatchObject({ id, status: 'ready' })
  })
  it('does not take the links of an old project for its own until you add the book again', async () => {
    const away = mkdtempSync(join(tmpdir(), 'naqsh-shelf-')), marked = join(away, 'marked.pdf'), other = join(away, 'private.pdf'); writeFileSync(marked, 'changed since'); writeFileSync(other, 'private')
    const old = (folder: string, linked: object[]): void => { writeFileSync(join(folder, '.naqsh', 'index.db'), 'x'); writeFileSync(join(folder, '.naqsh', 'library.json'), JSON.stringify({ linked })) }
    const mine = project(), theirs = project(), links = [{ id: '00000000000000aa', file: marked }]
    old(theirs, [{ id: '00000000000000ab', file: marked }])
    expect((await settled(await start(theirs), 1))[0]!.status).toBe('failed')
    old(mine, links)
    const library = await start(mine, true)
    expect((await settled(library, 1))[0]!.status).toBe('failed')
    await library.add([marked], true)
    expect((await settled(library, 1))[0]!.status).toBe('ready')
    old(mine, JSON.parse(readFileSync(join(mine, '.naqsh', 'library.json'), 'utf8')).linked.concat([{ id: '00000000000000bb', file: other }])) // what someone puts into it later does not count
    expect((await settled(await start(mine, true), 2)).map((b) => b.status).sort()).toEqual(['failed', 'ready'])
  })
  it('finds a book whose date lies in the future', async () => {
    const folder = project(), file = join(folder, 'books', 'a.pdf'); writeFileSync(file, 'one')
    const later = new Date(Date.now() + 3 * 3_600_000); utimesSync(file, later, later)
    expect((await settled(await start(folder), 1))[0]!.status).toBe('ready')
  })
})
