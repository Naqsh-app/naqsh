// One sitting with today's words, as plain data. The view shows it, and every change is one function here.
import type { RecallCard, RecallState } from '@shared/api'
// Only calendar arithmetic, shared so that the buttons promise the same day that is saved.
import { addDays, daysBetween, stepAfter, type Grade } from '../../main/recall/days'

export { dayOf, type Grade } from '../../main/recall/days'
export interface Session {
  card: RecallCard | null
  phase: 'ask' | 'compare' | 'missed' // missed: answered with "not yet", and the page or the AI can help now
  words: string
  nudged: boolean // Enter was pressed without words once
  done: { term: string; due: string }[] // what comes back when
  day: string
}
export const fresh = (day: string): Session => ({ card: null, phase: 'ask', words: '', nudged: false, done: [], day })

/** Is this the second time today? Then the word already has its next day. */
export const isRepeat = (card: RecallCard, today: string): boolean => card.due > today
/** Nothing to compare with: the task is to read the page and write the first explanation. */
export const isFirst = (card: RecallCard): boolean => !card.meaning.trim() && !card.yourWords?.trim()
export const comesBack = (card: RecallCard, grade: Grade, today: string): string => addDays(today, isRepeat(card, today) ? 1 : stepAfter(card.step, grade))

/** Brings the sitting up to date. The word in front of you stays, whatever else changes. */
export function follow(session: Session, state: RecallState, today: string): Session {
  const done = session.day === today ? session.done : []
  const stale = session.phase === 'missed' && session.day !== today // yesterday's help is over
  if (session.card && session.phase !== 'ask' && !stale) return { ...session, done, day: today }
  const same = session.phase === 'ask' && session.card && state.due.find((c) => c.term === session.card!.term)
  if (same) return { ...session, card: same, done, day: today }
  return { ...fresh(today), done, card: state.due[0] ?? null }
}
/** After an answer. Knowing goes on to the next word, "not yet" stays for help first. */
export function afterAnswer(session: Session, grade: Grade, state: RecallState, today: string): Session {
  if (!session.card) return follow(session, state, today)
  const { term } = session.card
  const done = [...(session.day === today ? session.done : []).filter((d) => d.term !== term), { term, due: comesBack(session.card, grade, today) }]
  return grade === 'again' ? { ...session, phase: 'missed', done, day: today } : follow({ ...fresh(today), done }, state, today)
}
export const nextWord = (session: Session, state: RecallState, today: string): Session => follow({ ...fresh(today), done: session.day === today ? session.done : [] }, state, today)

/** "tomorrow", "on Friday", "in 16 days" */
export function when(day: string, today: string): string {
  const days = daysBetween(today, day)
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  return days < 7 ? `on ${new Date(`${day}T12:00:00Z`).toLocaleDateString('en', { weekday: 'long', timeZone: 'UTC' })}` : `in ${days} days`
}
export const words = (n: number): string => (n === 1 ? 'One word' : `${n} words`)
/** The seven days that end today, for the small bars. */
export const weekDays = (week: number[], today: string): { name: string; count: number }[] =>
  week.map((count, i) => ({ count, name: new Date(`${addDays(today, i - week.length + 1)}T12:00:00Z`).toLocaleDateString('en', { weekday: 'short', timeZone: 'UTC' }) }))

export function question(card: RecallCard, said: string, page?: string): string {
  return [`I could not remember what "${card.term}" means. Explain it in simple words, with one small example. Then ask me one short question about it.`,
    page && `It is explained here: ${page}.`, card.meaning.trim() && `The meaning I have: ${card.meaning.trim()}`, said.trim() && `What I said today: ${said.trim()}`].filter(Boolean).join('\n\n')
}
