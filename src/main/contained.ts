// Does a path of a project really lie in it? This is asked each time a path is used, not once when the project is opened:
// a project may come from someone else, and "git pull" can put a link into it while it is open.
import { type FSWatcher, lstatSync, realpathSync, watch } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { Problem } from './problem'

export const PARTS = ['books', 'notes', 'project', '.naqsh']
/** Something in the project has become a link where there may be none. Only what lies behind it is refused, the rest goes on. */
export class Linked extends Problem {
  constructor(root: string, path: string) {
    super(`"${relative(root, path).split(sep).join('/')}" in this project has become a link to another place, so NAQSH does not read or save anything there. Put the real file or folder back.`)
  }
}

export const within = (root: string, path: string): boolean => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep)
/** Where a path leads when every link in it is followed. What does not exist yet lies in its folder. */
function real(path: string): string {
  try { lstatSync(path) } catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code!) || dirname(path) === path) throw error
    return join(real(dirname(path)), basename(path))
  }
  return realpathSync(path) // fails for a link to nothing
}
function check(root: string, path: string): void {
  let leads = false // false also for a link to nothing, and for links in a circle
  try { leads = within(real(root), real(path)) } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENAMETOOLONG') throw new Problem('The name is too long.') }
  if (!leads) throw new Problem('That path leads outside the project.')
}
/** One that we may not even look at cannot be used either, so whoever uses it gets the reason of the disk. */
const isLink = (path: string): boolean => { try { return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false } catch { return false } }

/** Absolute path of something in a project. Refuses what leaves the project, also through a link. NAQSH reads and saves in the four
 *  folders without asking, so none of them may be a link. In .naqsh nothing may be one: we never make links there.
 *  Ask right before you use the path, and do not keep the answer. */
export function own(root: string, ...parts: string[]): string {
  const full = resolve(root, ...parts)
  if (!within(root, full)) throw new Problem('That file is outside the project.')
  const names = relative(root, full).split(sep), first = names[0]!.toLowerCase()
  const state = first === '.naqsh'
  for (let n = 1; n <= (state ? names.length : PARTS.includes(first) ? 1 : 0); n++) {
    const at = join(root, ...names.slice(0, n))
    if (isLink(at)) throw new Linked(root, at)
  }
  if (!state) check(root, full)
  return full
}
/** The same as a question: why this path may not be used, or null. */
export function whyNot(root: string, ...parts: string[]): string | null {
  try { own(root, ...parts); return null } catch (error) { if (error instanceof Problem) return error.message; throw error }
}

/** The projects that were opened since the app started. The window or an answer may still be saving in one you just left. */
export const opened = new Set<string>()
/** For a file that may lie in a project or with the settings of the app: checked when it is in one of the four folders of a project. */
export function verified(file: string): string {
  const full = resolve(file)
  const [root] = [...opened].filter((folder) => within(folder, full)).sort((a, b) => b.length - a.length)
  return root && PARTS.includes(relative(root, full).split(sep)[0]!.toLowerCase()) ? own(root, full) : file
}

/** All links that may not be there: one of the four folders, or anything in .naqsh. */
export async function linksIn(folder: string): Promise<string[]> {
  const parts = (await readdir(folder, { withFileTypes: true })).filter((e) => PARTS.includes(e.name.toLowerCase()))
  const state = join(folder, '.naqsh')
  const found: string[] = []
  for (const e of [...parts, ...(isLink(state) ? [] : await readdir(state, { withFileTypes: true, recursive: true }).catch(() => []))]) {
    const path = join(e.parentPath, e.name)
    if (e.isSymbolicLink() && (await lstat(path).catch(() => null))?.isSymbolicLink()) found.push(path) // asked twice: on Windows a folder that OneDrive keeps looks like a link in the list
  }
  return found
}

/** Watches a folder with all that is in it. When a link takes the place of a folder, Node would go on behind it. It may not. */
export const watchTree = (folder: string, heard: (event: string, name: string | null) => void): FSWatcher =>
  watch(folder, { recursive: true, ignore: (name: string) => dirname(name) !== '.' && isLink(join(folder, dirname(name))) } as { recursive: true }, heard)
