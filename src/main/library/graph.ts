// The graph: what is in your books, your path, your terms and your notes, and how it hangs together.
import type { Book, Graph, GraphEdge, GraphNode, Place, ReadingPath, Term } from '@shared/api'
import { linksOf, visible, type Note } from './notes'
import { termKey, withReading } from './terms'
import { squash, stems } from './words'

export interface GraphInput {
  books: Pick<Book, 'id' | 'title'>[]
  path: ReadingPath | null
  terms: Term[]
  notes: Note[]
  places?: Map<string, Place> // for a term without a page: the page our search found (by termKey)
}
export function buildGraph({ books, path, terms, notes, places }: GraphInput): Graph {
  const nodes = new Map<string, GraphNode>()
  const edges = new Map<string, GraphEdge>()
  const link = (from: string, to: string | undefined, kind: GraphEdge['kind']): void => {
    if (!to || from === to || !nodes.has(from) || !nodes.has(to)) return
    // One line between two things is enough; the first reason stays.
    if (!edges.has(`${from}\n${to}`) && !(kind === 'link' && edges.has(`${to}\n${from}`))) edges.set(`${from}\n${to}`, { from, to, kind })
  }
  const node = (item: GraphNode): void => { nodes.set(item.id, item) }
  const inLibrary = (place?: Place): place is Place => Boolean(place && nodes.has(`book:${place.bookId}`))

  for (const book of books) node({ id: `book:${book.id}`, kind: 'book', label: book.title, open: { place: { bookId: book.id, page: 1 } } })
  const steps = path?.steps ?? []
  for (const step of steps) {
    const { place } = step
    node({ id: `step:${step.id}`, kind: 'step', label: step.title, state: step.done ? 'done' : 'open',
      open: inLibrary(place) ? { place: { bookId: place.bookId, page: place.page, ...(place.quote ? { quote: place.quote } : {}) } } : {} })
  }

  // Terms: the saved ones, and the ones a step names that nobody saved yet.
  const all = [...terms]
  const saved = new Set(terms.map((t) => termKey(t.term)))
  for (const step of steps) for (const term of step.terms) if (term.trim() && !saved.has(termKey(term))) { saved.add(termKey(term)); all.push({ term, meaning: '', state: 'new' }) }
  const byKey = new Map<string, string>()
  for (const term of withReading(all, path)) {
    const key = termKey(term.term)
    if (byKey.has(key)) continue
    const id = `term:${term.term}`
    const place = inLibrary(term.place) ? term.place : places?.get(key)
    byKey.set(key, id)
    node({ id, kind: 'term', label: term.term, state: term.state, open: place ? { place } : {} })
    if (place) link(id, `book:${place.bookId}`, 'teaches')
  }
  for (const note of notes) node({ id: `note:${note.path}`, kind: 'note', label: note.title, open: { note: note.path } })

  steps.forEach((step, i) => {
    const id = `step:${step.id}`
    const next = steps[i + 1]
    if (next) link(id, `step:${next.id}`, 'next')
    if (step.place) link(id, `book:${step.place.bookId}`, 'source')
    for (const term of step.terms) link(id, byKey.get(termKey(term)), 'link')
  })

  // What a [[name]] means: a note by path, file name or title, else a term, a step or a book.
  const names = new Map<string, string>()
  const name = (text: string, id: string): void => { const key = squash(text); if (key && !names.has(key)) names.set(key, id) }
  for (const note of notes) name(note.path.replace(/^notes\//, '').replace(/\.md$/i, ''), `note:${note.path}`)
  for (const note of notes) name(note.path.split('/').at(-1)!.replace(/\.md$/i, ''), `note:${note.path}`)
  for (const note of notes) name(note.title, `note:${note.path}`)
  for (const id of byKey.values()) name(id.slice(5), id)
  for (const step of steps) name(step.title, `step:${step.id}`)
  for (const book of books) name(book.title, `book:${book.id}`)

  const mentioned = mentionsOf([...byKey.keys()])
  for (const note of notes) {
    const id = `note:${note.path}`
    const links = linksOf(note.text)
    for (const target of links.names) link(id, names.get(squash(target.replace(/\.md$/i, ''))) ?? byKey.get(termKey(target)), 'link')
    for (const place of links.places) link(id, `book:${place.bookId}`, 'source')
    for (const file of links.files) {
      const target = within(note.path, file)
      if (target?.startsWith('project/') && !nodes.has(`file:${target}`)) node({ id: `file:${target}`, kind: 'file', label: target.split('/').at(-1)!, open: { note: target } })
      if (target) link(id, nodes.has(`file:${target}`) ? `file:${target}` : `note:${target}`, 'link')
    }
    for (const key of mentioned(visible(note.text))) link(id, byKey.get(key), 'link')
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] }
}

/** A path written in a note, seen from the workspace. null when it leaves the workspace. */
export function within(note: string, link: string): string | null {
  const parts = note.split('/').slice(0, -1)
  for (const part of link.split(/[\\/]/)) {
    if (!part || part === '.') continue
    if (part !== '..') parts.push(part)
    else if (parts.pop() === undefined) return null
  }
  return parts.join('/') || null
}
/** Finds which of many terms a text mentions, in one pass over its words. The longest term at a place wins. */
export function mentionsOf(keys: string[]): (text: string) => Set<string> {
  const first = new Map<string, { longest: number; keys: Set<string> }>() // by the first word
  for (const key of keys) {
    const words = key.split(' ')
    if (words.length === 1 && key.length < 3 && !/\p{Script=Han}/u.test(key)) continue // "k" and "pi" are everywhere
    if (words.length > 12) continue // that is a sentence
    const own = first.get(words[0]!) ?? { longest: 0, keys: new Set() }
    own.keys.add(key); own.longest = Math.max(own.longest, words.length)
    first.set(words[0]!, own)
  }
  return (text) => {
    const found = new Set<string>()
    const words = stems(text)
    for (let i = 0; i < words.length; i++) {
      const own = first.get(words[i]!)
      for (let n = own?.longest ?? 0; n > 0; n--) {
        const key = words.slice(i, i + n).join(' ')
        if (own!.keys.has(key)) { found.add(key); i += n - 1; break }
      }
    }
    return found
  }
}
