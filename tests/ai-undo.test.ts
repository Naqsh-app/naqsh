import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Changes, ChatEvent, ChatMessage } from '@shared/api'
import { ask, events, project, until } from './ai/setup'
import { sh, windows } from './ai/shell'
import type { Desk } from '../src/main/ai/toolbox'

const { toolHost } = await import('../src/main/ai/toolbox')
const { count, LIMITS, move, Recorder } = await import('../src/main/ai/undo')

let folder = ''
beforeEach(async () => { folder = await project() })
const at = (path: string): string => join(folder, 'project', path)
const read = (path: string): string => readFileSync(at(path), 'utf8')
const saved = (id: string): string => join(folder, '.naqsh/undo', id)

/** One answer of an AI whose user allows everything. */
function answer(id: string) {
  const message: ChatMessage = { id, role: 'ai', text: '' }
  const recorder = new Recorder(id, (now?: Changes) => { if (now) message.changes = now; else delete message.changes })
  const signal = new AbortController().signal
  const desk: Desk = { chatId: 'c', message, waiting: new Map(), allowed: new Set(['files', 'command', 'open command']), signal, say: () => {} }
  const host = toolHost(desk, { mode: 'build', notes: 'me', mine: [], catalog: new Map(), changes: recorder })
  const use = async (name: string, input: object): Promise<void> => { const reply = await host.run(name, input, signal); if (reply.failed) throw new Error(reply.text) }
  return { recorder, message, write: (path: string, text: string) => use('write_file', { path, text }), edit: (path: string, oldText: string, newText: string) => use('edit_file', { path, oldText, newText }), run: (command: string) => use('run_command', { command: sh(command) }), files: () => message.changes?.files.map((f) => `${f.kind} ${f.path.slice(8)} +${f.plus} -${f.minus}`) }
}

