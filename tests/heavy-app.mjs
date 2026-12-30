// Very heavy pages in the built app: shown whole, and the window stays quick. npm run build && node tests/heavy-app.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toMain } from './launch.mjs'
import { zipOf } from './library-files.ts'

const page = (body) => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`
const epub = (title, body) => zipOf({ mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  'book.opf': `<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${title}</dc:title></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>`,
  'a.xhtml': page(body) })
const line = 'The caf&#233; sentence that a person would read in a long and ordinary book, number'
const books = {
  'Whole novel': [`${Array.from({ length: 21_000 }, (_, i) => `<p>${line} <i>${i}</i>.</p>`).join('')}<p>LASTWORDS</p>`, true],
  'Two million': [`${Array.from({ length: 24_000 }, (_, i) => `<p>${line} ${i}.</p>`).join('')}<p>LASTWORDS</p>`, true],
  'Short lines': [`${'<p>a</p>'.repeat(200_000)}<p>LASTWORDS</p>`, true],
  'One long word': [`<p>${'x'.repeat(2_500_000)}</p><p>LASTWORDS</p>`, true],
  'Much too long': [`${`<p>${line}</p>`.repeat(60_000)}<p>LASTWORDS</p>`, false],
}
const { app, page: window, errors } = await launch()
const ask = (name, input) => window.evaluate(([n, i]) => globalThis.naqsh.ask(n, i), [name, input])
await ask('workspace:create', { name: 'Heavy books' }); await window.reload(); await toMain(window, 'Heavy books')
const folder = mkdtempSync(join(tmpdir(), 'naqsh-heavy-')), bad = []
for (const [name, [body]] of Object.entries(books)) writeFileSync(join(folder, `${name}.epub`), epub(name, body))
await ask('books:add', { files: [folder], link: true })
let list; do { await window.waitForTimeout(200); list = await ask('books:list') } while (list.length < Object.keys(books).length || list.some((b) => b.status === 'waiting' || b.status === 'reading'))
for (const [name, [, whole]] of Object.entries(books)) {
  try {
    const from = Date.now()
    await window.click(`.node.book:has-text("${name}")`)
    const frame = await (async () => { for (;;) { for (const f of window.frames().filter((f) => f.url().startsWith('blob:'))) if (await f.evaluate(() => document.body?.textContent.includes('very heavy')).catch(() => false)) return f; if (Date.now() - from > 60_000) throw new Error('not shown in a minute'); await window.waitForTimeout(50) } })()
    const shown = Date.now() - from, turning = Date.now()
    await window.keyboard.press('ArrowRight'); await window.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const turned = Date.now() - turning
    const text = await frame.evaluate(() => ({ letters: document.body.textContent.length, last: document.body.textContent.includes('LASTWORDS'), missing: document.body.textContent.includes('not shown'), raw: /&[a-z#]/.test(document.body.textContent) }))
    console.log(`${name}: shown in ${shown} ms, next page ${turned} ms, ${text.letters} letters`)
    assert.equal(text.last, whole, 'the end'); assert.equal(text.missing, !whole, 'says what is missing'); assert.equal(text.raw, false)
    assert.ok(shown < 15_000, 'too slow'); assert.ok(turned < 1500, 'pages turn too slowly')
  } catch (error) { bad.push(`${name}: ${error.message.split('\n')[0]}`) }
  if (process.env.SHOTS) await window.screenshot({ path: join(process.env.SHOTS, `${name}.png`) })
  for (const tab of await window.$$('.tab .close')) await tab.click()
}
await app.close()
console.log(bad.length || errors.length ? `BAD\n${[...bad, ...errors].join('\n')}` : 'all good')
process.exit(bad.length ? 1 : 0)
