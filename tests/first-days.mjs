// What a first test on Windows found, in the built app: npm run build && node tests/first-days.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { launch, toMain } from './launch.mjs'

const pictures = process.argv[2]
if (pictures) mkdirSync(pictures, { recursive: true })
let { app, page, profile, home, errors } = await launch()
const shot = async (name) => { if (pictures) await page.screenshot({ path: join(pictures, `${name}.png`) }) }
const ask = (name, input) => page.evaluate(([n, i]) => globalThis.naqsh.ask(n, i), [name, input])

await page.waitForSelector('.welcome'); await page.click('text=Look around first'); await page.waitForSelector('.workbench')
const { folder } = await ask('workspace:create', { name: 'First days' })
await app.close(); ({ app, page, errors } = await launch({ profile, home }))
await page.waitForSelector('.welcome, .workbench'); await page.waitForTimeout(800)
assert.equal(await page.$('.welcome'), null); console.log('ok   the first screen comes once, also without a model')
await toMain(page, 'First days')

await page.click('.explorer [aria-label="Free books and papers"]'); await page.waitForSelector('text=Eloquent JavaScript'); console.log('ok   the free books are one click away')

const naqsh = '\u0646\u0642\u0634', shalom = '\u05e9\u05dc\u05d5\u05dd'
writeFileSync(join(folder, 'project/main.py'), `print("Hello ${naqsh} 55")\nprint("\u0627\u0644\u0633\u0644\u0627\u0645 \u0639\u0644\u064a\u0643\u0645 end")\nprint("${shalom} |")\nraise SystemExit(__import__("missing_part"))\n`)
await ask('workspace:open', { folder }); await page.reload(); await toMain(page, 'First days')
await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1, checkboxChecked: false }) })
await page.click('.explorer .node:has-text("main.py")'); await page.click('button:has-text("Run")')
await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('missing_part'), null, { timeout: 10_000 }).catch(async (e) => { await shot('failed'); console.log((await page.evaluate(() => document.querySelector('.xterm-rows')?.textContent ?? 'no terminal')).slice(0, 600), errors); throw e })
// In one piece the browser puts the letters in order and joins them. One piece for each letter is the mistake.
const pieces = await page.$$eval('.xterm-rows span', (all) => all.map((e) => e.textContent.trim()))
assert.ok(pieces.some((p) => p.includes(naqsh)), JSON.stringify(pieces.slice(0, 12))); assert.ok(pieces.some((p) => p.includes(shalom))); console.log('ok   Arabic and Hebrew stand in one piece in the output')
await shot('arabic-output')

// A file dropped on open code goes to the books, and nothing of it into the code.
const code = () => page.evaluate(() => document.querySelector('.cm-content').textContent), before = await code()
const drop = (what) => page.evaluate((what) => {
  const at = document.querySelector('.cm-line').getBoundingClientRect(), data = new DataTransfer()
  if (what === 'file') data.items.add(new File(['%PDF-1.4 only words %%EOF'], 'words.pdf', { type: 'application/pdf' })); else data.setData('text/plain', 'DRAGGED')
  document.querySelector('.cm-line').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: at.x + 5, clientY: at.y + 5, dataTransfer: data }))
}, what)
await drop('file'); await page.waitForTimeout(700)
assert.equal(await code(), before, 'the file was written into the code'); assert.ok(await page.$('.toast'), 'the window did not hear of the file'); console.log('ok   a dropped file does not go into the code, and the window hears of it')
await drop('text'); await page.waitForTimeout(300); assert.match(await code(), /DRAGGED/); console.log('ok   dragging text still works')
await app.close()
console.log(errors.length ? `BAD\n${errors.join('\n')}` : 'All as it should be.')
