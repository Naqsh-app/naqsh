// Remember: a few words a day, asked again after longer and longer breaks. The schedule is in .naqsh/recall.json.
// terms.json stays the only home of the words: we read it, and change it only through saveTerm.
import { watch, type FSWatcher } from 'node:fs'
import { rename } from 'node:fs/promises'
import { join } from 'node:path'
import type { Calls, RecallState, Term } from '@shared/api'
import { answer, tell } from '../bus'
import { readTerms, saveTerm } from '../library/path'
import { termKey } from '../library/terms'
import { onOpen, readJson, saveJson, workspace } from '../workspace'
import { dayOf } from './days'
import { answered, clean, enter, nothing, stateOf, type Memories, bringBack } from './schedule'

const today = (): string => dayOf(new Date())
const isOpen = (folder: string): boolean => { try { return workspace().folder === folder } catch { return false } }

async function readMemories(file: string): Promise<Memories> {
  const raw = await readJson<unknown>(file, undefined)
  if (raw === undefined) return nothing()
  const memories = clean(raw)
  if (!memories) await rename(file, `${file}.damaged-${Date.now()}`).catch(() => {})
  return memories ?? nothing()
}
let last: Promise<unknown> = Promise.resolve()
/** One after the other: two quick answers must not read the same file. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = last.then(job, job)
  last = next.catch(() => {})
  return next
}
let told = ''
function show(folder: string, state: RecallState): RecallState {
  const text = folder + JSON.stringify(state)
  if (text !== told && isOpen(folder)) { told = text; tell('recall:changed', state) }
  return state
}
/** Reads both files, lets new words in, and saves only when something changed. */
async function load(): Promise<{ folder: string; file: string; memories: Memories; terms: Term[] }> {
  const { folder } = workspace()
  const file = join(folder, '.naqsh', 'recall.json')
  const before = await readMemories(file)
  const terms = await readTerms()
  if (!isOpen(folder)) return load() // another project was opened meanwhile: never mix two projects
  const memories = enter(before, terms, today())
  if (JSON.stringify(memories) !== JSON.stringify(before)) await saveJson(file, memories).catch((error) => console.error('[recall] could not save:', error))
  return { folder, file, memories, terms }
}
const refresh = (): Promise<RecallState> => inTurn(async () => {
  const { folder, memories, terms } = await load()
  return show(folder, stateOf(memories, terms, today()))
})
const quietly = (): void => void refresh().catch((error) => console.error('[recall]', error))

const reply = ({ term, grade, words }: Calls['recall:answer'][0]): Promise<RecallState> => inTurn(async () => {
  const { folder, file, memories, terms } = await load()
  const known = terms.find((t) => termKey(t.term) === termKey(term))
  const said = words?.trim() ?? ''
  const next = known ? answered(memories, known.term, ['again', 'hard', 'good'].includes(grade) ? grade : 'hard', today(), !known.meaning && !known.yourWords && !said) : memories
  if (!known || next === memories) return show(folder, stateOf(memories, terms, today()))
  // Your first words are kept. Words you already have are never replaced here. "I knew it" is your own
  // judgement, so it moves the schedule but does not mark a word as explained: only a checked explanation does that.
  const keep = said && !known.yourWords && grade !== 'again'
  const now = keep && isOpen(folder) ? await saveTerm({ term: known.term, meaning: '', state: known.state, yourWords: said }) : terms
  await saveJson(file, next)
  return show(folder, stateOf(next, now, today()))
})

const back = ({ terms: failed }: Calls['recall:back'][0]): Promise<RecallState> => inTurn(async () => {
  const { folder, file, memories, terms } = await load()
  const next = bringBack(memories, failed, today())
  await saveJson(file, next)
  return show(folder, stateOf(next, terms, today()))
})

let watcher: FSWatcher | null = null
let soon: NodeJS.Timeout | null = null
/** Words change in many places: the window, the AI, a finished step, an editor. The files tell about all of them. */
function watchTerms(folder: string): void {
  watcher?.close()
  watcher = null
  try {
    watcher = watch(join(folder, '.naqsh'), (_, name) => {
      if (name !== null && name !== 'terms.json' && name !== 'path.json') return
      soon ??= setTimeout(() => { soon = null; quietly() }, 80)
    })
    watcher.on('error', (error) => console.error('[recall] watching the words stopped:', error))
  } catch (error) { console.error('[recall] the words cannot be watched:', error) }
}

export function startRecall(): void {
  let day = today()
  onOpen(async ({ folder }) => {
    told = ''
    watchTerms(folder)
    await refresh().catch((error) => console.error('[recall]', error)) // a project must open, whatever happens here
  })
  // A timer until midnight would be wrong after sleep, or when the clock is changed. So we look often instead.
  setInterval(() => {
    if (today() === day) return
    day = today()
    if (told) quietly()
  }, 20_000).unref()
  answer('recall:get', refresh)
  answer('recall:answer', reply)
  answer('recall:back', back)
}
