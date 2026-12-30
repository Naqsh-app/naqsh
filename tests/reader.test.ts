import { describe, expect, it } from 'vitest'
import { Trail } from '../src/renderer/reader/engine'
import { Finder, type Found } from '../src/renderer/reader/finder'
import { findAll, findQuote, fold, shorten, tidy } from '../src/renderer/reader/match'
import { pageLabel, typedPage } from '../src/renderer/reader/pages'

const quoted = (raw: string, quote: string): string | null => { const span = findQuote(raw, quote); return span && raw.slice(...span) }
const all = (raw: string, query: string): string[] => findAll(raw, fold(raw), query).map((span) => raw.slice(...span))

describe('finding a quote', () => {
  const page = 'The calculation can easily be extended to systems with many mea-\nsured signals.\nWe thus \ufb01nd that the state\nis \u201cobservable\u201d if di\ufb00erent.'
  it('survives line breaks, hyphenation, ligatures, case and curly quotes', () => {
    expect(quoted(page, 'with many measured signals. we thus find')).toBe('with many mea-\nsured signals.\nWe thus \ufb01nd')
    expect(quoted(page, 'WE THUS FIND THAT THE STATE IS "observable"')).toBe('We thus \ufb01nd that the state\nis \u201cobservable\u201d')
    expect(quoted(page, 'if different')).toBe('if di\ufb00erent')
  })
  it('survives other spacing, and hyphens on one side only', () => {
    expect(quoted('the closed-\nloop system', 'the closed-loop system')).toBe('the closed-\nloop system')
    expect(quoted('G ( s ) = 1 / s', 'G(s) = 1/s')).toBe('G ( s ) = 1 / s')
    expect(quoted('feed\u00adback works', 'feedback works')).toBe('feed\u00adback works')
  })
  it('finds what is on this page when the quote runs over its edge or was shortened', () => {
    expect(quoted('Header\nand here begins a sentence that goes on', 'here begins a sentence that goes on to the following page')).toBe('here begins a sentence that goes on')
    expect(quoted('A long enough start of it all. Then more. The end is here.', 'start of it all ... The end is here')).toBe('start of it all')
  })
  it('says when it is not there', () => {
    expect(findQuote(page, 'nothing like this at all, really nothing')).toBeNull()
    expect(findQuote(page, '  ')).toBeNull()
    expect(findQuote('', 'words')).toBeNull()
  })
  it('keeps characters outside the basic plane whole', () => expect(quoted('let \u{1d434} be', 'let a')).toBe('let \u{1d434}'))
})

describe('finding words', () => {
  it('ignores case and accents and keeps words apart', () => {
    expect(all('\u00c5str\u00f6m and Astrom', 'astrom')).toEqual(['\u00c5str\u00f6m', 'Astrom'])
    expect(all('the rapist', 'therapist')).toEqual([])
    expect(all('state\n  space', 'state space')).toEqual(['state\n  space'])
  })
  it('keeps minus signs', () => expect(all('n - 1 and n 1', 'n - 1')).toEqual(['n - 1']))
  it('searches from the current page, counts from the first, and goes round', async () => {
    const pages = ['a cat', 'none', 'cat cat', 'the cat']
    const reports: Found[] = []
    const finder = new Finder(4, async (page) => pages[page - 1]!, (found) => reports.push(found), () => {})
    await finder.search('cat', 3)
    expect(reports.at(-1)).toMatchObject({ count: 4, at: 2, done: true })
    finder.step(-1); expect(finder.now).toEqual({ page: 1, index: 0 })
    finder.step(-1); expect(finder.now).toEqual({ page: 4, index: 0 })
    finder.step(1); expect(reports.at(-1)!.at).toBe(1)
  })
  it('tells a book without text from a book without matches', async () => {
    const last = async (text: string): Promise<Found> => { let found!: Found; await new Finder(2, async () => text, (f) => { found = f }, () => {}).search('cat', 1); return found }
    expect((await last('')).empty).toBe(true)
    expect((await last('dog')).empty).toBe(false)
  })
})

describe('text of a selection', () => {
  it('reads as one would type it', () => expect(tidy(' the e\ufb03cient con-\ntroller\n of  Fig. 2 ')).toBe('the efficient controller of Fig. 2'))
  it('is cut at a word', () => { expect(shorten('one two three', 9)).toBe('one two'); expect(shorten('one', 9)).toBe('one') })
})

describe('page numbers', () => {
  const book = { kind: 'pdf' as const, offset: 19, pages: 573 }
  it('shows the printed number first', () => {
    expect(pageLabel(book, 267)).toBe('p. 248 (PDF 267)')
    expect(pageLabel(book, 5)).toBe('PDF 5')
    expect(pageLabel({ ...book, offset: 0 }, 5)).toBe('p. 5')
    expect(pageLabel({ ...book, offset: null }, 5)).toBe('PDF 5')
    expect(pageLabel({ kind: 'epub', offset: null, pages: 9 }, 5)).toBe('Section 5')
  })
  it('understands what is typed', () => {
    expect(typedPage(book, '248')).toBe(267)
    expect(typedPage(book, 'p. 248 (PDF 267)')).toBe(267)
    expect(typedPage(book, 'pdf 12')).toBe(12)
    expect(typedPage(book, 'PDF12')).toBe(12)
    expect(typedPage(book, '9999')).toBeNull()
    expect(typedPage(book, 'x')).toBeNull()
    expect(typedPage({ kind: 'epub', offset: null, pages: 9 }, 'Section 5')).toBe(5)
  })
})

it('goes back and forward like a browser', () => {
  const trail = new Trail<number>()
  trail.leave(1); trail.leave(2)
  expect(trail.back(3)).toBe(2)
  expect(trail.forward(2)).toBe(3)
  expect(trail.back(3)).toBe(2)
  trail.leave(2)
  expect(trail.ways).toEqual({ back: true, forward: false })
})
