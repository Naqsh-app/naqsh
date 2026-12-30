// Shows an EPUB with foliate-js, one section at a time, scrolled or in pages.
import type { Book, Section } from '@shared/api'
import { decode, MOST_PAGES, TOO_MANY } from '../../main/library/both'
import { cleanPage } from './clean'
import { boxOf, bytesOf, calm, ReaderError, Trail, type Chapter, type Engine, type Hooks, type Zoom } from './engine'
import { Finder } from './finder'
import { EPUB, type TocItem } from './foliate/epub.js'
import './foliate/fixed-layout.js'
import type { FixedLayout } from './foliate/fixed-layout.js'
import './foliate/paginator.js'
import type { Paginator } from './foliate/paginator.js'
import { BlobReader, BlobWriter, configure, ZipReader, type Entry } from './foliate/vendor/zip.js'
import { Marks } from './marks'
import { findQuote, shorten, tidy, type Span } from './match'
import { bookMemory, remember, taste } from './memory'
import { offsetOf, rangeAt, readPage, type PageText } from './pagetext'

interface Spot { page: number; offset: number }
const XHTML = 'application/xhtml+xml'
const PAGE = /^(?:application\/xhtml\+xml|text\/html|image\/svg\+xml)$/
const PICTURE = /^image\/(?:png|jpe?g|gif|webp|avif|bmp)$/
const LARGEST = 300_000_000 // bytes one file in the book may unpack to
const FONTS = ['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'] // scrambled fonts are normal, anything else is DRM

export class EpubEngine implements Engine {
  private readonly stop = new AbortController()
  private readonly marks = new Marks()
  private readonly trail = new Trail<Spot>()
  private readonly texts = new WeakMap<Document, PageText>()
  private epub!: EPUB
  private view!: Paginator | FixedLayout
  private finder!: Finder
  private doc: Document | null = null
  private page = 1
  private shown: Range | null = null // what is visible, to come back to
  private quoted: { page: number; span: Span } | null = null
  private size: number
  private isDark = false
  private saving = 0
  private pushed = 0 // how far the wheel was turned, when, and whether that began at the edge of the section
  private pushedAt = 0
  private fromEdge = false

  constructor(private readonly host: HTMLElement, private readonly book: Book, private readonly hooks: Hooks) {
    this.size = bookMemory(book.id).zoom ?? 1
  }
  /** The view of a book whose text flows. Null for a book of fixed pages. */
  private get flowing(): Paginator | null { return this.view && 'scroller' in this.view ? this.view : null }
  private get scrolled(): boolean { return this.view.getAttribute('flow') === 'scrolled' }

