import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent, Mode } from '@shared/api'
import { ask, events, profile, project, until } from './ai/setup'
import { windows } from './ai/shell'
import type { Turn } from '../src/main/ai/engine'

// The library models are replaced by a recorder; Claude Code by a small program that speaks its language.
const direct: { prompt: string; file?: string }[] = []
vi.mock('../src/main/ai/library-session', () => ({ runLibrary: async (_: unknown, __: string, turn: Turn, memory: { file?: string }) => {
  direct.push({ prompt: turn.prompt, ...(memory.file ? { file: memory.file } : {}) })
  turn.paragraph(); turn.text('Broken half'); turn.retry(); turn.text('Answer from the library.')
  return { tokens: 3, cost: 0, file: '/x/session.jsonl' }
} }))
const { startConnections, loginTalk } = await import('../src/main/ai/connect')
const { startChats } = await import('../src/main/ai/chats')

const bin = mkdtempSync(join(tmpdir(), 'naqsh-bin-'))
const log = join(bin, 'log.jsonl')
beforeAll(async () => {
  copyFileSync(join(import.meta.dirname, 'ai/fake-claude.cjs'), join(bin, 'claude'))
  chmodSync(join(bin, 'claude'), 0o755)
  process.env.PATH = `${bin}:${process.env.PATH}`
  process.env.FAKE_LOG = log
  process.env.MISTRAL_API_KEY = 'made-up-for-the-test'
  startConnections(); startChats()
  await project()
  if (windows) return // the made-up Claude Code is a script, and Windows starts only real programs
  await ask('ai:login', { provider: 'claude-code' })
  expect(await until('ai:login', () => true)).toEqual({ kind: 'done' })
})
let folder = ''
beforeEach(async () => { folder = await project(); direct.length = 0; if (!windows) await ask('ai:choose', { model: 'claude-code/claude-sonnet-5-6' }) })

async function send(text: string, { id = null as string | null, mode = 'ask' as Mode } = {}) {
  events.length = 0
  const chat = await ask('chat:send', { id, text, mode, attachments: [] })
  return { id: chat.id, end: () => until('chat:event', (e) => e.type === 'end' && e.chatId === chat.id) as Promise<Extract<ChatEvent, { type: 'end' }>> }
}
const logged = () => readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { args: string[]; prompt: string; system: string; keys: string[]; readsFiles: boolean })

describe.skipIf(windows)('Claude Code', () => {
  it('runs with its own tools off, and without our keys', async () => {
    const { end } = await send('Hello?')
    expect((await end()).message).toMatchObject({ role: 'ai', model: 'Claude Sonnet 5.6' })
    const { args, keys, readsFiles } = logged().at(-1)!
    expect(readsFiles).toBe(false) // else a page with "@~/.aws/credentials" on it would send that file away
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args).toContain('--strict-mcp-config')
    expect(args.join(' ')).not.toContain('Hello?') // messages do not show up in the list of running programs
    expect(keys).not.toContain('ANTHROPIC_API_KEY')
  })
  it('changes a file only after the user allowed it', async () => {
    await ask('chat:send', { id: null, text: 'first', mode: 'guide', attachments: [] })
    await until('chat:event', (e) => e.type === 'end')
    const { id, end } = await send('WRITE', { mode: 'build' })
    const wait = await until('chat:event', (e) => e.type === 'approve') as Extract<ChatEvent, { type: 'approve' }>
    expect(wait).toMatchObject({ question: `Create ${join(folder, 'project/hello.txt')}?`,  tool: { state: 'waiting' } })
    expect(existsSync(join(folder, 'project/hello.txt'))).toBe(false)
    await ask('chat:approve', { chatId: id, toolId: wait.tool.id, answer: 'once' })
    const { message, tokens } = await end()
    expect(message.text).toBe('Result: Saved.')
    expect(tokens).toBe(12)
    expect(readFileSync(join(folder, 'project/hello.txt'), 'utf8')).toBe('hello\n')
  })
  it('stops while it waits for an approval', async () => {
    await (await send('first')).end()
    const { id, end } = await send('WRITE', { mode: 'build' })
    await until('chat:event', (e) => e.type === 'approve')
    await ask('chat:stop', { id })
    const { message } = await end()
    expect(message).toMatchObject({ error: 'Stopped.', tools: [{ state: 'refused' }] })
    expect(existsSync(join(folder, 'project/hello.txt'))).toBe(false)
  })
  it('remembers on disk that it was waiting for you, so a closed app does not leave a question without an answer', async () => {
    await (await send('first')).end()
    const { id, end } = await send('WRITE', { mode: 'build' })
    await until('chat:event', (e) => e.type === 'approve')
    await vi.waitFor(() => expect(JSON.parse(readFileSync(join(folder, '.naqsh/chats', `${id}.json`), 'utf8'))).toMatchObject({ running: true, messages: [{ role: 'you' }, { role: 'ai', tools: [{ state: 'waiting' }] }] }))
    expect((await ask('chat:list')).map((c) => c.id)).toContain(id) // and it is in the list while it works
    await ask('chat:stop', { id }); await end()
  })
  it('is stopped when it has tools of its own', async () => {
    const { message } = await (await send('OWN TOOLS')).end()
    expect(message.error).toContain('tools of its own')
  })
  it('explains a reached limit', async () => {
    expect((await (await send('LIMIT')).end()).message.error).toContain('limit of your plan')
  })
})

