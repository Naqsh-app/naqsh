// Shows a PDF: Mozilla's viewer for pages, text and links; our own finding, marking, dark paper and memory.
import type { Book, Section } from '@shared/api'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import { MOST_PAGES, TOO_MANY } from '../../main/library/both'
import { boxOf, bytesOf, calm, ReaderError, Trail, type Chapter, type Engine, type Hooks, type Zoom } from './engine'
import { Finder } from './finder'
import { Marks } from './marks'
import { findQuote, shorten, tidy, type Span } from './match'
import { bookMemory, remember } from './memory'
import { pieceAt } from './pagetext'
import { loadViewer, openPdf, pdfjs } from './pdfjs'

interface Spot { page: number; left: number; top: number }
interface PageText { raw: string; starts: number[]; items: { x: number; y: number }[] } // items: PDF coordinates of the top left corner
/** What we use of a page. The published types say "null" where the code says "null at first". */
interface PageView {
  id: number
  div: HTMLElement
  width: number
  scale: number
  pdfPage: unknown
  setPdfPage(page: unknown): void
  textLayer: { div: HTMLElement } | null
  renderingState: number
  reset(): void
  imageCoordinates: ArrayLike<number> | null
  _textHighlighter: { textDivs: HTMLElement[] | null }
}
interface Location { pageNumber: number; left: number; top: number }

const TEXT = { includeMarkedContent: true, disableNormalization: true } // the same as the text layer, so positions agree
const [RUNNING, PAUSED] = [1, 2] // PDF.js: RenderingStates
const SCAN = 0.6 // pictures covering this much of a page are the page itself

export class PdfEngine implements Engine {
  private readonly scroller = document.createElement('div')
  private readonly stop = new AbortController()
  private readonly marks = new Marks()
  private readonly trail = new Trail<Spot>()
  private readonly texts = new Map<number, Promise<PageText>>()
  private readonly resize = new ResizeObserver(() => { clearTimeout(this.sizing); this.sizing = window.setTimeout(() => this.fit(), 60) })
  private task: ReturnType<typeof openPdf> | null = null
  private pdf!: PDFDocumentProxy
  private viewer!: PDFViewer
  private finder!: Finder
  private location: Location | null = null
  private quoted: { page: number; span: Span } | null = null
  private zoomed: number | null
  private asked = 0 // the newest request to go somewhere wins
  private sizing = 0
  private saving = 0
  private painting = 0
  private pinch = 1
  private toldScan = false

  constructor(host: HTMLElement, private readonly book: Book, private readonly hooks: Hooks) {
    this.zoomed = bookMemory(book.id).zoom ?? null
    this.scroller.className = 'pdf-scroller'
    this.scroller.tabIndex = 0
    this.scroller.setAttribute('role', 'document')
    this.scroller.setAttribute('aria-label', book.title)
    const pages = document.createElement('div')
    pages.className = 'pdfViewer'
    this.scroller.append(pages)
    host.append(this.scroller)
  }

