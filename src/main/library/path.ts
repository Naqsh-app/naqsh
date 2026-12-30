// The reading path and the terms: .naqsh/path.json and .naqsh/terms.json. They are always read from disk,
// because the AI side writes the path too.
import type { ReadingPath, Term } from '@shared/api'
import { Problem, tell } from '../bus'
import { readJson, saveJson, statePath } from '../workspace'
import { cleanPath, cleanTerms, keepDone, mergeTerm, withReading } from './terms'

export const readPath = async (): Promise<ReadingPath | null> => cleanPath(await readJson<unknown>(statePath('path.json'), null))
const savedTerms = async (): Promise<Term[]> => cleanTerms(await readJson<unknown>(statePath('terms.json'), []))
export const readTerms = async (): Promise<Term[]> => withReading(await savedTerms(), await readPath())

let last: Promise<unknown> = Promise.resolve()
/** One change after the other, so two quick saves cannot lose one. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const next = last.then(job, job)
  last = next.catch(() => {})
  return next
}
async function keep(path: ReadingPath): Promise<ReadingPath> {
  await saveJson(statePath('path.json'), path)
  tell('path:changed', path)
  tell('terms:changed', await readTerms()) // a finished step makes its terms read
  return path
}
export const savePath = (path: ReadingPath): Promise<ReadingPath> => inTurn(async () => keep(keepDone(path, await readPath())))
export const markStep = (stepId: string, done: boolean): Promise<ReadingPath> => inTurn(async () => {
  const path = await readPath()
  if (!path?.steps.some((s) => s.id === stepId)) throw new Problem('This step is not in the reading path any more.')
  return keep({ ...path, steps: path.steps.map((s) => (s.id === stepId ? { ...s, done } : s)) })
})
export const saveTerm = (term: Term): Promise<Term[]> => inTurn(async () => {
  if (!term.term?.trim()) throw new Problem('A term needs a name.')
  await saveJson(statePath('terms.json'), mergeTerm(await savedTerms(), term))
  const terms = await readTerms()
  tell('terms:changed', terms)
  return terms
})
