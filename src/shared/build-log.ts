// The project path is a proposal. The log is the builder's own record, never part of that proposal.
export const METHODS = ['Software', 'Simulation', 'Physical measurement', 'Other'] as const
export interface CheckDraft {
  test: string
  method: typeof METHODS[number]
  source: string
  page?: { bookId: string; page: number }
  expected: string
  observed: string
  next: string
  run?: { file: string; code: number } // only when started from a finished Run. Never the terminal output.
}
export interface BuildCheck extends CheckDraft { id: string; at: number }
type First = { goal: string; firstBuild: string }
export interface BuildLog {
  revision: string
  finished: First | null
  checks: BuildCheck[] // newest first
}
export type BuildChange =
  | { action: 'finish'; build: First | null }
  | { action: 'record'; check: CheckDraft; id?: string }
  | { action: 'remove'; id: string }

export function finished(log: BuildLog | null, path: First): boolean {
  return !!log?.finished && log.finished.goal === path.goal && log.finished.firstBuild === path.firstBuild
}