  async open(start: { page: number; quote?: string } | null): Promise<void> {
    const file = await bytesOf(this.book)
    const data = new Uint8Array(await file.arrayBuffer())
    if (this.stop.signal.aborted) return
    this.task = openPdf(data)
    this.task.onPassword = (answer: (password: string) => void, reason: number) => this.hooks.password(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD, answer)
    // The viewer says nothing when the first page is broken, and would wait for it for ever.
    const [pdf, web] = await Promise.all([this.task.promise.then(async (pdf) => { await pdf.getPage(1); return pdf }).catch((error: unknown) => {
      if (this.stop.signal.aborted) return null
      console.warn('This PDF could not be opened:', error)
      throw new ReaderError('This PDF could not be opened. The file seems to be damaged.')
    }), loadViewer()])
    if (!pdf || this.stop.signal.aborted) return
    if (pdf.numPages > MOST_PAGES) throw new ReaderError(TOO_MANY)
    this.pdf = pdf
    const { signal } = this.stop
    const events = new web.EventBus()
    const links = new web.PDFLinkService({ eventBus: events, ignoreDestinationZoom: true })
    this.viewer = new web.PDFViewer({
      container: this.scroller, eventBus: events, linkService: links, abortSignal: signal, removePageBorders: true,
      annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE, annotationMode: pdfjs.AnnotationMode.ENABLE,
      enableSelectionRendering: false, maxCanvasPixels: 2 ** 24, supportsPinchToZoom: false,
      imagesRightClickMinSize: 1e9, // makes PDF.js note where pictures are, without its own menu for them
    } as unknown as ConstructorParameters<typeof web.PDFViewer>[0])
    links.setViewer(this.viewer)
    links.setDocument(pdf, null)
    links.setHistory({ pushCurrentPosition: () => this.leave(), push() {}, pushPage() {}, back: () => this.back(), forward: () => this.forward() } as never)
    this.finder = new Finder(pdf.numPages, async (page) => (await this.text(page)).raw, this.hooks.found, (reveal) => { this.paintSoon(); if (reveal) void this.reveal() })

    const ready = new Promise<void>((done, fail) => {
      events.on('pagesinit', () => done())
      this.viewer.pagesPromise?.catch(fail)
    })
    events.on('pagesloaded', () => this.fit())
    events.on('pagechanging', () => this.report())
    events.on('scalechanging', () => this.report())
    events.on('updateviewarea', ({ location }: { location: Location }) => { this.location = location; this.dropPassed(); this.save() })
    events.on('pagerendered', ({ pageNumber, isDetailView }: { pageNumber: number; isDetailView: boolean }) => { if (!isDetailView) this.pictures(pageNumber) })
    events.on('textlayerrendered', ({ pageNumber }: { pageNumber: number }) => { this.paintSoon(); void this.checkScan(pageNumber) })
    this.viewer.setDocument(pdf)
    await ready.catch(() => { throw new ReaderError('This PDF could not be opened. The file seems to be damaged.') })
    if (signal.aborted) return
    this.fit(true)
    const spot = bookMemory(this.book.id).spot as Spot | undefined
    if (start) void this.go(start.page, start.quote, false)
    else if (spot?.page && spot.page <= pdf.numPages) await this.show(spot)
    this.report()
    this.listen(signal)
  }
  close(): void {
    this.saveNow()
    this.stop.abort()
    this.resize.disconnect()
    clearTimeout(this.sizing)
    cancelAnimationFrame(this.painting)
    this.finder?.stop()
    this.marks.clear()
    this.viewer?.setDocument(null as never)
    void this.task?.destroy()
    this.scroller.remove()
  }
  private listen(signal: AbortSignal): void {
    this.resize.observe(this.scroller)
    document.addEventListener('selectionchange', () => this.selection(), { signal })
    this.scroller.addEventListener('scroll', () => this.selection(), { signal, passive: true })
    this.scroller.addEventListener('wheel', (event) => {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      // A notch of a mouse wheel is about 100, a pinch on a touchpad sends many small steps.
      this.scale(Math.exp(-Math.max(-60, Math.min(60, event.deltaMode ? event.deltaY * 30 : event.deltaY)) / (Math.abs(event.deltaY) >= 50 ? 500 : 100)), [event.clientX, event.clientY])
    }, { signal, passive: false })
    new pdfjs.TouchManager({ container: this.scroller, signal, onPinching: (origin: [number, number], before: number, now: number) => this.scale(now / before, origin) } as never)
    this.scroller.addEventListener('click', (event) => {
      const link = (event.target as Element).closest?.('a[href]')
      const url = link?.getAttribute('href') ?? ''
      if (!link || url.startsWith('#') || !url) return
      event.preventDefault()
      this.hooks.link(url)
    }, { signal })
  }

