// Which program runs a file. Main decides that from the name of the file, the window only says which file.
import { existsSync } from 'node:fs'
import { basename, delimiter, extname, join } from 'node:path'
import { runnable } from '@shared/code'
import { findProgram, usual, withPath } from '../ai/programs'
import { Problem } from '../bus'

export interface Start { file: string; args: string[]; env?: Record<string, string>; shown: string } // shown: the first line in the terminal
const windows = process.platform === 'win32'
const need = async (names: string[], what: string, how: string): Promise<string> => {
  for (const name of names) { const file = await findProgram(name); if (file) return file }
  throw new Problem(`${what} is not installed on this computer. ${how}`)
}
const HOW = (name: string): string => (process.platform === 'linux' ? `In a terminal on Ubuntu: apt install ${name}, as administrator.` : process.platform === 'darwin' ? 'On a Mac, "xcode-select --install" brings the compilers.' : 'Install it, then start NAQSH again.')

/** path: from project/. root: the whole path of project/. */
export async function howToRun(path: string, root: string): Promise<Start> {
  const end = extname(path).toLowerCase(), say = (name: string): string => (/[^\w./-]/.test(name) ? `"${name}"` : name)
  /** Compiles into build/, then runs it. The names go in as arguments, so a strange name stays a name. */
  const compiled = async (compiler: string, flags: string[], after: string[] = []): Promise<Start> => {
    const out = join('build', `${basename(path, extname(path))}${windows ? '.exe' : ''}`), shown = `${basename(compiler)} ${[...flags, say(path), ...after].join(' ')} -o ${say(out)}  then  ${say(out)}`
    if (windows) { // No cmd.exe: it would read signs in a name of the project as its own. The Node inside NAQSH starts the compiler and then the program.
      const runner = "const { spawnSync } = require('child_process'), fs = require('fs'), a = process.argv.slice(1), at = a.indexOf('--run--'); fs.mkdirSync('build', { recursive: true }); const one = spawnSync(a[0], a.slice(1, at), { stdio: 'inherit' }); if (one.status === 0 && !one.error) { const two = spawnSync(a[at + 1], a.slice(at + 2), { stdio: 'inherit' }); process.exit(two.status ?? 1) } process.exit(one.status ?? 1)"
      return { file: process.execPath, args: ['-e', runner, compiler, ...flags, path, ...after, '-o', out, '--run--', out], env: { ELECTRON_RUN_AS_NODE: '1' }, shown }
    }
    return { file: '/bin/sh', args: ['-c', 'mkdir -p build && out=$1 && shift && "$@" && exec "./$out"', 'sh', out, compiler, ...flags, path, ...after, '-o', out], shown }
  }
  if (!runnable(path)) throw new Problem(`NAQSH does not know how to run ${basename(path)}. Use the terminal for this.`)
  if (end === '.py') {
    const own = ['.venv', 'venv'].map((name) => join(root, name, windows ? 'Scripts/python.exe' : 'bin/python')).find((file) => existsSync(file)) // the packages of this project
    return { file: own ?? await need(windows ? ['python', 'py'] : ['python3', 'python'], 'Python', HOW('python3')), args: [path], shown: `python ${say(path)}` }
  }
  if (end === '.c') return compiled(await need(['gcc', 'clang', 'cc'], 'A C compiler', HOW('build-essential')), ['-Wall', '-g'], windows ? [] : ['-lm'])
  if (['.cpp', '.cc', '.cxx'].includes(end)) return compiled(await need(['g++', 'clang++', 'c++'], 'A C++ compiler', HOW('build-essential')), ['-Wall', '-g', '-std=c++20'])
  if (end === '.go') return { file: await need(['go'], 'Go', 'Get it from go.dev.'), args: ['run', path], shown: `go run ${say(path)}` }
  if (end === '.java') return { file: await need(['java'], 'Java', HOW('default-jdk')), args: [path], shown: `java ${say(path)}` }
  if (end === '.sh') return { file: await need(['bash', 'sh'], 'A shell', ''), args: [path], shown: `bash ${say(path)}` }
  if (end === '.rs') return existsSync(join(root, 'Cargo.toml')) ? { file: await need(['cargo'], 'Rust', 'Get it from rustup.rs.'), args: ['run'], shown: 'cargo run' } : compiled(await need(['rustc'], 'Rust', 'Get it from rustup.rs.'), ['-g'])
  const node = await findProgram('node') // without it, the one inside NAQSH does it
  return node ? { file: node, args: [path], shown: `node ${say(path)}` } : { file: process.execPath, args: [path], env: { ELECTRON_RUN_AS_NODE: '1' }, shown: `node ${say(path)}` }
}
/** The surroundings of your own programs: yours, without what belongs to NAQSH. */
export function yourEnv(): Record<string, string> {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name, value]) => value !== undefined && !/^(ELECTRON_|NAQSH_|CHROME_DESKTOP$|NODE_OPTIONS$|ORIGINAL_XDG)/.test(name))) as Record<string, string>
  const path = Object.entries(env).find(([name]) => name.toUpperCase() === 'PATH')?.[1] ?? (windows ? '' : ['/usr/local/bin', '/usr/bin', '/bin'].join(delimiter))
  // At the end: folders where Claude Code and others often lie, so that their names work in the terminal here.
  const more = usual().filter((folder) => existsSync(folder) && !path.split(delimiter).includes(folder))
  return { ...withPath(env, [path, ...more].filter(Boolean).join(delimiter)) as Record<string, string>, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
}
