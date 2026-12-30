// Finds the page that teaches a term. First the index proposes pages, then the structure of each page decides:
// a heading counts most, then a named definition, then "is called", then a heading some pages earlier.
import type { DatabaseSync } from 'node:sqlite'
import type { Hit } from '@shared/api'
import { HANDOUT } from './structure'
import { isStop, phraseOf, plain, SAME, squash, stems } from './words'

export type Wanted = Map<string, number> // stemmed phrase: weight
/** Every phrase to look for. The first query is the term itself; the others are more ways to say it. */
export function wantedOf(queries: string[], same: string[][] = SAME, learned: [string, string][] = []): Wanted {
  const wanted: Wanted = new Map()
  const add = (phrase: string, weight: number): void => { if (phrase) wanted.set(phrase, Math.max(wanted.get(phrase) ?? 0, weight)) }
  queries.forEach((query, number) => {
    const weight = number ? 0.6 : 1
    for (const part of query.split(/[()]/)) { // "linear quadratic regulator (LQR)" holds two names
      const phrase = phraseOf(part)
      if (!phrase) continue
      add(phrase, weight)
      const others = (names: string[], share: number): void => {
        const forms = names.map((name) => stems(name).join(' '))
        const used = forms.filter((n) => ` ${phrase} `.includes(` ${n} `)).sort((a, b) => b.length - a.length)[0]
        if (used) for (const name of forms) add(` ${phrase} `.replace(` ${used} `, ` ${name} `).trim(), weight * share)
      }
      for (const names of same) others(names, 1)
      for (const names of learned) others([names[0], phraseOf(names[1])], 0.8) // read from the books, so a little less sure
    }
  })
  return wanted
}

const titles = new Map<string, Set<string>>() // titles come back in every search
/** 1 if the title is just this phrase, less if it says more, 0 if one of the words is missing. */
function covers(words: string[], title: string): number {
  if (!title) return 0
  let have = titles.get(title)
  if (!have) {
    have = new Set(stems(title).filter((w) => !isStop(w) && !/^\p{N}+$/u.test(w)))
    if (titles.size > 20_000) titles.clear()
    titles.set(title, have)
  }
  return have.size && words.every((w) => have.has(w)) ? Math.sqrt(new Set(words).size / have.size) : 0
}
export interface Judged { heads: string; names: string; chapter: string; section: string; age: number; teach: string }
/** How strongly the page's own structure says that it teaches one of the phrases. */
export function score(page: Judged, wanted: Wanted): number {
  let head = 0; let name = 0; let place = 0; let defines = 0
  const text = ` ${page.teach} `
  const heads = page.heads.split('\n'); const names = page.names.split('\n')
  for (const [phrase, weight] of wanted) {
    const words = phrase.split(' ')
    for (const title of heads) head = Math.max(head, weight * covers(words, title))
    for (const title of names) name = Math.max(name, weight * covers(words, title))
    place = Math.max(place, (weight * covers(words, page.section)) / Math.sqrt(1 + page.age), (weight * covers(words, page.chapter)) / 2)
    if (weight > defines && text.includes(` ${phrase} `)) {
      const [named, is] = definition(phrase)
      if (named.test(text)) defines = weight
      else if (is.test(text)) defines = Math.max(defines, 0.6 * weight)
    }
  }
  return head + 0.6 * name + 0.25 * place + 0.5 * defines
}
const definitions = new Map<string, [RegExp, RegExp]>()
/** "is called X" and "X is defined as"; and the weaker "the settling time Ts is the time that". */
function definition(phrase: string): [RegExp, RegExp] { // phrase holds only letters, digits and spaces, all stemmed
  let found = definitions.get(phrase)
  if (!found) {
    const word = '(?: [\\p{L}\\p{N}]+)'
    found = [new RegExp(` (?:call|said to be|defin|refer to|known as|introduc|heisst|nennt|bezeichnet|appell|llama)${word}{0,3} ${phrase} `
      + `| ${phrase}${word}{0,2} (?:is defin|refer to|mean|is call|consist of|replac|problem consist|ist defini|bezeichnet|est defini|es defini)`, 'u'),
      new RegExp(` (?:a|an|th) ${phrase}(?: \\p{L}{1,2}){0,2} (?:is|ar) (?:a|an|th|any) `, 'u')]
    if (definitions.size > 2000) definitions.clear()
    definitions.set(phrase, found)
  }
  return found
}