  // ---------- places ----------
  private here = (): Spot | null => (this.location ? { page: this.location.pageNumber, left: this.location.left, top: this.location.top } : null)
  private leave(): void { this.trail.leave(this.here()); this.report() }
  private pageView(page: number): PageView | undefined { return this.viewer.getPageView(page - 1) as unknown as PageView | undefined }
  /** Makes sure the size of a page is known before something scrolls to it. */
  private async ready(page: number): Promise<void> {
    const view = this.pageView(page)
    if (view && !view.pdfPage) { const loaded = await this.pdf.getPage(page); if (!view.pdfPage) view.setPdfPage(loaded) }
  }
  private async show(spot: Spot): Promise<void> {
    await this.ready(spot.page)
    this.viewer.scrollPageIntoView({ pageNumber: spot.page, destArray: [null, { name: 'XYZ' }, spot.left, spot.top, null], allowNegativeOffset: true })
  }
  async go(page: number, quote?: string, leave = true): Promise<void> {
    const asked = ++this.asked
    if (leave) this.leave()
    this.quoted = null
    this.paintSoon()
    const to = Math.max(1, Math.min(this.pdf.numPages, page))
    await this.ready(to)
    if (asked !== this.asked) return
    const text = quote ? await this.text(to).catch(() => null) : null
    if (asked !== this.asked) return
    const span = text && quote ? findQuote(text.raw, quote) : null
    if (!text || !span) { this.viewer.scrollPageIntoView({ pageNumber: to }); return }
    this.quoted = { page: to, span }
    this.paintSoon()
    this.scrollTo(to, text, span)
  }
  private scrollTo(page: number, text: PageText, [start]: Span): void {
    const item = text.items[pieceAt(text.starts, start)]
    if (!item) return this.viewer.scrollPageIntoView({ pageNumber: page })
    const wide = this.scroller.scrollWidth > this.scroller.clientWidth
    this.viewer.scrollPageIntoView({ pageNumber: page, destArray: [null, { name: 'XYZ' }, wide ? item.x - 40 : 0, item.y, null], center: 'vertical', ignoreDestinationZoom: true } as never)
  }
  private async reveal(): Promise<void> {
    const now = this.finder.now
    if (!now) return
    const asked = ++this.asked
    await this.ready(now.page)
    const text = await this.text(now.page)
    const span = this.finder.hits.get(now.page)?.[now.index]
    if (asked !== this.asked || !span) return
    // A match you can already see does not move the page.
    const box = this.range(now.page, span)?.getBoundingClientRect()
    const frame = this.scroller.getBoundingClientRect()
    if (box?.height && box.top > frame.top + 20 && box.bottom < frame.bottom - 20 && box.left >= frame.left && box.right <= frame.right) return
    this.scrollTo(now.page, text, span)
  }
  back(): void { this.travel(this.trail.back(this.here())) }
  forward(): void { this.travel(this.trail.forward(this.here())) }
  private travel(spot: Spot | undefined): void { if (spot) { this.asked++; void this.show(spot).then(() => this.report()) } }

  // ---------- zoom ----------
  private fit(first = false): void {
    if (!this.scroller.clientWidth) return // hidden
    if (first && this.zoomed) this.viewer.currentScale = this.zoomed
    else if (!this.zoomed) this.viewer.currentScale = this.fitting()
    this.viewer.update()
  }
  /** The scale at which pages fill the width. Pages of a scan differ a little; the widest of them must fit, a fold-out need not. */
  private fitting(): number {
    const widths = Array.from({ length: this.pdf.numPages }, (_, i) => { const page = this.pageView(i + 1)!; return page.width / page.scale }).sort((a, b) => a - b)
    const usual = widths[widths.length >> 1]!
    return this.scroller.clientWidth / widths.findLast((width) => width <= usual * 1.15)!
  }
  zoom(how: Zoom): void {
    if (how === 'fit') { this.zoomed = null; this.fit() } else {
      const steps = { steps: 1, drawingDelay: 250 } as never
      if (how === 'in') this.viewer.increaseScale(steps); else this.viewer.decreaseScale(steps)
      this.zoomed = this.viewer.currentScale
    }
    remember(this.book.id, { zoom: this.zoomed ?? undefined })
    this.report()
  }
  private scale(factor: number, [x, y]: [number, number]): void {
    this.pinch *= factor
    const before = this.viewer.currentScale
    const target = Math.max(0.25, Math.min(8, before * this.pinch))
    if (Math.round(target * 100) === Math.round(before * 100)) return // too small to show yet
    this.pinch = 1
    const box = this.scroller.getBoundingClientRect()
    const origin = [x - box.left + this.scroller.offsetLeft, y - box.top + this.scroller.offsetTop]
    this.viewer.updateScale({ scaleFactor: target / before, drawingDelay: 250, origin } as never)
    this.zoomed = this.viewer.currentScale
    remember(this.book.id, { zoom: this.zoomed })
    this.report()
  }

  /** Pages that flew by while still being drawn are given up, or the one you stop at has to wait for all of them. */
  private dropPassed(): void {
    const page = this.viewer.currentPageNumber
    for (const view of this.viewer.getCachedPageViews() as unknown as Set<PageView>) {
      const drawing = view.renderingState === RUNNING || view.renderingState === PAUSED
      if (drawing && (view.id < page - 1 || view.id > page + 3)) view.reset()
    }
  }

