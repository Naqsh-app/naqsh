// Looks for words in a whole book, page after page, starting where you are. The window stays free in between.
import { findAll, fold, type Folded, type Span } from './match'

export interface Found { query: string; count: number; at: number; done: boolean; empty: boolean } // at: 1-based, 0 before the first. empty: the book has no text
const AHEAD = 4 // pages asked for at the same time
const BREATH = 12 // milliseconds of work before the window gets a turn

export class Finder {
  hits = new Map<number, Span[]>()
  now: { page: number; index: number } | null = null
  private query = ''
  private run = 0
  private done = true
  private letters = 0
  private readonly folded = new Map<number, { raw: string; folded: Folded }>()

  constructor(
    private readonly pages: number,
    private readonly text: (page: number) => Promise<string>,
    private readonly tell: (found: Found) => void,
    /** Matches changed, or another one is the current one. `reveal`: scroll to it. */
    private readonly show: (reveal: boolean) => void,
  ) {}

  async search(query: string, from: number): Promise<void> {
    const run = ++this.run
    this.query = query
    this.hits = new Map()
    this.now = null
    this.letters = 0
    this.done = !fold(query).text.trim()
    this.report()
    this.show(false)
    if (this.done) return
    let since = performance.now()
    let told = since
    for (let i = 0; i < this.pages; i++) {
      for (let k = 1; k < AHEAD && i + k < this.pages; k++) void this.load(this.nth(from, i + k)).catch(() => {})
      const page = this.nth(from, i)
      const { raw, folded } = await this.load(page).catch(() => ({ raw: '', folded: fold('') }))
      if (run !== this.run) return
      this.letters += folded.text.length
      const spans = findAll(raw, folded, query)
      if (spans.length) {
        this.hits.set(page, spans)
        if (!this.now) this.now = { page, index: 0 }
        this.show(this.now.page === page)
      }
      const time = performance.now()
      if (time - told > 150) { told = time; this.report() }
      if (time - since > BREATH) {
        await new Promise((next) => setTimeout(next))
        if (run !== this.run) return
        since = performance.now()
      }
    }
    this.done = true
    this.report()
  }
  step(by: 1 | -1): void {
    if (!this.now) return
    const here = this.hits.get(this.now.page)!
    let { page, index } = this.now
    index += by
    if (index < 0 || index >= here.length) {
      const pages = [...this.hits.keys()].sort((a, b) => a - b)
      page = pages[(pages.indexOf(page) + by + pages.length) % pages.length]!
      index = by > 0 ? 0 : this.hits.get(page)!.length - 1
    }
    this.now = { page, index }
    this.report()
    this.show(true)
  }
  stop(): void {
    this.run++
    this.hits = new Map()
    this.now = null
    this.query = ''
    this.show(false)
  }
  private nth = (from: number, i: number): number => ((from - 1 + i) % this.pages) + 1
  private async load(page: number): Promise<{ raw: string; folded: Folded }> {
    let known = this.folded.get(page)
    if (!known) {
      const raw = await this.text(page)
      known = this.folded.get(page) ?? { raw, folded: fold(raw) }
      this.folded.set(page, known)
    }
    return known
  }
  private report(): void {
    let count = 0
    let at = 0
    for (const [page, spans] of this.hits) {
      count += spans.length
      if (this.now && page < this.now.page) at += spans.length
    }
    this.tell({ query: this.query, count, at: this.now ? at + this.now.index + 1 : 0, done: this.done, empty: this.done && !!this.query.trim() && !this.letters })
  }
}
