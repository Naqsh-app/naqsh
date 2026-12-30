// What the AI may do on disk: only inside project/, and shown to the user first.
import { spawn } from 'node:child_process'
import { constants } from 'node:fs'
import { type FileHandle, lstat, mkdir, open, readdir, readlink, realpath } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { Problem } from '../bus'
import { inside, saveFile } from '../workspace'
import type { Confined } from './confine'
import { Lines, oldSigns } from './decode'

const within = (root: string, path: string): boolean => path === root || path.startsWith(root + sep)
/** Names that mean something else than they show: a line end in a name, and on Windows a device, a hidden second content (a.txt:b) or a dot at the end. */
export const oddName = (path: string, windows = process.platform === 'win32'): boolean => /[\u0000-\u001f\u007f]/.test(path)
  || (windows && path.split(/[\\/]/).some((part) => /[:<>"|?*]|[^.][. ]+$|^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(part)))
/** Absolute path of something in project/. Follows links first, so a link cannot lead outside. */
export async function projectFile(path: string): Promise<string> {
  const root = inside('project')
  const full = inside(resolve(root, path.replace(/^(\.\/)?project(\/|$)/, '') || '.'))
  if (!within(root, full)) throw new Problem('Only files in the project folder can be used here.')
  let there = full
  while (there !== root && !(await lstat(there).catch(() => null))) there = dirname(there)
  const real = await realpath(there).catch(() => null) // null: a link to nothing
  if (!real || !within(await realpath(root), real)) throw new Problem('That path leads outside the project folder.')
  return full
}
/** The same for a path that a model wrote. */
export async function askedFile(path: string): Promise<string> {
  if (oddName(path)) throw new Problem('That name cannot be used for a file.')
  return projectFile(path)
}
export const projectPath = (full: string): string => relative(inside('project'), full).split(sep).join('/') || '.'

export const LARGEST = 1_000_000 // bytes the AI reads or writes at once
const SECRET = /^(\.env(rc|[^a-z].*)?|.+\.env|.*\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx)|id_(rsa|ed25519|ecdsa|dsa).*|\.netrc|\.npmrc|\.pypirc|\.pgpass|\.htpasswd|\.git-credentials|credentials|(credentials?|secrets?)\.(json|ya?ml|toml|ini|env|txt)|\.secrets?|client_secret.*\.json|.+-firebase-adminsdk-.*\.json|\.dev\.vars|.+\.tfvars|service[-_]?account.*\.json)$/i
/** A name that usually holds passwords or keys. */
export const secretName = (name: string): boolean => SECRET.test(basename(name)) && !/\.(example|sample|template)$/i.test(name)
/** Files that usually hold passwords never go to a model. */
export function notSecret(full: string): void {
  if (secretName(full)) throw new Problem('This file usually holds passwords or keys, so the AI may not read it.')
}
/** The same for a file that another part of the app reads for us. Its name may be a link to such a file. */
export const notSecretLink = async (full: string): Promise<void> => { notSecret(full); notSecret(await realpath(full).catch(() => full)) }
/** Where an open file really is. On Linux the system knows; only there commands are confined, so only there a link could win something. */
const whereIs = (file: FileHandle, full: string): Promise<string> => (process.platform === 'linux' ? readlink(`/proc/self/fd/${file.fd}`) : realpath(full))
/** Opens a file of the project and checks what was opened, not the path: a running command may put a link there at any moment. */
export async function openReal(full: string, root = inside('project')): Promise<FileHandle> {
  const file = await open(full, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)) // a named pipe would keep us waiting for ever
  try {
    if (!within(await realpath(root), await whereIs(file, full))) throw new Problem('That path leads outside the project folder.')
    return file
  } catch (error) { await file.close(); throw error }
}
export async function readText(full: string): Promise<string> {
  notSecret(full)
  const file = await openReal(full).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null; throw error })
  try {
    const info = await file?.stat()
    if (!file || !info?.isFile()) throw new Problem(`There is no file ${projectPath(full)}.`)
    notSecret(await whereIs(file, full)) // "notes.txt" may be a link to .env
    if (info.size > LARGEST) throw new Problem('This file is too large to read.')
    const bytes = await file.readFile()
    if (bytes.subarray(0, 8000).includes(0)) throw new Problem('This is not a text file.')
    return bytes.toString('utf8')
  } finally { await file?.close() }
}
/** Writes a file of the project. On Linux its folder is held open meanwhile, so no link can take its place and lead the write elsewhere. */
export async function saveProjectFile(full: string, text: string | Uint8Array): Promise<void> {
  await mkdir(dirname(full), { recursive: true })
  if (process.platform !== 'linux') return saveFile(full, text)
  const folder = await openReal(dirname(full))
  try { await saveFile(join(`/proc/self/fd/${folder.fd}`, basename(full)), text) } finally { await folder.close() }
}

