// Which of the two parts of the shelf is shown, and the last search for papers: both are still there when you come back to this tab.
import { useSyncExternalStore } from 'react'
import type { Paper } from '@shared/api'
import { openView } from '../app/store'
import { ask } from '../bridge'

export type Part = 'books' | 'papers'
interface Kept { part: Part; words: string; asked: string; state: 'idle' | 'busy' | 'done' | 'failed'; papers: Paper[]; problem: string; focus: boolean } // focus: the search field asks for the keyboard
let kept: Kept = { part: 'books', words: '', asked: '', state: 'idle', papers: [], problem: '', focus: false }
const listeners = new Set<() => void>()
export const keep = (change: Partial<Kept>): void => { kept = { ...kept, ...change }; listeners.forEach((run) => run()) }
export const useKept = (): Kept => useSyncExternalStore((run) => { listeners.add(run); return () => listeners.delete(run) }, () => kept, () => kept)

export function openShelf(part: Part): void {
  keep({ part, focus: part === 'papers' })
  openView('shelf')
}
export async function findPapers(): Promise<void> {
  const asked = kept.words.trim()
  if (!asked || (kept.state === 'busy' && kept.asked === asked)) return
  keep({ asked, state: 'busy', problem: '' })
  const mine = (): boolean => kept.asked === asked && kept.state === 'busy' // you may have searched for something else in the meantime
  try {
    const papers = await ask('papers:find', { query: asked })
    if (mine()) keep({ state: 'done', papers })
  } catch (error) {
    if (mine()) keep({ state: 'failed', papers: [], problem: error instanceof Error ? error.message : String(error) })
  }
}
