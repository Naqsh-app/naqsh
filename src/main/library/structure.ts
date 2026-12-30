// Finds out what a page does. A page that teaches a term prints it in a heading, names a definition after it or
// says "is called"; most pages only mention it. So for every page we keep its headings, the section it belongs to
// and the text that teaches. Exercises, notes, references, contents and index pages are kept apart ("rest").
// This works on plain lines of text, for any subject. The size of the letters helps when it is known.
import type { Section } from '@shared/api'
import { acronyms, squash, stems, unbroken } from './words'

export interface Line { text: string; size: number } // size of the letters, 0 when unknown
export interface PageText { // one row of the index
  page: number
  part: number // EPUB sections are long, so they are indexed in parts
  text: string
  heads: string[]
  names: string[]
  chapter: string
  section: string
  age: number // how many pages ago the section began
  teach: string // stemmed words that teach
  rest: string // stemmed words of exercises, lists and so on
}
export const HANDOUT = 40 // a PDF with at most this many pages is about one topic; a longer one is a book

const SIDE = new Set(`exercise exercises|practice exercises|practice exercise|practice problems|problems|problem set|self check|notes|endnotes|footnotes
references|bibliography|index|subject index|author index|name index|preface|foreword|acknowledgments|acknowledgements|contents|table of contents
exercise|exercises|homework|review questions|review exercises|questions|discussion questions|check your understanding|answers|answer key|solutions
selected answers|answers to selected exercises|further reading|suggested reading|recommended reading|works cited|about the author|copyright|credits
list of figures|list of tables|dedication|ubungen|aufgaben|losungen|literatur|literaturverzeichnis|stichwortverzeichnis|sachverzeichnis|vorwort
inhaltsverzeichnis|inhalt|exercices|solutions des exercices|bibliographie|table des matieres|avant propos|remerciements|ejercicios|problemas
bibliografia|referencias|indice|prologo|esercizi|exercicios|参考文献|目录|目次|索引|练习|习题`.split(/[|\n]/))
/** Headings such as "Exercises" or "References": what follows does not teach. */
export const isSide = (title: string): boolean => { const flat = squash(title); return SIDE.has(flat) || / (?:exercises|problems|references)$/.test(flat) }

const ITEM = /^(?:theorem|definition|lemma|proposition|corollary|example|exercise|property|figure|fig|table|remark|note|hint|attention|proof|step|solution|answer|claim|case|notation|matlab|listing|equation|box|abbildung|tabelle|beispiel|satz)s?\b/i
const NUMBER = /^(?:lecture|chapter|section|appendix|unit|lesson|module|part|kapitel|chapitre|cap[ií]tulo)?\s*(?:[A-Z]\.)?\d+(?:\.\d+)*[.:]?\s+/i
const CHAPTER = /^(\d[\d.]* )?((?:chapter|lecture|unit|lesson|module|kapitel|chapitre|cap[ií]tulo) \d+)(?![\p{L}\d])[^\p{L}\d]*(.{0,60})$/iu
const CHAPTER_WORD = /^(?:chapter|lecture|section|appendix|unit|lesson|module|part|kapitel|chapitre|cap[ií]tulo)$/i
const titleCase = (least: number): string => `(?:(?:\\p{Lu}[\\p{Ll}’']+(?:-[\\p{Ll}’']+)*|\\p{Lu}{2,}|and|of|the|with|for|in|to|a|by|under|versus)(?:[ —-]+|$|(?=:))){${least},10}`
// Names inside the text: "Theorem 12.8 (Eigenvalue assignment)", "Disturbance rejection. Suppose that",
// "Observer Design:", "Careful: the three classes".
const NAMED = /^(?:theorem|definition|lemma|proposition|corollary|example|remark|box|satz|théorème|teorema)\s*[A-Z]?[\d.]*\s*\(((?:[^()]|\([^()]*\)){3,100})/i
const RUN_IN = new RegExp(`^(?:(\\p{Lu}[\\p{L}\\d_-]+(?: [\\p{L}\\d_-]+){0,4})\\. +[\\p{Lu}(]|(${titleCase(1)}):$|(${titleCase(3)})$|(\\p{Lu}\\p{Ll}+(?: \\p{Ll}+){0,3}: [^.:=]{4,70})$)`, 'u')
const NUMBERED = /^(?:[A-Z]\.|\d+\.)\d+(?:\.\d+)*\.?\s+\p{Lu}/u

const isUpper = (text: string): boolean => /\p{Lu}/u.test(text) && !/\p{Ll}/u.test(text)
/** A heading without its number, and without the page number that a contents page adds. */
const bareOf = (line: string): string => line.replace(NUMBER, '').replace(/[ .]*\s\d+$/, '').trim()

const CONTENTS = /contents|inhalt|table des mati|sommaire|contenido|[ií]ndice|目录|目次/i
const isContents = (lines: string[]): boolean =>
  CONTENTS.test(lines.slice(0, 4).join(' ')) && lines.filter((x) => /(?:^|\s)[\divx]+$/.test(x)).length >= 8
/** Most lines end in a page number: an index, or a contents page without its title. */
const isIndex = (lines: string[]): boolean =>
  lines.length >= 20 && lines.filter((x) => /[\p{Ll})][ ,.]+\d{1,3}(?:[,–-] ?\d{1,3})*$/u.test(x)).length > 0.5 * lines.length

