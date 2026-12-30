// Rules for terms and the reading path. No files here.
import { webSource } from '../web/services'
import type { PathStep, Place, ReadingPath, Term } from '@shared/api'
import { paperId } from '@shared/papers'
import { stems } from './words'

/** Two spellings of one term: "State feedback" and "state-feedback". */
export const termKey = (term: string): string => stems(term).join(' ') || term.trim().toLowerCase()
export const STATES: Term['state'][] = ['new', 'read', 'explained']

// path.json and terms.json may come from someone else, or from a program that wrote something odd. Only values of the kinds
// that the rest of the app expects get past here. Nothing is made shorter: what you wrote is kept whole when it is saved again.
type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)
/** Without signs that nobody sees but an AI reads, and without those that turn the writing direction around. One or two others that
 *  cannot be seen belong to Persian words and to emoji. A row of them is a hidden message. */
export const seen = (text: string): string => text.replace(/[\u202a-\u202e\u2066-\u2069\u{e0000}-\u{e0fff}]|[\u00ad\u034f\u061c\u115f\u1160\u180b-\u180f\u200b-\u200f\u2060-\u2064\u206a-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0]{3,}/gu, '')
const text = (value: unknown): string => (typeof value === 'string' ? seen(value) : '')
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string').map(seen) : [])
const number = (value: unknown): number | undefined => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : undefined)
function placeOf(value: unknown): (Place & { to?: number }) | undefined {
  if (!isObject(value) || typeof value.bookId !== 'string' || !number(value.page)) return undefined
  return { bookId: value.bookId, page: number(value.page)!, ...(number(value.to) ? { to: number(value.to) } : {}), ...(text(value.quote) ? { quote: text(value.quote) } : {}) }
}
function wantedOf(value: unknown): PathStep['wanted'] {
  if (!isObject(value) || !text(value.title)) return undefined
  const { year, freeLink, cover, shelfId, part } = value, paper = paperId(text(value.paperId))
  const web = value.site || value.file ? webSource(value.link) : null
  return { title: text(value.title), authors: texts(value.authors), link: text(value.link), ...(web ?? {}), ...(number(year) ? { year: number(year) } : {}),
    ...Object.fromEntries(Object.entries({ freeLink, cover, shelfId, part }).filter(([, v]) => text(v)).map(([k, v]) => [k, text(v)])), ...(paper ? { paperId: paper } : {}) }
}
export function cleanPath(raw: unknown): ReadingPath | null {
  if (!isObject(raw) || !Array.isArray(raw.steps)) return null
  const steps = raw.steps.slice(0, 500).filter((s): s is Raw => isObject(s) && text(s.title) !== '').map((s, i): PathStep => {
    const place = placeOf(s.place), wanted = wantedOf(s.wanted), minutes = typeof s.minutes === 'number' ? Math.round(s.minutes) : undefined
    return { id: text(s.id) || `step-${i + 1}`, title: text(s.title), why: text(s.why), terms: texts(s.terms), ...(number(minutes) ? { minutes } : {}), ...(place ? { place } : {}), ...(wanted ? { wanted } : {}), done: Boolean(s.done) }
  })
  return { goal: text(raw.goal), field: text(raw.field), summary: text(raw.summary), firstBuild: text(raw.firstBuild), steps }
}
export function cleanTerms(raw: unknown): Term[] {
  return (Array.isArray(raw) ? raw : []).filter((t): t is Raw => isObject(t) && text(t.term).trim() !== '').map((t) => {
    const place = placeOf(t.place)
    return { term: text(t.term), meaning: text(t.meaning), state: STATES.find((s) => s === t.state) ?? 'new', ...(place ? { place } : {}), ...(text(t.yourWords) ? { yourWords: text(t.yourWords) } : {}) }
  })
}

/** Merges a term into the list. What you explained stays explained, unless your words are taken away on purpose. */
export function mergeTerm(terms: Term[], term: Term): Term[] {
  const name = term.term.replace(/\s+/g, ' ').trim()
  const key = termKey(name)
  const old = terms.find((t) => termKey(t.term) === key)
  const cleared = term.yourWords !== undefined && !term.yourWords.trim()
  const words = cleared ? undefined : term.yourWords ?? old?.yourWords
  const state = !old || cleared ? term.state : STATES[Math.max(STATES.indexOf(old.state), STATES.indexOf(term.state))]!
  const place = term.place ?? old?.place
  const next: Term = { term: old?.term ?? name, meaning: term.meaning?.trim() || old?.meaning || '', state, ...(place ? { place } : {}), ...(words ? { yourWords: words } : {}) }
  return old ? terms.map((t) => (t === old ? next : t)) : [...terms, next]
}
/** A new term counts as read when a step that teaches it is done. Worked out when asked, so undoing a step undoes it. */
export function withReading(terms: Term[], path: ReadingPath | null): Term[] {
  const read = new Set((path?.steps ?? []).filter((s) => s.done).flatMap((s) => s.terms.map(termKey)))
  return terms.map((t) => (t.state === 'new' && read.has(termKey(t.term)) ? { ...t, state: 'read' } : t))
}
/** Keeps what was done when the path is made again: by title, because ids are often just 1, 2, 3. */
export function keepDone(path: ReadingPath, before: ReadingPath | null): ReadingPath {
  const done = new Set((before?.steps ?? []).filter((s) => s.done).map((s) => termKey(s.title)))
  const used = new Set<string>()
  const steps = path.steps.map((step, i) => {
    let id = step.id || `step-${i + 1}`
    while (used.has(id)) id += '-2'
    used.add(id)
    return { ...step, id, terms: step.terms ?? [], done: Boolean(step.done) || done.has(termKey(step.title)) }
  })
  return { ...path, steps }
}