describe.skipIf(windows)('chats', () => {
  it('answers the first message of a project with a reading path, whatever the mode', async () => {
    const before = logged().length
    await (await send('I want a robot', { mode: 'build' })).end()
    const calls = logged().slice(before)
    expect(calls[0]!.system).toContain('Now: GUIDE')
    expect(calls).toHaveLength(2) // no path came, so it was asked for once more
    expect(calls[1]!.prompt).toContain('You have not shown a reading path yet')
  })
  it('hands the chat over when the model changes, both ways', async () => {
    const { id, end } = await send('My robot is called Zed. Fine?')
    await end()
    await ask('ai:found', { provider: 'mistral' }) // a key from the environment waits for a yes
    await ask('ai:choose', { model: 'mistral/mistral-medium-latest' })
    const second = await send('What is its name?', { id })
    const { message } = await second.end()
    expect(message.text).toBe('Answer from the library.') // the failed half is gone
    expect(direct[0]!.prompt).toContain('My robot is called Zed')
    expect(direct[0]!.prompt).toContain('Answer from Claude.')
    await (await send('And again?', { id })).end()
    expect(direct[1]!.prompt).not.toContain('Zed') // pi remembers what it saw
    expect(direct[1]!.file).toBe('session.jsonl')
    await ask('ai:choose', { model: 'claude-code/claude-sonnet-5-6' })
    await (await send('Now you?', { id })).end()
    expect(logged().at(-1)!.prompt).toContain('Answer from the library.')
    await ask('ai:choose', { model: 'mistral/mistral-medium-latest' })
    await (await send('Back?', { id })).end()
    expect(direct.at(-1)!.prompt).toContain('Now you?')
    expect(direct.at(-1)!.prompt).not.toContain('Zed')
  })
  it('keeps chats after a restart, with a title, and marks a broken answer', async () => {
    const { id, end } = await send('A quadcopter that can hold its height in light wind, please, and more words')
    await end()
    const file = join(folder, '.naqsh/chats', `${id}.json`)
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    saved.running = true
    saved.messages[1].tools = [{ id: 't', name: 'x', title: 'x', state: 'waiting' }]
    writeFileSync(file, JSON.stringify(saved))
    await ask('workspace:open', { folder })
    expect((await ask('chat:list'))[0]!.title).toBe('A quadcopter that can hold its height in light wind,...')
    const messages = await ask('chat:open', { id })
    expect(messages.map((m) => m.role)).toEqual(['you', 'ai'])
    expect(messages[1]).toMatchObject({ error: 'The app was closed during this answer.', tools: [{ state: 'failed' }] })
    await ask('chat:delete', { id })
    expect(await ask('chat:list')).toEqual([])
    expect(readdirSync(join(folder, '.naqsh/chats')).filter((f) => f.endsWith('.json'))).toEqual([])
  })
  it('leaves out messages of another shape, which a project from someone else may hold', async () => {
    const good = [{ id: 'a', role: 'you', text: 'Hello', attachments: [{ kind: 'place', label: 'p. 1', place: { bookId: 'b', page: 1 } }] }, { id: 'b', role: 'ai', text: 'Hi', tools: [{ id: 't', name: 'x', title: 'X', state: 'done', places: [{ bookId: 'b', page: 2, quote: 'q' }] }], changes: { undone: false, files: [{ path: 'project/a', kind: 'new', plus: 1, minus: 0 }] } }]
    const bad = [null, 5, { id: 'a', role: 'you' }, { ...good[0], text: { a: 1 } }, { ...good[1], tools: 'abc' }, { ...good[1], tools: [null] }, { ...good[0], attachments: [{ kind: 'evil', label: 'x' }] }, { ...good[1], changes: { files: [{ path: 5 }] } }, { ...good[1], error: { a: 1 } }]
    mkdirSync(join(folder, '.naqsh/chats'), { recursive: true }); writeFileSync(join(folder, '.naqsh/chats/c1.json'), JSON.stringify({ id: 'c1', title: { a: 1 }, updated: 'x', gone: true, messages: [...bad, ...good] }))
    await ask('workspace:open', { folder })
    expect((await ask('chat:list')).find((c) => c.id === 'c1')).toEqual({ id: 'c1', title: '[object Object]', updated: 0 })
    expect(await ask('chat:open', { id: 'c1' })).toEqual(good)
  })
  it('practises until you end it, also after a restart, and builds nothing meanwhile', async () => {
    await (await send('first')).end()
    const { id } = await ask('chat:send', { id: null, text: 'Quiz me', mode: 'build', attachments: [], study: 'quiz' })
    await until('chat:event', (e) => e.type === 'end' && e.chatId === id)
    expect(logged().at(-1)!.system).toContain('Now: QUIZ')
    await (await send('My answer', { id, mode: 'build' })).end()
    expect(logged().at(-1)!.system).toContain('Now: QUIZ')
    expect((await ask('chat:list')).find((c) => c.id === id)).toMatchObject({ study: 'quiz' })
    await ask('workspace:open', { folder })
    expect((await ask('chat:list')).find((c) => c.id === id)).toMatchObject({ study: 'quiz' })
    await ask('chat:study', { id, study: null })
    await (await send('And now?', { id })).end()
    expect(logged().at(-1)!.system).toContain('Now: ASK')
    await ask('chat:study', { id, study: 'nonsense' as never })
    expect((await ask('chat:list')).find((c) => c.id === id)!.study).toBeUndefined()
  })
  it('does not take a second message while it answers', async () => {
    const { id, end } = await send('One')
    await expect(ask('chat:send', { id, text: 'Two', mode: 'ask', attachments: [] })).rejects.toThrow('Wait')
    await end()
  })
})

