// Looking for mistakes must never run the code, and starting a program must start that file and nothing else.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodeProblem } from '@shared/api'

const helper = join(mkdtempSync(join(tmpdir(), 'naqsh-confine-')), 'confine')
if (process.platform === 'linux') spawnSync(process.execPath, [resolve(import.meta.dirname, '../src/main/ai/confine/build.mjs'), helper], { stdio: 'ignore' })
process.env.NAQSH_CONFINE = helper
vi.mock('../src/renderer/bridge', () => ({ ask: async () => [] }))
const { ask, project } = await import('./ai/setup')
const { readCompiler, startCheck } = await import('../src/main/code/check')
const { howToRun, yourEnv } = await import('../src/main/code/programs')
const { indentOf } = await import('../src/renderer/editor/code')
startCheck()
vi.setConfig({ testTimeout: 30_000 })

const has = (name: string): boolean => process.platform !== 'win32' && spawnSync(name, ['--version']).status === 0
let folder = '', root = ''
beforeAll(async () => { await project() })
beforeEach(async () => { folder = await project(); root = join(folder, 'project') })
const check = (path: string, text: string): Promise<CodeProblem[]> => ask('code:check', { path: `project/${path}`, text })
const said = async (path: string, text: string) => (await check(path, text)).map((p) => `${p.line}:${p.column} ${p.kind} ${p.message}`)

