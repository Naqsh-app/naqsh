// What you write is never lost and never lands in the wrong place, tried in the built app: npm run build && node tests/notes-app.mjs
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toMain } from './launch.mjs'

const bad = [], check = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'BAD ', what, ok ? '' : more); if (!ok) bad.push(what) }
const profile = mkdtempSync(join(tmpdir(), 'naqsh-profile-')), folder = mkdtempSync(join(tmpdir(), 'naqsh-notes-')), other = mkdtempSync(join(tmpdir(), 'naqsh-other-'))
const at = (name) => join(folder, 'notes', name), text = (name) => (existsSync(at(name)) ? readFileSync(at(name), 'utf8') : null)
for (const name of ['notes', 'project', 'books']) mkdirSync(join(folder, name))
for (const name of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) writeFileSync(at(`${name}.md`), `start ${name}\n`)
writeFileSync(at('windows.md'), 'one\r\ntwo\r\n'); writeFileSync(at('mixed.md'), 'one\r\ntwo\n'); writeFileSync(at('latin.md'), Buffer.from('caf\xe9 '.repeat(20), 'latin1'))
writeFileSync(join(profile, 'recent.json'), JSON.stringify([folder, other]))

async function start() {
  const run = await launch({ profile })
  const { page } = run
  await toMain(page, folder)
  const open = async (name) => { await page.click(`.node:text-is("${name}")`); await page.waitForSelector(`.cm-content[aria-label="notes/${name}.md"]`); await page.click('.cm-content'); await page.keyboard.press('ControlOrMeta+End') }
  const said = () => page.textContent('.editor-bar')
  return { ...run, open, said }
}

let run = await start(), { page } = run
// Two seconds of nothing: a file that was only opened stays as it is, to the last byte.
for (const name of ['windows', 'mixed']) { await run.open(name); await page.waitForTimeout(300) }
await run.open('a')
check('opening a file does not change it', text('windows.md') === 'one\r\ntwo\r\n' && text('mixed.md') === 'one\r\ntwo\n')
await run.open('windows'); await page.keyboard.type('three'); await page.waitForTimeout(1200)
check('line ends of Windows are kept', text('windows.md') === 'one\r\ntwo\r\nthree', JSON.stringify(text('windows.md')))

await run.open('a'); await page.keyboard.type('typed'); await run.open('b')
await page.waitForTimeout(400)
check('text is saved when you go to another tab at once', text('a.md') === 'start a\ntyped')

await run.open('g')
for (let i = 0; i < 4; i++) { await page.keyboard.type(`${i}`); await page.keyboard.press('Control+Backslash'); await page.waitForFunction(() => document.activeElement?.closest('.cm-content')?.getAttribute('aria-label') === 'notes/g.md'); await page.keyboard.press('ControlOrMeta+End'); await page.keyboard.type('x') }
await page.waitForTimeout(1200)
check('text stays in one note when you move it to the other side while you write', text('g.md') === 'start g\n0x1x2x3x' && !readdirSync(join(folder, 'notes')).some((n) => n.includes('my version')), `${text('g.md')} ${readdirSync(join(folder, 'notes'))}`)
await run.open('b')

await page.keyboard.type('mine'); writeFileSync(at('b.md'), 'theirs\n'); await page.waitForTimeout(1200)
check('a file that changed elsewhere is not replaced', text('b.md') === 'theirs\n' && /also changed outside/.test(await run.said()))
await run.open('c'); await page.waitForTimeout(500)
check('and your text is kept beside it when you leave', text('b.md') === 'theirs\n' && text('b (my version).md') === 'start b\nmine', readdirSync(join(folder, 'notes')).join())

renameSync(at('c.md'), at('moved.md')); await page.waitForTimeout(800)
check('it says so when the file is gone', /moved or deleted/.test(await run.said()) && text('c.md') === null)
await page.keyboard.type('!'); await page.waitForTimeout(1200)
check('and what you write then is not lost', text('c.md') === 'start c\n!' && text('moved.md') === 'start c\n')

const quote = (title, words) => page.evaluate(([title, words]) => window.dispatchEvent(new CustomEvent('note-quote', { detail: { text: words, place: { bookId: 'x', page: 1 }, book: { title, offset: null, kind: 'pdf' } } })), [title, words])
const before = readFileSync(at('latin.md'))
for (const tab of await page.$$('.tab .close')) await tab.click()
await quote('latin', 'a quote'); await page.waitForTimeout(1000)
check('a quote never replaces a note that cannot be read', readFileSync(at('latin.md')).equals(before), readFileSync(at('latin.md'), 'latin1').slice(0, 80))
for (const tab of await page.$$('.tab .close')) await tab.click()
await run.open('d'); await page.keyboard.type('own words'); await quote('Book', 'first quote'); await quote('Book', 'second quote'); await page.waitForTimeout(1500)
check('two quick quotes and your own words are all there', ['own words', 'first quote', 'second quote'].every((w) => text('d.md').includes(w)), text('d.md'))