describe('undo', () => {
  it('takes back what the file tools did, and puts it back', async () => {
    writeFileSync(at('a.txt'), 'one\ntwo\n')
    const a = answer('a1')
    await a.edit('a.txt', 'two', 'three\nfour')
    await a.write('src/deep/b.txt', 'new\n')
    expect(a.files()).toEqual(['changed a.txt +2 -1', 'new src/deep/b.txt +1 -0'])
    await a.recorder.close()
    expect((await move('a1', true)).undone).toBe(true)
    expect(read('a.txt')).toBe('one\ntwo\n')
    expect(existsSync(at('src'))).toBe(false)
    expect((await move('a1', false)).undone).toBe(false)
    expect(read('a.txt')).toBe('one\nthree\nfour\n')
    expect(read('src/deep/b.txt')).toBe('new\n')
    await move('a1', true)
    expect(read('a.txt')).toBe('one\ntwo\n')
  })
  it('takes back what a command did: new, changed, deleted, moved, made executable', async () => {
    writeFileSync(at('keep.txt'), 'same')
    writeFileSync(at('change.txt'), 'x\n')
    writeFileSync(at('gone.bin'), Buffer.from([0, 1, 2, 255]))
    writeFileSync(at('move.txt'), 'm')
    writeFileSync(at('run.sh'), 'echo')
    chmodSync(at('run.sh'), 0o644)
    const a = answer('a1')
    await a.run('echo y >> change.txt; rm gone.bin; mkdir -p d/e; mv move.txt d/e/; chmod 755 run.sh; echo n > new.txt; touch keep.txt')
    expect(a.files()!.sort()).toEqual(['changed change.txt +1 -0', ...(windows ? [] : ['changed run.sh +0 -0']), 'deleted gone.bin +0 -0', 'deleted move.txt +0 -1', 'new d/e/move.txt +1 -0', 'new new.txt +1 -0'])
    await a.recorder.close()
    expect(readdirSync(saved('a1'))).toHaveLength(windows ? 4 : 5) // the originals and the list, not the files that stayed the same. Windows has no right to run a file
    await move('a1', true)
    expect(read('change.txt')).toBe('x\n')
    expect(readFileSync(at('gone.bin'))).toEqual(Buffer.from([0, 1, 2, 255]))
    expect(read('move.txt')).toBe('m')
    if (!windows) expect(statSync(at('run.sh')).mode & 0o777).toBe(0o644)
    expect(readdirSync(join(folder, 'project')).sort()).toEqual(['change.txt', 'gone.bin', 'keep.txt', 'move.txt', 'run.sh'])
    await move('a1', false)
    if (!windows) expect(statSync(at('run.sh')).mode & 0o777).toBe(0o755)
    expect(read('d/e/move.txt')).toBe('m')
    expect(existsSync(at('gone.bin'))).toBe(false)
  })
  it('brings back empty folders too, and takes them away again', async () => {
    mkdirSync(at('data/empty'), { recursive: true }); writeFileSync(at('data/a.txt'), 'a')
    const a = answer('a1')
    await a.run('rm -r data; mkdir new')
    await a.recorder.close()
    const all = () => readdirSync(join(folder, 'project'), { recursive: true }).map((name) => String(name).replaceAll('\\', '/')).sort()
    await move('a1', true); expect(all()).toEqual(['data', 'data/a.txt', 'data/empty'])
    await move('a1', false); expect(all()).toEqual([])
  })
  it('says so when something deep in a folder like build changed', async () => {
    mkdirSync(at('build/src/deep'), { recursive: true }); writeFileSync(at('build/src/deep/mine.c'), 'mine')
    const a = answer('a1')
    await a.run('echo x > build/src/deep/mine.c')
    expect(a.recorder.gaps).toContain('`build`')
  })
  it('survives a command that swaps a file and a folder', async () => {
    writeFileSync(at('x'), 'file')
    const a = answer('a1')
    await a.run('rm x; mkdir x; echo inner > x/y')
    await a.recorder.close()
    await move('a1', true)
    expect(read('x')).toBe('file')
    await move('a1', false)
    expect(read('x/y')).toBe('inner\n')
  })
  it('sees changes between two commands of one answer', async () => {
    const a = answer('a1')
    await a.run('echo 1 > a.txt')
    await a.run('echo 2 > a.txt')
    await a.write('a.txt', '3\n')
    await a.run('echo 4 >> a.txt')
    expect(a.files()).toEqual(['new a.txt +2 -0'])
    await a.run('rm a.txt')
    expect(a.message.changes).toBeUndefined()
  })
  it('never writes over your own work', async () => {
    writeFileSync(at('a.txt'), 'original')
    writeFileSync(at('b.txt'), 'original')
    const a = answer('a1')
    await a.write('a.txt', 'by the AI')
    await a.write('b.txt', 'by the AI')
    await a.recorder.close()
    writeFileSync(at('b.txt'), 'mine')
    await expect(move('a1', true)).rejects.toThrow('b.txt was changed after this answer')
    expect([read('a.txt'), read('b.txt')]).toEqual(['by the AI', 'mine']) // all or nothing
    unlinkSync(at('b.txt'))
    await expect(move('a1', true)).rejects.toThrow('b.txt')
    writeFileSync(at('b.txt'), 'by the AI')
    await move('a1', true)
    writeFileSync(at('a.txt'), 'mine again')
    await expect(move('a1', false)).rejects.toThrow('a.txt was changed after this answer')
    expect(read('a.txt')).toBe('mine again')
  })
  it('goes back to your version when you wrote between two changes of the AI', async () => {
    writeFileSync(at('a.txt'), 'original')
    const a = answer('a1')
    await a.write('a.txt', 'first')
    writeFileSync(at('a.txt'), 'mine')
    await a.write('a.txt', 'second')
    await a.recorder.close()
    await move('a1', true)
    expect(read('a.txt')).toBe('mine')
  })
  it('undoes older answers only in order when they share a file', async () => {
    const [a, b] = [answer('a1'), answer('b2')]
    await a.write('a.txt', 'one'); await a.write('own.txt', 'x'); await a.recorder.close()
    await new Promise((later) => setTimeout(later, 5))
    const c = answer('c3')
    await c.write('a.txt', 'two'); await c.recorder.close()
    await b.recorder.close()
    await expect(move('a1', true)).rejects.toThrow('A later answer changed a.txt too')
    expect(read('own.txt')).toBe('x')
    await move('c3', true)
    await move('a1', true)
    expect(existsSync(at('a.txt'))).toBe(false)
    await expect(move('c3', false)).rejects.toThrow('a.txt')
    await move('a1', false); await move('c3', false)
    expect(read('a.txt')).toBe('two')
  })
  it('says what it could not save, and leaves git and packages alone', async () => {
    writeFileSync(at('big.bin'), Buffer.alloc(LIMITS.file + 1))
    mkdirSync(at('.git'))
    const a = answer('a1')
    await a.run(`echo x >> big.bin; mkdir node_modules; echo 1 > node_modules/p.js; echo ref > .git/HEAD; echo ok > ok.txt${windows ? '' : '; ln -s /etc/hostname link'}`)
    expect(a.files()).toEqual(['new ok.txt +1 -0'])
    for (const word of ['`big.bin` (too large)', '`node_modules`', '`.git`', ...(windows ? [] : ['`link` (a link)'])]) expect(a.recorder.gaps).toContain(word)
    await a.recorder.close()
    await move('a1', true)
    expect(existsSync(at('.git/HEAD'))).toBe(true)
  })
  it('does not follow a link that appeared later', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'naqsh-outside-'))
    const a = answer('a1')
    await a.write('d/a.txt', 'x'); await a.recorder.close()
    writeFileSync(join(outside, 'a.txt'), 'x')
    unlinkSync(at('d/a.txt'))
    symlinkSync(join(outside, 'a.txt'), at('d/a.txt'))
    await expect(move('a1', true)).rejects.toThrow()
    expect(existsSync(join(outside, 'a.txt'))).toBe(true)
  })
  it('never puts a file into the project that is not the saved original', async () => {
    // A project from someone else may come with a list of its own.
    const outside = mkdtempSync(join(tmpdir(), 'naqsh-outside-'))
    writeFileSync(join(outside, 'key'), 'PRIVATE')
    mkdirSync(saved('x1'), { recursive: true })
    const list = (hash: string) => writeFileSync(join(saved('x1'), 'saved.json'), JSON.stringify({ made: 1, undone: false, folders: [], files: [{ path: 'project/got.txt', before: { hash, mode: 0o4755 }, after: null, plus: 0, minus: 0 }] }))
    list(relative(saved('x1'), join(outside, 'key')))
    await expect(move('x1', true)).rejects.toThrow('missing or damaged')
    writeFileSync(join(saved('x1'), 'f'.repeat(64)), 'something else'); list('f'.repeat(64))
    await expect(move('x1', true)).rejects.toThrow('missing or damaged')
    expect(existsSync(at('got.txt'))).toBe(false)
  })
  it('keeps the last 30 answers', async () => {
    for (let i = 0; i < 32; i++) { const a = answer(`n${i}`); await a.write('a.txt', `v${i}`); await a.recorder.close(); await new Promise((later) => setTimeout(later, 2)) }
    expect(readdirSync(join(folder, '.naqsh/undo'))).toHaveLength(30)
    await expect(move('n0', true)).rejects.toThrow('last 30 answers')
    await expect(move('../chats', true)).rejects.toThrow('not there')
  })
  it('counts lines', () => {
    expect(count('', 'a\nb\n')).toEqual({ plus: 2, minus: 0 })
    expect(count('a\nb\n', 'a\nc\nd')).toEqual({ plus: 2, minus: 1 })
    expect(count('\0', 'a')).toEqual({ plus: 0, minus: 0 })
  })
})

