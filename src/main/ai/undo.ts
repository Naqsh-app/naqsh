// Every change the AI makes in project/ can be taken back. The originals of one answer are in .naqsh/undo/<messageId>/,
// named after their content. A user's own git repository is never touched.
import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, readdir, readFile, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import type { Changes } from '@shared/api'
import { Problem } from '../bus'
import { own } from '../contained'
import { readJson, saveJson, workspace } from '../workspace'
import { openReal, projectFile, saveProjectFile } from './files'

const KEEP = 30 // answers
export const LIMITS = { file: 10_000_000, all: 300_000_000, files: 20_000 }
const SKIP = new Set(['node_modules', '.git', '__pycache__', '.venv', 'venv', 'dist', 'build', 'out', 'target', '.next', '.cache', '.gradle', '.pio', '.tox', '.mypy_cache', '.pytest_cache', '.DS_Store'])
const OWN = /^(build|dist|out|target)$/ // people keep work of their own in folders with these names too, so there we look deeper

interface State { hash: string; mode: number }
interface Entry { path: string; before: State | null; after: State | null; plus: number; minus: number } // null: the file is not there
interface Saved { made: number; files: Entry[]; folders: string[]; gone?: string[]; undone: boolean } // folders: the ones the AI made. gone: the ones it deleted
const same = (a: State | null, b: State | null): boolean => a?.hash === b?.hash && a?.mode === b?.mode

