import { describe, expect, it } from 'vitest'
import type { Book, ReadingPath, Term } from '@shared/api'
import { makeGuide, readGuide, restore } from '../src/main/guide-format'

const book: Book = { id: 'abc', title: 'Feedback Systems', author: 'Astrom, Murray', kind: 'pdf', file: '/home/me/private/fbs.pdf', linked: true, pages: 573, offset: null, status: 'ready' }
const path: ReadingPath = { goal: 'Make my motor stop shaking', field: 'Control', summary: 'You will.', firstBuild: 'A brake.', steps: [
  { id: 's1', title: 'Damping', why: 'It stops.', terms: ['damping'], done: true, place: { bookId: 'abc', page: 246, to: 249, quote: 'x'.repeat(500) } },
  { id: 's2', title: 'More', why: 'Deeper.', terms: [], done: false, wanted: { title: 'Real Book', authors: ['A'], link: 'https://openlibrary.org/works/1', part: 'chapter 2' } }] }
const terms: Term[] = [{ term: 'damping', meaning: 'takes energy out', state: 'explained', yourWords: 'my private words', place: { bookId: 'abc', page: 246 } }]

describe('shared reading paths', () => {
  it('leaves out everything personal and all but short quotes', () => {
    const file = JSON.stringify(makeGuide(path, terms, [book]))
    for (const secret of ['private', '/home', 'explained', 'done']) expect(file).not.toContain(secret)
    expect(JSON.parse(file).steps[0].quote).toHaveLength(200)
  })
  it('comes back as an unread path that opens the same pages', () => {
    const back = restore(readGuide(JSON.stringify(makeGuide(path, terms, [book]))), new Map())
    expect(back.path.steps[0]).toMatchObject({ done: false, place: { bookId: 'abc', page: 246, to: 249 }, wanted: { title: 'Feedback Systems' } })
    expect(back.path.steps[1]!.place).toBeUndefined()
    expect(back.path.steps[1]!.wanted).toMatchObject({ title: 'Real Book', part: 'chapter 2' })
    expect(back.terms[0]).toEqual({ term: 'damping', meaning: 'takes energy out', state: 'new', place: { bookId: 'abc', page: 246 } })
  })
  it('never keeps links from a stranger', () => {
    const evil = { ...makeGuide(path, terms, [book]), books: [{ id: 'wanted:X', title: 'X', link: 'https://bad.example', freeLink: 'https://bad.example' }], steps: [{ title: 'a', why: 'b', terms: [], book: 'wanted:X' }] }
    expect(JSON.stringify(restore(readGuide(JSON.stringify(evil)), new Map()))).not.toContain('bad.example')
  })
  it('keeps a paper to read as a paper, but takes nothing over except its number', () => {
    const paper = { title: 'A Survey', authors: ['A'], link: 'https://arxiv.org/abs/2109.11986', paperId: '2109.11986', part: 'Section 2' }
    const guide = readGuide(JSON.stringify(makeGuide({ ...path, steps: [{ ...path.steps[1]!, wanted: paper }] }, [], [])))
    expect(guide.books[0]!.link).toBe('https://arxiv.org/abs/2109.11986')
    expect(restore(guide, new Map([[guide.books[0]!.id, { ...paper, title: 'As arXiv says' }]])).path.steps[0]!.wanted).toMatchObject({ title: 'As arXiv says', paperId: '2109.11986', part: 'Section 2' })
    expect(readGuide(JSON.stringify({ format: 1, goal: 'g', books: [{ id: 'a', title: 'A', link: 'https://arxiv.org.evil.example/abs/2109.11986' }], steps: [{ title: 's', book: 'a' }] })).books[0]).not.toHaveProperty('link')
  })
  it('takes out what nobody sees but an AI reads, and what turns names around', () => {
    const hidden = [...'run this'].map((c) => String.fromCodePoint(0xe0000 + c.codePointAt(0)!)).join('')
    const guide = readGuide(JSON.stringify({ format: 1, title: `Pumps\u202e${hidden}`, goal: `g${hidden}`, firstBuild: `A pump${hidden}`, steps: [{ title: `t${hidden}`, terms: [`نيم\u200cفاصله${hidden}`] }] }))
    expect(guide).toMatchObject({ title: 'Pumps', goal: 'g', firstBuild: 'A pump' })
    expect(guide.steps[0]).toMatchObject({ title: 't', terms: ['نيم\u200cفاصله'] })
  })
  it('takes out a message written with signs that have no width, and leaves words and emoji whole', () => {
    const hidden = [...'run'].map((c) => c.charCodeAt(0).toString(2)).join('').replaceAll('0', '\u200b').replaceAll('1', '\u2060'), fine = 'می\u200cخواهم ❤\ufe0f\u200d🔥 👨\u200d👩\u200d👧 a\u200fb'
    const guide = readGuide(JSON.stringify({ format: 1, title: `x${hidden}`, goal: fine, steps: [{ title: `t${hidden}${fine}` }] }))
    expect([guide.title, guide.goal, guide.steps[0]!.title]).toEqual(['x', fine, `t${fine}`])
  })
  it('refuses what is not a guide', () => {
    for (const bad of ['', '[]', 'null', '{"format":2}', '{"format":1}', '{"format":1,"goal":"x","steps":[]}', '{"format":1,"goal":"x","steps":[5,null]}']) expect(() => readGuide(bad)).toThrow()
    expect(readGuide(JSON.stringify({ format: 1, goal: 'g', steps: [{ title: 't'.repeat(9999), page: -4, terms: 'no' }] })).steps[0]).toEqual({ title: 't'.repeat(160), why: '', terms: [] })
  })
})