  async open(start: { page: number; quote?: string } | null): Promise<void> {
    this.epub = await unpack(await bytesOf(this.book))
    if (this.stop.signal.aborted) return
    const fixed = this.epub.rendition?.layout === 'pre-paginated'
    const pages = new Set(this.epub.sections.map((s) => s.id))
    this.epub.transformTarget.addEventListener('data', (event) => {
      const { detail } = event as CustomEvent<{ data: string | Blob | Promise<string | Blob>; type: string; name: string }>
      if (!pages.has(detail.name) && !PAGE.test(detail.type) && !PICTURE.test(detail.type)) return // it is only ever shown inside a page
      detail.data = Promise.resolve(detail.data).then(async (data) => {
        if (PICTURE.test(detail.type)) { // a page of the book that calls itself a picture: only a real picture stays outside the cleaner
          const raw = data as string | Blob
          const head = typeof raw === 'string' ? raw.slice(0, 100) : await (raw as Blob).slice(0, 100).text()
          if (!/^\s*\uFEFF?</.test(head)) return raw
          const text = typeof raw === 'string' ? raw : await (raw as Blob).text()
          const { markup, type } = await cleanPage(text, XHTML, true)
          detail.type = type; return markup
        }
        const { markup, type } = await cleanPage(typeof data === 'string' ? data : await data.text(), PAGE.test(detail.type) ? detail.type : XHTML, pages.has(detail.name))
        detail.type = type
        return markup
      })
    })
    this.epub.transformTarget.addEventListener('load', (event) => {
      const { detail } = event as CustomEvent<{ isScript: boolean; allow: boolean }>
      if (detail.isScript) detail.allow = false
    })
    this.view = document.createElement(fixed ? 'foliate-fxl' : 'foliate-paginator') as Paginator | FixedLayout
    this.view.addEventListener('load', (event) => this.loaded((event as CustomEvent<{ doc: Document; index: number }>).detail))
    this.view.addEventListener('relocate', (event) => this.moved((event as CustomEvent<{ range: Range | null; index: number }>).detail))
    if (!fixed) {
      for (const [name, value] of Object.entries({ margin: '32px', gap: '6%', 'max-inline-size': '720px', 'max-block-size': '1600px' })) this.view.setAttribute(name, value)
      this.view.setAttribute('flow', taste().paged ? 'paginated' : 'scrolled')
      if (calm() === 'smooth') this.view.setAttribute('animated', '')
    }
    this.view.open(this.epub)
    this.host.append(this.view)
    this.style()
    this.view.addEventListener('wheel', (event) => this.wheel(event), { passive: false })
    this.view.addEventListener('scroll', () => this.selection())
    this.finder = new Finder(this.epub.sections.length,
      async (page) => (page === this.page && this.doc ? this.text(this.doc) : readPage(await this.epub.sections[page - 1]!.createDocument())).raw,
      this.hooks.found, (reveal) => { if (reveal) void this.reveal(); else this.paint() })
    const spot = bookMemory(this.book.id).spot as Spot | undefined
    if (start) await this.go(start.page, start.quote, false)
    else if (spot?.page && spot.page <= this.epub.sections.length) await this.show(spot)
    else await this.view.goTo({ index: Math.max(0, this.epub.sections.findIndex((s) => s.linear !== 'no')), anchor: 0 })
    this.report()
  }
  close(): void {
    this.saveNow()
    this.stop.abort()
    this.finder?.stop()
    this.marks.clear()
    if (this.view) { try { this.view.destroy() } catch { /* nothing was shown yet */ } this.view.remove() }
    this.epub?.destroy()
  }

  // ---------- a section arrives ----------
  private loaded({ doc, index }: { doc: Document; index: number }): void {
    this.doc = doc
    this.page = index + 1
    this.marks.clear()
    this.hooks.selected(null)
    const { signal } = this.stop
    doc.addEventListener('keydown', (event) => this.hooks.key(event), { signal })
    doc.addEventListener('selectionchange', () => this.selection(), { signal })
    doc.addEventListener('wheel', (event) => this.wheel(event), { signal, passive: false })
    // The app around the frame does not see clicks in it.
    for (const kind of ['pointerdown', 'pointerup'] as const) doc.addEventListener(kind, () => this.host.dispatchEvent(new PointerEvent(kind, { bubbles: true })), { signal })
    for (const kind of ['click', 'auxclick'] as const) doc.addEventListener(kind, (event) => {
      const link = (event.target as Element | null)?.closest?.('a')
      const href = link?.getAttribute('href') ?? link?.getAttribute('xlink:href')
      if (!href) return
      event.preventDefault()
      const target = this.epub.isExternal(href) ? href : this.epub.sections[index]!.resolveHref(href)
      if (this.epub.isExternal(target)) this.hooks.link(target)
      else void this.follow(target)
    }, { signal })
    requestAnimationFrame(() => this.paint())
  }
  private moved({ range, index }: { range: Range | null; index: number }): void {
    this.shown = range
    this.page = index + 1
    this.report()
    this.save()
  }
  private async follow(href: string): Promise<void> {
    const target = this.epub.resolveHref(href)
    if (!target || target.index < 0) return
    this.leave()
    await this.view.goTo({ index: target.index, anchor: (doc) => target.anchor(doc) ?? 0 })
    this.report()
  }

