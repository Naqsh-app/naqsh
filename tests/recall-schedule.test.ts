// When words come back: steps, calendar days, clocks that jump, and files that disagree.
import { afterEach, describe, expect, it } from 'vitest'
import type { Term } from '@shared/api'
import { addDays, dayOf, daysBetween, isDay, stepAfter } from '../src/main/recall/days'
import { answered, clean, dueOn, enter, nothing, PER_DAY, stateOf, type Memories } from '../src/main/recall/schedule'

const T = '2026-03-10'
const term = (name: string, more: Partial<Term> = {}): Term => ({ term: name, meaning: `about ${name}`, state: 'read', ...more })
const cardOf = (m: Memories, name: string) => m.cards.find((c) => c.term === name)!
const zone = process.env.TZ
afterEach(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })

describe('steps', () => {
  it('grow with good, shrink with hard, start again with again', () => {
    expect([1, 3, 7, 16, 35, 90].map((s) => stepAfter(s, 'good'))).toEqual([3, 7, 16, 35, 90, 90])
    expect([1, 3, 7, 16, 35, 90].map((s) => stepAfter(s, 'hard'))).toEqual([1, 1, 3, 7, 16, 35])
    expect([1, 90].map((s) => stepAfter(s, 'again'))).toEqual([1, 1])
    expect(stepAfter(0, 'good')).toBe(3)
  })
  it('come back after 1, 3, 7, 16, 35 and 90 days when you always know it', () => {
    const terms = [term('damping')]
    let m = enter(nothing(), terms, T), day = T
    const gaps: number[] = []
    for (let i = 0; i < 7; i++) {
      const { next } = stateOf(m, terms, day)
      gaps.push(daysBetween(day, next!)); day = next!
      expect(stateOf(m, terms, addDays(day, -1)).due).toHaveLength(0)
      expect(stateOf(m, terms, day).due.map((c) => c.term)).toEqual(['damping'])
      m = answered(m, 'damping', 'good', day)
    }
    expect(gaps).toEqual([1, 3, 7, 16, 35, 90, 90])
  })
})

describe('calendar days', () => {
  it('follow the wall clock of the user', () => {
    process.env.TZ = 'Asia/Riyadh'
    expect(dayOf(new Date('2026-03-10T21:30:00Z'))).toBe('2026-03-11')
    process.env.TZ = 'America/Los_Angeles'
    expect(dayOf(new Date('2026-03-10T21:30:00Z'))).toBe('2026-03-10')
  })
  it('do not slip when the clocks change', () => {
    process.env.TZ = 'Europe/Berlin' // 29 March 2026 has 23 hours, 25 October has 25
    expect(dayOf(new Date(2026, 2, 28, 23, 59))).toBe('2026-03-28')
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26')
    expect(daysBetween('2026-10-24', '2026-10-27')).toBe(3)
    expect(dayOf(new Date(2026, 9, 25, 23, 59))).toBe('2026-10-25')
  })
  it('know leap days and refuse days that do not exist', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    for (const bad of ['2026-02-30', '2026-13-01', 'soon', '', 5, null]) expect(isDay(bad)).toBe(false)
  })
})

describe('words of today', () => {
  it('only words you met come in, and not on the same day', () => {
    const terms = [term('gain'), term('pole', { state: 'explained' }), term('zero', { state: 'new' })]
    const m = enter(nothing(), terms, T)
    expect(m.cards.map((c) => c.term)).toEqual(['gain', 'pole'])
    expect(stateOf(m, terms, T)).toMatchObject({ due: [], later: 2, next: addDays(T, 1) })
  })
  it('are at most 12, the most overdue first, and the rest waits for tomorrow', () => {
    const terms = Array.from({ length: 30 }, (_, i) => term(`word${i}`))
    let m = enter(nothing(), terms, T)
    m = { ...m, cards: m.cards.map((c, i) => ({ ...c, due: addDays(T, -i) })) }
    let state = stateOf(m, terms, T)
    expect(state.due.map((c) => c.term)).toEqual(Array.from({ length: PER_DAY }, (_, i) => `word${29 - i}`))
    expect(state).toMatchObject({ later: 18, next: addDays(T, 1) })
    while (state.due.length) { m = answered(m, state.due[0]!.term, 'good', T); state = stateOf(m, terms, T) }
    expect(m.days[T]).toBe(PER_DAY)
    expect(stateOf(m, terms, addDays(T, 1)).due).toHaveLength(PER_DAY)
  })
  it('wait without losing anything when the computer was off for weeks', () => {
    const terms = [term('gain')]
    const m = answered({ ...nothing(), cards: [{ term: 'gain', meaning: '', from: T, due: addDays(T, 7), step: 7, seen: 3 }] }, 'gain', 'good', addDays(T, 60))
    expect(cardOf(m, 'gain')).toMatchObject({ step: 16, due: addDays(T, 76), seen: 4 })
    expect(stateOf(m, terms, addDays(T, 60)).week).toEqual([0, 0, 0, 0, 0, 0, 1])
  })
  it('ask a missed word once more, last, and again tomorrow', () => {
    const terms = [term('gain'), term('pole')], day = addDays(T, 1)
    let m = answered(enter(nothing(), terms, T), 'gain', 'again', day)
    expect(stateOf(m, terms, day).due.map((c) => [c.term, c.due])).toEqual([['pole', day], ['gain', addDays(day, 1)]])
    m = answered(m, 'gain', 'again', day)
    expect(stateOf(m, terms, day).due.map((c) => c.term)).toEqual(['pole'])
    expect(cardOf(m, 'gain')).toMatchObject({ step: 1, due: addDays(day, 1) })
    expect(m.days[day]).toBe(2)
  })
  it('forget the second question when the day is over', () => {
    const terms = [term('gain')], day = addDays(T, 1)
    const m = answered(enter(nothing(), terms, T), 'gain', 'again', day)
    const state = stateOf(m, terms, addDays(day, 1))
    expect(state.due).toHaveLength(1)
    expect(answered(m, 'gain', 'good', addDays(day, 1)).cards[0]!.step).toBe(3)
  })
  it('do not count a double click, an unknown word, or a word that is not due', () => {
    const terms = [term('gain')], day = addDays(T, 1)
    const start = enter(nothing(), terms, T)
    expect(answered(start, 'gain', 'good', T)).toBe(start)
    const once = answered(start, 'gain', 'good', day)
    expect(answered(once, 'gain', 'good', day)).toBe(once)
    expect(answered(once, 'nobody', 'good', day)).toBe(once)
  })
  it('put off is not an answer, but it uses a place of the day', () => {
    const day = addDays(T, 1), m = answered(enter(nothing(), [term('gain')], T), 'gain', 'hard', day, true)
    expect(m.days).toEqual({})
    expect(m.cards[0]).toMatchObject({ seen: 0, met: day, due: addDays(day, 1) })
  })
})

