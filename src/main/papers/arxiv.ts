// Finding papers on arXiv. It needs no key, and these are its rules (info.arxiv.org/help/api/tou.html, read on 2026-12-23):
// at most one request every three seconds, one connection at a time, keep the results for a day, and never pass on the files.
// Every request of this app to arXiv takes its turn here, the downloads too.
import type { CatalogBook, Paper } from '@shared/api'
import { paperId, paperPage } from '@shared/papers'
import { entities, tags } from '../library/epub'
import { seen } from '../library/terms'
import { Problem } from '../problem'

export type Found = Omit<Paper, 'state' | 'progress'>
const API = 'https://export.arxiv.org/api/query'
const MOST = 20 // papers for one search
const LARGEST = 2_000_000 // bytes. An answer with 20 papers has about 40,000
const DAY = 86_400_000 // new papers appear once a day
const PATIENCE = 20_000 // how long a search waits while something else is on its way

const BUSY = 'arXiv allows one thing at a time, and another paper or search is still on its way. Search again in a moment.'
const ODD = 'arXiv sent an answer we cannot read. Try again in a minute.'
export const LIMITED = 'arXiv asks us to wait. Try again in a few minutes.'

// ---------- taking turns ----------
export class Turns {
  private last: Promise<unknown> = Promise.resolve()
  private free = 0 // from when the next request may begin
  private resting = 0 // until when arXiv asked us to stay away
  constructor(private readonly gap = 3000, private readonly now: () => number = Date.now) {}
  /** Runs one job after the other. patience: how long a job waits for its turn before it gives up. */
  take<T>(job: () => Promise<T>, patience?: number): Promise<T> {
    return new Promise<T>((done, fail) => {
      let gone = false
      const timer = patience === undefined ? undefined : setTimeout(() => { gone = true; fail(new Problem(BUSY)) }, patience)
      this.last = this.last.then(async () => {
        clearTimeout(timer)
        if (gone) return
        try { done(await job()) } catch (error) { fail(error) } finally { this.free = Math.max(this.free, this.now() + this.gap) }
      })
    })
  }
  /** Before every request inside a job. */
  async pace(): Promise<void> {
    if (this.now() < this.resting) throw new Problem(LIMITED)
    const wait = this.free - this.now()
    this.free = Math.max(this.free, this.now()) + this.gap
    if (wait > 0) await new Promise((next) => setTimeout(next, wait))
  }
  /** arXiv has had enough of us. Nothing is asked until then. */
  rest(seconds: number): void { this.resting = this.now() + Math.min(900, Math.max(60, seconds || 0)) * 1000 }
}
/** True when arXiv refuses because there were too many requests. */
export function refusedBy(reply: Response, turns: Turns): boolean {
  if (![403, 429, 503].includes(reply.status)) return false
  turns.rest(Number(reply.headers.get('retry-after')))
  return true
}

// ---------- the question ----------
/** Words that say nothing about the subject. arXiv would demand them all. */
const FILLER = new Set(('a an the and or not of for to in on at with without from by as into about is are be do does how what which why can could should i my me we our you your it its this that these their ' +
  'use used using make making made build building get paper papers article articles research find show give some any good best new latest recent please').split(' '))
