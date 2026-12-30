// Finding words in the text of a page. The text of a book and the words somebody looks for are never quite the same:
// lines break, words are hyphenated, "fi" is one glyph, quotes are curly. Both sides are folded before they are compared.

/** Folded text, and for each of its characters where it came from in the original. */
export interface Folded { text: string; from: Int32Array }
export type Span = [start: number, end: number] // in the original text

const HYPHEN = /[-\u2010\u2011\u00ad]/
const DASH = /[\u2012-\u2015\u2212]/
const INVISIBLE = /[\u0000\u200b-\u200f\u2060\ufeff]/
const LOOSE_ACCENT = /[\u00a8\u00af\u00b4\u00b8\u02c6-\u02c7\u02d8-\u02dd]/ // old PDFs print an accent as a character of its own
const LETTER = /\p{L}/u
const QUOTES: Record<string, string> = { '\u2018': "'", '\u2019': "'", '\u201a': "'", '\u201b': "'", '\u201c': '"', '\u201d': '"', '\u201e': '"', '\u00ab': '"', '\u00bb': '"' }

/** `tight` also drops every space and hyphen, for quotes that were copied by a program with its own idea of spacing. */
export function fold(raw: string, tight = false): Folded {
  const out: string[] = []
  const from: number[] = []
  const put = (text: string, at: number) => { for (const c of text) for (let i = 0; i < c.length; i++) { out.push(c[i]!); from.push(at) } }
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    const c = raw[i]!
    if ((code >= 97 && code <= 122) || (code >= 48 && code <= 57)) { out.push(c); from.push(i); continue }
    if (code >= 65 && code <= 90) { out.push(String.fromCharCode(code + 32)); from.push(i); continue }
    if (/\s/.test(c)) { if (!tight && out.length && out[out.length - 1] !== ' ') { out.push(' '); from.push(i) } continue }
    if (HYPHEN.test(c)) {
      if (tight) continue
      // "feed-back" and "feed-<new line>back" are the same word.
      const rest = /^[^\S\n]*(?:\n\s*)?/.exec(raw.slice(i + 1, i + 40))![0]
      const next = raw[i + 1 + rest.length]
      const joined = out.length > 0 && LETTER.test(out[out.length - 1]!) && next !== undefined && LETTER.test(next)
      if (joined && (rest === '' || rest.includes('\n'))) i += rest.length
      else if (c !== '\u00ad') put('-', i)
      continue
    }
    if (DASH.test(c)) { if (!tight) put('-', i); continue }
    if (INVISIBLE.test(c) || LOOSE_ACCENT.test(c)) continue
    if (QUOTES[c]) { put(QUOTES[c], i); continue }
    const whole = String.fromCodePoint(raw.codePointAt(i)!)
    put(whole.normalize('NFKD').replace(/[\p{M}\s]/gu, '').toLowerCase(), i)
    i += whole.length - 1
  }
  return { text: out.join(''), from: Int32Array.from(from) }
}

function span(raw: string, page: Folded, at: number, length: number): Span {
  const last = page.from[at + length - 1]!
  return [page.from[at]!, last + (raw.codePointAt(last)! > 0xffff ? 2 : 1)]
}
export function findAll(raw: string, page: Folded, query: string): Span[] {
  const words = fold(query).text.trim()
  const found: Span[] = []
  if (!words) return found
  for (let at = page.text.indexOf(words); at >= 0; at = page.text.indexOf(words, at + words.length)) found.push(span(raw, page, at, words.length))
  return found
}

const ENOUGH = 24 // letters that must agree before part of a quote counts as found
/** Where a quote stands on a page. A quote that runs over the edge of the page, or was shortened, is found by its longest part. */
export function findQuote(raw: string, quote: string): Span | null {
  const [exact] = findAll(raw, fold(raw), quote)
  if (exact) return exact
  const page = fold(raw, true)
  let best: Span | null = null
  let most = 0
  for (const part of quote.split(/\u2026|\.{3}|\[\.\.\.\]/)) {
    const words = fold(part, true).text
    if (!words) continue
    const whole = page.text.indexOf(words)
    if (whole >= 0) { if (words.length > most) { best = span(raw, page, whole, words.length); most = words.length } continue }
    for (const cut of [(n: number) => words.slice(0, n), (n: number) => words.slice(-n)]) {
      let low = 0
      let high = words.length
      while (low < high) { const middle = (low + high + 1) >> 1; if (page.text.includes(cut(middle))) low = middle; else high = middle - 1 }
      if (low >= ENOUGH && low > most) { best = span(raw, page, page.text.indexOf(cut(low)), low); most = low }
    }
  }
  return best
}

/** Selected text as one would type it: lines joined, hyphenated words whole, ligatures as letters. */
export const tidy = (text: string): string => text
  .replace(/\u0000/g, '').replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC'))
  .replace(/(\p{L})[-\u2010\u00ad][^\S\n]*\n\s*(?=\p{Ll})/gu, '$1').replace(/\u00ad/g, '')
  .replace(/\s+/g, ' ').trim()

/** Cuts at the end of a word. */
export function shorten(text: string, limit: number): string {
  if (text.length <= limit) return text
  const cut = text.slice(0, limit + 1)
  const space = cut.lastIndexOf(' ')
  return cut.slice(0, space > limit * 0.6 ? space : limit).trimEnd()
}