describe('connections', () => {
  it('keeps the login file private and shows no secret', async () => {
    if (!windows) expect(statSync(join(profile, 'ai/auth.json')).mode & 0o777).toBe(0o600)
    const shown = JSON.stringify([await ask('ai:providers'), await ask('ai:models')])
    expect(shown).not.toContain('made-up-for-the-test')
    expect(shown).not.toContain('someone@example.com')
  })
  it('never offers a Claude login of its own', async () => {
    const claude = (await ask('ai:providers')).find((p) => p.id === 'anthropic')
    expect(claude?.ways).toEqual(['key'])
    events.length = 0
    await ask('ai:login', { provider: 'anthropic' })
    expect(await until('ai:login', () => true)).toMatchObject({ kind: 'failed' })
    await expect(ask('ai:key', { provider: 'anthropic', key: 'sk-ant-oat01-abcdefghijk' })).rejects.toThrow('not an API key')
    await expect(ask('ai:key', { provider: 'openai', key: '!cat /etc/passwd' })).rejects.toThrow('does not look like a key')
  })
  it('signs in to ChatGPT as NAQSH, with a stable id for this computer', async () => {
    const start = async (): Promise<URLSearchParams> => {
      events.length = 0
      await ask('ai:login', { provider: 'openai' })
      const step = await until('ai:login', (s) => s.kind === 'open') as { url: string }
      await ask('ai:cancelLogin')
      return new URL(step.url).searchParams
    }
    const asked = await start()
    expect(Object.fromEntries(asked)).toMatchObject({ client_id: 'dynamic_agent_client', agent_name_hint: 'NAQSH', resource: 'https://api.openai.com/v1' })
    expect(asked.get('ext_agent_host_id')).toMatch(/^urn:uuid:/)
    await new Promise((later) => setTimeout(later, 200))
    expect((await start()).get('ext_agent_host_id')).toBe(asked.get('ext_agent_host_id'))
  })
  it('turns every kind of sign-in question into a step', async () => {
    const steps: any[] = []
    const answers = new Map<string, (value: string) => void>()
    const stop = new AbortController()
    const talk = loginTalk((s) => steps.push(s), answers, stop.signal)
    talk.notify({ type: 'auth_url', url: 'https://a' })
    talk.notify({ type: 'device_code', userCode: 'AB-12', verificationUri: 'https://b' })
    const typed = talk.prompt({ type: 'secret', message: 'Word?' })
    const picked = talk.prompt({ type: 'select', message: 'Which?', options: [{ id: '1', label: 'One' }] })
    expect(steps.map((s) => s.kind)).toEqual(['open', 'code', 'ask', 'ask'])
    expect(steps[2].secret).toBe(true)
    expect(steps[3].options).toEqual([{ value: '1', label: 'One' }])
    answers.get(steps[2].id)!('yes')
    expect(await typed).toBe('yes')
    stop.abort()
    await expect(picked).rejects.toThrow('cancelled')
  })
})

describe('status lines', () => {
  it('knows a status from an answer', async () => {
    const { isStatus } = await import('../src/main/ai/chats')
    for (const status of ["Good, I have the chapter map. Now I need the page numbers. Let me find the contents.", 'I have what I need.']) expect(isStatus(status), status).toBe(true)
    for (const answer of ['', '- one\n- two', 'What does the motor drive?', 'It works like a brake, see [p. 246](naqsh://book/x?page=246).', 'First part.\n\nSecond part.', 'x'.repeat(400)]) expect(isStatus(answer), answer).toBe(false)
  })
})