describe.skipIf(windows)('undo in a chat', () => {
  beforeAll(async () => {
    const bin = mkdtempSync(join(tmpdir(), 'naqsh-bin-'))
    copyFileSync(join(import.meta.dirname, 'ai/fake-claude.cjs'), join(bin, 'claude'))
    chmodSync(join(bin, 'claude'), 0o755)
    process.env.PATH = `${bin}:${process.env.PATH}`
    const { startConnections } = await import('../src/main/ai/connect')
    const { startChats } = await import('../src/main/ai/chats')
    await project()
    startConnections(); startChats()
    await ask('ai:login', { provider: 'claude-code' })
    await until('ai:login', (s) => s.kind === 'done')
    await ask('ai:choose', { model: 'claude-code/claude-sonnet-5-6' })
  })
  it('shows the changes live, works after a restart, and tells the model', async () => {
    await ask('path:get')
    const { id } = await ask('chat:send', { id: null, text: 'first', mode: 'guide', attachments: [] })
    await until('chat:event', (e) => e.type === 'end')
    events.length = 0
    await ask('chat:send', { id, text: 'WRITE', mode: 'build', attachments: [] })
    const wait = await until('chat:event', (e) => e.type === 'approve') as Extract<ChatEvent, { type: 'approve' }>
    await expect(ask('chat:undo', { chatId: id, messageId: wait.messageId, undo: true })).rejects.toThrow('Wait')
    await ask('chat:approve', { chatId: id, toolId: wait.tool.id, answer: 'once' })
    await until('chat:event', (e) => e.type === 'start' && Boolean(e.message.changes))
    const { message } = await until('chat:event', (e) => e.type === 'end') as Extract<ChatEvent, { type: 'end' }>
    expect(message.changes).toEqual({ undone: false, files: [{ path: 'project/hello.txt', kind: 'new', plus: 1, minus: 0 }] })
    await ask('workspace:open', { folder })
    expect((await ask('chat:undo', { chatId: id, messageId: message.id, undo: true })).changes?.undone).toBe(true)
    expect(existsSync(at('hello.txt'))).toBe(false)
    await ask('workspace:open', { folder })
    expect((await ask('chat:open', { id })).at(-1)?.changes?.undone).toBe(true)
    await ask('chat:undo', { chatId: id, messageId: message.id, undo: false })
    expect(read('hello.txt')).toBe('hello\n')
    await ask('chat:delete', { id })
    expect(existsSync(saved(message.id))).toBe(false)
  })
})