const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'dist', 'build', '.DS_Store'])
export async function listFiles(folder: string, limit = 400): Promise<string[]> {
  const found: string[] = []
  const walk = async (at: string, depth: number): Promise<void> => {
    const entries = await readdir(at, { withFileTypes: true }).catch(() => [])
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= limit || SKIP.has(entry.name)) continue
      const full = join(at, entry.name)
      if (entry.isDirectory()) { if (depth < 10) await walk(full, depth + 1) } else if (entry.isFile()) found.push(full)
    }
  }
  await walk(folder, 0)
  return found
}

/** Replaces one exact piece of text. It must be there exactly once, so the change is never a guess. */
export function replaceOnce(text: string, before: string, after: string): string {
  if (!before) throw new Problem('oldText is empty. Use write_file for a new file.')
  const windows = !text.includes(before) && text.includes('\r\n')
  const [from, to] = windows ? [before.replace(/\r?\n/g, '\r\n'), after.replace(/\r?\n/g, '\r\n')] : [before, after]
  const at = text.indexOf(from)
  if (at < 0) throw new Problem('oldText is not in the file exactly like that. Read the file again and copy the text.')
  if (text.indexOf(from, at + 1) >= 0) throw new Problem('oldText is in the file more than once. Include more lines around it.')
  return text.slice(0, at) + to + text.slice(at + from.length)
}
const COMPARED = 4000 // lines. Finding the smallest change among more takes minutes, and the whole app would stand still meanwhile
export async function diff(name: string, before: string, after: string): Promise<string> {
  const old = before.split('\n'), now = after.split('\n')
  let top = 0, end = 0 // lines that are the same at both ends
  while (top < Math.min(old.length, now.length) && old[top] === now[top]) top++
  while (end < Math.min(old.length, now.length) - top && old[old.length - 1 - end] === now[now.length - 1 - end]) end++
  const gone = old.slice(top, old.length - end), come = now.slice(top, now.length - end)
  if (before && gone.length + come.length > COMPARED) return [`--- ${name}`, `+++ ${name}`, `@@ -${top + 1},${gone.length} +${top + 1},${come.length} @@`, ...gone.map((line) => `-${line}`), ...come.map((line) => `+${line}`), ''].join('\n')
  const { generateUnifiedPatch } = await import('@earendil-works/pi-coding-agent')
  return generateUnifiedPatch(name, before, after, 3)
}

const HIDDEN = /\r(?!\n)|(?![\u200c\u200d\ufe00-\ufe0f])\p{Default_Ignorable_Code_Point}|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u2800\ufff9-\ufffb]|(?<=[\u0000-\u024f])[\u200c\u200d\ufe00-\ufe0f]|\p{M}(?<=\p{M}{6})/gu
/** Shows signs that cannot be seen, or that turn the direction of the text: what you allow must be what you read. Letters that need a joiner, as in Persian or in emoji, stay as they are. No writing piles up more than five marks on a letter. */
export const visible = (text: string): string => text.replace(HIDDEN, (sign) => `[U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`)

export const clip = (text: string, limit: number): string =>
  text.length <= limit ? text : `${text.slice(0, Math.floor(limit * 0.4))}\n[... ${text.length - limit} characters left out ...]\n${text.slice(-Math.ceil(limit * 0.6))}`

