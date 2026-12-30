// When a word comes back. A word enters when it is read or explained, and waits one day. After that every answer
// decides the next step. No files and no clock here: the day of today is always given.
import type { RecallCard, RecallState, Term } from '@shared/api'
import { termKey } from '../library/terms'
import { addDays, isDay, stepAfter, STEPS, type Grade } from './days'

export const PER_DAY = 12
/** What we remember about one word. The word itself, its meaning and your words live in terms.json. */
export interface Memory {
  term: string
  meaning: string // only to recognise a word that was renamed
  from: string // the day the due day was decided
  due: string
  step: number
  seen: number
  met?: string // the last day it was one of the words of the day
  again?: string // on this day it is asked once more
}
export interface Memories {
  cards: Memory[]
  days: Record<string, number> // answers per day
}
export const nothing = (): Memories => ({ cards: [], days: {} })

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)
/** Takes what is usable from a file that anybody may have changed. null: this is not our file at all. */
export function clean(raw: unknown): Memories | null {
  if (!isObject(raw) || !Array.isArray(raw.cards)) return null
  const cards = new Map<string, Memory>()
  for (const card of raw.cards as unknown[]) {
    if (!isObject(card) || typeof card.term !== 'string' || !card.term.trim() || !isDay(card.from) || !isDay(card.due)) continue
    const step = STEPS.findLast((s) => s <= count(card.step)) ?? 1
    const latest = addDays(card.from, step)
    const key = termKey(card.term)
    if (!cards.has(key)) cards.set(key, { term: card.term, meaning: typeof card.meaning === 'string' ? card.meaning : '', from: card.from, due: card.due < latest ? card.due : latest, step, seen: count(card.seen),
      ...(isDay(card.met) ? { met: card.met } : {}), ...(isDay(card.again) ? { again: card.again } : {}) })
  }
  const days = Object.fromEntries(Object.entries(isObject(raw.days) ? raw.days : {}).filter(([day, n]) => isDay(day) && count(n)).map(([day, n]) => [day, count(n)]))
  return { cards: [...cards.values()], days }
}

const learned = (term: Term): boolean => term.state !== 'new'
/** Lets new words in. A word that is gone keeps its memory, because it may come back. A renamed word takes its memory along. */
export function enter(memories: Memories, terms: Term[], today: string): Memories {
  const cards = new Map(memories.cards.map((c) => [termKey(c.term), c]))
  const names = new Set(terms.map((t) => termKey(t.term)))
  const lost = new Map<string, string[]>() // words that are not in the list any more, by meaning
  for (const [key, { meaning }] of cards) if (meaning && !names.has(key)) lost.set(meaning, [...(lost.get(meaning) ?? []), key])
  for (const t of terms) {
    const { term, meaning } = t, key = termKey(term), known = cards.get(key)
    if (known) {
      if (known.term !== term || (meaning && known.meaning !== meaning)) cards.set(key, { ...known, term, meaning: meaning || known.meaning })
      continue
    }
    if (!learned(t)) continue
    const [before, more] = lost.get(meaning) ?? []
    const renamed = before && !more ? cards.get(before) : undefined
    if (renamed) { cards.delete(before!); lost.delete(meaning) }
    cards.set(key, renamed ? { ...renamed, term } : { term, meaning, from: today, due: addDays(today, 1), step: 1, seen: 0 })
  }
  return { ...memories, cards: [...cards.values()] }
}

/** Normally the saved day. If the clock was in the future when it was saved, the step counts from today instead. */
export function dueOn(memory: Memory, today: string): string {
  const latest = addDays(today, memory.step)
  return memory.from > today && memory.due > latest ? latest : memory.due
}
const isDue = (memory: Memory, today: string): boolean => memory.again === today || dueOn(memory, today) <= today

export function stateOf(memories: Memories, terms: Term[], today: string): RecallState {
  const cards = new Map(memories.cards.map((c) => [termKey(c.term), c]))
  const open: { memory: Memory; card: RecallCard }[] = []
  for (const term of terms) {
    const key = termKey(term.term), memory = cards.get(key)
    if (!memory || !learned(term)) continue
    cards.delete(key) // the same word twice in the list is asked once
    open.push({ memory, card: { term: term.term, meaning: term.meaning, due: dueOn(memory, today), seen: memory.seen, step: memory.step,
      ...(term.yourWords ? { yourWords: term.yourWords } : {}), ...(term.place ? { place: term.place } : {}) } })
  }
  const met = memories.cards.filter((c) => c.met === today).length
  const first = open.filter(({ memory, card }) => memory.again !== today && card.due <= today)
    .sort((a, b) => a.card.due.localeCompare(b.card.due) || a.card.step - b.card.step).slice(0, Math.max(0, PER_DAY - met))
  const due = [...first, ...open.filter(({ memory }) => memory.again === today)].map((o) => o.card)
  const tomorrow = addDays(today, 1), asked = new Set(first)
  const next = open.filter((o) => !asked.has(o)).map(({ card }) => (card.due < tomorrow ? tomorrow : card.due)).sort()[0] ?? null
  return { due, later: open.length - due.length, next, week: [6, 5, 4, 3, 2, 1, 0].map((ago) => memories.days[addDays(today, -ago)] ?? 0) }
}

/** Words that failed in a practice. They come back tomorrow, however far away they were, and start from the beginning. */
export function bringBack(memories: Memories, terms: string[], today: string): Memories {
  const keys = new Set(terms.map(termKey)), tomorrow = addDays(today, 1)
  return { ...memories, cards: memories.cards.map((c) => (keys.has(termKey(c.term)) && dueOn(c, today) > today ? { ...c, from: today, due: tomorrow, step: 1 } : c)) }
}

/** One answer. An answer for a word that is not due changes nothing, so a double click cannot count twice.
 *  putOff: there was nothing to compare with and nothing was written. The word comes back, but it was no answer. */
export function answered(memories: Memories, term: string, grade: Grade, today: string, putOff = false): Memories {
  const key = termKey(term)
  const card = memories.cards.find((c) => termKey(c.term) === key)
  if (!card || !isDue(card, today)) return memories
  const { again, ...rest } = card
  const repeat = again === today // the second time on one day only helps you: the word still comes back tomorrow
  const step = repeat ? 1 : stepAfter(card.step, grade)
  const next: Memory = { ...rest, from: today, due: addDays(today, step), step, seen: card.seen + (putOff ? 0 : 1), met: today, ...(grade === 'again' && !repeat ? { again: today } : {}) }
  const oldest = addDays(today, -30)
  const days = Object.fromEntries(Object.entries(memories.days).filter(([day]) => day >= oldest))
  if (!putOff) days[today] = (days[today] ?? 0) + 1
  return { cards: memories.cards.map((c) => (c === card ? next : c)), days }
}
