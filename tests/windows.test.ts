// Found on a real Windows computer: names of settings and paths are written in another way there.
import { delimiter, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import './ai/setup'

const { onPath, programEnv, withPath } = await import('../src/main/ai/programs')
const { signIn } = await import('../src/main/ai/claude')
const { yourEnv } = await import('../src/main/code/programs')
afterEach(() => { vi.unstubAllEnvs() })

it('there is one PATH, however it is written, and it keeps your folders first', () => {
  expect(withPath({ Path: 'C:\\old', PATH: 'x', HOME: 'h' }, 'new')).toEqual({ HOME: 'h', PATH: 'new' })
  const mine = join('/', 'mine', 'bin'), before = process.env.PATH
  if (process.platform !== 'win32') { delete process.env.PATH; vi.stubEnv('Path', mine) } else vi.stubEnv('PATH', mine)
  try {
    const env = yourEnv(), names = Object.keys(env).filter((name) => name.toUpperCase() === 'PATH')
    expect(names).toEqual(['PATH']); expect(env.PATH!.split(delimiter)[0]).toBe(mine)
  } finally { vi.unstubAllEnvs(); process.env.PATH = before }
  expect(Object.keys(programEnv()).filter((name) => name.toUpperCase() === 'PATH')).toEqual(['PATH'])
})
it('says how to sign in with a line that works', () => {
  const file = 'C:\\Users\\Some One\\.local\\bin\\claude.exe'
  expect(signIn(file, true, false)).toContain(`PowerShell, paste this line, press Enter and sign in, then come back: & "${file}" auth login`)
  expect(signIn(file, true, true)).toContain('run "claude"'); expect(signIn('/x/claude', false, false)).toContain(': "/x/claude" auth login')
  expect(onPath(join('/', 'no-such-folder', 'claude'))).toBe(false)
})

it('reads the old signs of a country line by line, and UTF-8 beside them', async () => {
  const { Lines } = await import('../src/main/ai/decode'), { default: iconv } = await import('iconv-lite')
  const bytes = Buffer.concat([iconv.encode('Le num\u00e9ro de s\u00e9rie\r\n', 'cp850'), Buffer.from('d\u00e9j\u00e0 \u0646\u0642\u0634\r\n'), iconv.encode('fin \u00e9t\u00e9', 'cp850')])
  const wanted = 'Le num\u00e9ro de s\u00e9rie\r\nd\u00e9j\u00e0 \u0646\u0642\u0634\r\nfin \u00e9t\u00e9'
  for (let size = 1; size < 40; size++) { const lines = new Lines('cp850'); let text = ''; for (let i = 0; i < bytes.length; i += size) text += lines.push(bytes.subarray(i, i + size)); expect(text + lines.end(), String(size)).toBe(wanted) }
  const long = new Lines('cp850'); let n = 0; for (let i = 0; i < 40; i++) n += long.push(Buffer.alloc(100_000, 120)).length; expect(n + long.end().length).toBe(4_000_000)
})
it.skipIf(process.platform === 'win32')('a command is read like that, also when it is cut or stopped', async () => {
  const { runCommand } = await import('../src/main/ai/files'), go = (command: string, seconds = 10) => runCommand(command, { cwd: '/', seconds, signal: new AbortController().signal, signs: 'cp850' })
  expect((await go("printf 'num\\202ro\\n'; printf 'no end \\202' >&2")).output.split('\n').sort()).toEqual(['no end \u00e9', 'num\u00e9ro'].sort())
  expect((await go("printf 'before \\202'; sleep 9", 1))).toMatchObject({ ended: 'timeout', output: 'before \u00e9' })
})
it('finds the place of an error, however narrow the terminal is', async () => {
  const { placeIn } = await import('../src/renderer/code/place'), folder = 'C:\\Users\\Someone\\NAQSH\\New project'
  const words = 'Traceback (most recent call last):\n  File "C:\\Python314\\Lib\\runpy.py", line 7, in x\n  File "C:\\Users\\Someone\\NAQSH\\New project\\project\\main.py", line 12, in <module>\n    prin("x")\nNameError: name'
  for (let width = 20; width < 200; width++) {
    const wrapped = words.split('\n').map((l) => l.match(new RegExp('.{1,' + width + '}', 'g'))!.join('\r\n')).join('\r\n')
    expect(placeIn(wrapped, folder), String(width)).toEqual({ file: 'C:/Users/Someone/NAQSH/New project/project/main.py', line: 12 })
  }
  expect(placeIn("main.c:5:3: error: x\nutil.c:9:1: error: y\n", folder)).toEqual({ file: 'main.c', line: 5 }); expect(placeIn('all fine', folder)).toBeNull()
})
