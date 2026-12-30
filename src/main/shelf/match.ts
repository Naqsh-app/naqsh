// Which shelf books fit what someone searches for: by title and author, or by what the book is about.
import type { CatalogBook } from '@shared/api'
import { BOOKS, type Source } from './books'

// Words that say nothing about the subject of a book.
const EMPTY = new Set(('a an and the of for to in on with from by how what is are do does i my your it its as at or into using use book books textbook ebook pdf epub free open guide tutorial introduction intro introductory ' +
  'beginner beginners beginning basic basics learn learning start easy simple good best edition volume complete practical build building make making course le la les de des du un une et pour livre cours').split(' '))
const stem = (word: string): string => (word.length > 3 && !word.endsWith('ss') ? word.replace(/ies$/, 'y').replace(/s$/, '') : word)
const all = (text: string): string[] => text.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem)
const telling = (text: string): string[] => all(text).filter((w) => !EMPTY.has(w))

const cards = BOOKS.map((book) => ({ book, title: all(book.title).join(' '), name: new Set(telling(`${book.title} ${book.authors.join(' ')}`)), topics: [...book.topics, book.field].map((t) => new Set(all(t))) }))
const LEVEL = { start: 0.3, next: 0.1, deep: 0 }

/** The best fits first. Nothing at all when nothing really fits: a poor match is worse than none. */
export function onShelf(query: string, most = 4): Source[] {
  const asked = new Set(all(query)), words = [...new Set(telling(query))]
  if (!asked.size) return []
  const found: { book: Source; score: number }[] = []
  for (const { book, title, name, topics } of cards) {
    let score = 0
    // A search for this very book: its title, or most of the words are in the title and the names of the authors.
    const named = words.filter((w) => name.has(w)).length
    if (title === all(query).join(' ')) score += 20
    else if (words.length > 1 && named >= 2 && named / words.length >= 0.6) score += 10 * (named / words.length)
    // A search for a subject: every word of a topic was asked for. Longer topics say more.
    for (const topic of topics) if ([...topic].every((w) => asked.has(w))) score += topic.size
    // One word that is only a part of a topic ("control" of "control theory") counts when it is all that was asked.
    if (!score && words.length === 1 && topics.some((t) => t.has(words[0]!))) score += 0.5
    if (!score) continue
    // Books in French and Arabic come after the others, unless the search is in that language or names it.
    const foreign = book.language && !asked.has(stem(book.language.toLowerCase())) && /^[\x00-\x7f]*$/.test(query)
    found.push({ book, score: score + LEVEL[book.level] - (foreign ? 3 : 0) })
  }
  return found.sort((a, b) => b.score - a.score).slice(0, most).map((f) => f.book)
}
export const asCatalog = (book: Source): CatalogBook => ({ title: book.title, authors: book.authors, link: book.home, freeLink: book.home, shelfId: book.id })
export const sourceOf = (id: string): Source | undefined => BOOKS.find((b) => b.id === id)
