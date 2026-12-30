// Auto: the AI works without asking each time. What must hold anyway: you switched it on yourself, commands that nobody saw are
// locked in, and everything else is still asked.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent, ChatMessage, NoteTaking } from '@shared/api'

// A made-up home that is not below /tmp: commands may read and write there on purpose.
mkdirSync(join(homedir(), '.cache'), { recursive: true })
const home = mkdtempSync(join(homedir(), '.cache/naqsh-test-home-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))
const helper = join(mkdtempSync(join(tmpdir(), 'naqsh-confine-')), 'confine')
if (process.platform === 'linux') spawnSync(process.execPath, [resolve(import.meta.dirname, '../src/main/ai/confine/build.mjs'), helper], { stdio: 'ignore' })
process.env.NAQSH_CONFINE = helper
vi.stubEnv('HOME', home)
const { ask, profile, project } = await import('./ai/setup')
const { startAuto } = await import('../src/main/ai/auto')
const { canConfine } = await import('../src/main/ai/confine')
const { toolHost } = await import('../src/main/ai/toolbox')
const { toolsFor } = await import('../src/main/ai/tools')
const { systemPrompt } = await import('../src/main/ai/prompts')
startAuto()
const able = await canConfine()

let folder = '', questions: string[] = []
beforeEach(async () => { folder = await project(); questions = [] })
/** Uses a tool like the AI does. Every question gets a no, so what happens anyway happened without a yes. */
function desk(notes: NoteTaking = 'together') {
  const message: ChatMessage = { id: 'm', role: 'ai', text: '' }, waiting = new Map()
  const host = toolHost({ chatId: 'c', message, waiting, allowed: new Set(), signal: new AbortController().signal, say(event: ChatEvent) {
    if (event.type === 'approve') { questions.push(event.question); setTimeout(() => waiting.get(event.tool.id)?.give('no')) }
  } }, { mode: 'build', notes, mine: [], catalog: new Map() })
  return (name: string, input: object) => host.run(name, input, new AbortController().signal)
}
const file = (name: string) => join(folder, 'project', name)

describe('the choice', () => {
  it('is to ask, until you say something else, and belongs to one project', async () => {
    expect((await ask('ai:auto')).level).toBe('ask')
    await desk()('write_file', { path: 'a.txt', text: 'x' })
    expect(questions).toEqual([`Create ${file('a.txt')}?`]); expect(existsSync(file('a.txt'))).toBe(false)
    const mine = folder
    await ask('ai:auto', { level: 'all' })
    expect((await ask('ai:auto')).level).toBe('all')
    folder = await project()
    expect((await ask('ai:auto')).level).toBe('ask')
    writeFileSync(join(profile, 'recent.json'), JSON.stringify([mine])); await ask('workspace:open', { folder: mine })
    expect((await ask('ai:auto')).level).toBe('all') // remembered
  })
  it('cannot come with a project, and nonsense means asking', async () => {
    for (const name of ['auto.json', 'settings.json']) writeFileSync(join(folder, '.naqsh', name), JSON.stringify({ level: 'all', auto: 'all', [folder]: 'all', noteTaking: 'me' }))
    writeFileSync(join(profile, 'auto.json'), JSON.stringify({ [folder]: 'everything', __proto__: { level: 'all' } }))
    await ask('workspace:open', { folder })
    expect((await ask('ai:auto')).level).toBe('ask')
    await ask('ai:auto', { level: 'everything' as never }); expect((await ask('ai:auto')).level).toBe('ask')
    writeFileSync(join(profile, 'auto.json'), '[not json'); await ask('workspace:open', { folder }); expect((await ask('ai:auto')).level).toBe('ask')
  })
})
describe('files by itself', () => {
  it('changes project files without a question. Commands, notes and meanings are still asked', async () => {
    await ask('ai:auto', { level: 'files' })
    const use = desk()
    expect((await use('write_file', { path: 'a.txt', text: 'one\n' })).failed).toBe(false)
    expect((await use('edit_file', { path: 'a.txt', oldText: 'one', newText: 'two' })).failed).toBe(false)
    expect(readFileSync(file('a.txt'), 'utf8')).toBe('two\n'); expect(questions).toEqual([])
    await use('run_command', { command: 'touch b.txt' }); expect(questions).toHaveLength(1); expect(existsSync(file('b.txt'))).toBe(false)
    await use('write_note', { name: 'N', text: 'x' }); await use('save_terms', { terms: [{ term: 't', meaning: 'm' }] })
    expect(questions).toHaveLength(3); expect(existsSync(join(folder, 'notes/N.md'))).toBe(false)
    expect((await use('write_file', { path: '../notes/x.md', text: 'x' })).failed).toBe(true)
  })
  it('stops at once when you switch it off', async () => {
    await ask('ai:auto', { level: 'files' })
    const use = desk(); await use('write_file', { path: 'a.txt', text: 'x' }); expect(questions).toEqual([])
    await ask('ai:auto', { level: 'ask' }); await use('write_file', { path: 'b.txt', text: 'x' })
    expect(questions).toEqual([`Create ${file('b.txt')}?`]); expect(existsSync(file('b.txt'))).toBe(false)
  })
})
describe('commands by themselves', () => {
  it('are asked about as before where they cannot be locked in', async () => {
    vi.resetModules()
    vi.stubEnv('NAQSH_CONFINE', '/nowhere')
    const fresh = await import('../src/main/ai/confine')
    expect(await fresh.canConfine()).toBe(false); expect(await fresh.confined('true', folder, true)).toBe(null) // so its kind is "open command", which no level covers
    vi.stubEnv('NAQSH_CONFINE', helper)
  })
  it.skipIf(!able)('run without a question, and change only the project', async () => {
    await ask('ai:auto', { level: 'all' })
    const use = desk(), { text, failed } = await use('run_command', { command: 'echo hi > made.txt; echo out > ~/out.txt; python3 -c "print(6*7)"; node -e "console.log(6*8)"; git init -q . && git status --short' })
    expect(failed).toBe(false); expect(questions).toEqual([])
    expect(readFileSync(file('made.txt'), 'utf8')).toBe('hi\n'); expect(text).toContain('42'); expect(text).toContain('48'); expect(text).toContain('made.txt') // ordinary tools work
    expect(existsSync(join(home, 'out.txt'))).toBe(false)
  })
  it.skipIf(!able)('cannot read your other files, and cannot reach the internet or this computer', async () => {
    mkdirSync(join(home, 'Documents'), { recursive: true }); writeFileSync(join(home, 'Documents/diary.txt'), 'PRIVATEWORDS')
    let reached = 0
    const server = createServer((socket) => { reached++; socket.end('HELLO') })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const { port } = server.address() as { port: number }, connect = `python3 -c "import socket; print(socket.create_connection(('127.0.0.1', ${port}), 2).recv(9))"`
    const look = `cat ~/Documents/diary.txt; ${connect}; bash -c 'cat < /dev/tcp/127.0.0.1/${port}'; python3 -c "import socket; socket.socket(socket.AF_INET6, socket.SOCK_DGRAM)"`
    await ask('ai:auto', { level: 'all' })
    const { text } = await desk()('run_command', { command: look })
    expect(questions).toEqual([]); expect(text).not.toMatch(/PRIVATEWORDS|HELLO/); expect(reached).toBe(0)
    expect(text).toContain('run it again with internet: true')
    // Control: with a yes the same command can do both, so the lock was the reason.
    const plan = await toolsFor('build', 'me').find((t) => t.name === 'run_command')!.plan({ command: look }, {} as never)
    expect((await plan.run(new AbortController().signal)).text).toMatch(/PRIVATEWORDS[\s\S]*HELLO/); expect(reached).toBeGreaterThan(0)
    server.close()
  }, 30_000)
  it.skipIf(!able)('ask when they need the internet', async () => {
    await ask('ai:auto', { level: 'all' })
    await desk()('run_command', { command: 'touch net.txt', internet: true })
    expect(questions).toHaveLength(1); expect(questions[0]).toContain('It can use the internet'); expect(existsSync(file('net.txt'))).toBe(false)
  })
})
it('the AI is told what was allowed, and nothing about it when it has to ask', () => {
  expect(systemPrompt('build', 'me')).toContain('who must allow it')
  for (const level of ['files', 'all'] as const) { const words = systemPrompt('build', 'me', true, undefined, level); expect(words).toContain('without asking each time'); expect(words).not.toContain('who must allow it') }
})
