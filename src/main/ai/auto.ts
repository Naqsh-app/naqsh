// What the AI may do without asking each time. You choose it for each project, on this computer. It is never read from the
// project: one that comes from someone else cannot switch it on.
import { join } from 'node:path'
import { app } from 'electron'
import type { Auto } from '@shared/api'
import { answer } from '../bus'
import { onOpen, readJson, saveJson, workspace } from '../workspace'
import { canConfine } from './confine'

const LEVELS: Auto[] = ['ask', 'files', 'all']
const file = (): string => join(app.getPath('userData'), 'auto.json')
let levels: Record<string, Auto> = {}
/** Asked again before every step, so switching it off counts at once, also in the middle of an answer. */
export const autoIn = (folder: string): Auto => (Object.hasOwn(levels, folder) && LEVELS.includes(levels[folder]!) ? levels[folder]! : 'ask')

export function startAuto(): void {
  onOpen(async () => {
    const saved = await readJson<unknown>(file(), {}).catch(() => ({})) // when it cannot be read, everything is asked
    levels = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as Record<string, Auto> : {}
  })
  answer('ai:auto', async (change) => {
    const { folder } = workspace()
    if (change?.level && LEVELS.includes(change.level)) {
      const { [folder]: _, ...others } = levels
      levels = change.level === 'ask' ? others : { ...others, [folder]: change.level }
      await saveJson(file(), levels)
    }
    return { level: autoIn(folder), locked: await canConfine() }
  })
}
