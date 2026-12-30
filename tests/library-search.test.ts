// The index and the search, notes, terms and the catalogue.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ReadingPath, Term } from '../src/shared/api'
import { catalog, freeLinkOf, plainQuery, type Doc } from '../src/main/library/catalog'
import { filedAs, findBooks, hashFile } from '../src/main/library/files'
import { linksOf, noteTitle, placeOfLink, readNotes, searchNotes } from '../src/main/library/notes'
import { readBook } from '../src/main/library/read'
import { passage, searchBooks, wantedOf } from '../src/main/library/search'
import { bookRows, forget, openStore, saveBook, saveFailure, sectionsOf, textOf } from '../src/main/library/store'
import { keepDone, mergeTerm, withReading } from '../src/main/library/terms'
import { stems } from '../src/main/library/words'
import { epubOf, pdfOf } from './library-files'

const folder = mkdtempSync(join(tmpdir(), 'naqsh-search-'))
const more = Array.from({ length: 3 }, () => 'The closed loop is computed from the matrices of the plant and the text goes on for some lines.')
let db: DatabaseSync
const where = new Map<string, string>()
async function add(id: string, name: string, bytes: Buffer): Promise<void> {
  mkdirSync(join(folder, name, '..'), { recursive: true })
  writeFileSync(join(folder, name), bytes)
  saveBook(db, id, await readBook(join(folder, name), name.endsWith('pdf') ? 'pdf' : 'epub', () => {}))
  where.set(id, filedAs(join(folder, name), folder))
}
beforeAll(async () => {
  db = openStore(join(folder, 'index.db'))
  await add('notes', 'Notes.pdf', pdfOf([
    ['1. Eigenvalue assignment', 'Choose the gain so that the closed loop gets the wanted eigenvalues.', ...more],
    ['Later we mention pole placement once more, among other things.', ...more],
    ['2. Something else', 'Nothing about that topic is written on this page.', ...more],
    ['3. Exercises', 'Balance a unicycle.', ...more]]))
  await add('other', 'Other.pdf', pdfOf([['A page about cooking.', 'Pole placement is only mentioned.', ...more]]))
  await add('short', 'Fermentation/Handout.pdf', pdfOf([['Day 3', 'What yeast does with sugar, and why the dough grows.', ...more]]))
  await add('bread', 'bread.epub', epubOf([`<h1>Bread</h1><p>${more.join(' ')}</p><h2>Gluten network</h2><p>${more.join(' ')} The gluten network (GN) is the web that holds the gas. ${more.join(' ')}</p>`, '<h1>Ofen</h1><p>Die Kruste heißt Rinde. 面包 很 好.</p>']))
})