  // ---------- places ----------
  private text(doc: Document): PageText {
    let text = this.texts.get(doc)
    if (!text) this.texts.set(doc, text = readPage(doc))
    return text
  }
  private here(): Spot | null {
    if (!this.doc) return null
    const range = this.shown
    return { page: this.page, offset: range?.startContainer.isConnected ? offsetOf(this.text(this.doc), range.startContainer, range.startOffset) : 0 }
  }
  private leave(): void { this.trail.leave(this.here()); this.report() }
  private show(spot: Spot): Promise<void> {
    return this.view.goTo({ index: spot.page - 1, anchor: (doc) => (spot.offset ? rangeAt(this.text(doc), spot.offset, spot.offset + 1) : null) ?? 0 })
  }
  async go(page: number, quote?: string, leave = true): Promise<void> {
    if (leave) this.leave()
    const index = Math.max(1, Math.min(this.epub.sections.length, page)) - 1
    this.quoted = null
    await this.view.goTo({ index, anchor: (doc) => {
      const text = this.text(doc)
      const span = quote ? findQuote(text.raw, quote) : null
      if (!span) return 0
      this.quoted = { page: index + 1, span }
      return rangeAt(text, ...span) ?? 0
    } })
    this.paint()
    this.report()
  }
  private async reveal(): Promise<void> {
    const now = this.finder.now
    const span = now && this.finder.hits.get(now.page)?.[now.index]
    if (!span) return
    if (now.page !== this.page || !this.visible(span)) await this.view.goTo({ index: now.page - 1, anchor: (doc) => rangeAt(this.text(doc), ...span) ?? 0 })
    this.paint()
  }
  private visible(span: Span): boolean {
    const box = this.doc && rangeAt(this.text(this.doc), ...span)?.getBoundingClientRect()
    if (!box?.height) return false
    const { x, y } = this.shift()
    const frame = this.host.getBoundingClientRect()
    return box.top + y > frame.top && box.bottom + y < frame.bottom && box.left + x > frame.left && box.right + x < frame.right
  }
  back(): void { this.travel(this.trail.back(this.here())) }
  forward(): void { this.travel(this.trail.forward(this.here())) }
  private travel(spot: Spot | undefined): void { if (spot) void this.show(spot).then(() => this.report()) }

