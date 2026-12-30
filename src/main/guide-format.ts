// What goes into a shared reading path, and how one from a stranger is read. Pure, so it can be tested alone.
import type { Book, CatalogBook, Guide, PathStep, ReadingPath, Term } from '@shared/api'
import { paperId, paperPage } from '@shared/papers'
import { seen } from './library/terms'
import { Problem } from './problem'
import { webSource } from './web/services'

const QUOTE = 200 // enough to find the place, too little to replace the book

export function makeGuide(path: ReadingPath, terms: Term[], books: Book[], author?: string): Guide {
  const used = new Map<string, Guide['books'][number]>()
  const refer = (id: string): string | undefined => {
    const book = books.find((b) => b.id === id)
    if (!book) return undefined
    used.set(id, { id, title: book.title, ...(book.author ? { author: book.author } : {}), kind: book.kind })
    return id
  }
  const steps = path.steps.map((s): Guide['steps'][number] => {
    const base = { title: s.title, why: s.why, terms: s.terms, ...(s.minutes ? { minutes: s.minutes } : {}) }
    const book = s.place && refer(s.place.bookId)
    if (book) return { ...base, book, page: s.place!.page, ...(s.place!.to ? { to: s.place!.to } : {}), ...(s.place!.quote ? { quote: s.place!.quote.slice(0, QUOTE) } : {}) }
    if (!s.wanted) return base
    const id = `wanted:${s.wanted.title}`
    used.set(id, { id, title: s.wanted.title, ...(s.wanted.authors.length ? { author: s.wanted.authors.join(', ') } : {}), kind: 'pdf', link: s.wanted.link, ...(s.wanted.freeLink ? { freeLink: s.wanted.freeLink } : {}), ...(s.wanted.site ? { web: true } : {}) })
    return { ...base, book: id, ...(s.wanted.part ? { part: s.wanted.part } : {}) }
  })
  const words = terms.map((t): Guide['terms'][number] => { // yourWords and state stay with you
    const book = t.place && refer(t.place.bookId)
    return { term: t.term, meaning: t.meaning, ...(book ? { book, page: t.place!.page, ...(t.place!.quote ? { quote: t.place!.quote.slice(0, QUOTE) } : {}) } : {}) }
  })
  return { format: 1, title: path.goal.slice(0, 80), goal: path.goal, field: path.field, summary: path.summary, firstBuild: path.firstBuild, ...(author ? { author } : {}), made: new Date().toISOString().slice(0, 10), books: [...used.values()], steps, terms: words }
}

const text = (value: unknown, limit: number): string => (typeof value === 'string' ? seen(value).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, limit) : '')
const count = (value: unknown): number | undefined => (Number.isInteger(value) && (value as number) >= 1 && (value as number) < 100_000 ? (value as number) : undefined)
const list = (value: unknown, limit: number): Record<string, unknown>[] => (Array.isArray(value) ? value.slice(0, limit).filter((v): v is Record<string, unknown> => !!v && typeof v === 'object') : [])

/** Reads a guide from someone else: only known fields, only sensible sizes, only text and numbers. */
export function readGuide(source: string): Guide {
  let raw: Record<string, unknown>
  try { raw = JSON.parse(source) as Record<string, unknown> } catch { throw new Problem('This file is not a NAQSH project path.') }
  if (raw?.format !== 1) throw new Problem(typeof raw?.format === 'number' ? 'This project path was made with a newer version of NAQSH.' : 'This file is not a NAQSH project path.')
  const place = (v: Record<string, unknown>) => ({ ...(text(v.book, 200) ? { book: text(v.book, 200) } : {}), ...(count(v.page) ? { page: count(v.page) } : {}), ...(text(v.quote, QUOTE) ? { quote: text(v.quote, QUOTE) } : {}) })
  const guide: Guide = {
    format: 1, title: text(raw.title, 80) || 'Shared project path', goal: text(raw.goal, 400), field: text(raw.field, 80), summary: text(raw.summary, 1200), firstBuild: text(raw.firstBuild, 600),
    ...(text(raw.author, 80) ? { author: text(raw.author, 80) } : {}), made: text(raw.made, 10),
    books: list(raw.books, 40).map((b) => ({ ...(paperId(text(b.link, 200)) ? { link: paperPage(paperId(text(b.link, 200))!) } : b.web === true && webSource(b.link) ? { link: webSource(b.link)!.link, web: true } : {}), id: text(b.id, 200), title: text(b.title, 200), ...(text(b.author, 160) ? { author: text(b.author, 160) } : {}), kind: b.kind === 'epub' ? 'epub' as const : 'pdf' as const })).filter((b) => b.id && b.title),
    steps: list(raw.steps, 40).map((s) => ({ title: text(s.title, 160), why: text(s.why, 400), terms: (Array.isArray(s.terms) ? s.terms : []).slice(0, 12).map((t) => text(t, 60)).filter(Boolean), ...(count(s.minutes) ? { minutes: count(s.minutes) } : {}), ...place(s), ...(count(s.to) ? { to: count(s.to) } : {}), ...(text(s.part, 200) ? { part: text(s.part, 200) } : {}) })).filter((s) => s.title),
    terms: list(raw.terms, 200).map((t) => ({ term: text(t.term, 60), meaning: text(t.meaning, 500), ...place(t) })).filter((t) => t.term),
  }
  if (!guide.goal || !guide.steps.length) throw new Problem('This project path is empty.')
  return guide
}

/** A guide as your own path: nothing is read yet, and books you must get are shown as such. */
export function restore(guide: Guide, found: Map<string, CatalogBook>): { path: ReadingPath; terms: Term[] } {
  const books = new Map(guide.books.map((b) => [b.id, b]))
  const real = (id?: string): boolean => !!id && !id.startsWith('wanted:')
  const steps = guide.steps.map((s, i): PathStep => {
    const book = s.book ? books.get(s.book) : undefined
    const match = book && found.get(book.id)
    return { id: `step-${i + 1}`, title: s.title, why: s.why, terms: s.terms, done: false, ...(s.minutes ? { minutes: s.minutes } : {}),
      ...(book && real(s.book) && s.page ? { place: { bookId: s.book!, page: s.page, ...(s.to ? { to: s.to } : {}), ...(s.quote ? { quote: s.quote } : {}) } } : {}),
      ...(book ? { wanted: { ...(match ?? { title: book.title, authors: book.author ? [book.author] : [], link: `https://openlibrary.org/search?q=${encodeURIComponent(`${book.title} ${book.author ?? ''}`.trim())}` }), ...(s.part ? { part: s.part } : s.page ? { part: `from page ${s.page} of the PDF` } : {}) } } : {}) }
  })
  return { path: { goal: guide.goal, field: guide.field, summary: guide.summary, firstBuild: guide.firstBuild, steps },
    terms: guide.terms.map((t) => ({ term: t.term, meaning: t.meaning, state: 'new', ...(real(t.book) && books.has(t.book!) && t.page ? { place: { bookId: t.book!, page: t.page, ...(t.quote ? { quote: t.quote } : {}) } } : {}) })) }
}
