// The AI gets the checks you tick and no others. Hands-free only talks, and loses no words.
// The model is a stand-in on this computer, and so are the microphone and what it hears.
import assert from 'node:assert/strict'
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
  calls.push(JSON.parse(data))
  const end = () => res.writeHead(200, { 'content-type': 'application/x-ndjson' }).end(`{"message":{"content":"Answer ${calls.length}"}}\n{"message":{"content":""},"done":true,"done_reason":"stop"}\n`)
  if (hold) open.push(end); else end()
})
const { app, page, errors } = await launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
page.setDefaultTimeout(10000)
const button = (name) => page.getByRole('button', { name, exact: true })
const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) }
const match = (selector, text) => page.locator(selector).filter({ hasText: text }).first().waitFor()
const path = () => page.getByRole('tab', { name: 'Project path', exact: true }).click()
const record = async (test, observed, decision = '') => {
  await button('Record a check').click()
  await page.getByLabel('What did you test?').fill(test)
  await page.getByLabel('Source or assumption').fill('Sensor reference')
  await page.getByRole('textbox', { name: 'Expected' }).fill('25.5 C')
  await page.getByRole('textbox', { name: 'Observed' }).fill(observed)
  if (decision) await page.getByLabel('Decision and why (optional)').fill(decision)
  await button('Save check').click()
  await page.waitForSelector('.build-log')
}
const answered = (n) => match('.ai .md', `Answer ${n}`)
const lastSent = () => JSON.stringify(calls.at(-1).messages.at(-1))
const box = () => page.inputValue('.composer textarea')
try {
  await app.evaluate(({ ipcMain }) => { // the speech models are 500 MB, so this part is a stand-in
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
  await button('Try an example project').click()
  await page.waitForSelector('.build-log')
  assert.equal(await page.getByText('Send my checks too').count(), 0)
  await record('Private check 111', '25 C')
  await record('Open check 222', '24.9 C', 'Keep one decimal, because the sensor has no more')
  await match('.build-log', 'Latest decision: Keep one decimal')
  await button('Mark first build done').click()
  await page.locator('.first-build').getByText('Connect a model').click()
  await page.locator('.provider', { hasText: 'A model on your own computer' }).getByRole('button', { name: 'Connect' }).click()
  await page.fill('.address input >> nth=0', `http://127.0.0.1:${server.address().port}`)
  await page.keyboard.press('Enter')
  await page.waitForSelector('.chat .pill:has-text("stand-in")')

  await path()
  assert.equal(await page.getByLabel('Send my checks too').isChecked(), false)
  await button('Suggest next build').click(); await answered(1)
  assert.doesNotMatch(JSON.stringify(calls), /Private check|Open check/)
  await page.getByLabel('Send my checks too').check()
  assert.equal(await page.locator('.send-checks input:checked').count(), 0) // nothing is ticked for you
  await button('Tick all').click()
  await page.getByLabel('Private check 111').uncheck()
  await page.getByText('See what will be sent').click()
  const seen = await page.innerText('.send-checks pre')
  assert.match(seen, /Open check 222[\s\S]*Observed: 24.9 C[\s\S]*Keep one decimal/)
  assert.doesNotMatch(seen, /Private check/)
  await shot('send-checks')
  await button('Suggest next build').click(); await answered(2)
  assert.ok(JSON.parse(lastSent()).content.includes(seen.trim()), 'the AI got what the preview showed')
  assert.doesNotMatch(JSON.stringify(calls), /Private check/)
  await page.getByLabel('Open check 222').uncheck()
  await page.waitForSelector('.first-build button:disabled:has-text("Suggest next build")')
  await button('Settings').click(); await path()
  assert.equal(await page.getByLabel('Send my checks too').isChecked(), false)
  console.log('ok   the AI gets the checks you ticked, word for word as shown, and the box is off again when you come back')

  await button('Ask about my checks').click()
  await button('Tick all').click()
  await button('Add to my message').click()
  await page.waitForSelector('.composer .chip:has-text("Build log")')
  await page.fill('.composer textarea', 'Why is it lower?')
  await button('Send').click(); await answered(3)
  assert.match(lastSent(), /Private check 111[\s\S]*Why is it lower/)
  console.log('ok   the checks can go with your own question')

  const speak = async (words, slow = 0) => {
    await app.evaluate((_, [said, wait]) => { globalThis.said = said; globalThis.slow = wait }, [words, slow])
    await button('Dictate').click(); await button('Stop dictating').waitFor()
    await page.waitForTimeout(900) // shorter than a third of a second is not speech
    await button('Stop dictating').click()
  }
  await page.click('.modes button:text-is("Build")')
  await button('Ask about my checks').click(); await button('Tick all').click(); await button('Add to my message').click()
  await page.fill('.composer textarea', 'A draft')
  await page.click('[aria-label^="Hands-free"]')
  await speak('spoken words 333'); await answered(4)
  assert.match(lastSent(), /spoken words 333/)
  assert.doesNotMatch(lastSent(), /check 222|A draft/)
  assert.ok(!calls.at(-1).tools.some((t) => ['run_command', 'write_file', 'edit_file'].includes(t.function.name)))
  assert.equal(await box(), 'A draft')
  assert.equal(await page.locator('.composer .chip').count(), 1)
  hold = true
  await speak('a long question'); await page.waitForSelector('[aria-label="Stop"]')
  await speak('said too early')
  await page.waitForFunction(() => document.querySelector('.composer textarea').value.includes('said too early'))
  assert.equal(await box(), 'A draft said too early')
  hold = false; open.splice(0).forEach((end) => end()); await answered(5)
  assert.equal(calls.length, 5)
  console.log('ok   hands-free asks and never builds, sends no draft or attachment, and keeps what you said too early')

  await speak('words for the first project', 2500)
  await page.click('.rail [aria-label="Projects"]')
  await button('New project').first().click()
  if (await page.$('dialog input, [role=dialog] input')) { await page.fill('dialog input, [role=dialog] input', 'Second'); await page.keyboard.press('Enter') }
  await page.waitForFunction(() => !document.querySelector('.titlebar strong').title.endsWith('Temperature logger'))
  await match('.toast', 'You left while you were speaking')
  assert.equal(calls.length, 5)
  assert.doesNotMatch(await box(), /first project/)
  await toMain(page, 'Temperature logger')
  assert.match(await box(), /words for the first project/)
  assert.deepEqual(errors, [])
  console.log('ok   words from one project are never sent from another')
} catch (error) {
  await shot('failure').catch(() => {})
  console.error(errors, calls.length)
  throw error
} finally { server.close(); await app.close() }