interface Row extends Judged { id: number; book: string; page: number; part: number; text: string; pages: number; title: string }
/** A short handout named after the topic, or kept in a folder named after it, is probably about it. */
function filedUnder(row: { page: number; pages: number }, where: string, phrases: string[]): number {
  if (row.pages > HANDOUT) return 0
  const best = Math.max(0, ...phrases.flatMap((p) => where.split('\n').map((name) => (name.includes(p) ? covers(phraseOf(p).split(' '), name) : 0))))
  return best * (row.page === 1 ? 0.6 : 0.3)
}
/** The part of the page around the best match, cut between words. */
export function passage(text: string, phrases: string[], size: number): string {
  if (text.length <= size) return text
  const low = plain(text)
  const spots = phrases.map((p) => low.indexOf(p)).filter((at) => at >= 0)
  let start = Math.min(Math.max((spots[0] ?? 0) - Math.round(size / 7), 0), text.length - size)
  if (start) start = text.indexOf(' ', start) + 1 || start
  const cut = text.slice(start, start + size)
  const end = start + size < text.length ? Math.max(cut.lastIndexOf(' '), size / 2) : cut.length
  return (start ? '… ' : '') + cut.slice(0, end).trim() + (start + end < text.length ? ' …' : '')
}
/** The words to show on the page: its heading when that is the match, else the first line with the phrase. */
export function quoteOf(row: { text: string; heads: string }, wanted: Wanted): string | undefined {
  const phrases = [...wanted].sort((a, b) => b[1] - a[1]).map(([phrase]) => phrase)
  const heads = row.heads.split('\n').filter(Boolean)
  const lines = row.text.split('\n')
  const holds = (text: string, phrase: string): boolean => ` ${stems(text).join(' ')} `.includes(` ${phrase} `)
  for (const phrase of phrases) {
    const head = heads.find((h) => covers(phrase.split(' '), h))
    if (head && lines.some((line) => line.includes(head))) return head
  }
  for (const phrase of phrases) for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!; const next = lines[i + 1]
    if (holds(line, phrase)) return sentence(line, (s) => holds(s, phrase))
    if (next && holds(`${line} ${next}`, phrase) && !holds(next, phrase)) return `${line} ${next}`.slice(0, 240)
  }
  return undefined
}
/** A paragraph of an EPUB is one long line; show the sentence. */
function sentence(line: string, holds: (text: string) => boolean): string {
  if (line.length <= 200) return line
  return (line.match(/[^.!?]+[.!?]*\s*/g)?.find(holds) ?? line).trim().slice(0, 240)
}

