// The open folder: its files, its settings, and safe paths inside it.
import { randomUUID } from 'node:crypto'
import { watch, type FSWatcher } from 'node:fs'
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { app, dialog, shell } from 'electron'
import type { NoteTaking, TreeNode, Workspace, WorkspaceSettings } from '@shared/api'
import { isPicture, pictureType } from '@shared/pictures'
import { answer, Problem, tell } from './bus'
import { Linked, linksIn, opened, own, PARTS, verified, watchTree, whyNot, within } from './contained'
import { redact } from './keys'
import { replace } from './replace'
import { moveProject } from './move-in'

let open: Workspace | null = null
let left: string | null = null // the project that was open before: the window may still be saving a note of it
let watchers: FSWatcher[] = []
type Opener = (workspace: Workspace, before: boolean) => void | Promise<void>
const openers: Opener[] = []

/** Runs every time a workspace is opened, before the window hears about it. before: this folder was opened on this computer already. */
export const onOpen = (run: Opener): void => { openers.push(run) }
export const workspace = (): Workspace => {
  if (!open) throw new Problem('Open a project first.')
  return open
}
/** The projects made here since the app started. */
export const made = new Set<string>()
export const statePath = (...parts: string[]): string => join(workspace().folder, '.naqsh', ...parts)

/** Absolute path of something in the workspace. Refuses anything that would leave it, also through a link: a project may come from someone else. */
export const inside = (path: string, root = workspace().folder): string => own(root, path)
/** The same for something you rename, throw away or show in its folder. There a link means the link itself, not what it leads to. */
function itself(path: string): string {
  const root = workspace().folder, full = resolve(root, path)
  if (!within(root, full)) throw new Problem('That file is outside the project.')
  if (full !== root) own(root, dirname(full))
  return full
}
export const shorten = (full: string): string => relative(workspace().folder, full).split(sep).join('/')

const LARGEST = 200_000_000 // bytes. None of our own files comes near
export async function readJson<T>(file: string, fallback: T): Promise<T> {
  verified(file)
  try {
    const info = await stat(file)
    if (info.isFile() && info.size < LARGEST) return JSON.parse(await readFile(file, 'utf8')) as T
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException
    if (code === 'ENOENT') return fallback
    // Busy, or not ours to read. It is not empty, so nobody may go on as if it were and write over it.
    if (code) throw new Problem(`${basename(file)} cannot be read at the moment (${code}).`)
  }
  // A damaged file is kept aside, never overwritten silently.
  await rename(file, `${file}.damaged-${Date.now()}`).catch(() => {})
  return fallback
}
const WHY: Record<string, string> = { ENOSPC: 'There is no space left on this disk.', EDQUOT: 'There is no space left on this disk.', EROFS: 'This folder can only be read.', EACCES: 'You may not write in this folder.', EPERM: 'You may not write in this folder.', ENAMETOOLONG: 'The name is too long.' }
/** For the usual reasons why a disk refuses something: a sentence for the user instead of a code. */
export function refused(what: string, error: unknown): unknown {
  const why = WHY[(error as NodeJS.ErrnoException).code ?? '']
  return why ? new Problem(`${what} ${why}`) : error
}
/** Writes beside the file first, so a crash or a full disk cannot leave half a file. */
export async function saveFile(file: string, text: string | Uint8Array): Promise<void> {
  verified(file)
  // The state of a project may be shared with the project, so no key goes in, whoever wrote it.
  const words = !/[\\/]\.naqsh[\\/]/.test(file) ? text : typeof text === 'string' ? redact(text) : Buffer.from(redact(Buffer.from(text).toString('latin1')), 'latin1')
  // A new name each time: two saves at once do not mix, and nobody can have put a link there before.
  const temporary = join(dirname(file), `.${randomUUID().slice(0, 13)}.tmp`)
  try {
    await mkdir(dirname(file), { recursive: true })
    const mode = ((await stat(file).catch(() => null))?.mode ?? 0) & 0o777 // a script stays executable, a private file private
    await writeFile(temporary, words, { flag: 'wx', flush: true, ...(mode ? { mode } : {}) })
    if (mode) await chmod(temporary, mode)
    await replace(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => {})
    throw refused(`${file.includes(`${sep}.naqsh${sep}`) ? 'This' : basename(file)} was not saved.`, error)
  }
}
export const saveJson = (file: string, value: unknown): Promise<void> => saveFile(file, JSON.stringify(value, null, 1))

