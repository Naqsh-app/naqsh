// Calendar days and the steps between two answers. Pure, without imports, so the window can use the same numbers.
export type Grade = 'again' | 'hard' | 'good'
export const STEPS = [1, 3, 7, 16, 35, 90]

/** The calendar day where the user is, not the day in Greenwich. */
export function dayOf(now: Date): string {
  return `${String(now.getFullYear()).padStart(4, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
/** Counts days on the calendar, never in hours: a day with a clock change has 23 or 25. */
export const addDays = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}
/** good: one step longer. hard: one step shorter. again: from the start. */
export function stepAfter(step: number, grade: Grade): number {
  const at = Math.max(0, STEPS.findLastIndex((s) => s <= step))
  return STEPS[grade === 'good' ? Math.min(at + 1, STEPS.length - 1) : grade === 'hard' ? Math.max(at - 1, 0) : 0]!
}