  // ---------- look ----------
  zoom(how: Zoom): void {
    if (!this.flowing) return
    this.size = how === 'fit' ? 1 : Math.max(0.6, Math.min(2.6, Math.round((this.size + (how === 'in' ? 0.1 : -0.1)) * 10) / 10))
    remember(this.book.id, { zoom: this.size })
    this.style()
    this.report()
  }
  dark(on: boolean): void { this.isDark = on; this.style() }
  paged(on: boolean): void { this.flowing?.setAttribute('flow', on ? 'paginated' : 'scrolled') }
  private style(): void {
    const [paper, ink, link] = this.isDark ? ['#1f1f1e', '#d8d4ca', '#82b8dd'] : ['#fdfcf9', '#23221f', '#1f6394']
    this.host.style.setProperty('--paper', paper!)
    const serif = getComputedStyle(this.host).getPropertyValue('--serif') || 'serif'
    this.flowing?.setStyles([
      `html { font-family: ${serif}; line-height: 1.55; color: ${ink}; } a:any-link { color: ${link}; }`,
      `html { font-size: ${this.size * 106}% !important; color-scheme: ${this.isDark ? 'dark' : 'light'}; } html, body { background: ${paper} !important; }
       pre { white-space: pre-wrap !important; } img, svg, table, pre { max-width: 100%; }
       ${this.isDark ? `* { color: ${ink} !important; background-color: transparent !important; border-color: #55534d !important; }
       a:any-link, a:any-link * { color: ${link} !important; } img { background-color: #e9e5db !important; }` : ''}
       ::selection { background: rgb(80 150 210 / .35); }
       ::highlight(reader-quote) { background-color: rgb(242 207 91 / .42); } ::highlight(reader-find) { background-color: rgb(242 170 91 / .4); }
       ::highlight(reader-now) { background-color: rgb(240 130 40 / .75); }`,
    ])
  }
  private paint(): void {
    if (!this.doc?.defaultView || !this.finder) return
    this.marks.clear()
    const realm = this.doc.defaultView as Window & typeof globalThis
    const text = this.text(this.doc)
    const ranges = (spans: Span[]): Range[] => spans.map((span) => rangeAt(text, ...span)).filter((range) => range !== null)
    const { hits, now } = this.finder
    const found = hits.get(this.page) ?? []
    this.marks.set(realm, 'reader-find', this.page, ranges(found))
    if (now?.page === this.page) this.marks.set(realm, 'reader-now', this.page, ranges(found.slice(now.index, now.index + 1)))
    if (this.quoted?.page === this.page) this.marks.set(realm, 'reader-quote', this.page, ranges([this.quoted.span]))
  }

  // ---------- finding and selecting ----------
  find(query: string): void { void this.finder.search(query, this.page) }
  step(by: 1 | -1): void { this.finder.step(by) }
  endFind(): void {
    const now = this.finder.now
    const span = now?.page === this.page ? this.finder.hits.get(now.page)?.[now.index] : undefined
    this.finder.stop()
    this.focus()
    const range = span && this.doc && rangeAt(this.text(this.doc), ...span)
    if (!range) return
    this.doc!.getSelection()?.removeAllRanges()
    this.doc!.getSelection()?.addRange(range)
  }
  /** From coordinates in the frame to coordinates in the window. */
  private shift(): { x: number; y: number; scale: number } {
    const frame = this.doc?.defaultView?.frameElement as HTMLElement | null
    const box = frame?.getBoundingClientRect()
    return { x: box?.left ?? 0, y: box?.top ?? 0, scale: frame?.clientWidth ? box!.width / frame.clientWidth : 1 }
  }
  private selection(): void {
    const selection = this.doc?.getSelection()
    const text = selection?.rangeCount && !selection.isCollapsed ? tidy(selection.toString()) : ''
    if (!text) return this.hooks.selected(null)
    const { x, y, scale } = this.shift()
    const rects = [...selection!.getRangeAt(0).getClientRects()].map((r) => new DOMRect(r.x * scale + x, r.y * scale + y, r.width * scale, r.height * scale))
    const box = boxOf(rects, this.host.getBoundingClientRect())
    this.hooks.selected(box && { ...box, page: this.page, text: shorten(text, 4000), quote: shorten(text, 300) })
  }
  clear(): void {
    this.doc?.getSelection()?.removeAllRanges()
    this.quoted = null
    this.paint()
  }
  focus(): void { this.doc?.defaultView?.focus() }

  // ---------- moving ----------
  /** Scrolls, and turns to the next section at the end of this one. */
  private scroll(by: number): void {
    if (this.left(by) < 2) this.turn(by)
    else this.flowing!.scroller.scrollBy({ top: by, behavior: calm() })
  }
  /** One page on, or one section on when it scrolls. (There foliate-js itself gets stuck after the last section.) */
  private turn(by: number, top = by > 0): void {
    if (!this.flowing || !this.scrolled) return void (by > 0 ? this.view.next() : this.view.prev())
    const { sections } = this.epub
    let index = this.page - 1 + Math.sign(by)
    while (sections[index]?.linear === 'no') index += Math.sign(by)
    if (sections[index]) void this.view.goTo({ index, anchor: top ? 0 : 1 })
  }
  /** How far this section still scrolls in that direction. */
  private left(by: number): number {
    const { scroller } = this.flowing!
    return by > 0 ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : scroller.scrollTop
  }
  private wheel(event: WheelEvent): void {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      this.pushed += event.deltaY
      if (Math.abs(this.pushed) > 40) { this.zoom(this.pushed < 0 ? 'in' : 'out'); this.pushed = 0 }
      return
    }
    const by = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
    if (!by) return
    // Turning takes a push of its own, begun at the edge, so the momentum of a touchpad does not run through the book.
    const time = performance.now()
    const atEdge = !this.flowing || !this.scrolled || this.left(by) <= 2
    if (time - this.pushedAt > 150) { this.pushed = 0; this.fromEdge = atEdge }
    this.pushedAt = time
    if (!atEdge) this.fromEdge = false
    if (!this.fromEdge) return
    this.pushed += by
    if (Math.abs(this.pushed) < 60) return
    this.fromEdge = false
    this.turn(by)
  }
  move(event: KeyboardEvent): boolean {
    const forward = ['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key) && !(event.key === ' ' && event.shiftKey)
    const scrolls = this.flowing && this.scrolled ? this.flowing.scroller : null
    switch (event.key) {
      case 'Home': void this.go(1); return true
      case 'End': void this.go(this.epub.sections.length); return true
      case 'ArrowLeft': case 'ArrowRight':
        this.turn(forward ? 1 : -1, true)
        return true
      case 'ArrowUp': case 'ArrowDown': case 'PageUp': case 'PageDown': case ' ':
        if (!scrolls) break
        this.scroll((event.key.startsWith('Arrow') ? 60 : scrolls.clientHeight * 0.9) * (forward ? 1 : -1))
        return true
      default: return false
    }
    this.turn(forward ? 1 : -1)
    return true
  }
  async chapters(sections: Section[]): Promise<Chapter[]> {
    const list: Chapter[] = []
    const walk = (items: TocItem[], level: number): void => {
      for (const { label, href, subitems } of items) {
        let index = -1
        try { index = href ? this.epub.resolveHref(href)?.index ?? -1 : -1 } catch { /* a broken entry */ }
        if (index >= 0) list.push({ title: tidy(label ?? '') || `Section ${index + 1}`, level, page: index + 1, go: () => void this.follow(href!), begun: () => this.reached(href!) })
        walk(subitems ?? [], level + 1)
      }
    }
    walk(this.epub.toc ?? [], 1)
    return list.length ? list : sections.map((section) => ({ ...section, go: () => void this.go(section.page) }))
  }
  /** Whether a link points to a place at or before the text on screen. */
  private reached(href: string): boolean {
    const target = this.doc && this.epub.resolveHref(href)?.anchor(this.doc)
    if (!target || typeof target === 'number' || !this.shown?.startContainer.isConnected) return true
    return this.shown.comparePoint(target, 0) <= 0
  }
  private report(): void { this.hooks.view({ page: this.page, pages: this.epub.sections.length, zoom: this.flowing ? `${Math.round(this.size * 100)}%` : 'Fit', ...this.trail.ways }) }
  private save(): void { this.saving ||= window.setTimeout(() => this.saveNow(), 400) }
  private saveNow(): void {
    clearTimeout(this.saving)
    this.saving = 0
    const spot = this.here()
    if (spot) remember(this.book.id, { spot })
  }
}

async function unpack(file: Blob): Promise<EPUB> {
  const damaged = new ReaderError('This EPUB could not be opened. The file seems to be damaged.')
  configure({ useWebWorkers: false })
  let entries: Map<string, Entry>
  try { entries = new Map((await new ZipReader(new BlobReader(file)).getEntries()).map((entry) => [entry.filename, entry])) } catch { throw damaged }
  const get = (name: string): Entry | null => {
    const entry = entries.get(name)
    if (entry && entry.uncompressedSize > LARGEST) throw new Error(`${name} is too large`)
    return entry ?? null
  }
  // One damaged file costs only itself, not the page it is used on, and a damaged page not the book.
  const loadText = async (name: string): Promise<string> => {
    let text = ''
    try {
      const blob = await get(name)?.getData(new BlobWriter())
      if (blob) text = decode(new Uint8Array(await blob.arrayBuffer())).replace(/^\s*<\?xml\s[^>]*>/, '') // what that line says about the encoding is not true any more
    } catch (error) { console.warn('A file in this EPUB cannot be read:', name, error) }
    return text || (epub.sections?.some((s) => s.id === name) ? `<html xmlns="http://www.w3.org/1999/xhtml"><head/><body><p>${entries.has(name) && !entries.get(name)!.uncompressedSize ? '' : 'This part of the book cannot be read.'}</p></body></html>` : '')
  }
  const loadBlob = async (name: string, type?: string): Promise<Blob> => {
    try { return await get(name)?.getData(new BlobWriter(type)) ?? new Blob() } catch (error) { console.warn('A file in this EPUB cannot be read:', name, error); return new Blob() }
  }
  const epub: EPUB = new EPUB({ loadText, loadBlob, getSize: (name) => entries.get(name)?.uncompressedSize ?? 0 })
  let locked = false
  try {
    const locks = new DOMParser().parseFromString((await loadText('META-INF/encryption.xml')) || '<none/>', 'text/xml')
    locked = [...locks.getElementsByTagNameNS('*', 'EncryptedData')]
      .some((data) => !FONTS.includes(data.getElementsByTagNameNS('*', 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? ''))
    if (!locked) await epub.init()
  } catch (error) { console.warn('This EPUB could not be opened:', error); throw damaged }
  if (locked) throw new ReaderError('This book is copy protected (DRM), so it cannot be opened here.')
  if (!epub.sections.length) throw damaged
  if (epub.sections.length > MOST_PAGES) throw new ReaderError(TOO_MANY)
  // A page may call itself anything, or nothing. The frame would then show its source, or nothing for ever.
  for (const { idref } of epub.resources.spine) { const item = epub.resources.getItemByID(idref); if (item && !PAGE.test(item.mediaType ?? '') && !PICTURE.test(item.mediaType ?? '')) item.mediaType = XHTML }
  return epub
}