const projects = (): string => process.env.NAQSH_HOME ?? homedir() // tests use their own
const recentFile = (): string => join(app.getPath('userData'), 'recent.json')
const exists = (path: string): Promise<boolean> => lstat(path).then(() => true, () => false)
/** Folders for these names cannot be made on Windows, and signs that turn the writing direction can make a name look like another. */
const cleanName = (name: string): string => {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').slice(0, 60).replace(/[. ]+$/, '').trim()
  return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(clean) ? `${clean} project` : clean
}

/** A project may come from someone else. One that arrives with links to other places is not opened at all. */
async function refuseLinks(folder: string): Promise<void> {
  const [path] = await linksIn(folder)
  if (path) throw new Problem(`This project was not opened, because "${relative(folder, path)}" in it is a link to another place. Such a link can lead to your private files. If you made it yourself, put the real folder or file there.`)
}

let opening: Promise<unknown> = Promise.resolve()
/** One after the other, so that two clicks cannot mix two projects. */
function openFolder(folder: string): Promise<Workspace> {
  const next = opening.then(() => openNow(folder))
  opening = next.catch(() => {})
  return next
}
async function openNow(folder: string): Promise<Workspace> {
  if (!(await stat(folder).catch(() => null))?.isDirectory()) throw new Problem('That folder is not there any more.')
  try { moveProject(folder) } catch (error) { // going on would make a new, empty .naqsh, and the old chats and words would never be found again
    console.error('old project could not be moved:', error)
    throw new Problem('This project was made with VSPrompt, and its folder ".vsprompt" could not get its new name. Close VSPrompt and open the project again.')
  }
  await refuseLinks(folder)
  for (const part of PARTS) await mkdir(join(folder, part), { recursive: true }).catch((error: NodeJS.ErrnoException) => { throw refused('This folder cannot be a project.', error) })
  const { noteTaking } = await readJson<Partial<WorkspaceSettings> | null>(join(folder, '.naqsh', 'settings.json'), null).catch(() => null) ?? {} // not worth keeping you out
  const writesAI = noteTaking === 'ai' && (await aiChosen().catch(() => new Set<string>())).has(folder)
  const notes: NoteTaking = NOTE_TAKING.includes(noteTaking!) ? (noteTaking === 'ai' && !writesAI ? 'together' : noteTaking!) : 'me' // "together" asks; "ai" in a file that came with the project does not
  const known = await recent().catch(() => null) // null: it cannot be read now, so it is not written either
  if (open && open.folder !== folder) left = open.folder
  opened.add(folder)
  open = { folder, name: basename(folder), settings: { noteTaking: notes } }
  if (known) await saveJson(recentFile(), [folder, ...known.filter((f) => f !== folder)].slice(0, 1000)).catch((error) => console.error('the list of projects was not saved:', error))
  away = ''
  watchFolder(folder)
  for (const run of openers) try { await run(open, known?.includes(folder) ?? false) } catch (error) { console.error('a part of the project was not loaded:', error) } // one chat that cannot be read does not lock you out of the rest
  return open
}
const NOTE_TAKING: NoteTaking[] = ['me', 'together', 'ai']
/** Projects where the user themselves chose that the AI writes notes without asking. A project from someone else cannot switch it on. */
const aiFile = (): string => join(app.getPath('userData'), 'ai-notes.json')
async function aiChosen(): Promise<Set<string>> {
  const saved = await readJson<unknown>(aiFile(), []).catch(() => [])
  return new Set(Array.isArray(saved) ? saved.filter((f): f is string => typeof f === 'string') : [])
}
async function choseAI(folder: string, ai: boolean): Promise<void> {
  const all = await aiChosen(); if (ai) all.add(folder); else all.delete(folder)
  await saveJson(aiFile(), [...all].slice(-500)).catch((error) => console.error('the note choice was not saved:', error))
}
async function recent(): Promise<string[]> {
  const folders = await readJson<unknown>(recentFile(), [])
  return Array.isArray(folders) ? folders.filter((f) => typeof f === 'string') : []
}
/** All projects: the ones you opened, the last one first, and then those in our own folder that are not in that list. */
async function all(): Promise<string[]> {
  const folders = await recent(), home = join(projects(), 'NAQSH')
  const inside = (await readdir(home, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => join(home, e.name)).filter((f) => !folders.includes(f))
  const ours = await Promise.all(inside.map((f) => lstat(join(f, '.naqsh')).then((s) => s.isDirectory(), () => false)))
  return [...folders, ...inside.filter((_, i) => ours[i]).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))]
}