describe('search', () => {
  it('finds the page with the other name as heading before pages that mention the term', () => {
    const hits = searchBooks(db, where, ['pole placement', 'placing closed-loop poles'])
    expect(hits[0]).toMatchObject({ bookId: 'notes', page: 1, teaches: true, quote: 'Eigenvalue assignment', bookTitle: 'Notes' })
    expect(hits.find((h) => h.bookId === 'other')).toMatchObject({ teaches: false, quote: 'Pole placement is only mentioned.' })
  })
  it('still finds what only an exercise says, and unfinished words', () => {
    expect(searchBooks(db, where, ['unicycle'])[0]).toMatchObject({ bookId: 'notes', page: 4, teaches: false })
    expect(searchBooks(db, where, ['unicy'])[0]).toMatchObject({ page: 4 })
  })
  it('uses the folder of a short handout', () => expect(searchBooks(db, where, ['fermentation'])[0]?.bookId).toBe('short'))
  it('shows the sentence in a long EPUB section, and other languages', () => {
    expect(searchBooks(db, where, ['gluten network'])[0]).toMatchObject({ bookId: 'bread', page: 1, section: 'Bread > Gluten network', teaches: true })
    expect(searchBooks(db, where, ['holds the gas'])[0]?.quote).toBe('The gluten network (GN) is the web that holds the gas.')
    expect(searchBooks(db, where, ['面包'])[0]).toMatchObject({ bookId: 'bread', page: 2 })
    expect(searchBooks(db, where, ['Rinde'])[0]).toMatchObject({ page: 2 })
  })
  it('learns short names from the books', () => expect(searchBooks(db, where, ['GN'])[0]).toMatchObject({ bookId: 'bread', section: 'Bread > Gluten network' }))
  it('keeps limits, one book, and only books of the library', () => {
    expect(searchBooks(db, where, ['pole placement'], { limit: 1 })).toHaveLength(1)
    expect(searchBooks(db, where, ['pole placement'], { bookId: 'other' }).map((h) => h.bookId)).toEqual(['other'])
    expect(searchBooks(db, new Map(), ['pole placement'])).toEqual([])
  })
  it('takes any text as a query', () => {
    for (const query of ['"', '()', 'the of', 'x AND (y', 'NEAR(a b)', 'zzz', '', '*', 'heads: x', '\0', '💡', 'a'.repeat(5000)]) expect(Array.isArray(searchBooks(db, where, [query])), query).toBe(true)
    expect(searchBooks(db, where, [])).toEqual([])
  })
  it('looks for other names too, keeping the rest of a longer name', () => {
    const wanted = wantedOf(['pole placement', 'closed-loop system'])
    expect(wanted.get(stems('eigenvalue assignment').join(' '))).toBe(1)
    expect(wanted.get(stems('closed loop system').join(' '))).toBeLessThan(1)
    expect(wantedOf(['linear quadratic regulator (LQR)']).has('lqr')).toBe(true)
    expect(wantedOf(['discrete-time state-space model']).has(stems('discrete time state equation').join(' '))).toBe(true)
  })
  it('cuts passages between words', () => {
    const text = `${'word '.repeat(300)}the needle is here ${'word '.repeat(300)}`
    expect(passage(text, ['needle'], 200)).toMatch(/^… (?:word )+the needle is here (?:word )*word …$/)
    expect(passage('short', ['x'], 200)).toBe('short')
  })
})
describe('store', () => {
  it('gives text and sections, replaces and forgets a book', () => {
    expect(textOf(db, 'bread', 1)).toMatch(/^Bread\n[\s\S]*\nGluten network\n/)
    expect(textOf(db, 'bread', 9)).toBeNull()
    expect(sectionsOf(db, 'notes').map((s) => s.page)).toEqual([1, 3, 4])
    saveFailure(db, 'gone', 'Gone', 'It is broken.')
    expect(bookRows(db).find((b) => b.id === 'gone')).toMatchObject({ status: 'failed', problem: 'It is broken.' })
    forget(db, 'gone')
    expect(bookRows(db)).toHaveLength(4)
  })
  it('makes a damaged index new', () => {
    writeFileSync(join(folder, 'bad.db'), 'this is not a database, it is only some text that is long enough')
    expect(bookRows(openStore(join(folder, 'bad.db')))).toEqual([])
  })
  it('finds books in folders and names them by content', async () => {
    writeFileSync(join(folder, 'Copy.pdf'), pdfOf([['x']])); writeFileSync(join(folder, '.hidden.pdf'), 'x'); writeFileSync(join(folder, 'paper.pdf.crdownload'), 'x')
    const found = (await findBooks(folder)).map((f) => f.path.slice(folder.length + 1))
    expect(found).toEqual(['bread.epub', 'Copy.pdf', join('Fermentation', 'Handout.pdf'), 'Notes.pdf', 'Other.pdf'])
    expect(await hashFile(join(folder, 'Copy.pdf'))).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('notes', () => {
  it('reads all kinds of links, but not in code', () => {
    const links = linksOf(['---', 'x: "[[front]]"', '---', 'See [[Feedback]], [[Gain|the gain]] and [[Loop#Second part]].', '[page 12](naqsh://book/ab12?page=12&quote=a%20%28b%29) and [two](<naqsh://book/cd?page=3>)',
      '`[[code]]`', '```', '[[more code]]', '```', '[model](../project/model.py#L3) [web](https://x.org/a.md) [n](naqsh://note/My%20note) [[]] naqsh://book/ef?page=2'].join('\n'))
    expect(links.names).toEqual(['Feedback', 'Gain', 'Loop', 'My note'])
    expect(links.places).toEqual([{ bookId: 'ab12', page: 12, quote: 'a (b)' }, { bookId: 'cd', page: 3 }, { bookId: 'ef', page: 2 }])
    expect(links.files).toEqual(['../project/model.py'])
  })
  it('refuses links that make no sense', () => {
    for (const link of ['naqsh://book/', 'naqsh://book/a?page=0', 'naqsh://book/a?page=x', 'https://book/a']) expect(placeOfLink(link), link).toBeNull()
    expect(placeOfLink('naqsh://book/a?page=2&quote=100%')).toEqual({ bookId: 'a', page: 2, quote: '100%' })
  })
  it('takes the title from the first heading, else from the file', () => {
    expect(noteTitle('```\n# code\n```\n## The **gain** of [[K|a loop]] ##\n# Later', 'notes/a.md')).toBe('The gain of a loop')
    expect(noteTitle('#tag only', 'notes/My note.md')).toBe('My note')
  })
  it('lists and searches', async () => {
    mkdirSync(join(folder, 'notes', 'deep'), { recursive: true })
    writeFileSync(join(folder, 'notes', 'a.md'), '# Feedback\nThe café loop\nis closed by a sensor.')
    writeFileSync(join(folder, 'notes', 'deep', 'b.md'), 'loop\n\nThe closed loop is stable.')
    writeFileSync(join(folder, 'notes', 'c.txt'), 'closed loop')
    const notes = await readNotes(folder)
    expect(notes.map((n) => [n.path, n.title])).toEqual([['notes/deep/b.md', 'b'], ['notes/a.md', 'Feedback']])
    expect(searchNotes(notes, 'Closed Loop')).toEqual([{ path: 'notes/deep/b.md', line: 3, text: 'The closed loop is stable.' }, { path: 'notes/a.md', line: 2, text: 'The café loop' }])
    expect(searchNotes(notes, 'cafe')).toHaveLength(1)
    expect(searchNotes(notes, '  ')).toEqual([])
  })
})

describe('terms and the path', () => {
  const term: Term = { term: 'State feedback', meaning: 'm', state: 'explained', yourWords: 'mine', place: { bookId: 'a', page: 1 } }
  const path: ReadingPath = { goal: '', field: '', summary: '', firstBuild: '', steps: [{ id: '1', title: 'Loops', why: '', terms: ['gain'], done: true }, { id: '2', title: 'Poles', why: '', terms: ['pole'], done: false }] }
  it('never forgets what you explained', () => {
    expect(mergeTerm([term], { term: 'state-feedback', meaning: '', state: 'new' })).toEqual([term])
    expect(mergeTerm([term], { ...term, meaning: 'better', yourWords: 'mine again' })[0]).toMatchObject({ meaning: 'better', yourWords: 'mine again', state: 'explained' })
    expect(mergeTerm([term], { ...term, yourWords: '', state: 'read' })[0]).toEqual({ term: 'State feedback', meaning: 'm', state: 'read', place: { bookId: 'a', page: 1 } })
    expect(mergeTerm([term], { term: ' new  one ', meaning: '', state: 'new' })[1]!.term).toBe('new one')
  })
  it('counts terms of a finished step as read', () => {
    const terms: Term[] = [{ term: 'Gains', meaning: '', state: 'new' }, { term: 'pole', meaning: '', state: 'new' }]
    expect(withReading(terms, path).map((t) => t.state)).toEqual(['read', 'new'])
    expect(withReading(terms, null)).toEqual(terms)
  })
  it('keeps finished steps when the path is made again', () => {
    const next = keepDone({ ...path, steps: [{ id: '1', title: 'Something new', why: '', terms: [], done: false }, { id: '1', title: 'Loops', why: '', terms: [], done: false }] }, path)
    expect(next.steps.map((s) => [s.id, s.done])).toEqual([['1', false], ['1-2', true]])
  })
})

// Real answers of openlibrary.org, shortened.
const open = (url: string, name = 'ia', format = 'web') => ({ access: 'open-access', format, url, provider_name: name })
const PUBLIC: Doc = { key: '/works/OL1084219W', title: 'Calculus Made Easy', author_name: ['Silvanus Phillips Thompson'], first_publish_year: 1914, ebook_access: 'public', cover_i: 173276,
  editions: { docs: [{ ebook_access: 'printdisabled', providers: [{ access: 'sample', format: 'web', url: 'https://archive.org/details/calculusmadeeasy1983thom?view=theater&wrapper=false', provider_name: 'ia' }] }] } }
const FREE: Doc = { ...PUBLIC, editions: { docs: [{ ebook_access: 'public', providers: [open('https://archive.org/details/calculusmadeeasy00thom_850?view=theater&wrapper=false'), open('https://archive.org/download/x/x.pdf', 'ia', 'pdf')] }] } }
const BORROW: Doc = { key: '/works/OL47830280W', title: 'Pride and Prejudice and Zombies', author_name: ['Seth Grahame-Smith'], ebook_access: 'borrowable', editions: { docs: [{ ebook_access: 'borrowable', providers: [{ access: 'borrow', format: 'web', url: 'https://archive.org/details/prideprejudicezo0000seth', provider_name: 'ia' }] }] } }
const OPENSTAX: Doc = { key: '/works/OL1W', title: 'Introductory Statistics', ebook_access: 'public', editions: { docs: [{ ebook_access: 'public', providers: [open('https://archive.org/details/introductorystat0000illo_f1g0'), open('https://openstax.org/details/books/introductory-statistics', 'openstax')] }] } }
const AUDIO: Doc = { key: '/works/OL2W', title: 'Pride and Prejudice', ebook_access: 'public', editions: { docs: [{ ebook_access: 'public', providers: [open('https://librivox.org/1480', 'librivox', 'audio'), open('https://archive.org/details/pride_prejudice_krs_librivox')] }] } }
describe('catalogue', () => {
  it('offers only copies that everyone may read', () => {
    expect(freeLinkOf(FREE)).toBe('https://archive.org/details/calculusmadeeasy00thom_850')
    expect(freeLinkOf(OPENSTAX)).toBe('https://openstax.org/details/books/introductory-statistics')
    for (const doc of [PUBLIC, BORROW, AUDIO, { key: 'x' }]) expect(freeLinkOf(doc)).toBeUndefined()
  })
  const server = (...replies: (object | Error)[]) => {
    const asked: URL[] = []
    return { asked, get: async (url: string) => { asked.push(new URL(url)); const reply = replies.shift() ?? { docs: [] }; if (reply instanceof Error) throw reply; return Response.json(reply, { status: 'status' in reply ? Number(reply.status) : 200 }) } }
  }
  it('looks for the public edition when another one was shown, and remembers', async () => {
    const { asked, get } = server({ docs: [PUBLIC, BORROW, { title: 'No address' }] }, { docs: [FREE] })
    const find = catalog(get, '1')
    const books = await find('Calculus: made easy!')
    expect(books).toEqual([{ title: 'Calculus Made Easy', authors: ['Silvanus Phillips Thompson'], year: 1914, link: 'https://openlibrary.org/works/OL1084219W', freeLink: 'https://archive.org/details/calculusmadeeasy00thom_850', cover: 'https://covers.openlibrary.org/b/id/173276-M.jpg' },
      { title: 'Pride and Prejudice and Zombies', authors: ['Seth Grahame-Smith'], link: 'https://openlibrary.org/works/OL47830280W' }])
    expect(asked.map((u) => u.searchParams.get('q'))).toEqual(['Calculus made easy', 'Calculus made easy ebook_access:public'])
    expect(await find('calculus made easy')).toBe(books)
    expect(asked).toHaveLength(2)
  })
  it('tries again without the subtitle, and gives nothing for nothing', async () => {
    const { asked, get } = server({ docs: [] }, { docs: [BORROW] })
    expect(await catalog(get, '1')('Pride and Prejudice: a very special edition')).toHaveLength(1)
    expect(asked[1]!.searchParams.get('q')).toBe('Pride and Prejudice')
    expect(await catalog(get, '1')(' :"( ')).toEqual([])
  })
  it('explains problems and asks again next time', async () => {
    const { get } = server(new TypeError('fetch failed'), Object.assign(new Error(), { name: 'TimeoutError' }), { status: 429 }, { status: 502 }, { nothing: 1 }, { docs: [BORROW] })
    const find = catalog(get, '1')
    for (const text of ['Are you online?', 'does not answer', 'wait a little', 'has a problem', 'cannot read']) await expect(find('x')).rejects.toThrow(text)
    expect(await find('x')).toHaveLength(1)
  })
  it('does not remember an answer when the search for the free copy failed', async () => {
    const { get } = server({ docs: [PUBLIC] }, new Error('gone'), { docs: [FREE] })
    const find = catalog(get, '1')
    expect((await find('x'))[0]!.freeLink).toBeUndefined()
    expect((await find('x'))[0]!.freeLink).toBeDefined()
  })
  it('sends plain words only', () => expect(plainQuery('title:"A" AND (b OR c)~2 [x TO y]')).toBe('title A and b or c 2 x to y'))
})