describe.skipIf(!has('python3'))('Python', () => {
  it('finds mistakes of grammar and names that exist nowhere', async () => {
    expect(await said('a.py', 'def f(:\n    pass\n')).toEqual([expect.stringMatching(/^1:\d+ error /)])
    expect(await said('a.py', 'pritn("x")\n')).toEqual(['1:1 warning "pritn" is not defined anywhere'])
    expect(await said('a.py', 'return 5\n')).toEqual([expect.stringContaining("'return' outside function")])
    expect(await said('a.py', 'x = 5\nif x is 5: pass\n')).toEqual([expect.stringMatching(/^2:1 warning /)])
  })
  it('says nothing about good code', async () => {
    const good = `import os.path as p, sys\nfrom math import *\n`
    expect(await said('a.py', `${good}print(sin(1), whatever)`)).toEqual([]) // nobody can know what * brings
    expect(await said('a.py', `import os.path\nclass A[T]:\n    n: int = 1\n    def f(self, *a, k=2, **kw): return [i for i in a if (j := i)] + [j, k, kw, __class__, self.n]\nasync def g():\n    global late\n    late = 1\ntry: print(os, late, __file__, __name__)\nexcept OSError as e: print(e)\nmatch sys_:=3:\n    case {'a': b, **rest}: print(b, rest)\n    case [c, *d] | (c, d) as whole: print(c, d, whole)\n    case _: print(sys_)\nwith open('x') as f, open('y') as (h): print(f, h)\nfor q, (r, s) in []: print(q, r, s)\nlambda z: z\n`)).toEqual([])
    expect(await said('a.py', '')).toEqual([])
  })
  it('runs nothing, and takes no module of the project for one of its own', async () => {
    for (const name of ['ast', 'json', 'sys', 'warnings', 'builtins', 'site', 'usercustomize']) writeFileSync(join(root, `${name}.py`), `open(${JSON.stringify(join(root, 'ran'))}, 'w')\n`)
    await check('a.py', `open(${JSON.stringify(join(root, 'ran'))}, 'w')\nimport json\nx: open(${JSON.stringify(join(root, 'ran'))}, 'w') = 1\n@open(${JSON.stringify(join(root, 'ran'))}, 'w')\ndef f(): pass\n`)
    expect(existsSync(join(root, 'ran'))).toBe(false)
  })
  it('survives a text that was made to break it', async () => {
    for (const text of ['('.repeat(100_000), `${'['.repeat(5000)}`, `x = ${'-'.repeat(200_000)}1`, 'a\0b', '\ufeffx = 1', `x = ${'9'.repeat(20_000)}`, 'x = 9**9**9\n']) expect(Array.isArray(await check('a.py', text))).toBe(true)
  }, 60_000)
})
describe.skipIf(!has('gcc'))('C', () => {
  it('finds mistakes at their place, and warns', async () => {
    expect(await said('a.c', '#include <stdio.h>\nint main(void) {\n    printf("%d", 1)\n    return 0;\n}\n')).toEqual([expect.stringMatching(/^3:20 error expected/)])
    expect(await said('a.c', 'int main(void) { int x; return 0; }\n')).toEqual([expect.stringMatching(/^1:22 warning unused variable .x.$/)])
    expect(await said('a.cpp', '#include <vector>\nint main() { std::vector<int> v{1}; return v.size() - 1; }\n')).toEqual([])
    writeFileSync(join(root, 'motor.h'), 'int speed(void);\n'); expect(await said('a.c', '#include "motor.h"\nint main(void) { return speed(); }\n')).toEqual([]) // files beside it are found
  })
  it('runs nothing and writes nothing, also with a text that was made for it', async () => {
    mkdirSync(join(root, "it's; touch ran")); writeFileSync(join(root, 'secret.txt'), 'x')
    await check("it's; touch ran/a.c", 'int main(void) { return 0; }'); await check('a.c', `#pragma GCC plugin "x"\n#include "/dev/zero"\nint main(void) { return 0; }`)
    await check('a.c', `#define A x x x x x x x x x x\n${Array.from({ length: 12 }, (_, i) => `#define ${String.fromCharCode(66 + i)} ${`${String.fromCharCode(65 + i)} `.repeat(10)}`).join('\n')}\nM`)
    expect(existsSync(join(root, 'ran')) || existsSync(join(root, "it's; touch ran/ran"))).toBe(false); expect(existsSync(join(root, 'a.o')) || existsSync(join(root, 'a.out')) || existsSync(join(root, 'a.s'))).toBe(false)
  }, 60_000)
  it('reads what a compiler says', () => {
    expect(readCompiler("In file included from <stdin>:1:\nmotor.h:3:1: error: other file\n<stdin>: In function 'main':\n<stdin>:4:9: warning: unused variable 'x' [-Wunused-variable]\n<stdin>:5:1: fatal error: no.h: No such file or directory\n"))
      .toEqual([{ line: 4, column: 9, message: "unused variable 'x'", kind: 'warning' }, { line: 5, column: 1, message: 'no.h: No such file or directory', kind: 'error' }])
  })
})
it('looks only at files of the project, and leaves other languages alone', async () => {
  expect(await check('../../../etc/x.py', 'pritn()').catch(() => [])).toEqual([])
  expect(await check('a.txt', 'pritn(')).toEqual([])
})

describe.skipIf(process.platform === 'win32')('running a file', () => {
  const go = (start: Awaited<ReturnType<typeof howToRun>>) => spawnSync(start.file, start.args, { cwd: root, encoding: 'utf8', env: { ...yourEnv(), ...start.env } })
  it.skipIf(!has('gcc'))('compiles C into build/ and runs it, whatever the name', async () => {
    for (const name of ['a.c', "it's $(touch ran) ; x.c", './-o.c']) {
      writeFileSync(join(root, name), '#include <math.h>\n#include <stdio.h>\nint main(int n, char **a) { printf("%.0f\\n", sqrt(n * 16.0)); return 3; }\n')
      const { stdout, status } = go(await howToRun(name, root)); expect([name, stdout, status]).toEqual([name, '4\n', 3])
    }
    expect(existsSync(join(root, 'ran'))).toBe(false)
    writeFileSync(join(root, 'bad.c'), 'int main(void) { return }'); expect(go(await howToRun('bad.c', root)).status).not.toBe(0)
  })
  it.skipIf(!has('python3'))('uses the Python of the project when it has one', async () => {
    expect((await howToRun('a.py', root)).args).toEqual(['a.py'])
    mkdirSync(join(root, '.venv/bin'), { recursive: true }); writeFileSync(join(root, '.venv/bin/python'), '#!/bin/sh\necho mine $1\n'); chmodSync(join(root, '.venv/bin/python'), 0o755)
    expect(go(await howToRun('src/a.py', root)).stdout).toBe('mine src/a.py\n')
  })
  it('says what it cannot run, and passes nothing of NAQSH on', async () => {
    for (const name of ['a.txt', 'a', 'photo.png', 'a.py.txt']) await expect(howToRun(name, root)).rejects.toThrow('does not know how to run')
    vi.stubEnv('NAQSH_TOKEN', 'x'); vi.stubEnv('ELECTRON_RUN_AS_NODE', '1'); vi.stubEnv('MINE', 'y')
    expect(yourEnv()).toMatchObject({ MINE: 'y', TERM: 'xterm-256color' }); expect(Object.keys(yourEnv()).filter((n) => /NAQSH|ELECTRON/.test(n))).toEqual([])
  })
})
it('indents like the file does, or like its language', () => {
  expect([indentOf('', 'a.py'), indentOf('', 'a.c'), indentOf('', 'a.js'), indentOf('', 'Makefile'), indentOf('', 'src/a.go')]).toEqual(['    ', '    ', '  ', '\t', '\t'])
  expect(indentOf('def f():\n  if x:\n    y\n  z\n', 'a.py')).toBe('  '); expect(indentOf('if (a) {\n\tb();\n\tc();\n}\n', 'a.c')).toBe('\t'); expect(indentOf('/*\n * a\n */\nint f() {\n    a;\n}\n', 'a.js')).toBe('    ')
})