let away = '' // the links that came into the open project
const listeners: (() => void)[] = []
/** Runs when a link came into the open project, and when it is gone again. */
export const onLinks = (run: () => void): void => { listeners.push(run) }
async function lookForLinks(folder: string): Promise<void> {
  const links = await linksIn(folder).catch(() => null) // null: the folder is not there at the moment
  if (!links || open?.folder !== folder || links.join('\n') === away) return
  away = links.join('\n')
  if (links[0]) tell('project:link', { text: new Linked(folder, links[0]).message })
  watchFolder(folder) // not what lies behind the link, and again the real folder when it is back
  for (const run of listeners) run()
}

function watchFolder(folder: string): void {
  for (const w of watchers) w.close()
  watchers = []
  const changed = new Set<string>()
  let timer: NodeJS.Timeout | null = null, scan: NodeJS.Timeout | null = null
  const again = (): void => { scan ??= setTimeout(() => { scan = null; void lookForLinks(folder) }, 150) }
  const heard = (_: string, name: string | null): void => {
    again()
    const path = String(name ?? '').split(sep).join('/')
    if (path.startsWith('.naqsh') || path.includes('node_modules') || path.includes('.git/') || path.endsWith('.tmp')) return
    changed.add(path)
    timer ??= setTimeout(() => {
      timer = null
      tell('files:changed', { paths: [...changed] })
      changed.clear()
    }, 150)
  }
  const start = (begin: () => FSWatcher): void => {
    try {
      const watcher = begin()
      watcher.on('error', (error) => console.error('watching the folder stopped:', error))
      watchers.push(watcher)
    } catch (error) { console.error('the folder cannot be watched:', error) } // too many files for this system: the project still opens
  }
  start(() => watchTree(folder, heard))
  // The first one says nothing when a link to an empty folder takes the place of a folder. These two do.
  start(() => watch(folder, again))
  if (!whyNot(folder, '.naqsh')) start(() => watch(join(folder, '.naqsh'), again))
}

