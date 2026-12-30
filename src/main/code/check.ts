// Finds mistakes in code while you write it. Nothing is run: Python only reads the text, and the C compiler stops after looking.
// The text can come from someone else, so where this computer can lock a program in, these are.
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname } from 'node:path'
import type { CodeProblem } from '@shared/api'
import { answer } from '../bus'
import { type Confined, confined } from '../ai/confine'
import { findProgram } from '../ai/programs'
import { inside, workspace } from '../workspace'

// Mistakes of grammar, and names that exist nowhere, such as pritn. With "import *" nobody can know the names, so then it is silent.
const PYTHON = String.raw`
import ast, builtins, json, sys, warnings
text = sys.stdin.buffer.read()
found = []
def add(line, column, message, kind='error', end=None): found.append(dict(line=line or 1, column=column or 1, message=str(message), kind=kind, **({'end': end} if end else {})))
with warnings.catch_warnings(record=True) as seen:
    warnings.simplefilter('always')
    try:
        compile(text, 'file', 'exec', dont_inherit=True)
        tree = ast.parse(text)
        known = set(dir(builtins)) | {'__file__', '__name__', '__doc__', '__builtins__', '__spec__', '__package__', '__loader__', '__annotations__', '__class__'}
        for n in ast.walk(tree):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)): known.add(n.name)
            elif isinstance(n, ast.Name) and not isinstance(n.ctx, ast.Load): known.add(n.id)
            elif isinstance(n, ast.arg): known.add(n.arg)
            elif isinstance(n, ast.alias): known.add((n.asname or n.name).split('.')[0])
            elif isinstance(n, ast.ExceptHandler) and n.name: known.add(n.name)
            elif isinstance(n, (ast.Global, ast.Nonlocal)): known.update(n.names)
            else: known.update(v for k in ('name', 'rest') if isinstance(v := getattr(n, k, None), str))
        if '*' not in known:
            for n in ast.walk(tree):
                if isinstance(n, ast.Name) and n.id not in known: add(n.lineno, n.col_offset + 1, '"' + n.id + '" is not defined anywhere', 'warning', n.end_col_offset + 1)
    except SyntaxError as e: add(e.lineno, e.offset, e.msg, 'error', e.end_offset if e.end_lineno == e.lineno else None)
    except Exception as e: add(1, 1, e)
for w in seen:
    if issubclass(w.category, SyntaxWarning): add(w.lineno, 1, w.message, 'warning')
print(json.dumps(found[:100]))
`
const quote = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`
/** Runs one checker with the text on its input, and gives back what it says. It gets 5 seconds and 2 GB: a text can be made to need more. */
async function run(command: string, folder: string, text: string): Promise<{ out: string; errors: string }> {
  const box: Confined | null = await confined(`ulimit -v 2000000; ulimit -f 0; exec ${command}`, folder, true)
  const [file, args] = box ? [box.file, box.args] : ['/bin/sh', ['-c', `ulimit -v 2000000; exec ${command}`]]
  return new Promise((done, fail) => {
    const child = spawn(file, args, { cwd: folder, stdio: ['pipe', 'pipe', 'pipe'], timeout: 5000, killSignal: 'SIGKILL', env: { PATH: process.env.PATH, HOME: process.env.HOME, LC_ALL: 'C.UTF-8', TMPDIR: tmpdir(), ...box?.env } })
    let out = '', errors = ''
    child.stdout.setEncoding('utf8').on('data', (part: string) => { if (out.length < 200_000) out += part })
    child.stderr.setEncoding('utf8').on('data', (part: string) => { if (errors.length < 200_000) errors += part })
    child.on('error', fail).on('close', () => done({ out, errors }))
    child.stdin.on('error', () => {}).end(text)
  })
}
/** "<stdin>:3:5: error: expected ';' before 'return'" */
export function readCompiler(said: string): CodeProblem[] {
  return [...said.matchAll(/^<stdin>:(\d+):(\d+): (fatal error|error|warning): (.*)$/gm)].slice(0, 100)
    .map(([, line, column, kind, message]) => ({ line: Number(line), column: Number(column), message: message!.replace(/ \[-W[\w=+-]+\]$/, ''), kind: kind === 'warning' ? 'warning' : 'error' }))
}
const LIMIT = 500_000 // letters. Longer files are data

async function check(path: string, text: string): Promise<CodeProblem[]> {
  if (process.platform === 'win32' || text.length > LIMIT) return []
  const folder = dirname(inside(path)), end = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? ''
  if (end === 'py') {
    const python = await findProgram('python3')
    return python ? JSON.parse((await run(`${quote(python)} -I -c ${quote(PYTHON)}`, folder, text)).out || '[]') as CodeProblem[] : []
  }
  const language = { c: 'c', cpp: 'c++', cc: 'c++', cxx: 'c++' }[end]
  if (!language) return []
  const compiler = await findProgram(language === 'c' ? 'gcc' : 'g++') ?? await findProgram(language === 'c' ? 'clang' : 'clang++')
  return compiler ? readCompiler((await run(`${quote(compiler)} -x ${language} -fsyntax-only -Wall -fno-diagnostics-color -I . -`, folder, text)).errors) : []
}
export function startCheck(): void {
  answer('code:check', async ({ path, text }) => {
    workspace()
    return check(String(path), String(text)).catch((error) => { console.error('[code] could not be checked:', error); return [] })
  })
}