/** Where exercises begin on a page that has no heading for them: two or more lines such as "2.4 (Motor)". */
function exercisesFrom(lines: string[]): number {
  const at = lines.flatMap((x, i) => (/^(?:\d+\.\d+ \(|(?:Exercise|Problem|Question|Aufgabe|Exercice|Ejercicio) \d)/.test(x) ? [i] : []))
  return at.length >= 2 ? at[0]! : lines.length
}

/** The titles on the contents pages, and whether each is printed with a number such as 12.5. */
function contentsOf(pages: string[][]): Map<string, boolean> {
  let printed = pages.slice(0, 30).filter(isContents).flat()
  const numbered = (line: string): boolean => /^\d+\.\d/.test(line)
  if (printed.filter(numbered).length > 9) printed = printed.filter((line) => /^\d/.test(line)) // then every real title has a number
  const titles = new Map<string, boolean>()
  for (const line of printed) {
    const flat = squash(bareOf(line))
    if (flat.length > 3 && flat.length < 90 && /\p{L}{4}/u.test(flat) && !SIDE.has(flat)) titles.set(flat, (titles.get(flat) ?? true) && numbered(line))
  }
  return titles
}

/** The running head at the top of a page: how many lines, its title, and the chapter it names. */
function runningHead(lines: string[], titles: Map<string, boolean>): { count: number; title: string; chapter: string } {
  let count = 0; let title = ''; let chapter = ''; let number = false
  for (const line of lines.slice(0, 4)) {
    const named = CHAPTER.exec(line)
    if (/^(?:[\divxlc.]{1,7}|\w{1,3}[-–]\d{1,3})$/.test(line)) number = true
    else if (named && !chapter) { number ||= Boolean(named[1]); chapter = named[2]!.toLowerCase(); title ||= named[3]! }
    else if (!title && line.length < 70 && (titles.has(squash(line)) || (isUpper(line) && line.length > 3))) title = line
    else break
    count++
  }
  return number ? { count, title, chapter } : { count: 0, title: '', chapter }
}

/** Puts a title that is printed on two lines back on one. */
function joinTitles(lines: Line[], titles: Map<string, boolean>): Line[] {
  const joined: Line[] = []
  for (const line of lines) {
    const last = joined.at(-1)
    if (last && squash(line.text) && titles.has(squash(`${bareOf(last.text)} ${line.text}`))) joined[joined.length - 1] = { ...last, text: `${last.text} ${line.text}` }
    else joined.push(line)
  }
  return joined
}

/** The size of ordinary text, and from which size a line stands out. Infinity when sizes say nothing (scans, slides). */
function headingSize(pages: Line[][]): number {
  const letters = new Map<number, number>()
  let all = 0
  for (const line of pages.flat()) if (line.size) { const size = Math.round(line.size * 2) / 2; letters.set(size, (letters.get(size) ?? 0) + line.text.length); all += line.text.length }
  const body = [...letters].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (!body) return Infinity
  const from = body * 1.17
  const large = [...letters].filter(([size]) => size >= from).map(([, count]) => count).sort((a, b) => b - a)
  const sum = large.reduce((a, b) => a + b, 0)
  // A typeset book uses a few sizes for its titles. In a scan every line has its own size.
  return sum > 0.12 * all || large.slice(0, 4).reduce((a, b) => a + b, 0) < 0.75 * sum ? Infinity : from
}

/** The heading printed on this line, or "". Titles from the contents page are trusted most. */
function headingOf(line: Line, o: { titles: Map<string, boolean>; top: boolean; inList: boolean; plainNumbers: boolean; large: number }): string {
  const { text } = line
  if (text.length > 100 || !/^[\p{L}\p{N}§]/u.test(text)) return ''
  const bare = bareOf(text)
  const flat = squash(bare)
  const dotted = NUMBERED.test(text)
  const large = line.size >= o.large
  if (SIDE.has(flat) && (dotted || large || isUpper(text) || /^\d/.test(text))) return bare
  if (o.inList && !dotted) return ''
  if (o.titles.has(flat) && /^[^\p{Ll}]/u.test(bare) && (dotted || o.top || large || !o.titles.get(flat))) return bare
  const looksRight = flat.split(' ').length <= 12 && !text.includes('=') && !/[.,;]$/.test(text)
  if (!looksRight || ITEM.test(bare) || CHAPTER_WORD.test(bare) || CHAPTER.exec(text)?.[3] === '') return ''
  if (dotted || (o.plainNumbers && /^\d+\.\s+\p{Lu}/u.test(text))) return bare
  // Large letters: a title, unless it is a formula or a lone word fragment.
  return large && /^\p{L}/u.test(bare) && !/^\p{Ll}/u.test(bare) && (bare.match(/\p{L}/gu)?.length ?? 0) > 0.7 * bare.replace(/\s/g, '').length && /\p{L}{4}|\p{Script=Han}{2}/u.test(bare) ? bare : ''
}

/** "LECTURE" and "12" printed under each other are one line that begins a chapter. */
function joinChapter(lines: Line[]): Line[] {
  const at = lines.findIndex((line, i) => i < 6 && CHAPTER_WORD.test(line.text) && /^\d{1,3}$/.test(lines[i + 1]?.text ?? ''))
  if (at < 0) return lines
  return [...lines.slice(0, at), { ...lines[at]!, text: `${lines[at]!.text} ${lines[at + 1]!.text}` }, ...lines.slice(at + 2)]
}

export type Marks = Map<number, string[]> // bookmarks of a PDF by page. "" for one that says nothing, such as "Chapter 3"
export interface Structure { pages: PageText[]; sections: Section[]; acronyms: [string, string][] }

/** Reads the pages of one PDF in order. */
export function structure(input: (Line[] | string)[], marks: Marks = new Map()): Structure {
  const pages = input.map((page) => (typeof page === 'string' ? page.split('\n').map((text) => ({ text, size: 0 })) : page)
    .map((line) => ({ ...line, text: line.text.trim() })).filter((line) => line.text)).map(joinChapter)
  const plainPages = pages.map((lines) => lines.map((line) => line.text))
  const titles = contentsOf(plainPages)
  const large = headingSize(pages)
  let chapter = ''; let chapterTitle = ''; let section = ''; let age = 0; let teaching = true
  let seen = new Set<string>() // titles of this chapter so far: a running head repeats them
  const result: PageText[] = []
  const sections: Section[] = []
  const known: [string, string][] = []
  pages.forEach((printed, index) => {
    const number = index + 1
    const text = plainPages[index]!.join('\n')
    const page: PageText = { page: number, part: 0, text, heads: (marks.get(number) ?? []).filter(Boolean), names: [], chapter: '', section: '', age: 0, teach: '', rest: '' }
    result.push(page)
    if (!printed.length) return
    if (isContents(plainPages[index]!) || isIndex(plainPages[index]!)) { page.rest = stems(text).join(' '); page.heads = []; return }
    const { count: skip, title: running, chapter: named } = runningHead(plainPages[index]!, titles)
    const opening = Boolean(named) && named !== chapter
    if (opening) { chapter = named; chapterTitle = ''; teaching = true; seen = new Set() } // exercises and notes end with their chapter
    const flat = squash(bareOf(running))
    if (flat && !named && !SIDE.has(flat) && flat !== squash(bareOf(chapterTitle)) && !seen.has(flat) && (isUpper(running) || titles.has(flat))) {
      teaching = true; section = running; age = 0 // the running head changed: something new begins here
      page.heads.push(running); seen.add(flat)
    }
    if (running && (named || isUpper(running)) && !/^\d+\.\d/.test(running)) chapterTitle = bareOf(running) || running // 7.2 is a section
    const marked = marks.get(number)
    if (marked) { section = marked.at(-1)!; teaching = !isSide(section); age = 0; for (const mark of marked) seen.add(squash(bareOf(mark))) }
    if (teaching) page.section = section
    page.age = age

    const lines = joinTitles(printed, titles)
    const listed = lines.map((x) => /^\d+\. /.test(x.text))
    const exercises = exercisesFrom(lines.map((x) => x.text))
    const teach: string[] = []; const rest: string[] = []
    lines.forEach((line, i) => {
      if (i < skip) return
      if (i >= exercises) { rest.push(line.text); return }
      if (i < 4 && !opening && squash(line.text) === squash(chapterTitle)) return
      const heading = headingOf(line, { titles, top: i < 4, inList: Boolean(listed[i] && (listed[i - 1] || listed[i + 1])), plainNumbers: !titles.size && !marks.size, large })
      if (heading && i < 4 && seen.has(squash(heading)) && !isSide(heading)) return // the running head again
      if (heading) {
        teaching = !isSide(heading)
        if (sections.at(-1)?.title !== line.text) sections.push({ title: line.text, page: number, level: levelOf(line.text) })
      }
      if (heading && teaching) {
        section = heading; age = 0; chapterTitle ||= heading
        page.heads.push(heading); seen.add(squash(heading))
      } else if (teaching) {
        const match = NAMED.exec(line.text) ?? RUN_IN.exec(line.text)
        const name = match?.slice(1).find(Boolean) ?? ''
        if (name && !ITEM.test(name)) page.names.push(name)
      }
      ;(teaching ? teach : rest).push(line.text)
    })
    if (number === 1 && pages.length <= HANDOUT && teach.length) {
      const first = printed.slice(0, 8).filter((line) => CHAPTER.exec(line.text)?.[3] !== '')
      const top = first.reduce((best, line) => (line.size > best.size * 1.1 && /\p{L}{4}/u.test(line.text) ? line : best), first[0] ?? printed[0]!)
      chapterTitle = top.text.slice(0, 100)
      page.heads.unshift(chapterTitle)
    }
    page.chapter = chapterTitle
    page.heads = [...new Map(page.heads.map((head) => [squash(bareOf(head)), head])).values()]
    age++
    page.teach = stems(unbroken(teach)).join(' ')
    page.rest = stems(unbroken(rest)).join(' ')
    known.push(...acronyms(text.replace(/\n/g, ' ')))
    // A page with a title and no text (a part of a book begins) does not teach yet.
    if (text.length <= 80) { page.rest = [page.teach, page.rest].join(' ').trim(); page.teach = ''; page.heads = []; page.names = [] }
  })
  return { pages: result, sections: tidy(sections), acronyms: known }
}
const levelOf = (title: string): number => { const number = /^(?:[A-Z]\.)?\d+(?:\.\d+)*/.exec(title)?.[0]; return number ? number.split('.').length : 1 }
/** A title that comes back on many pages is a running head, not a section. */
function tidy(sections: Section[]): Section[] {
  const count = new Map<string, number>()
  for (const s of sections) count.set(squash(s.title), (count.get(squash(s.title)) ?? 0) + 1)
  return sections.filter((s) => count.get(squash(s.title))! <= 3 || isSide(s.title))
}

/** PDF page minus the number printed on the page, when most pages agree. null when they do not. */
export function pageOffset(texts: string[]): number | null {
  const votes = new Map<number, number>()
  texts.forEach((text, index) => {
    const lines = text.split('\n').map((x) => x.trim()).filter(Boolean)
    const printed = new Set([...lines.slice(0, 3), ...lines.slice(-3)].flatMap((line) =>
      [/^(\d{1,4})\b(?![.-]\d)/.exec(line)?.[1], /(?<![\d.-])\b(\d{1,4})$/.exec(line)?.[1]].flatMap((n) => (n ? [Number(n)] : []))))
    for (const n of printed) votes.set(index + 1 - n, (votes.get(index + 1 - n) ?? 0) + 1)
  })
  const [best, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [0, 0]
  // A few pages can agree by chance. A chapter cut out of a book has a negative offset, and must be surer.
  const share = count / (texts.length || 1)
  return (texts.length > 40 && best >= 0 && best < 80 && share > 0.4) || (texts.length >= 5 && share > 0.6) ? best : null
}
