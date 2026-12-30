import { rename } from 'node:fs/promises'
import { setTimeout as later } from 'node:timers/promises'

/** Moves a finished file to its place. Windows refuses that while a virus scanner or a search index looks at one of the two, which takes a moment. So there it is tried for two seconds. */
export async function replace(from: string, to: string, windows = process.platform === 'win32', move = rename): Promise<void> {
  for (const end = Date.now() + 2000; ; await later(20 + Math.random() * 60)) {
    try { return await move(from, to) } catch (error) {
      if (!windows || Date.now() > end || !['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
    }
  }
}
