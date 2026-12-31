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
  decision?: string // what you chose because of this check, and why. Logs from before 0.8.3 have none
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

export const LOG_LABEL = 'Build log'
/** What the AI gets, and exactly what you see before you send it. Only the checks you ticked. */
export function checksText(checks: BuildCheck[], page: (check: BuildCheck) => string | null, done: boolean): string {
  const field = (name: string, value: string | null | undefined): string[] => (value ? [`${name}: ${value.replace(/\s*\n\s*/g, ' / ')}`] : [])
  return [`The builder's own record, newest first. First build marked done: ${done ? 'yes' : 'no'}.`, ...checks.map((c, i) => [
    `${i + 1}. ${c.test}`, `Date: ${new Date(c.at).toISOString().slice(0, 10)}`, `How: ${c.method}`, ...field('Source or assumption', c.source), ...field('Page', page(c)),
    ...field('Run', c.run && `${c.run.file}, exit code ${c.run.code}`), ...field('Expected', c.expected), ...field('Observed', c.observed),
    ...field('Decision and why', c.decision), ...field('Next step', c.next)].join('\n   '))].join('\n\n')
}
/** What fits in one attachment. A check that is cut off would mislead. */
export const MAX_SENT = 15_000

export function finished(log: BuildLog | null, path: First): boolean {
  return !!log?.finished && log.finished.goal === path.goal && log.finished.firstBuild === path.firstBuild
}