/** Names of values that are keys. */
export const KEY_NAME = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|COOKIE)S?($|_)|_(PASS|PWD|PAT|AUTH|DSN)$|^(DATABASE|MONGO(DB)?|REDIS|POSTGRES)_UR[IL]$/i
/** The environment without anything that looks like a key. Programs the AI starts have no business with those. */
export function cleanEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) =>
    !KEY_NAME.test(name) && !/^(ELECTRON_|NAQSH_|CLAUDE|ANTHROPIC_|PI_|SSH_AUTH_SOCK$|NODE_OPTIONS$)/.test(name)))
}
export interface CommandResult { output: string; code: number | null; ended: 'exit' | 'timeout' | 'stopped' }
/** signs: how old programs write, only on Windows. See decode.ts. */
export async function runCommand(command: string, { cwd, seconds, signal, limit = 24_000, confined, signs }: { cwd: string; seconds: number; signal: AbortSignal; limit?: number; confined?: Confined | null; signs?: string }): Promise<CommandResult> {
  const old = signs ?? (process.platform === 'win32' ? await oldSigns() : null)
  return new Promise((done, fail) => {
    const posix = process.platform !== 'win32'
    const options = { cwd, detached: posix, stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'], windowsHide: true }
    const child = confined ? spawn(confined.file, confined.args, { ...options, env: { ...cleanEnv(), ...confined.env } }) : spawn(command, { ...options, shell: posix ? '/bin/sh' : true,
      env: { ...cleanEnv(), ...(posix ? {} : { NoDefaultCurrentDirectoryInExePath: '1' }) } }) // else Windows takes a git.exe that lies in the project for git
    let head = '', tail = '', dropped = 0
    let ended: CommandResult['ended'] = 'exit'
    let settled = false
    const take = (chunk: string): void => {
      const room = limit / 2 - head.length
      if (room > 0) { head += chunk.slice(0, room); chunk = chunk.slice(room) }
      tail += chunk
      if (tail.length > limit / 2) { dropped += tail.length - limit / 2; tail = tail.slice(-limit / 2) }
    }
    const lines = old ? [new Lines(old), new Lines(old)] as const : null
    if (lines) { child.stdout.on('data', (piece: Buffer) => take(lines[0].push(piece))); child.stderr.on('data', (piece: Buffer) => take(lines[1].push(piece))) }
    else { child.stdout.setEncoding('utf8').on('data', take); child.stderr.setEncoding('utf8').on('data', take) }
    // The whole group: a command often starts others.
    const kill = (how: NodeJS.Signals): void => {
      try {
        if (posix && child.pid) process.kill(-child.pid, how)
        // Windows ends only the shell and leaves running what it started. This program ends all of them.
        else if (child.pid && child.exitCode === null) spawn(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill(how))
      } catch { /* already gone */ }
    }
    const finish = (code: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
      child.stdout.destroy(); child.stderr.destroy()
      if (lines) for (const l of lines) take(l.end())
      // Not in the middle of a word: half a key at the cut would not be known as one.
      if (dropped) { head = head.replace(/(^|\n)[^\n]{0,4000}$|\S{1,4000}$/, '$1'); tail = tail.replace(/^[^\n]{0,4000}\n|^\S{1,4000}(?=\s)/, '') }
      done({ output: dropped ? `${head}\n[... ${dropped} characters left out ...]\n${tail}` : head + tail, code, ended })
    }
    const end = (why: CommandResult['ended']): void => { ended = why; kill('SIGTERM'); setTimeout(() => { kill('SIGKILL'); finish(null) }, 1500) }
    const stop = (): void => end('stopped')
    const timer = setTimeout(() => end('timeout'), seconds * 1000)
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true })
    child.on('error', (error) => { clearTimeout(timer); if (!settled) { settled = true; fail(new Problem(`The command could not start: ${error.message}`)) } })
    child.on('close', finish)
    // Something left running in the background keeps the pipes open. Do not wait for it for ever.
    child.on('exit', (code) => setTimeout(() => { if (!settled) { kill('SIGTERM'); finish(code) } }, 1000))
  })
}
