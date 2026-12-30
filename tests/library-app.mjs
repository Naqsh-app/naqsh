// The library in the real app, with the real books (linked, only read) and some broken files. Build the app first.
//   node tests/library-app.mjs
import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from './launch.mjs'
import { realBooks } from './library-judged.mjs'

const files = realBooks()
const before = files.map((f) => `${statSync(f).size} ${statSync(f).mtimeMs}`).join()
const other = mkdtempSync(join(tmpdir(), 'naqsh-files-'))
const small = files.find((f) => statSync(f).size < 400_000)
writeFileSync(join(other, 'half.pdf'), readFileSync(files.find((f) => statSync(f).size > 1_000_000)).subarray(0, 300_000))
writeFileSync(join(other, 'not a book.epub'), 'hello')
writeFileSync(join(other, 'empty.pdf'), '')

const first = await launch()
const { page } = first
const ask = (name, input) => page.evaluate(([n, i]) => window.naqsh.ask(n, i), [name, input])
await page.evaluate(() => { window.log = []; window.naqsh.on('books:changed', (books) => window.log.push([performance.now(), books.filter((b) => b.status === 'ready').length, books.find((b) => b.status === 'reading')?.progress])) })
const project = await ask('workspace:create', { name: 'Library test' })
await assert.rejects(ask('books:text', { id: 'nothing', page: 1 }), /not in the library/)

let started = Date.now()
await ask('books:add', { files: [...files, ...readdirSync(other).map((f) => join(other, f))], link: true })
console.log(`linked ${files.length} files in ${Date.now() - started} ms`)
// While books are being read the app must answer quickly.
let slowest = 0
for (;;) {
  const start = Date.now()
  const books = await ask('books:list')
  slowest = Math.max(slowest, Date.now() - start)
  if (!books.some((b) => b.status === 'waiting' || b.status === 'reading')) break
  await new Promise((done) => setTimeout(done, 50))
}
console.log(`all read after ${((Date.now() - started) / 1000).toFixed(1)} s; slowest answer meanwhile ${slowest} ms`)
const log = await page.evaluate(() => window.log)
console.log(`${log.length} progress events, for example`, log.filter((l) => l[2] > 0).slice(0, 5).map((l) => l[2].toFixed(2)).join(' '))
const books = await ask('books:list')
console.log(Object.entries(Object.groupBy(books, (b) => b.status)).map(([status, list]) => `${status}: ${list.length}`).join(', '))
for (const b of books.filter((b) => b.status === 'failed')) console.log('  failed:', b.title, '|', b.problem)
assert.equal(books.filter((b) => b.status === 'failed').length, 3)

for (const query of ['state feedback', 'observab', 'LQR', '反馈', '"(', 'eigenvalue assignment']) {
  started = performance.now()
  const hits = await ask('books:search', { query, limit: 5 })
  console.log(`"${query}" ${(performance.now() - started).toFixed(0)} ms:`, hits.slice(0, 2).map((h) => `${h.bookTitle.slice(0, 30)} p${h.page}${h.teaches ? ' teaches' : ''} "${h.quote ?? ''}"`).join(' | '))
}
const rugh = books.find((b) => b.title.includes('Rugh'))
console.log('sections of a book without an outline:', (await ask('books:sections', { id: rugh.id })).length, 'offset', rugh.offset)
assert.match(await ask('books:text', { id: rugh.id, page: 262 }), /Eigenvalue Assignment/)
await assert.rejects(ask('books:text', { id: rugh.id, page: 9999 }), /has the pages 1 to/)
const inside = await ask('books:search', { query: 'controllability', bookId: rugh.id, limit: 20 })
assert.ok(inside.length > 5 && inside.every((h) => h.bookId === rugh.id))

// A file dropped into books/, then a copied one, then both taken away.
copyFileSync(small, join(project.folder, 'books', 'dropped.pdf'))
let dropped
for (let n = 0; n < 100 && !dropped; n++) {
  await new Promise((done) => setTimeout(done, 100))
  dropped = (await ask('books:list')).find((b) => !b.linked && b.status !== 'waiting' && b.status !== 'reading')
}
assert.ok(dropped?.file.endsWith('dropped.pdf'))
await page.evaluate((id) => fetch(`naqsh-book://file/${id}`).then((r) => r.arrayBuffer()).then((b) => b.byteLength), dropped.id).then((size) => assert.equal(size, statSync(small).size))
await ask('books:remove', { id: books.find((b) => b.status === 'failed').id })
assert.equal((await ask('books:list')).filter((b) => b.status === 'failed').length, 2)

started = performance.now()
const found = await ask('catalog:find', { query: 'Calculus Made Easy, Thompson' }).catch((error) => String(error))
console.log(`catalogue ${(performance.now() - started).toFixed(0)} ms:`, JSON.stringify(found[0] ?? found))
assert.deepEqual(first.errors, [])
await first.app.close()

const second = await launch({ profile: first.profile, home: first.home })
started = Date.now()
const again = await second.page.evaluate(async (folder) => { await window.naqsh.ask('workspace:open', { folder }); return window.naqsh.ask('books:list') }, project.folder)
console.log(`opened again in ${Date.now() - started} ms with ${again.filter((b) => b.status === 'ready').length} books ready`)
assert.ok(!again.some((b) => b.status === 'waiting' || b.status === 'reading'))
assert.equal((await second.page.evaluate(() => window.naqsh.ask('books:search', { query: 'observability' })))[0].teaches, true)
await second.app.close()
assert.equal(files.map((f) => `${statSync(f).size} ${statSync(f).mtimeMs}`).join(), before, 'linked books were changed')
assert.ok(existsSync(join(project.folder, '.naqsh', 'library.json')))
console.log('ok', project.folder)