const HIDDEN = new Set(['.naqsh', '.git', 'node_modules', '__pycache__', '.DS_Store', '.venv'])
async function tree(folder: string, depth = 0): Promise<TreeNode[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []) // one folder we may not read does not cost the others
  const nodes = await Promise.all(entries.filter((e) => !HIDDEN.has(e.name) && !e.name.endsWith('.tmp')).map(async (e): Promise<TreeNode> => {
    const full = join(folder, e.name)
    return { path: shorten(full), name: e.name, dir: e.isDirectory(), ...(e.isDirectory() ? { children: depth < 8 ? await tree(full, depth + 1) : [] } : {}) }
  }))
  return nodes.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export function startWorkspace(): void {
  answer('workspace:recent', async () => {
    const folders = await all()
    const there = await Promise.all(folders.map(exists))
    return folders.filter((_, i) => there[i]).map((folder) => ({ folder, name: basename(folder) }))
  })
  answer('workspace:open', async ({ folder }) => {
    if (folder) { // only a project you know. The window shows books and AI answers, so it may not name any folder of yours it likes
      if (!opened.has(folder) && !(await all().catch((): string[] => [])).includes(folder)) throw new Problem('This folder is not in your list of projects. Choose it with "Open a project".')
      return openFolder(folder)
    }
    const picked = await dialog.showOpenDialog({ title: 'Open a project folder', properties: ['openDirectory', 'createDirectory'] })
    return picked.filePaths[0] ? openFolder(picked.filePaths[0]) : null
  })
  answer('workspace:create', async ({ name }) => {
    const clean = cleanName(name)
    if (!clean) throw new Problem('Give the project a name.')
    let folder = join(projects(), 'NAQSH', clean)
    for (let n = 2; await exists(folder); n++) folder = join(projects(), 'NAQSH', `${clean} ${n}`)
    await mkdir(folder, { recursive: true })
    made.add(folder)
    return openFolder(folder)
  })
  answer('workspace:settings', async ({ noteTaking }) => {
    const current = workspace()
    if (NOTE_TAKING.includes(noteTaking!)) current.settings = { noteTaking: noteTaking! }
    await choseAI(current.folder, current.settings.noteTaking === 'ai')
    await saveJson(statePath('settings.json'), current.settings)
    return current.settings
  })

  answer('files:tree', () => tree(workspace().folder))
  // The window may still be saving a note of the project it just left. It says so with the whole path.
  const part = (full: string): boolean => ['', ...PARTS].includes(shorten(full).toLowerCase())
  /** Only a path inside the four folders of the project you just left is still saved there. Anything else goes by the open project. */
  const place = (path: string): string => {
    if (left && isAbsolute(path)) {
      const full = resolve(path) // the window writes / also on Windows
      if (within(left, full) && PARTS.includes(relative(left, full).split(sep)[0]!.toLowerCase())) return inside(path, left)
    }
    return inside(path)
  }
  /** A name that means something else on Windows: a device, a hidden second content, or a dot or space at the end that is never kept. */
  const strange = (full: string): boolean => process.platform === 'win32' && shorten(full).split('/').some((name) => /[:<>"|?*\u0000-\u001f\u007f]|[^.][. ]+$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i.test(name))
  answer('files:read', async ({ path }) => {
    const file = place(path)
    const info = await stat(file).catch((error: NodeJS.ErrnoException) => { throw ['ENOENT', 'ENOTDIR'].includes(error.code!) ? new Problem('This file is not there any more.') : error }) // the editor knows these words
    if (!info.isFile()) throw new Problem('This is not a text file.')
    if (info.size > 5_000_000) throw new Problem('This file is too large to edit here.')
    const bytes = await readFile(file)
    if (bytes.subarray(0, 8000).includes(0)) throw new Problem('This is not a text file.')
    // Saving a text we did not understand would destroy it.
    try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) } catch { throw new Problem('This text is not in UTF-8, so it cannot be edited here without damage.') }
  })
  answer('files:picture', async ({ path }) => {
    const file = place(path)
    if (!isPicture(file)) throw new Problem('This is not a picture.')
    const info = await stat(file).catch(() => { throw new Problem('This file is not there any more.') })
    if (!info.isFile()) throw new Problem('This is not a picture.')
    if (info.size > 30_000_000) throw new Problem('This picture is too large to show here.')
    const bytes = await readFile(file)
    if (!pictureType(bytes)) throw new Problem('This file cannot be shown as a picture. It may not be complete yet.')
    return bytes
  })
  answer('files:write', ({ path, text }) => saveFile(place(path), text))
  answer('files:create', async ({ path, dir }) => {
    const file = place(path)
    if (strange(file)) throw new Problem('That name cannot be used for a file on Windows.')
    if (await exists(file)) throw new Problem('There is already a file with that name.')
    if (dir) await mkdir(file, { recursive: true }).catch((error) => { throw refused('The folder was not made.', error) })
    else await saveFile(file, '')
  })
  answer('files:rename', async ({ path, to }) => {
    const from = itself(path), target = itself(to)
    if (part(from)) throw new Problem('This folder is part of every project.')
    if (strange(target)) throw new Problem('That name cannot be used for a file on Windows.')
    // On most disks of Windows and macOS "note" and "Note" are one file. Then this is only a new spelling.
    const spelling = from !== target && from.toLowerCase() === target.toLowerCase() && (await lstat(from)).ino === (await lstat(target).catch(() => null))?.ino
    if (!spelling && await exists(target)) throw new Problem('There is already a file with that name.')
    try {
      await mkdir(dirname(target), { recursive: true })
      await rename(from, target)
    } catch (error) { throw refused('The name was not changed.', error) }
  })
  answer('files:trash', async ({ path }) => {
    const file = itself(path)
    if (part(file)) throw new Problem('This folder is part of every project.')
    await shell.trashItem(file)
  })
  answer('files:reveal', ({ path }) => shell.showItemInFolder(itself(path)))
}