const TEACHES = 0.3 // at least "the X is a", or a longer heading with all the words
export interface SearchOptions { bookId?: string; limit?: number; perBook?: number; size?: number; same?: string[][] }
/** where: for each book, the folder and file names it is kept under, one on a line. Only these books are searched. */
export function searchBooks(db: DatabaseSync, where: Map<string, string>, queries: string[], options: SearchOptions = {}): Hit[] {
  const { bookId, size = 600 } = options
  const limit = Math.min(Math.max(1, options.limit ?? 12), 100)
  const perBook = bookId ? limit : options.perBook ?? Math.max(3, Math.ceil(limit / Math.min(4, where.size || 1)))
  queries = queries.map((q) => q.slice(0, 300)).filter((q) => q.trim()).slice(0, 12)
  const phrases = queries.map(squash).filter(Boolean)
  const wanted = wantedOf(queries, options.same, learnedFor(db, queries))
  if (!wanted.size) return []

  const found = new Map<number, number>()
  const match = db.prepare(bookId ? 'select w.rowid id from words w join pages p on p.id=w.rowid where words match ? and p.book=? order by bm25(words, 6, 1, 0.3) limit 100'
    : 'select rowid id from words where words match ? order by bm25(words, 6, 1, 0.3) limit 100')
  const look = (expression: string, value: number): void => {
    const rows = (bookId ? match.all(expression, bookId) : match.all(expression)) as { id: number }[]
    rows.forEach((row, rank) => found.set(row.id, (found.get(row.id) ?? 0) + value / (rank + 3)))
  }
  const attempts = (columns: string, share: number): void => {
    for (const [phrase, weight] of wanted) {
      const words = phrase.split(' ')
      const useful = words.filter((w) => w.length > 1 || /\P{ASCII}/u.test(w))
      if (words.length > 2) for (let i = 0; i + 1 < words.length; i++) useful.push(`${words[i]} ${words[i + 1]}`)
      look(`${columns}"${phrase}"`, 2 * weight * share)
      if (words.length > 1 && useful.length) look(`${columns}(${useful.map((w) => `"${w}"`).join(' OR ')})`, weight * share)
    }
  }
  attempts('{heads teach} : ', 1)
  if (found.size < limit) attempts('rest : ', 0.1) // exercises, notes and lists: better than nothing
  if (found.size < limit) { // still typing: the last word may not be complete
    const last = plain(queries[0]!).match(/[\p{L}\p{N}]+$/u)?.[0]
    if (last && last.length > 2) look(`"${last}" *`, 0.5)
  }
  const ids = [...found].sort((a, b) => b[1] - a[1]).slice(0, 120).map(([id]) => id)
  // A handout can be about a topic without printing its usual name, so also look at how it is filed.
  const filed = db.prepare('select p.id from pages p join books b on b.id=p.book where p.page=1 and p.part=0 and p.book=? and b.pages<=?')
  for (const [id, name] of where) {
    if ((bookId && id !== bookId) || !phrases.some((p) => name.includes(p))) continue
    const row = filed.get(id, HANDOUT) as { id: number } | undefined
    if (row && !ids.includes(row.id)) ids.push(row.id)
  }
  const get = db.prepare('select p.*, b.pages, b.title from pages p join books b on b.id=p.book where p.id=?')
  const rows = ids.map((id) => get.get(id) as unknown as Row).filter((row) => row && where.has(row.book))
  const ranked = rows.map((row) => { const own = score(row, wanted); return { row, own, total: (found.get(row.id) ?? 0) + own + filedUnder(row, where.get(row.book)!, phrases) } })
    .sort((a, b) => b.total - a.total || a.row.id - b.row.id)
  const used = new Map<string, number>()
  const hits: Hit[] = []
  for (const { row, own } of ranked) {
    if (hits.length >= limit) break
    if ((used.get(row.book) ?? 0) >= perBook) continue
    used.set(row.book, (used.get(row.book) ?? 0) + 1)
    const heads = row.heads.split('\n').filter(Boolean)
    const section = [...new Set([row.chapter, heads.at(-1) ?? row.section])].filter(Boolean).join(' > ')
    const quote = quoteOf(row, wanted)
    hits.push({ bookId: row.book, page: row.page, ...(quote ? { quote } : {}), bookTitle: row.title, ...(section ? { section } : {}),
      text: passage(row.text, quote ? [plain(quote), ...phrases] : phrases, size), teaches: own >= TEACHES })
  }
  return hits
}

/** Short names the books explain, for the words in this search. A short name with many meanings keeps the two usual ones. */
function learnedFor(db: DatabaseSync, queries: string[]): [string, string][] {
  const out: [string, string][] = []
  const byShort = db.prepare('select long, sum(times) n from acronyms where short=? group by long order by n desc limit 2')
  for (const word of new Set(queries.flatMap((q) => squash(q).split(' ')))) for (const row of byShort.all(word) as { long: string }[]) out.push([word, row.long])
  const byLong = db.prepare('select short, sum(times) n from acronyms where long=? group by short order by n desc limit 1')
  for (const query of queries) {
    const words = squash(query).split(' ').slice(0, 14)
    for (let from = 0; from < words.length; from++) for (let to = from + 2; to <= Math.min(words.length, from + 8); to++) {
      const long = words.slice(from, to).join(' ')
      for (const row of byLong.all(long) as { short: string }[]) out.push([row.short, long])
    }
  }
  return out
}
