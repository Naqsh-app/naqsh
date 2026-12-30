// AI programs the user installed and signed in to: Claude Code and Pi. We start them; we never read their logins.
import { type ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path'

// An app started from a dock or menu often has a short PATH, so the usual places are searched too. An entry like "." or
// "node_modules/.bin" is left out: it would run a program from whatever folder the app was started in.
/** The usual places beside the PATH. */
export const usual = (): string[] => [join(homedir(), '.local/bin'), join(homedir(), '.claude/local'), join(homedir(), '.pi/agent/bin'),
  join(homedir(), '.bun/bin'), join(homedir(), '.npm-global/bin'), '/opt/homebrew/bin', '/usr/local/bin'].filter(isAbsolute)
const places = (): string[] => [...(process.env.PATH ?? '').split(delimiter).filter(isAbsolute), ...usual()]
/** Windows writes this name as Path. In a copy of the surroundings both would stand, and a program may take the wrong one. */
export const withPath = (env: NodeJS.ProcessEnv, path: string): NodeJS.ProcessEnv => ({ ...Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== 'PATH')), PATH: path })
export const onPath = (file: string): boolean => (process.env.PATH ?? '').split(delimiter).some((folder) => folder !== '' && resolve(folder) === dirname(file))
export async function findProgram(name: string): Promise<string | null> {
  for (const folder of places()) {
    const file = join(folder, process.platform === 'win32' ? `${name}.exe` : name)
    if (await access(file, constants.X_OK).then(() => true, () => false)) return file
  }
  return null
}

// Claude Code reads every file that is named with an @ in a message, before the model or our tools see it. Our messages hold
// pages of books and answers of models, so a page with "@~/.aws/credentials" on it would send that file away.
const NO_FILES = { CLAUDE_CODE_DISABLE_FILE_MENTIONS: '1', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1' }
/** Their own settings stay. What another AI session left behind does not go in, and no key of a provider: NAQSH asks before it uses one that lies on this computer, these programs would not. */
export function programEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const drop = /^(ELECTRON_|NAQSH_|(?!ANTHROPIC_FOUNDRY_)\w+_API_KEY$|ANTHROPIC_(AUTH_TOKEN|OAUTH_TOKEN)$|(HF|COPILOT_GITHUB)_TOKEN$|CLAUDECODE$|CLAUDE_CODE_(ENTRYPOINT|SSE_PORT|SESSION_ID)$|PI_(CODING_AGENT|MODEL|PROVIDER|REASONING_LEVEL|SESSION_\w+)$|NODE_OPTIONS$)/
  return { ...withPath(Object.fromEntries(Object.entries(process.env).filter(([name]) => !drop.test(name))), [...new Set(places())].join(delimiter)), ...NO_FILES, ...extra }
}

export const ask = (file: string, args: string[], seconds = 20): Promise<{ ok: boolean; out: string }> =>
  new Promise((done) => execFile(file, args, { cwd: homedir(), env: programEnv(), timeout: seconds * 1000, maxBuffer: 4_000_000, windowsHide: true }, (error, out) => done({ ok: !error, out: String(out) })))

/** Calls back once per line. Splits on line feeds only: other line separators are allowed inside JSON. */
export function onLines(stream: NodeJS.ReadableStream, each: (line: string) => void): void {
  let rest = ''
  stream.setEncoding('utf8')
  stream.on('data', (chunk) => {
    const parts = (rest + String(chunk)).split('\n')
    rest = parts.pop() ?? ''
    if (rest.length > 10_000_000) rest = '' // a line that never ends would fill the memory
    for (const line of parts) if (line.trim()) each(line)
  })
  stream.on('end', () => { if (rest.trim()) each(rest); rest = '' })
}
export const parse = (line: string): Record<string, any> | null => {
  try { const value: unknown = JSON.parse(line); return value && typeof value === 'object' ? value as Record<string, any> : null } catch { return null }
}

export interface Running { child: ChildProcessWithoutNullStreams; ended: Promise<{ code: number | null; errors: string }> }
export function start(file: string, args: string[], { cwd, env, signal }: { cwd: string; env: NodeJS.ProcessEnv; signal: AbortSignal }): Running {
  const child = spawn(file, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', (text: string) => { errors = (errors + text).slice(-4000) })
  child.stdin.on('error', () => {}) // it may have ended already; the exit code says why
  const stop = (): void => { child.kill('SIGTERM'); setTimeout(() => child.kill('SIGKILL'), 3000).unref() }
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true })
  const ended = new Promise<{ code: number | null; errors: string }>((done) => {
    child.on('error', (error) => done({ code: null, errors: error.message }))
    child.on('close', (code) => { signal.removeEventListener('abort', stop); done({ code, errors }) })
  })
  return { child, ended }
}