const KINDS = [['survey', 'review', 'overview'], ['tutorial', 'introduction', 'primer']] // words for the same kind of paper
const plain = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/['’]s\b/g, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
const quoted = (words: string): string => (words.includes(' ') ? `"${words}"` : words)

/** What to ask arXiv for some plain words, in this order until it is found. title: the words may be the name of a paper. */
export function questions(query: string): { title?: string; search: string }[] {
  const text = seen(query).slice(0, 200)
  const phrases: string[] = []
  const rest = text.replace(/["“”„]([^"“”„]+)["“”„]/g, (_, phrase: string) => { phrases.push(plain(phrase)); return ' ' })
  const words = rest.replace(/\bstate[ -]of[ -]the[ -]art\b/gi, ' ').split(/\s+/).map(plain).filter(Boolean) // "self-driving" stays together
  const telling = words.filter((w) => !FILLER.has(w))
  const terms = [...new Set([...phrases.filter(Boolean), ...(telling.length || phrases.length ? telling : words)])].slice(0, 10)
  if (!terms.length) return []
  // "survey" asks for a kind of paper, and its title says so in one word or another.
  const kinds = KINDS.filter((k) => terms.some((t) => k.includes(t.replace(/s$/, '')))).flat()
  const subject = terms.filter((t) => !kinds.includes(t.replace(/s$/, '')))
  const all = (list: string[]): string => list.map((t) => `all:${quoted(t)}`).join(' AND ') // all: title, abstract, authors and comments. Words in the title count most
  const search = subject.length && kinds.length ? `${all(subject)} AND (${kinds.map((k) => `ti:${k}`).join(' OR ')})` : all(terms)
  // arXiv does not find "Attention Is All You Need" by its words. As one phrase it does.
  const whole = plain(text)
  const named = whole.split(' ').length > 2 && ((phrases.length === 1 && !telling.length) || (!phrases.length && (rest.includes(':') || telling.length < words.length) && !/^(?:how|what|which|why|can|i|my|find|show|give|some|any|make|build|get|use|using|papers?|articles?|research|good|best|new|latest|recent|please)\b/.test(whole)))
  return [...(named ? [{ title: whole, search: `ti:"${whole.split(' ').slice(0, 14).join(' ')}"` }] : []), { search }]
}

// ---------- the answer ----------
const SIGNS: Record<string, string> = { infty: '∞', times: '×', cdot: '·', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', approx: '≈', sim: '~', pm: '±', to: '→', rightarrow: '→', ell: 'ℓ', in: '∈', partial: '∂', nabla: '∇', sum: '∑', circ: '°', ldots: '...', dots: '...', log: 'log', exp: 'exp', min: 'min', max: 'max' }
const ACCENTS: Record<string, string> = { '`': '\u0300', "'": '\u0301', '^': '\u0302', '~': '\u0303', '"': '\u0308' }
/** Titles and abstracts hold formulas in LaTeX: "$H_\infty$ control" becomes "H_∞ control". Good enough to read, and it can be a file name. */
const readable = (text: string): string => text.replace(/\{?\\([`'^~"])\{?([a-z])\}?\}?/gi, (_, accent: string, letter: string) => (letter + ACCENTS[accent]!).normalize('NFC'))
  .replace(/\$([^$]{1,300})\$/g, (all, formula: string) => {
    if (/\s/.test(formula) && !/[\\^_{=]/.test(formula)) return all // "between $5 and $10"
    return formula.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '$1/$2').replace(/\\([a-z]+)(\s?)/gi, (_, name: string, space: string) => {
      const sign = SIGNS[name] ?? entities(`&${name};`) // Greek letters have the same names there
      return sign.startsWith('&') ? '' : sign + space
    }).replace(/[{}\\]/g, '')
  })
/** Text from a stranger: one line, nothing hidden, not endless. */
const clean = (text: string, most: number): string => readable(seen(text.slice(0, most * 5)).replace(/[\s\u0000-\u001f\u007f-\u009f]+/g, ' ')).trim().slice(0, most)

/** The papers in an answer of arXiv, in its order. What is not a paper is left out, and links are made from the id and never taken over. */
export function readFeed(xml: string): Found[] {
  const papers: Found[] = []
  let entry: { id: string; title: string; summary: string; published: string; comment: string; authors: string[] } | null = null
  let inside = ''
  for (const tag of tags(xml)) {
    const name = tag.name.replace(/^(?:arxiv|atom):/, '')
    if (tag.kind === 'open') {
      if (name === 'entry') entry = { id: '', title: '', summary: '', published: '', comment: '', authors: [] }
      else if (name === 'name' && !tag.empty) entry?.authors.push('')
      inside = tag.empty ? '' : name
    } else if (tag.kind === 'close') {
      inside = ''
      if (name !== 'entry' || !entry) continue
      const id = paperId(entry.id), version = /v\d{1,3}$/.exec(entry.id.trim())?.[0] ?? '', title = clean(entry.title, 300), year = Number(entry.published.trim().slice(0, 4))
      const authors = entry.authors.map((a) => clean(a, 100)).filter(Boolean).slice(0, 200)
      if (id && title && year > 1980 && year < 2200 && papers.length < MOST && !papers.some((p) => paperId(p.id) === id)) papers.push({ id: id + version, title, authors, year, link: paperPage(id),
        summary: `${/\bwithdrawn\b/i.test(entry.comment) ? 'The authors have withdrawn this paper. ' : ''}${clean(entry.summary, 5000)}` })
      entry = null
    } else if (entry) {
      if (inside === 'name') entry.authors[entry.authors.length - 1] += tag.text
      else if (inside === 'id' || inside === 'title' || inside === 'summary' || inside === 'published' || inside === 'comment') entry[inside] += tag.text
    }
  }
  return papers
}

/** As something to read that you do not have yet, for a step of the reading path. */
export const asCatalog = ({ id, title, authors, year, link }: Found): CatalogBook => ({ title, authors: authors.slice(0, 6), year, link, paperId: paperId(id)! })

// ---------- asking ----------
async function textOf(reply: Response): Promise<string> {
  const reader = reply.body?.getReader(), parts: Uint8Array[] = []
  let size = 0
  for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
    size += part.value.length
    if (size > LARGEST) { void reader?.cancel().catch(() => {}); throw new Problem(ODD) }
    parts.push(part.value)
  }
  return Buffer.concat(parts).toString('utf8')
}
export interface Arxiv {
  find(query: string): Promise<Found[]>
  paper(id: string): Promise<Found> // only inside a turn: it may have to ask
}
export function arxiv(get: typeof fetch, turns: Turns, version: string, now: () => number = Date.now): Arxiv {
  const cache = new Map<string, { at: number; papers: Promise<Found[]> }>()
  const known = new Map<string, Found>() // by id without version
  const request = async (question: Record<string, string>): Promise<Found[]> => {
    await turns.pace()
    const limit = AbortSignal.timeout(25_000)
    try {
      const reply = await get(`${API}?${new URLSearchParams({ ...question, max_results: String(MOST) })}`, { headers: { 'User-Agent': `NAQSH/${version} (desktop reading app)`, Accept: 'application/atom+xml' }, signal: limit })
      if (refusedBy(reply, turns)) throw new Problem(LIMITED)
      if (!reply.ok) throw new Problem(reply.status === 400 ? 'arXiv does not understand this search. Try a few plain words.' : 'arXiv has a problem right now. Try again in a minute.')
      const xml = await textOf(reply)
      if (!/xml/.test(reply.headers.get('content-type') ?? '') || !/<feed[\s>]/.test(xml.slice(0, 2000))) throw new Problem(ODD)
      const papers = readFeed(xml)
      for (const p of papers) known.set(paperId(p.id)!, p)
      while (known.size > 2000) known.delete(known.keys().next().value!)
      return papers
    } catch (error) {
      if (error instanceof Problem) throw error
      throw new Problem(limit.aborted ? 'arXiv does not answer right now. Try again in a minute.' : 'arXiv cannot be reached. Are you online?')
    }
  }
  /** Asks once a day for the same thing. */
  const ask = (question: Record<string, string>): Promise<Found[]> => {
    const key = JSON.stringify(question), old = cache.get(key)
    if (old && now() - old.at < DAY) return old.papers
    const papers = turns.take(() => request(question), PATIENCE)
    cache.set(key, { at: now(), papers })
    papers.catch(() => cache.delete(key)) // a failure is asked again
    if (cache.size > 200) cache.delete(cache.keys().next().value!)
    return papers
  }
  return {
    async find(query) {
      const id = paperId(query)
      if (id) return ask({ id_list: id }) // without a version: the newest
      let found: Found[] = []
      for (const { title, search } of questions(query)) {
        const more = await ask({ search_query: search, sortBy: 'relevance' })
        found = [...found, ...more.filter((p) => !found.some((f) => f.id === p.id))]
        if (title && more.some((p) => plain(p.title).startsWith(title))) break // it is the name of a paper, and here it is
      }
      return found.slice(0, MOST)
    },
    async paper(id) {
      const paper = known.get(id) ?? (await request({ id_list: id }))[0]
      if (!paper) throw new Problem('arXiv has no paper with this number.')
      return paper
    },
  }
}