// Writing itself: links, directions, and the keys of the app.
await run.open('a'); await page.keyboard.press('Enter'); await page.keyboard.type('[[wind'); await page.waitForSelector('.cm-tooltip-autocomplete li'); await page.waitForTimeout(150); await page.keyboard.press('Enter'); await page.keyboard.type('!'); await page.waitForTimeout(1100)
check('a suggestion closes the link once', text('a.md').endsWith('\n[[windows]]!'), JSON.stringify(text('a.md')))
await page.keyboard.press('Enter'); await page.keyboard.type('التغذية الراجعة تصحح الخطأ'); await page.keyboard.press('Enter'); await page.keyboard.type('Feedback corrects the error'); await page.waitForTimeout(1000)
const sides = (selector) => page.evaluate((selector) => [...document.querySelectorAll(selector)].filter((el) => /[\u0600-\u06ff]|Feedback/.test(el.textContent)).map((el) => { const range = document.createRange(); range.selectNodeContents(el); const words = range.getBoundingClientRect(), box = el.getBoundingClientRect(); return words.left - box.left > box.right - words.right ? 'right' : 'left' }).join(), selector)
check('each line runs in its own direction', await sides('.cm-line') === 'right,left', await sides('.cm-line'))
if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'arabic-note.png') })
await page.keyboard.press('Home'); await page.keyboard.press('ArrowUp'); await page.keyboard.press('Home'); await page.keyboard.type('أولا '); await page.waitForTimeout(1000)
check('and the cursor follows it', text('a.md').includes('\nأولا التغذية'), JSON.stringify(text('a.md')))
const press = (key) => run.app.evaluate(({ BrowserWindow, Menu }, keyCode) => { const entry = process.platform === 'darwin' && Menu.getApplicationMenu().items.flatMap((i) => i.submenu?.items ?? []).find((i) => i.accelerator === `CmdOrCtrl+${keyCode}`); if (entry) return entry.click(); const { webContents } = BrowserWindow.getAllWindows()[0]; webContents.focus(); for (const type of ['keyDown', 'keyUp']) webContents.sendInputEvent({ type, keyCode, modifiers: [process.platform === 'darwin' ? 'meta' : 'control'] }) }, key)
await page.click('.cm-content'); await press('G'); await page.waitForTimeout(600)
check('Ctrl+G opens the graph from a note', Boolean(await page.$('.tab.on:has-text("Graph")')))
await run.open('a'); await page.keyboard.type('late'); await page.click('.node:text-is("a")', { button: 'right' }); await page.click('[role=menuitem]:text-is("Rename")'); await page.keyboard.type('renamed'); await page.keyboard.press('Enter'); await page.waitForTimeout(1200)
check('what you write just before you rename a note goes along', text('a.md') === null && /late/.test(text('renamed.md')) && Boolean(await page.$('.cm-content[aria-label="notes/renamed.md"]')), readdirSync(join(folder, 'notes')).join())
renameSync(at('renamed.md'), at('a.md')); writeFileSync(at('a.md'), 'start a\ntyped'); await page.waitForTimeout(600)
for (const tab of await page.$$('.tab .close')) await tab.click()

if (process.platform !== 'win32') {
  await run.open('e'); chmodSync(join(folder, 'notes'), 0o555); await page.keyboard.type('later'); await page.waitForTimeout(1200)
  check('it says so when a note cannot be saved', /Not saved/.test(await run.said()) && text('e.md') === 'start e\n')
  await run.open('d'); await page.waitForTimeout(400)
  check('it says so when you leave that note', /not saved yet/.test(await page.textContent('.toasts')))
  await run.open('e'); await page.waitForTimeout(1200)
  check('and the text is still there', /later/.test(await page.textContent('.cm-content')) && /Not saved/.test(await run.said()))
  chmodSync(join(folder, 'notes'), 0o755); await page.click('text=Try again'); await page.waitForTimeout(400)
  check('and saves it when it can', text('e.md') === 'start e\nlater', text('e.md'))
}
// Another project, before the note is saved by itself.
writeFileSync(join(profile, 'recent.json'), JSON.stringify([folder, other]))
await run.open('f'); await page.keyboard.type('last')
await page.evaluate((folder) => window.naqsh.ask('workspace:open', { folder }), other); await page.waitForTimeout(1200)
check('text goes into the project it was written in', text('f.md') === 'start f\nlast' && !existsSync(join(other, 'notes', 'f.md')), `${text('f.md')} ${readdirSync(join(other, 'notes'))}`)
check('without errors', run.errors.length === 0, run.errors.join(' '))
await run.app.close()

run = await start(); page = run.page
await run.open('f'); for (let i = 0; i < 100; i++) await page.keyboard.type('word ', { delay: 10 }) // five seconds or more, without a pause
const crashed = new Promise((done) => run.app.on('close', done)); if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(run.app.process().pid), '/T', '/F']); else run.app.process().kill('SIGKILL') // on Windows the helpers of the app would stay
await crashed
check('a crash while you write costs only the last seconds', text('f.md').length > 150, text('f.md'))

run = await start(); page = run.page
await run.open('a'); await page.keyboard.type(' and more')
const gone = new Promise((done) => run.app.on('close', done))
await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await gone
check('the window waits for the last words', text('a.md') === 'start a\ntyped and more', text('a.md'))

run = await start(); page = run.page
await run.open('a'); await page.keyboard.type(' mine'); writeFileSync(at('a.md'), 'theirs'); await page.waitForTimeout(1200)
const closed = new Promise((done) => run.app.on('close', done))
await run.app.evaluate(({ app }) => app.quit()); await closed
check('closing in a conflict keeps both', text('a.md') === 'theirs' && text('a (my version).md') === 'start a\ntyped and more mine', readdirSync(join(folder, 'notes')).join())
if (process.platform !== 'win32') {
  run = await start(); page = run.page
  await run.open('e'); chmodSync(join(folder, 'notes'), 0o555); await page.keyboard.type('x')
  const close = () => run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close())
  await close(); await page.waitForTimeout(700)
  check('a window with text that cannot be saved stays once', /Close the window again/.test(await page.textContent('.toasts')))
  const end = new Promise((done) => run.app.on('close', done)); await close(); await end
  chmodSync(join(folder, 'notes'), 0o755)
  check('and closes when you ask again', true)
}
console.log(bad.length ? `\n${bad.length} wrong: ${bad.join('; ')}` : '\nNothing you write is lost.')
process.exit(bad.length ? 1 : 0)