// The folder of the project is always passed along: an answer may still be ending while you open another project.
const place = (root: string, messageId: string, ...parts: string[]): string => {
  if (!/^[\w-]+$/.test(messageId)) throw new Problem('That answer is not there any more.')
  return own(root, '.naqsh', 'undo', messageId, ...parts)
}
const name = (path: string): string => path.replace(/^project\//, '')
const hashOf = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
/** The file at this path now. A folder is no file; writing over one fails, so that is safe. */
async function look(root: string, path: string): Promise<{ state: State; bytes: Buffer } | null> {
  const full = join(root, path)
  const info = await lstat(full).catch(() => null)
  if (!info || info.isDirectory()) return null
  if (!info.isFile()) throw new Problem('That is not a normal file.')
  const file = await openReal(full, own(root, 'project'))
  try {
    const bytes = await file.readFile()
    return { state: { hash: hashOf(bytes), mode: (await file.stat()).mode & 0o777 }, bytes }
  } finally { await file.close() }
}

/** Lines that are only in the new text, and lines that are only in the old one. A line that only moved counts as neither. */
export function count(before: string, after: string): { plus: number; minus: number } {
  if (before.slice(0, 8000).includes('\0') || after.slice(0, 8000).includes('\0')) return { plus: 0, minus: 0 }
  const lines = (text: string): string[] => (text ? text.replace(/\n$/, '').split('\n') : [])
  const left = new Map<string, number>()
  const old = lines(before)
  for (const line of old) left.set(line, (left.get(line) ?? 0) + 1)
  let plus = 0, kept = 0
  for (const line of lines(after)) { const n = left.get(line) ?? 0; if (n) { left.set(line, n - 1); kept++ } else plus++ }
  return { plus, minus: old.length - kept }
}

const shown = (saved: Saved): Changes | undefined => {
  const files = saved.files.filter((f) => !same(f.before, f.after))
  return files.length ? { undone: saved.undone, files: files.map((f) => ({ path: f.path, kind: !f.before ? 'new' : !f.after ? 'deleted' : 'changed', plus: f.plus, minus: f.minus })) } : undefined
}

// ---------- the project before and after a command ----------
interface Seen { files: Map<string, string>; skipped: Map<string, string> } // path and a mark that changes when the file does
async function survey(root: string): Promise<Seen> {
  const shorten = (full: string): string => relative(root, full).split(sep).join('/')
  const seen: Seen = { files: new Map(), skipped: new Map() }
  const mark = async (file: string): Promise<string> => { const i = await lstat(file, { bigint: true }).catch(() => null); return i ? `${i.isFile() ? i.size : i.isSymbolicLink() ? 'link' : 'folder'}:${i.mtimeNs}:${i.ctimeNs}:${i.ino}` : '' }
  const walk = async (at: string): Promise<void> => {
    const entries = await readdir(at, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      const full = join(at, e.name)
      if (e.isDirectory() && !SKIP.has(e.name) && !entries.some((x) => x.name === 'pyvenv.cfg')) await walk(full)
      else if (!e.isDirectory() && !SKIP.has(e.name)) seen.files.set(shorten(full), await mark(full))
      else if (e.isDirectory()) seen.skipped.set(shorten(full), (await Promise.all([full, ...(await readdir(full, { recursive: OWN.test(e.name) }).catch(() => [])).slice(0, 5000).map((name) => join(full, name))].map(mark))).join())
    }
  }
  await walk(own(root, 'project'))
  return seen
}

let moving: Promise<unknown> = Promise.resolve() // a change by the AI waits until an undo is finished
/** Remembers what one answer changes. */
export class Recorder {
  private saved: Saved = { made: Date.now(), files: [], folders: [], undone: false }
  private marks = new Map<string, { mark: string; state: State }>() // what is already kept, by path
  private root = workspace().folder
  private missed = new Map<string, string>()
  constructor(private messageId: string, private changed: (changes: Changes | undefined) => void) {}

  /** What could not be saved, as one sentence for the user. */
  get gaps(): string {
    if (!this.missed.size) return ''
    const all = [...this.missed].map(([path, why]) => `\`${name(path).replaceAll('`', '')}\` (${why})`)
    return `Undo does not cover ${all.slice(0, 6).join(', ')}${all.length > 6 ? ` and ${all.length - 6} more` : ''}.`
  }

  private last: Promise<unknown> = moving
  /** One change after the other, also when a model asks for several at once. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.last.then(() => moving).then(work)
    this.last = next.catch(() => {})
    return next
  }
  /** Around a change to one file. */
  file(full: string, work: () => Promise<void>): Promise<void> { return this.inTurn(() => this.aroundFile(full, work)) }
  /** Around a command, which may change anything in project/. */
  command<T>(work: () => Promise<T>): Promise<T> { return this.inTurn(() => this.aroundCommand(work)) }

  private async aroundFile(full: string, work: () => Promise<void>): Promise<void> {
    const path = relative(this.root, full).split(sep).join('/')
    const folders: string[] = []
    for (let at = dirname(path); at !== 'project' && at !== '.' && !(await stat(join(this.root, at)).catch(() => null)); at = dirname(at)) folders.push(at)
    const link = (await lstat(full).catch(() => null))?.isSymbolicLink()
    if (link) { this.missed.set(path, 'a link'); return work() }
    const before = await this.keep(path)
    try { await work() } finally { await this.note(path, before); await this.finish(folders) }
  }

  private async aroundCommand<T>(work: () => Promise<T>): Promise<T> {
    const old = await survey(this.root)
    const before = new Map<string, State | null>()
    const unsaved = new Map<string, string>()
    let total = 0
    for (const [path, mark] of old.files) {
      const size = Number(mark.split(':')[0]) // not a number: a link
      if (Number.isNaN(size)) { unsaved.set(path, 'a link'); continue }
      if (size > LIMITS.file) { unsaved.set(path, 'too large'); continue }
      if (before.size >= LIMITS.files || (total += size) > LIMITS.all) { unsaved.set(path, 'the project is too large'); continue }
      const known = this.marks.get(path)
      if (known?.mark === mark) before.set(path, known.state)
      else try {
        const state = await this.keep(path)
        before.set(path, state)
        if (state) this.marks.set(path, { mark, state })
      } catch { unsaved.set(path, 'could not be read') }
    }
    const folders = new Set(await this.folders())
    try { return await work() } finally {
      const now = await survey(this.root)
      for (const path of new Set([...old.files.keys(), ...now.files.keys()])) {
        if (old.files.get(path) === now.files.get(path)) continue
        const why = unsaved.get(path)
        if (why) { this.missed.set(path, why); continue }
        const size = now.files.has(path) ? Number(now.files.get(path)!.split(':')[0]) : 0
        if (Number.isNaN(size)) { this.missed.set(path, 'a link'); continue }
        if (size > LIMITS.file) { this.missed.set(path, 'too large'); continue }
        await this.note(path, before.get(path) ?? null).catch(() => this.missed.set(path, 'could not be read'))
      }
      for (const path of new Set([...old.skipped.keys(), ...now.skipped.keys()])) if (old.skipped.get(path) !== now.skipped.get(path)) this.missed.set(path, 'packages, builds and git are not saved')
      const there = new Set(await this.folders())
      this.saved.gone = [...new Set([...(this.saved.gone ?? []), ...folders])].filter((f) => !there.has(f) && !this.saved.folders.includes(f))
      await this.finish([...there].filter((f) => !folders.has(f)))
    }
  }

  private async keep(path: string): Promise<State | null> {
    const now = await look(this.root, path)
    if (now) await store(now.bytes, place(this.root, this.messageId, now.state.hash))
    return now?.state ?? null
  }
  private async note(path: string, before: State | null): Promise<void> {
    const now = await look(this.root, path)
    const after = now?.state ?? null
    let entry = this.saved.files.find((f) => f.path === path)
    if (!entry) { if (same(before, after)) return; this.saved.files.push(entry = { path, before, after, plus: 0, minus: 0 }) }
    // You changed the file between two changes of the AI. Undo then goes back to your version, never past it.
    else if (!same(entry.after, before)) entry.before = before
    entry.after = after
    Object.assign(entry, count(entry.before ? await readFile(place(this.root, this.messageId, entry.before.hash), 'utf8') : '', now?.bytes.toString('utf8') ?? ''))
  }
  private async folders(at = 'project'): Promise<string[]> {
    const names = (await readdir(at === 'project' ? own(this.root, at) : join(this.root, at), { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory() && !SKIP.has(e.name)).map((e) => `${at}/${e.name}`)
    return [...names, ...(await Promise.all(names.map((name) => this.folders(name)))).flat()]
  }
  private async finish(folders: string[]): Promise<void> {
    this.saved.folders = [...new Set([...this.saved.folders, ...folders])]
    if (this.saved.files.length) {
      await saveJson(place(this.root, this.messageId, 'saved.json'), this.saved)
    }
    this.changed(shown(this.saved))
  }
  /** After the answer: originals of files that did not change are not needed. */
  async close(): Promise<void> {
    if (!this.saved.files.length) return forget(this.root, this.messageId)
    const needed = new Set(['saved.json', ...this.saved.files.flatMap((f) => (f.before ? [f.before.hash] : []))])
    const folder = place(this.root, this.messageId)
    for (const file of await readdir(folder).catch(() => [])) if (!needed.has(file)) await rm(join(folder, file), { force: true })
    for (const { id } of (await all(this.root)).slice(KEEP)) await forget(this.root, id)
  }
}

async function store(bytes: Uint8Array, copy: string): Promise<void> {
  if (await stat(copy).catch(() => null)) return
  await mkdir(dirname(copy), { recursive: true, mode: 0o700 })
  await writeFile(copy, bytes, { mode: 0o600 })
}
export const forget = async (root: string, messageId: string): Promise<void> => rm(place(root, messageId), { recursive: true, force: true })

/** After a crash there may be originals that belong to nothing. */
export async function tidy(root: string): Promise<void> {
  for (const id of await readdir(own(root, '.naqsh', 'undo')).catch(() => [])) if (/^[\w-]+$/.test(id) && !(await stat(place(root, id, 'saved.json')).catch(() => null))) await forget(root, id)
}

const all = async (root: string): Promise<{ id: string; saved: Saved }[]> => {
  const found: { id: string; saved: Saved }[] = []
  for (const id of await readdir(own(root, '.naqsh', 'undo')).catch(() => [])) {
    if (!/^[\w-]+$/.test(id)) continue
    const saved = await readJson<Saved | null>(place(root, id, 'saved.json'), null)
    if (saved) found.push({ id, saved })
  }
  return found.sort((a, b) => b.saved.made - a.saved.made)
}

/** Takes the changes of one answer back, or puts them back. All of them or none, and never over something newer. */
export function move(messageId: string, undo: boolean): Promise<Changes> {
  const next = moving.then(() => moveNow(messageId, undo))
  moving = next.catch(() => {})
  return next
}
async function moveNow(messageId: string, undo: boolean): Promise<Changes> {
  const root = workspace().folder
  const saved = await readJson<Saved | null>(place(root, messageId, 'saved.json'), null)
  if (!saved) throw new Problem(`The originals of this answer are not there any more. NAQSH keeps them for the last ${KEEP} answers.`)
  const changes = shown(saved)
  if (!changes) throw new Problem('This answer changed no files.')
  if (saved.undone === undo) return changes
  const copy = (state: State): string => place(root, messageId, state.hash)
  const steps: { file: string; path: string; from: State | null; to: State | null }[] = []
  for (const f of saved.files) if (!same(f.before, f.after)) steps.push({ path: f.path, file: await projectFile(f.path), from: undo ? f.after : f.before, to: undo ? f.before : f.after })
  const [leave, back] = await Promise.all((undo ? [saved.folders, saved.gone ?? []] : [saved.gone ?? [], []]).map((list) => Promise.all([...list].sort((a, b) => b.length - a.length).map(projectFile))))

  for (const { path, from, to } of steps) {
    const now = await look(root, path).catch(() => 'other' as const)
    if (now === 'other' || now?.state.hash !== from?.hash) {
      const later = now !== 'other' && (await all(root)).some((a) => a.id !== messageId && !a.saved.undone && a.saved.made > saved.made && a.saved.files.some((f) => f.path === path && f.after?.hash === now?.state.hash))
      throw new Problem(`${later ? `A later answer changed ${name(path)} too. Undo that answer first.` : `${name(path)} was changed after this answer, and that would be lost.`} Nothing was done.`)
    }
    // Only what really belongs to this hash goes into the project. A project from someone else may name any file here.
    if (to && (await Promise.resolve(to).then(copy).then((file) => readFile(file)).then(hashOf, () => '')) !== to.hash) throw new Problem(`The saved copy of ${name(path)} is missing or damaged. Nothing was done.`)
    if (now) await store(now.bytes, copy(now.state)) // so there is always a way back
  }
  const put = async (file: string, state: State): Promise<void> => { await saveProjectFile(file, await readFile(copy(state))); await chmod(file, state.mode & 0o777) }
  const done: typeof steps = []
  try {
    for (const step of steps) if (!step.to) { done.push(step); await rm(step.file) }
    for (const folder of leave!) await rmdir(folder).catch(() => {}) // only when it is empty
    for (const folder of back!) await mkdir(folder, { recursive: true })
    for (const step of steps) if (step.to) { done.push(step); await put(step.file, step.to) }
    await saveJson(place(root, messageId, 'saved.json'), { ...saved, undone: undo })
  } catch (error) {
    for (const { file, from } of done.reverse()) await (from ? put(file, from) : rm(file, { force: true })).catch((e) => console.error('[undo]', e))
    throw new Problem(`That did not work, so the files are as they were: ${(error as Error).message}`)
  }
  return { ...changes, undone: undo }
}
