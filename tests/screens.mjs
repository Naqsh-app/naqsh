// Opens every screen of the built app, as a person would: the first ten minutes of a new user with a made-up model server,
// then every screen with an empty project, and with words that are due today.
// npm run build && npm run test:screens
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { launch, toMain } from './launch.mjs'

// Speaks like Ollama. It writes a file when a message ends with MAKE.
const asked = []
const server = createServer((request, reply) => {
  let body = ''
  request.on('data', (c) => { body += c }).on('end', () => {
    const json = (value) => reply.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (request.url === '/api/version') return json({ version: '0.12.0' })
    if (request.url === '/api/tags') return json({ models: [{ model: 'small:1b' }] })
    if (request.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} })
    const last = JSON.parse(body).messages.at(-1)
    if (last.role === 'user') asked.push(last.content)
    const make = last.role === 'user' && last.content.endsWith('MAKE')
    const message = make ? { content: '', tool_calls: [{ function: { name: 'write_file', arguments: { path: 'robot.py', text: 'speed = 1\n' } } }] } : { content: 'Which motor do you have?' }
    reply.writeHead(200, { 'content-type': 'application/x-ndjson' }).end(`${JSON.stringify({ message })}\n${JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop' })}\n`)
  })
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))

let { app, page, errors, home, profile } = await launch()
const ask = (call, input) => page.evaluate(([call, input]) => window.naqsh.ask(call, input), [call, input])
const problems = []
const check = async (what, must = '.workbench') => {
  await page.waitForTimeout(500)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${what.replace(/\W+/g, '-')}.png`) })
  const alive = await page.$('.workbench'), there = await page.$(must), failed = await page.$('[role="alert"]')
  if (!alive || !there || failed || errors.length) problems.push(`${what}: ${!alive ? 'the whole window is gone. ' : ''}${!there ? `${must} is missing. ` : ''}${failed ? 'a part stopped. ' : ''}${errors.join(' ').slice(0, 300)}`)
  console.log(problems.at(-1)?.startsWith(`${what}:`) ? 'BAD ' : 'ok  ', what)
  errors.length = 0
}
const expect = (what, right) => { if (!right) problems.push(what); console.log(right ? 'ok  ' : 'BAD ', what) }
/** A real key, so it goes through the menu. page.keyboard does not reach the menu. */
const key = async (keyCode, ...modifiers) => {
  await app.evaluate(async ({ BrowserWindow, Menu }, input) => {
    const [window] = BrowserWindow.getAllWindows()
    for (let n = 0; n < 20 && !window.isFocused(); n++) { window.focus(); await new Promise((later) => setTimeout(later, 50)) }
    // On a Mac the system itself gives keys to the menu, and a made-up key does not come that way. So the entry with this key is chosen.
    const wanted = ['CmdOrCtrl', ...(input.modifiers.includes('shift') ? ['Shift'] : []), input.keyCode].join('+')
    const entry = process.platform === 'darwin' && Menu.getApplicationMenu().items.flatMap((i) => i.submenu?.items ?? []).find((i) => i.accelerator === wanted)
    if (entry) return entry.click()
    window.webContents.sendInputEvent({ type: 'keyDown', ...input }); window.webContents.sendInputEvent({ type: 'keyUp', ...input })
  }, { keyCode, modifiers })
  await page.waitForTimeout(300)
}
const all = async (when) => {
  for (const [label, must] of [['Projects', '.projects .on'], ['Search', '.left'], ['Words', '.left'], ['Books and files', '.left'], ['Project path', '.group-body'], ['Graph', '.group-body'], ['Remember', '.recall'], ['Settings', '.settings-all']]) {
    await page.click(`.rail [aria-label^="${label}"]`); await check(`${when}, ${label}`, must)
  }
  await key('P', 'control'); await check(`${when}, go to anything`, '.palette'); await page.keyboard.press('Escape')
}

// ---------- the first ten minutes ----------
const box = '.composer textarea', project = (...parts) => join(home, 'NAQSH', ...parts)
const named = (name) => page.waitForFunction((name) => document.querySelector('.titlebar strong')?.textContent === name, name)
const start = async (goal) => { await page.fill(box, goal); await page.keyboard.press('Enter'); await named(goal); await page.waitForTimeout(500) }
const newProject = async () => { await key('N', 'control', 'shift'); await named('No project') }
const open = async (name) => { await toMain(page, name); await page.waitForTimeout(800) }
await page.waitForSelector('.welcome')
await page.locator('.provider', { hasText: 'A model on your own computer' }).getByRole('button', { name: 'Connect' }).click()
await page.fill('.address input >> nth=0', `http://127.0.0.1:${server.address().port}`); await page.keyboard.press('Enter')
await page.waitForSelector('.welcome-next'); await page.keyboard.press('Enter'); await named('No project'); await check('the first window')
expect('you can write at once', await page.evaluate(() => document.activeElement?.matches('.composer textarea')))
await page.click('.rail [aria-label="Projects"]'); await check('no projects yet', '.projects .empty')
for (const part of ['Search', 'Words', 'Books and files', 'Settings']) { await page.click(`.rail [aria-label^="${part}"]`); await check(`without a project, ${part}`, part === 'Settings' ? '.settings-all' : '.left') }
await start('Calm my motor'); await page.waitForSelector('text=Which motor do you have?'); await check('the first answer', '.ai')
await page.click('[aria-label="New note"]'); await page.waitForSelector('.cm-content'); await page.click('.cm-content'); await page.keyboard.type('Damping is a brake.'); await page.waitForTimeout(1100)
const [note] = readdirSync(project('Calm my motor', 'notes'))
expect('the note is saved', readFileSync(project('Calm my motor', 'notes', note), 'utf8') === 'Damping is a brake.')
await page.click(`.node:has-text("${note.slice(0, -3)}")`, { button: 'right' }); await page.click('.context >> text=Rename'); await page.waitForTimeout(150); await page.keyboard.type('Brakes')
await ask('files:create', { path: 'project/other.txt' }); await page.waitForTimeout(700)
expect('a half typed name stays while files change', (await page.$eval('.rename', (e) => e.value).catch(() => '')) === 'Brakes.md')
await page.keyboard.press('Enter'); await page.waitForTimeout(500)
expect('the tab follows the new name', (await page.innerText('.tab.on')).trim() === 'Brakes' && existsSync(project('Calm my motor', 'notes', 'Brakes.md')))
await page.click('.modes >> text=Build'); await page.fill(box, 'MAKE'); await page.keyboard.press('Enter'); await page.waitForSelector('.approve'); await check('a question before a change', '.approve')
await page.click('.approve .go'); await page.waitForSelector('.changes')
expect('the change is made', existsSync(project('Calm my motor', 'project', 'robot.py')))
await page.click('.changes >> text=Undo'); await page.waitForSelector('.changes >> text=Put back')
expect('and taken back', !existsSync(project('Calm my motor', 'project', 'robot.py')))
await page.fill(box, 'half a question')
await page.evaluate(() => window.dispatchEvent(new CustomEvent('chat-say', { detail: { mode: 'ask', text: 'Explain this passage.' } }))); await page.waitForTimeout(800) // as the buttons beside a book do
expect('a question from a button leaves your own text alone', (await page.inputValue(box)) === 'half a question' && asked.at(-1).endsWith('Explain this passage.'))
await newProject()
expect('a new project begins empty', !(await page.$('.you, .node')) && (await page.inputValue(box)) === '')
await start('Second thing'); await open('Calm my motor')
expect('the chat draft stays when you switch', (await page.inputValue(box)) === 'half a question')
await open('Second thing'); await page.waitForTimeout(700)
expect('a first prompt is sent once, only in its own project', asked.filter((t) => t.endsWith('Calm my motor')).length === 1 && asked.filter((t) => t.endsWith('Second thing')).length === 1)
await app.close(); ({ app, page, errors } = await launch({ profile, home }))
await page.waitForSelector('.workbench')
expect('the app opens with the last project', (await page.innerText('.titlebar strong')) === 'Second thing')
await page.click('.rail [aria-label="Projects"]'); await page.waitForSelector('.projects .node')
expect('all projects are in the list, the last one first', (await page.$$eval('.projects .node', (l) => l.map((e) => e.textContent).join())) === 'Second thing,Calm my motor')
await open('Calm my motor')
expect('and when you close the window', (await page.inputValue(box)) === 'half a question')
await app.close(); server.close()

// ---------- every screen, without a model ----------
;({ app, page, errors, home } = await launch())
await toMain(page)
await page.fill(box, 'Look at every screen'); await page.keyboard.press('Enter'); await check('a first message without a model: settings open', '.settings-all')
expect('and the words stay', (await page.inputValue(box)) === 'Look at every screen')
await ask('workspace:create', { name: 'Look at every screen' }); await page.reload(); await open('Look at every screen')
await all('empty'); await page.click('text=take a free one'); await check('empty, free books', '.shelf')
// arXiv is played by the app itself, so nothing goes out. The answer is a shortened real one.
await app.evaluate(({ session }) => session.fromPartition('papers').protocol.handle('https', () => new Response(`<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns="http://www.w3.org/2005/Atom"><entry><id>http://arxiv.org/abs/2109.11986v1</id><title>Implementation of Linear Model Predictive Control -- Tutorial</title>
<summary>${'This tutorial shows an overview. '.repeat(30)}</summary><published>2021-09-24T14:18:15Z</published><author><name>Michael Fink</name></author></entry></feed>`, { headers: { 'content-type': 'application/atom+xml; charset=utf-8' } })))
for (const way of ['Teach me', 'Quiz me', 'Before I read', 'After I read', 'Check my work']) { // without a model each of them leads to the connections, and the words stay
  await page.fill('.composer textarea', '/'); await page.waitForSelector('.study-menu'); await page.click(`.study-menu >> text=${way}`)
  if (way === 'Teach me') { expect('"Teach me" waits for a topic', (await page.innerText('.study-line')).startsWith(way)); await page.click('.study-line >> text=End') } else await check(`study, ${way}`, '.settings-all')
  await page.fill('.composer textarea', '')
}
await page.click('.tab >> text=Books and papers')
await page.click('.shelf [role="tab"] >> text=Papers'); await check('empty, papers', '#paper-words')
await key('P', 'control'); await page.keyboard.type('Find a paper'); await page.keyboard.press('Enter'); await page.waitForTimeout(400)
expect('"Find a paper" goes to the search field', (await page.evaluate(() => document.activeElement?.id)) === 'paper-words')
await page.keyboard.type('predictive control tutorial'); await page.keyboard.press('Enter'); await page.waitForSelector('.shelf li'); await check('papers found', '.shelf li [aria-label^="Add: Implementation"]')

for (const [term, state, yourWords] of [['damping', 'read'], ['gain', 'explained', 'the volume knob'], ['pole', 'read']]) await ask('terms:save', { term, meaning: term === 'pole' ? '' : `about ${term}`, state, ...(yourWords ? { yourWords } : {}) })
await page.waitForTimeout(800)
const file = join(home, 'NAQSH', 'Look at every screen', '.naqsh', 'recall.json'), saved = JSON.parse(readFileSync(file, 'utf8'))
writeFileSync(file, JSON.stringify({ ...saved, cards: saved.cards.map((c) => ({ ...c, from: '2020-01-01', due: '2020-01-02' })) }))
await page.reload(); await open('Look at every screen')
await all('words due')
await page.click('.rail [aria-label^="Remember"]'); await check('a word is asked', '.recall textarea')
for (let n = 0; n < 8 && (await page.$('.recall textarea')); n++) { // one word after the other, until the day is done
  await page.fill('.recall textarea', 'it is what I think it is'); await page.keyboard.press('Enter'); await page.waitForTimeout(400)
  if (n === 0) await check('compare', '.recall-grades')
  const button = await page.$('text=Let the AI check my explanation')
  if (button && !problems.length && !globalThis.asked) { globalThis.asked = true; await button.click(); await check('let the AI check, without a model: settings open', '.settings-all'); await page.click('.rail [aria-label^="Remember"]') }
  if (await page.$('.recall-grades')) await page.click('.recall-grades button')
  await page.waitForTimeout(400)
}
await check('the day is done', '.recall')
if (!globalThis.asked) problems.push('the button "Let the AI check my explanation" never appeared')
await app.close()
console.log(problems.length ? `\n${problems.join('\n')}` : '\nEvery screen opens.')
process.exit(problems.length ? 1 : 0)
