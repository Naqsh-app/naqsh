// Writing and running programs in the real, built app, as a beginner does it.
//   npm run build && node tests/code-app.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch, toMain } from './launch.mjs'

const pictures = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'naqsh-pictures-'))
mkdirSync(pictures, { recursive: true })
const asked = []
const server = createServer((request, reply) => {
  let body = ''
  request.on('data', (c) => { body += c }).on('end', () => {
    const json = (value) => reply.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (request.url === '/api/version') return json({ version: '0.12.0' })
    if (request.url === '/api/tags') return json({ models: [{ model: 'small:1b' }] })
    if (request.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} })
    const { messages } = JSON.parse(body), last = messages.at(-1)
    asked.push(messages)
    const call = (name, args) => ({ content: '', tool_calls: [{ function: { name, arguments: args } }] })
    const message = last.role === 'tool' ? { content: 'Fixed.' } : /fix it\.$/.test(last.content) ? call('edit_file', { path: 'main.py', oldText: 'speeed', newText: 'speed' }) : /RUN$/.test(last.content) ? call('run_command', { command: 'echo by itself > auto.txt' }) : { content: 'What do you think?' }
    reply.writeHead(200).end(`${JSON.stringify({ message })}\n${JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop' })}\n`)
  })
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const { app, page, home, errors } = await launch()
const ask = (name, input) => page.evaluate(([n, i]) => window.naqsh.ask(n, i), [name, input])
const file = (...parts) => join(home, 'NAQSH/Oven/project', ...parts), read = (name) => (existsSync(file(name)) ? readFileSync(file(name), 'utf8') : null)
const shot = (name) => page.screenshot({ path: join(pictures, `${name}.png`) })
const ok = (what, good) => { console.log(good ? 'ok  ' : 'FAIL', what); if (!good) process.exitCode = 1 }
const terminal = () => page.evaluate(() => [...document.querySelectorAll('.terminal-host .xterm-rows > div')].map((l) => l.textContent.replace(/\u00a0/g, ' ').trimEnd()).join('\n').trimEnd())
const says = async (pattern, ms = 15_000) => { for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(100)) if (pattern.test(await terminal())) return true; console.log('the terminal says:', await terminal()); return false }
const newFile = async (name) => { await page.click('.section:has-text("Project") [aria-label="New file"]'); await page.keyboard.type(name); await page.keyboard.press('Enter'); await page.waitForSelector(`.cm-content[aria-label="project/${name}"]`); await page.click(`.cm-content[aria-label="project/${name}"]`); await page.waitForTimeout(350) }
const text = (name) => page.$eval(`.cm-content[aria-label="project/${name}"]`, (e) => [...e.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n'))
try {
  await ask('workspace:create', { name: 'Oven' }); await ask('ai:address', { url: `http://127.0.0.1:${server.address().port}` })
  await page.reload(); await toMain(page, 'Oven'); await page.waitForSelector('.composer textarea'); await page.waitForTimeout(400)

  // ---------- Python ----------
  await newFile('main.py')
  ok('a new file gets its name first and opens', existsSync(file('main.py')))
  await page.keyboard.type('def heat(speed):\nif speed > 3:\nreturn "hot"'); await page.waitForTimeout(100)
  ok('Python goes in by 4 spaces, by itself', await text('main.py') === 'def heat(speed):\n    if speed > 3:\n        return "hot"')
  await page.keyboard.press('Enter'); await page.keyboard.press('Backspace'); await page.keyboard.press('Backspace')
  await page.keyboard.type('\nname = input("Name? ")\nprint("Hello", name, heat(speeed))', { delay: 5 }); await page.keyboard.press('Escape')
  await page.waitForSelector('.cm-lintRange-warning', { timeout: 6000 }).catch(() => {})
  ok('a name that exists nowhere is marked', await page.$eval('.cm-lintRange-warning', (e) => e.textContent).catch(() => '') === 'speeed')
  await page.hover('.cm-lintRange-warning').catch(() => {}); await page.waitForTimeout(500); await shot('python')
  ok('and the mark says why', /"speeed" is not defined anywhere/.test(await page.innerText('.cm-tooltip-lint').catch(() => '')))
  ok('nothing was run by looking', (await page.$('.terminal-panel')) === null)
  ok('the line, the language and its spaces are shown', /Line 6, column \d+\s*Python, 4 spaces/.test((await page.innerText('.where')).replace(/\n/g, ' ')))
  await page.mouse.move(5, 5); await page.keyboard.press('F5')
  ok('F5 runs it, and it can ask you something', await says(/Name\? $|Name\?$/m)); await page.keyboard.type('Sami\r')
  ok('your answer arrives, and the error is shown', await says(/NameError.*speeed/)); await page.waitForSelector('.verdict'); await shot('error')
  ok('it says that it ended with an error', /Ended with an error \(code 1\)/.test(await page.innerText('.verdict')))
  await page.click('.verdict >> text=Go to line 6'); await page.waitForTimeout(200)
  ok('a click goes to the line', /Line 6,/.test(await page.innerText('.where')))
  await page.click('.verdict >> text=Explain the error'); await page.waitForSelector('.ai >> text=What do you think?')
  const first = JSON.stringify(asked.at(-1))
  ok('the AI gets the error and the file, and is told to ask you first', /NameError/.test(first) && /def heat/.test(first) && /Ask me first/.test(first))
  await page.click('.verdict >> text=Fix it'); await page.waitForSelector('.approve'); await page.waitForTimeout(800)
  ok('"Fix it" shows the change and waits for you', /\+print\("Hello", name, heat\(speed\)\)/.test(await page.innerText('.tool.waiting')) && read('main.py').includes('speeed'))
  await page.click('.approve .go'); await page.waitForSelector('.ai >> text=Fixed.')
  ok('the editor shows what the AI changed', await page.waitForFunction(() => !document.querySelector('.cm-content[aria-label="project/main.py"]').textContent.includes('speeed'), null, { timeout: 4000 }).then(() => true, () => false))
  writeFileSync(file('main.py'), 'print("a" * 300)\nfor i in range(3): print(i)\n'); await page.waitForTimeout(700)
  await page.click('[aria-label="Run again"]'); ok('it runs again, and ends well', await says(/a{50}[\s\S]*\n2$/)); await page.waitForSelector('.verdict:has-text("Ended without an error")')

  // ---------- C ----------
  await newFile('motor.c')
  await page.keyboard.type('#include <stdio.h>\n\nint main(void) {\nfor (int i = 0; i < 3; i++) {\nprintf("%d\\n", i * i)', { delay: 4 }); await page.keyboard.press('Escape')
  ok('C goes in by 4 spaces', (await text('motor.c')).includes('\n    for (int i') && (await text('motor.c')).includes('\n        printf('))
  await page.waitForSelector('.cm-lintRange-error', { timeout: 6000 }).catch(() => {}); await page.waitForTimeout(700)
  ok('a missing ; is marked', (await page.$('.cm-lintRange-error')) !== null); await shot('c')
  await page.keyboard.type(';'); await page.waitForTimeout(1500)
  ok('and the mark goes when it is there', (await page.$('.cm-lintRange-error')) === null)
  await page.click('.editor:has(.cm-content[aria-label="project/motor.c"]) .run'); ok('Run compiles and starts it', await says(/^4$/m)); ok('the program lies in build/', existsSync(file('build/motor')))
  await page.click('.cm-content[aria-label="project/motor.c"]'); await page.keyboard.press('Control+End'); await page.keyboard.type('\nint x = prin'); await page.waitForTimeout(500)
  ok('it offers words', /printf/.test(await page.innerText('.cm-tooltip-autocomplete').catch(() => '')))
  await page.keyboard.press('Tab'); await page.waitForTimeout(100); ok('Tab takes the word', (await text('motor.c')).endsWith('int x = printf'))
  await page.keyboard.press('Control+/'); await page.waitForTimeout(100); ok('Ctrl+/ makes a comment', (await text('motor.c')).endsWith('// int x = printf'))
  await page.keyboard.press('Shift+ArrowUp'); await page.click('.editor:has(.cm-content[aria-label="project/motor.c"]) [aria-label="Add to chat"]')
  ok('selected lines go to the chat with their numbers', /motor\.c, lines \d+-\d+/.test(await page.innerText('.composer .chips')))
  await page.click('.composer .chip [aria-label^="Remove"]')

  // ---------- the terminal ----------
  await page.click('[aria-label="New terminal"]'); await page.waitForTimeout(900); await page.keyboard.type('pwd; echo $((6*7))\r')
  ok('a shell opens in the project', await says(/NAQSH\/Oven\/project[\s\S]*\n42/)); await shot('shell')
  await page.keyboard.press('Control+`'); await page.waitForTimeout(200); ok('Ctrl+` hides it', (await page.$('.terminal-panel')) === null)
  await page.keyboard.press('Control+`'); await page.waitForTimeout(400); ok('and brings it back as it was', /\n42/.test(await terminal()))
  await page.keyboard.type('yes | head -c 5000000; echo done\r'); ok('5 MB of output do not stop the window', await says(/y\ndone/, 20_000))
  await page.keyboard.type('exit\r'); await page.waitForSelector('.verdict:has-text("This terminal has ended")')

  // ---------- working by itself ----------
  await page.click('.modes >> text=Build'); await page.waitForSelector('.auto-open'); ok('it asks first, until you say something else', /Asks first/.test(await page.innerText('.auto-open')))
  await page.click('.auto-open'); await page.waitForTimeout(150); await shot('auto'); await page.click('.auto-menu >> text=Change files and run commands'); await page.waitForTimeout(200)
  ok('the choice is shown', /Auto: all/.test(await page.innerText('.auto-open')))
  if ((await ask('ai:auto')).locked) {
    await page.fill('.composer textarea', 'RUN'); await page.keyboard.press('Enter'); await page.waitForTimeout(2500)
    ok('a command runs without a question', read('auto.txt') === 'by itself\n' && (await page.$('.approve')) === null)
  }
  await page.click('.auto-open'); await page.click('.auto-menu >> text=Ask me first'); await page.waitForTimeout(200)
  await page.fill('.composer textarea', 'RUN'); await page.keyboard.press('Enter'); ok('and asks again when you want that', await page.waitForSelector('.approve', { timeout: 5000 }).then(() => true, () => false)); await page.click('.approve >> text=No')
  assert.deepEqual(errors.filter((e) => !/favicon|net::ERR/.test(e)), [])
  console.log(process.exitCode ? 'Something is wrong, see above.' : 'Programs can be written and run.')
} catch (error) { await shot('stopped'); throw error } finally { await app.close(); server.closeAllConnections(); server.close(); console.log('pictures in', pictures) }