describe('a clock that was wrong', () => {
  it('in the future: words do not disappear for years', () => {
    const terms = [term('gain'), term('pole')]
    let m = enter(nothing(), terms, '2031-01-01')
    m = answered(m, 'pole', 'good', '2031-01-02')
    expect(stateOf(m, terms, T).next).toBe(addDays(T, 1))
    expect(dueOn(cardOf(m, 'pole'), T)).toBe(addDays(T, 3))
    expect(stateOf(m, terms, T).week).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
  it('in the past: nothing is due early, and everything is fine again later', () => {
    const terms = [term('gain')]
    const m = answered(enter(nothing(), terms, T), 'gain', 'good', addDays(T, 1))
    expect(stateOf(m, terms, '1970-01-01').due).toEqual([])
    expect(stateOf(m, terms, addDays(T, 4)).due).toHaveLength(1)
  })
  it('flying west: the same day twice asks nothing twice', () => {
    const terms = [term('gain')], day = addDays(T, 1)
    const m = answered(enter(nothing(), terms, T), 'gain', 'good', day)
    expect(stateOf(m, terms, T)).toMatchObject({ due: [], next: addDays(T, 3) })
  })
})

describe('when terms and memories disagree', () => {
  const old: Memories = { days: {}, cards: [{ term: 'damping', meaning: 'takes energy out', from: T, due: addDays(T, 16), step: 16, seen: 4 }] }
  it('a removed word is not asked, and has its memory when it returns', () => {
    const without = enter(old, [], T)
    expect(stateOf(without, [], addDays(T, 40))).toMatchObject({ due: [], later: 0, next: null })
    expect(enter(without, [term('Damping')], addDays(T, 40)).cards).toMatchObject([{ term: 'Damping', step: 16, seen: 4 }])
  })
  it('a renamed word takes its memory along', () => {
    const m = enter(old, [term('damping ratio', { meaning: 'takes energy out' })], T)
    expect(m.cards).toMatchObject([{ term: 'damping ratio', step: 16, seen: 4 }])
  })
  it('a new word with the same meaning starts fresh while the old one is still there', () => {
    const m = enter(old, [term('damping', { meaning: 'takes energy out' }), term('friction', { meaning: 'takes energy out' })], T)
    expect(m.cards.map((c) => [c.term, c.step])).toEqual([['damping', 16], ['friction', 1]])
  })
  it('a word that is new again rests, and keeps its memory', () => {
    const terms = [term('damping', { state: 'new' })]
    expect(stateOf(enter(old, terms, T), terms, addDays(T, 40)).later).toBe(0)
    expect(cardOf(enter(old, terms, T), 'damping').step).toBe(16)
  })
  it('two spellings of one word are asked once', () => {
    const terms = [term('state feedback'), term('State-Feedback')]
    expect(stateOf(enter(nothing(), terms, T), terms, addDays(T, 1)).due).toHaveLength(1)
  })
})

describe('a damaged file', () => {
  it('keeps what is usable', () => {
    const good = { term: 'gain', meaning: 'm', from: T, due: addDays(T, 3), step: 3, seen: 2 }
    const m = clean({ cards: [good, null, 4, { term: 5 }, { ...good, term: 'pole', due: 'soon' }, { ...good, term: 'zero', due: '9999-01-01', step: 5000, seen: -3 }, { ...good, seen: 99 }], days: { [T]: 3, never: 4, '2026-03-09': 'x' } })!
    expect(m.cards.map((c) => c.term)).toEqual(['gain', 'zero'])
    expect(m.cards[0]).toEqual(good)
    expect(m.cards[1]).toMatchObject({ step: 90, due: addDays(T, 90), seen: 0 })
    expect(m.days).toEqual({ [T]: 3 })
  })
  it('says no to what is not ours', () => { for (const raw of [null, 5, 'x', [], {}, { cards: {} }]) expect(clean(raw)).toBeNull() })
})
