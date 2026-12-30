// One sitting with today's words, and what it shows.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { RecallCard, RecallState } from '@shared/api'
import { afterAnswer, comesBack, follow, fresh, isFirst, nextWord, question, weekDays, when } from '../src/renderer/recall/session'

vi.stubGlobal('window', { naqsh: { ask: async () => {}, on: () => () => {} } })
const { Compare, Rest, Week } = await import('../src/renderer/recall/RecallView')

const T = '2026-03-10' // a Tuesday
const card = (term: string, more: Partial<RecallCard> = {}): RecallCard => ({ term, meaning: `about ${term}`, due: T, seen: 0, step: 1, ...more })
const state = (due: RecallCard[], more: Partial<RecallState> = {}): RecallState => ({ due, later: 0, next: null, week: [0, 0, 0, 0, 0, 0, 0], ...more })

describe('a sitting', () => {
  it('keeps the word and what you typed when other words change', () => {
    const start = { ...follow(fresh(T), state([card('a'), card('b')]), T), words: 'half a sen' }
    expect(follow(start, state([card('c'), card('a', { meaning: 'better' })]), T)).toMatchObject({ words: 'half a sen', card: { term: 'a', meaning: 'better' } })
  })
  it('goes on when the word is gone, but not while you compare', () => {
    const start = { ...follow(fresh(T), state([card('a'), card('b')]), T), words: 'x' }
    expect(follow(start, state([card('b')]), T)).toMatchObject({ card: { term: 'b' }, words: '' })
    expect(follow({ ...start, phase: 'compare' }, state([card('b')]), T).card!.term).toBe('a')
  })
  it('stays for help after "not yet", asks once more, and lists each word once', () => {
    const start = follow(fresh(T), state([card('a')]), T)
    const again = state([card('a', { due: '2026-03-11', seen: 1 })])
    const missed = afterAnswer({ ...start, words: 'wrong' }, 'again', again, T)
    expect(missed).toMatchObject({ phase: 'missed', words: 'wrong', card: { term: 'a' } })
    const second = nextWord(missed, again, T)
    expect(second).toMatchObject({ phase: 'ask', words: '', card: { term: 'a', seen: 1 } })
    expect(afterAnswer(second, 'good', state([]), T)).toMatchObject({ card: null, done: [{ term: 'a', due: '2026-03-11' }] })
  })
  it('starts a new list on a new day', () => {
    const done = afterAnswer(follow(fresh(T), state([card('a')]), T), 'good', state([]), T)
    expect(done.done).toHaveLength(1)
    expect(follow(done, state([card('b')]), '2026-03-11')).toMatchObject({ done: [], card: { term: 'b' } })
  })
  it('asks again the next morning when you stopped after "not yet"', () => {
    const missed = afterAnswer({ ...follow(fresh(T), state([card('a')]), T), words: 'wrong' }, 'again', state([card('a')]), T)
    expect(follow(missed, state([card('a')]), '2026-03-11')).toMatchObject({ phase: 'ask', words: '', done: [], card: { term: 'a' } })
  })
  it('promises the day that is saved', () => {
    expect([comesBack(card('a', { step: 3 }), 'good', T), comesBack(card('a', { step: 7 }), 'hard', T), comesBack(card('a', { due: '2026-03-11' }), 'good', T)]).toEqual(['2026-03-17', '2026-03-13', '2026-03-11'])
    expect([when('2026-03-11', T), when('2026-03-13', T), when('2026-03-17', T), when('2026-06-08', T), when(T, T)]).toEqual(['tomorrow', 'on Friday', 'in 7 days', 'in 90 days', 'today'])
  })
  it('knows a word without anything to compare', () => {
    expect([isFirst(card('a')), isFirst(card('a', { meaning: ' ' })), isFirst(card('a', { meaning: '', yourWords: 'x' }))]).toEqual([false, true, false])
  })
  it('asks the AI with what is there and nothing else', () => {
    expect(question(card('a', { meaning: '' }), '')).not.toMatch(/undefined|meaning I have|said today|explained here/)
    expect(question(card('a'), 'mine', 'p. 3 in Book')).toMatch(/p\. 3 in Book[^]*about a[^]*mine/)
  })
})

describe('what is shown', () => {
  const rest = (s: RecallState, done = fresh(T)) => renderToStaticMarkup(<Rest session={done} week={s.week} later={s.later} next={s.next} today={T} leave={() => {}} />)
  it('says how words get here, once', () => expect(rest(state([]))).toMatch(/No words yet.*one day after/))
  it('says when the next word comes', () => expect(rest(state([], { later: 3, next: '2026-03-13' }))).toMatch(/Nothing to do today.*on Friday/))
  it('ends with what comes back when', () => {
    const html = rest(state([], { later: 9, next: '2026-03-11', week: [0, 0, 0, 0, 0, 0, 1] }), { ...fresh(T), done: [{ term: 'gain', due: '2026-03-17' }] })
    expect(html).toMatch(/That is all for today\..*gain.*in 7 days.*Other words come back tomorrow/)
  })
  it('shows a quiet week that ends today', () => {
    expect(weekDays([0, 0, 0, 0, 0, 2, 5], T).map((d) => d.name)).toEqual(['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'])
    expect(renderToStaticMarkup(<Week week={[0, 0, 0, 0, 0, 0, 0]} today={T} />)).toBe('')
  })
  it('never makes HTML from the words of a book', () => {
    const html = renderToStaticMarkup(<Compare card={card('a', { meaning: '<img src=x>', yourWords: '<b>old</b>' })} said="<i>x</i>" today={T} link={null} replace={() => {}} replaced={false} choose={() => {}} />)
    expect(html).not.toMatch(/<img|<b>|<i>/)
    expect(html).toMatch(/You said today.*The meaning.*Your earlier words.*I knew it.*on Friday.*Almost.*tomorrow.*Not yet/)
  })
})