  // ---------- text ----------
  private text(page: number): Promise<PageText> {
    let known = this.texts.get(page)
    if (!known) {
      known = this.read(page)
      known.catch(() => this.texts.delete(page))
      this.texts.set(page, known)
    }
    return known
  }
  private async read(page: number): Promise<PageText> {
    const { items } = await (await this.pdf.getPage(page)).getTextContent(TEXT)
    const text: PageText = { raw: '', starts: [], items: [] }
    const parts: string[] = []
    let length = 0
    for (const item of items) {
      if (!('str' in item)) continue
      text.starts.push(length)
      const [, , c = 0, d = 0, x = 0, y = 0] = item.transform as number[]
      text.items.push({ x: x + Math.min(0, c), y: y + Math.max(0, d) })
      const piece = item.str + (item.hasEOL ? '\n' : '')
      parts.push(piece)
      length += piece.length
    }
    text.raw = parts.join('')
    return text
  }
  private readonly known = new Map<number, PageText>() // pages on screen, for painting without waiting
  private range(page: number, [start, end]: Span): Range | null {
    const text = this.known.get(page)
    const spans = this.pageView(page)?._textHighlighter.textDivs
    if (!text || !spans) return null
    const spot = (at: number, edge: 0 | 1): [Node, number] | null => {
      const item = pieceAt(text.starts, at - edge)
      const node = spans[item]?.firstChild
      return node ? [node, Math.min(node.textContent!.length, at - text.starts[item]!)] : null
    }
    const from = spot(start, 0)
    const to = spot(end, 1)
    if (!from || !to || !from[0].isConnected || !to[0].isConnected) return null
    const range = document.createRange()
    range.setStart(...from)
    range.setEnd(...to)
    return range
  }
  private paintSoon(): void { this.painting ||= requestAnimationFrame(() => { this.painting = 0; void this.paint() }) }
  private async paint(): Promise<void> {
    if (this.stop.signal.aborted || !this.viewer) return
    const live = [...(this.viewer.getCachedPageViews() as unknown as Set<PageView>)].filter((view) => view.textLayer?.div.isConnected).map((view) => view.id)
    for (const page of live) if (!this.known.has(page)) this.known.set(page, await this.text(page))
    if (this.stop.signal.aborted) return
    for (const page of this.known.keys()) if (!live.includes(page)) this.known.delete(page)
    this.marks.clear()
    const { hits, now } = this.finder
    for (const page of live) {
      const ranges = (spans: Span[]) => spans.map((span) => this.range(page, span)).filter((range) => range !== null)
      const found = hits.get(page) ?? []
      this.marks.set(window, 'reader-find', page, ranges(found))
      if (now?.page === page) this.marks.set(window, 'reader-now', page, ranges(found.slice(now.index, now.index + 1)))
      if (this.quoted?.page === page) this.marks.set(window, 'reader-quote', page, ranges([this.quoted.span]))
    }
  }
  private async checkScan(page: number): Promise<void> {
    const view = this.pageView(page)
    if (this.toldScan || !view?.imageCoordinates?.length || view._textHighlighter.textDivs?.some((div) => div.textContent!.trim())) return
    // A cover or a full-page photo is a picture too. Only when the next page has no text either is it worth a word.
    const next = page < this.pdf.numPages ? page + 1 : page - 1
    if (next && (await this.text(next)).raw.trim()) return
    if (this.toldScan || this.stop.signal.aborted) return
    this.toldScan = true
    this.hooks.say('These pages are pictures. Their text cannot be selected or searched.')
  }

  // ---------- dark paper ----------
  dark(on: boolean): void { this.scroller.classList.toggle('dark-paper', on) }
  /** Dark paper turns the whole page around. A patch over each picture turns that part back. */
  private pictures(page: number): void {
    const view = this.pageView(page)
    const wrapper = view?.div.querySelector('.canvasWrapper')
    wrapper?.querySelectorAll('.picture').forEach((old) => old.remove())
    const points = view?.imageCoordinates
    if (!wrapper || !points) return
    const boxes: number[][] = []
    for (let i = 0; i + 5 < points.length; i += 6) {
      const [a, b, c, d, e, f] = Array.from({ length: 6 }, (_, k) => points[i + k]!) as [number, number, number, number, number, number]
      const xs = [a, c, e, c + e - a]
      const ys = [b, d, f, d + f - b]
      const [left, top] = [Math.max(0, Math.min(...xs)), Math.max(0, Math.min(...ys))]
      boxes.push([left, top, Math.min(1, Math.max(...xs)) - left, Math.min(1, Math.max(...ys)) - top])
    }
    if (boxes.length > 60 || boxes.reduce((sum, [, , w, h]) => sum + w! * h!, 0) > SCAN) return
    for (const [left, top, width, height] of boxes) {
      if (width! < 0.06 || height! < 0.05) continue // a formula or an icon reads better as text
      const patch = document.createElement('div')
      patch.className = 'picture'
      Object.assign(patch.style, { left: `${left! * 100}%`, top: `${top! * 100}%`, width: `${width! * 100}%`, height: `${height! * 100}%` })
      wrapper.append(patch)
    }
  }

