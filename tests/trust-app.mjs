// What waits in the message box goes only with the message box. The microphone is off when the button says so. What you say only asks.
// The model is a stand-in on this computer, and so are the microphone and what it hears.
//   npm run build && node tests/trust-app.mjs
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { launch, toMain } from './launch.mjs'

const calls = [], open = []
let hold = false
const server = createServer(async (req, res) => {
  let data = ''
  for await (const chunk of req) data += chunk
  const json = (v) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(v))
  if (req.url === '/api/version') return json({ version: '0.12.0' })
  if (req.url === '/api/tags') return json({ models: [{ model: 'stand-in' }] })
  if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} })
  if (req.url !== '/api/chat') return res.writeHead(404).end()
  const call = JSON.parse(data), last = call.messages.at(-1); calls.push(call)
  // It tries to write a note whenever it is asked to, also when it has no tool for that.
  const message = last.role === 'user' && last.content.endsWith('write a note') ? { content: '', tool_calls: [{ function: { name: 'write_note', arguments: { name: 'By the AI', text: 'Hello' } } }] } : { content: `Answer ${calls.length}` }
  const end = () => res.writeHead(200, { 'content-type': 'application/x-ndjson' }).end(`${JSON.stringify({ message })}\n{"message":{"content":""},"done":true,"done_reason":"stop"}\n`)
  if (hold) open.push(end); else end()
})
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
const { app, page, errors } = await launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
page.setDefaultTimeout(10_000)
const button = (name) => page.getByRole('button', { name, exact: true })
const ask = (name, input) => page.evaluate(([n, i]) => window.naqsh.ask(n, i), [name, input])
const path = () => page.getByRole('tab', { name: 'Project path', exact: true }).click()
const sent = () => calls.at(-1).messages.findLast((m) => m.role === 'user').content
const answered = async (n) => { await page.locator('.ai .md').filter({ hasText: `Answer ${n}` }).first().waitFor(); await page.locator('[aria-label="Stop"]').waitFor({ state: 'hidden' }) }
const chips = () => page.locator('.composer .chip').count()
const box = () => page.inputValue('.composer textarea')
const toast = (text) => page.locator('.toast').filter({ hasText: text }).first().waitFor()
const record = async (test) => {
  await button('Record a check').click()
  for (const [label, value] of [['What did you test?', test], ['Source or assumption', 'x']]) await page.getByLabel(label).fill(value)
  for (const name of ['Expected', 'Observed']) await page.getByRole('textbox', { name }).fill('25')
  await button('Save check').click(); await page.waitForSelector('.build-log')
}
const hear = (said, slow = 0) => app.evaluate((_, [words, wait]) => { globalThis.said = words; globalThis.slow = wait }, [said, slow])
const speak = async (said, slow) => { await hear(said, slow); await button('Dictate').click(); await button('Stop dictating').waitFor(); await page.waitForTimeout(900); await button('Stop dictating').click() }
const live = () => page.evaluate(() => window.tracks.filter((t) => t.readyState === 'live').length)
try {
  await app.evaluate(({ ipcMain }) => {
    const real = ipcMain._invokeHandlers.get('ask')
    ipcMain.removeHandler('ask')
    ipcMain.handle('ask', (event, name, input) => {
      if (name === 'voice:state') return { value: { hearing: 'ready', speaking: 'ready' } }
      if (name === 'voice:say') return { value: { audio: new Float32Array(100), rate: 16000 } }
      if (name === 'voice:hear') return input.done ? new Promise((ok) => setTimeout(() => ok({ value: globalThis.said }), globalThis.slow ?? 0)) : { value: '' }
      return real(event, name, input)
    })
  })
  await toMain(page)
  await page.evaluate(() => { // every microphone that is opened from here on
    window.tracks = []; window.wait = 0
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (o) => { const s = await real(o); await new Promise((ok) => setTimeout(ok, window.wait)); window.tracks.push(...s.getTracks()); return s }
  })
  await button('Try an example project').click()
  await page.waitForSelector('.build-log')
  const folder = await page.getAttribute('.titlebar strong', 'title')

  // The microphone
  await hear('')
  const mic = page.locator('.chat button.mic')
  for (const wait of [0, 400]) {
    await page.evaluate((ms) => { window.wait = ms; window.tracks = []; const b = document.querySelector('.chat button.mic'); b.click(); b.click(); b.click() }, wait)
    await button('Stop dictating').waitFor()
    assert.equal(await live(), 1, 'one microphone, however often you click')
    await mic.click(); await button('Dictate').waitFor()
    assert.equal(await live(), 0, 'off means off')
  }
  await mic.dblclick(); await page.waitForTimeout(900)
  assert.equal(await live(), await button('Stop dictating').count(), 'the button tells the truth after a double click')
  if (await button('Stop dictating').count()) await mic.click()
  await page.evaluate(() => { const real = AudioWorklet.prototype.addModule; AudioWorklet.prototype.addModule = async function () { AudioWorklet.prototype.addModule = real; throw new Error('no recorder') } })
  await mic.click(); await toast('no recorder')
  assert.equal(await live(), 0, 'a microphone that could not start is off')
  await hear('first', 1500); await mic.click(); await button('Stop dictating').waitFor(); await page.waitForTimeout(700); await mic.click()
  await mic.click(); await button('Stop dictating').waitFor() // again, while the first words are still written down
  await page.waitForFunction(() => document.querySelector('.composer textarea').value === 'first')
  assert.deepEqual([await live(), await button('Stop dictating').count()], [1, 1], 'the first recording does not hide the second')
  await hear(''); await mic.click(); await button('Dictate').waitFor(); assert.equal(await live(), 0)
  await page.fill('.composer textarea', '')
  console.log('ok   one microphone at a time, and it is off when the button says so')

  // Checks
  await path(); await record('Private check'); await record('Open check')
  await page.locator('.first-build').getByText('Connect a model').click()
  await page.locator('.provider', { hasText: 'A model on your own computer' }).getByRole('button', { name: 'Connect' }).click()
  await page.fill('.address input >> nth=0', `http://127.0.0.1:${server.address().port}`); await page.keyboard.press('Enter')
  await page.waitForSelector('.chat .pill:has-text("stand-in")')
  await path(); await button('Ask about my checks').click()
  assert.equal(await page.locator('.send-checks input:checked').count(), 0)
  assert.equal(await button('Add to my message').isDisabled(), true)
  await page.getByLabel('Open check').check()
  await page.locator('.build-log summary:has-text("Open check")').click(); await button('Edit check').first().click()
  await page.getByRole('textbox', { name: 'Observed' }).fill('24'); await button('Save check').click(); await page.waitForSelector('.build-log')
  if (!(await page.$('.send-checks'))) await button('Ask about my checks').click()
  assert.equal(await page.getByLabel('Private check').isChecked(), false, 'a check you left out stays out')
  await page.getByLabel('Open check').check(); await button('Add to my message').click()
  await page.waitForSelector('.composer .chip:has-text("Build log")')
  await page.fill('.composer textarea', 'my draft')
  console.log('ok   no check is ticked for you, also not after you changed one')

  // Buttons elsewhere, while checks wait in the message box
  const waits = async (what) => { assert.doesNotMatch(JSON.stringify(calls), /Open check|Private check|my draft/, what); assert.equal(await chips(), 1, what); assert.equal(await box(), 'my draft', what) }
  await ask('terms:save', { term: 'Offset', meaning: '', state: 'new' })
  await button('Words').click(); await page.locator('.term button.line').filter({ hasText: 'Offset' }).click()
  await page.fill('.term-in textarea', 'what is added to every value'); await button('Check my explanation').click(); await answered(1)
  assert.match(sent(), /what is added to every value/); await waits('Check my explanation')
  await path(); await page.locator('.path-view li .row button').first().click()
  await page.waitForSelector('.textLayer span')
  await page.locator('.textLayer span').filter({ hasText: /\w{4}/ }).first().dblclick()
  await page.locator('.reader-menu button').filter({ hasText: 'Explain' }).click(); await answered(2)
  assert.match(sent(), /<attachment [\s\S]*Explain this passage/); await waits('Explain')
  // Asked while the AI is busy: it goes later, with its own things only, and not into another chat.
  hold = true
  const say = (text) => page.evaluate((t) => window.dispatchEvent(new CustomEvent('chat-say', { detail: { mode: 'ask', text: t } })), text)
  await say('one'); await page.waitForSelector('[aria-label="Stop"]'); await say('two')
  for (let n = 0; n < 100 && !open.length; n++) await page.waitForTimeout(50)
  hold = false; open.splice(0).forEach((end) => end()); await answered(4)
  assert.match(sent(), /two$/); await waits('a question that waited')
  hold = true
  await say('three'); await page.waitForSelector('[aria-label="Stop"]'); await say('four'); await button('New chat').click(); await toast('opened another chat')
  for (let n = 0; n < 100 && !open.length; n++) await page.waitForTimeout(50)
  hold = false; open.splice(0).forEach((end) => end()); await page.waitForTimeout(700)
  assert.equal(calls.length, 5); await waits('a question for another chat')
  await button('Send').click(); await answered(6)
  assert.match(sent(), /Open check[\s\S]*my draft$/); assert.doesNotMatch(sent(), /Private check/); assert.equal(await chips(), 0)
  console.log('ok   checks that wait go with your message and with nothing else')

  // Hands-free
  await ask('workspace:settings', { noteTaking: 'ai' })
  await page.click('[aria-label^="Hands-free"]')
  await speak('please write a note'); await answered(8)
  const names = calls.at(-1).tools.map((t) => t.function.name)
  assert.ok(names.includes('read_pages')); assert.deepEqual(names.filter((n) => /write|save|propose|bring|edit|run/.test(n)), [])
  assert.equal(existsSync(join(folder, 'notes', 'By the AI.md')), false)
  await page.fill('.composer textarea', 'now write a note'); await button('Send').click(); await answered(10)
  assert.equal(existsSync(join(folder, 'notes', 'By the AI.md')), true, 'control: typed words may')
  await speak('for the first chat', 1500); await button('New chat').click(); await toast('You changed the chat')
  assert.equal(await box(), 'for the first chat'); assert.equal(calls.length, 10)
  console.log('ok   what you say changes nothing, and goes only to the chat you said it in')

  // The chat follows what is new, until you scroll up
  const gap = () => page.evaluate(() => { const m = document.querySelector('.messages'); return Math.round(m.scrollHeight - m.scrollTop - m.clientHeight) })
  await page.fill('.composer textarea', 'line\n'.repeat(80)); await button('Send').click(); await answered(11); await page.waitForTimeout(200)
  assert.ok(await gap() < 60, 'at the end after an answer')
  hold = true
  await page.fill('.composer textarea', 'line\n'.repeat(80)); await button('Send').click()
  for (let n = 0; n < 100 && !open.length; n++) await page.waitForTimeout(50)
  await page.locator('.messages').hover(); await page.mouse.wheel(0, -600); await page.waitForTimeout(300)
  const at = await gap(); assert.ok(at > 200)
  hold = false; open.splice(0).forEach((end) => end()); await answered(12); await page.waitForTimeout(200)
  assert.ok(await gap() >= at, 'it stays where you read')
  console.log('ok   the chat follows a new answer, and stays where you scrolled to')
  assert.deepEqual(errors, [])
} catch (error) {
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'trust-failure.png') }).catch(() => {})
  console.error(errors, calls.length); throw error
} finally { server.close(); await app.close() }
