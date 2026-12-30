// The AI part in the real, built app, with a made-up model server: connect by address, a file, a confined command, undo, put back,
// and undo after the app was closed in the middle of a command.
//   npm run build && node tests/ai-app.mjs [folder for pictures]
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from './launch.mjs'

const pictures = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'naqsh-pictures-'))
const escape = join(homedir(), `naqsh-escape-${process.pid}`)
const calls = {
  FILE: { name: 'write_file', arguments: { path: 'src/robot.py', text: 'speed = 1\nprint(speed)\n' } },
  COMMAND: { name: 'run_command', arguments: { command: `echo 2 >> src/robot.py; echo made > made.txt; echo out > ${escape}; echo finished` } },
  SLOW: { name: 'run_command', arguments: { command: 'rm src/robot.py; sleep 30' } },
}
const server = createServer((request, reply) => {
  let text = ''
  request.on('data', (c) => { text += c }).on('end', () => {
    const body = text ? JSON.parse(text) : {}
    const json = (value) => reply.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (request.url === '/api/version') return json({ version: '0.12.0' })
    if (request.url === '/api/tags') return json({ models: [{ model: 'small:1b' }] })
    if (request.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: {} })
    const last = body.messages.at(-1)
    const call = last.role === 'user' && Object.entries(calls).find(([word]) => last.content.endsWith(word))?.[1]
    reply.writeHead(200, { 'content-type': 'application/x-ndjson' })
    reply.write(`${JSON.stringify({ message: call ? { content: '', tool_calls: [{ function: call }] } : { content: last.role === 'tool' ? 'It is done.' : 'Hello.' } })}\n`)
    reply.end(`${JSON.stringify({ message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 2 })}\n`)
  })
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${server.address().port}`

let { app, page, errors, home, profile } = await launch()
const ask = (name, input) => page.evaluate(([n, i]) => window.naqsh.ask(n, i), [name, input])
try {
  assert.ok(await page.evaluate(() => typeof window.naqsh?.ask === 'function'), 'the bridge has another name')
  const { folder } = await ask('workspace:create', { name: 'Undo' })
  await page.reload()
  await ask('workspace:open', { folder })
  const list = await ask('ai:address', { url })
  assert.match(list.find((p) => p.id === 'address').note, /nothing is sent out/)
  // Each message is sent through the contract, so the test does not depend on how the window looks.
  const said = async (id, text) => {
    const chat = await ask('chat:send', { id, text, mode: 'build', attachments: [] })
    for (let i = 0; i < 400; i++) {
      const messages = await ask('chat:open', { id: chat.id })
      const last = messages.at(-1)
      const wait = last.tools?.find((t) => t.state === 'waiting')
      if (wait) await ask('chat:approve', { chatId: chat.id, toolId: wait.id, answer: 'once' })
      if (last.role === 'ai' && !wait && (await ask('chat:undo', { chatId: chat.id, messageId: 'none', undo: true }).catch((e) => String(e))).includes('changed no files')) return { id: chat.id, message: last }
      await new Promise((later) => setTimeout(later, 50))
    }
    throw new Error('no answer')
  }
  const { id } = await said(null, 'Hello')
  await said(id, 'FILE')
  const { message } = await said(id, 'COMMAND')
  const file = join(home, 'NAQSH/Undo/project/src/robot.py')
  assert.equal(readFileSync(file, 'utf8'), 'speed = 1\nprint(speed)\n2\n')
  assert.equal(message.changes.files.length, 2)
  assert.equal(existsSync(escape), false, 'the command wrote outside the project')
  await page.reload()
  await ask('workspace:open', { folder })
  console.log('works:', { changes: message.changes, detail: message.tools.at(-1).detail, folder })
  // Now with the mouse.
  const recent = page.getByText('Undo', { exact: true }).first()
  if (!(await page.locator('.chat').count())) await recent.click()
  const bar = page.locator('.changes').last()
  await bar.waitFor()
  await bar.locator('summary').click()
  await page.screenshot({ path: join(pictures, 'changes.png') })
  await bar.getByRole('button', { name: 'Undo' }).click()
  await bar.getByRole('button', { name: 'Put back' }).waitFor()
  assert.equal(readFileSync(file, 'utf8'), 'speed = 1\nprint(speed)\n')
  writeFileSync(file, 'mine\n')
  await bar.getByRole('button', { name: 'Put back' }).click()
  await bar.getByRole('alert').waitFor()
  assert.match(await bar.getByRole('alert').textContent(), /robot\.py was changed/)
  assert.equal(readFileSync(file, 'utf8'), 'mine\n')
  await page.screenshot({ path: join(pictures, 'refused.png') })
  assert.deepEqual(errors, [])

  await ask('chat:send', { id, text: 'SLOW', mode: 'build', attachments: [] })
  const question = page.locator('.approve .go')
  await question.waitFor(); await page.waitForTimeout(800); await question.click()
  for (let i = 0; i < 100 && existsSync(file); i++) await page.waitForTimeout(50)
  assert.equal(existsSync(file), false)
  const start = Date.now()
  await app.close()
  assert.ok(Date.now() - start < 6000, 'closing took too long')
  ;({ app, page } = await launch({ home, profile }))
  await ask('workspace:open', { folder })
  const last = (await ask('chat:open', { id })).at(-1)
  assert.deepEqual(last.changes?.files.map((f) => `${f.kind} ${f.path}`), ['deleted project/src/robot.py'])
  await ask('chat:undo', { chatId: id, messageId: last.id, undo: true })
  assert.equal(readFileSync(file, 'utf8'), 'mine\n')
  console.log('all good, pictures in', pictures)
} catch (error) {
  await page.screenshot({ path: join(pictures, 'failed.png') }).catch(() => {})
  console.error('failed, picture in', pictures, errors)
  throw error
} finally { await app.close(); server.close() }