  // ---------- finding ----------
  find(query: string): void { void this.finder.search(query, this.viewer.currentPageNumber) }
  step(by: 1 | -1): void { this.finder.step(by) }
  endFind(): void {
    const now = this.finder.now
    const span = now && this.finder.hits.get(now.page)?.[now.index]
    const range = span && this.range(now.page, span)
    this.finder.stop()
    this.focus()
    if (!range) return
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(range)
  }

  // ---------- selection ----------
  private selection(): void {
    const selection = getSelection()
    const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null
    const first = range && pageOf(range.startContainer)
    if (!range || !first || !this.scroller.contains(first)) return this.hooks.selected(null)
    const text = tidy(selection!.toString())
    if (!text) return this.hooks.selected(null)
    const page = Number(first.dataset.pageNumber)
    let quote = text
    if (pageOf(range.endContainer) !== first) { // runs on to the next page: the quote is what stands on the first
      const raw = this.known.get(page)
      const at = this.pageView(page)?._textHighlighter.textDivs?.indexOf(range.startContainer.parentElement!) ?? -1
      if (raw && at >= 0) quote = tidy(raw.raw.slice(raw.starts[at]! + range.startOffset)) || text
    }
    const selected = boxOf([...range.getClientRects()], this.scroller.getBoundingClientRect())
    this.hooks.selected(selected && { ...selected, page, text: shorten(text, 4000), quote: shorten(quote, 300) })
  }
  clear(): void {
    if (this.scroller.contains(getSelection()?.anchorNode ?? null)) getSelection()?.removeAllRanges()
    this.quoted = null
    this.paintSoon()
  }
  focus(): void { this.scroller.focus({ preventScroll: true, focusVisible: false } as FocusOptions) }

  // ---------- keys, contents, memory ----------
  move(event: KeyboardEvent): boolean {
    const inside = this.scroller.contains(event.target as Node)
    const height = this.scroller.clientHeight * 0.9
    const by = (top: number): boolean => {
      if (inside) return false // the browser scrolls it better, also while the key is held
      this.focus()
      this.scroller.scrollBy({ top, behavior: calm() })
      return true
    }
    const sideways = (this.pageView(this.viewer.currentPageNumber)?.width ?? 0) > this.scroller.clientWidth + 1
    switch (event.key) {
      case 'ArrowDown': return by(60)
      case 'ArrowUp': return by(-60)
      case 'PageDown': return by(height)
      case 'PageUp': return by(-height)
      case ' ': return by(event.shiftKey ? -height : height)
      case 'ArrowRight': if (sideways) return false; this.viewer.nextPage(); return true
      case 'ArrowLeft': if (sideways) return false; this.viewer.previousPage(); return true
      case 'Home': void this.go(1); return true
      case 'End': void this.go(this.pdf.numPages); return true
      default: return false
    }
  }
  async chapters(sections: Section[]): Promise<Chapter[]> {
    if (sections.length) return sections.map((section) => ({ ...section, go: () => void this.go(section.page) }))
    const list: Chapter[] = []
    type Item = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number]
    const walk = async (items: Item[], level: number): Promise<void> => {
      for (const item of items) {
        const target = typeof item.dest === 'string' ? await this.pdf.getDestination(item.dest) : item.dest
        const ref: unknown = target?.[0]
        const page = typeof ref === 'number' ? ref + 1 : ref ? (await this.pdf.getPageIndex(ref as never).catch(() => -1)) + 1 : 0
        if (page > 0) list.push({ title: tidy(item.title), level, page, go: () => void this.go(page) })
        await walk(item.items as Item[], level + 1)
      }
    }
    await walk(((await this.pdf.getOutline().catch(() => null)) ?? []) as Item[], 1)
    return list
  }
  private report(): void {
    this.hooks.view({ page: this.viewer.currentPageNumber, pages: this.pdf.numPages, zoom: this.zoomed ? `${Math.round(this.viewer.currentScale * 100)}%` : 'Fit', ...this.trail.ways })
  }
  private save(): void { this.saving ||= window.setTimeout(() => this.saveNow(), 400) }
  private saveNow(): void {
    clearTimeout(this.saving)
    this.saving = 0
    const spot = this.here()
    if (spot) remember(this.book.id, { spot })
  }
}

const pageOf = (node: Node): HTMLElement | null => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.page') ?? null
