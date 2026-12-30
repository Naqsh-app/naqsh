// Finds book files and gives them a name that does not change when they move: a hash of what is in them.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { kindOf } from './names'
import { squash } from './words'

export async function hashFile(file: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file, { highWaterMark: 1 << 20 })) hash.update(bytes as Buffer)
  return hash.digest('hex').slice(0, 16)
}
export interface Found { path: string; size: number; mtime: number; link?: boolean } // link: only a link to a file, which can be anywhere
/** Every PDF and EPUB in a folder and the folders in it. Hidden folders, links to folders and unreadable places are skipped. */
export async function findBooks(folder: string, most = 2000, depth = 0): Promise<Found[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  const found: Found[] = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
    if (found.length >= most || entry.name.startsWith('.') || entry.name === 'node_modules') continue
    const path = join(folder, entry.name)
    if (entry.isDirectory()) { if (depth < 12) found.push(...await findBooks(path, most - found.length, depth + 1)) }
    else if (kindOf(entry.name)) {
      const info = await stat(path).catch(() => null)
      if (info?.isFile()) found.push({ path, size: info.size, mtime: info.mtimeMs, ...(entry.isSymbolicLink() && (await lstat(path)).isSymbolicLink() ? { link: true } : {}) }) // on Windows a file that OneDrive keeps looks like a link in the list, but is none
    }
  }
  return found
}
/** The folder and file names that may say what a short handout is about. root: do not look above this folder. */
export function filedAs(path: string, root = ''): string {
  return (path.startsWith(root) ? path.slice(root.length) : path).split(/[\\/]/).slice(-3).map(squash).filter(Boolean).join('\n')
}
