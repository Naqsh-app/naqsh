import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type KeyboardEvent as Key, type ReactNode, type RefObject } from 'react'
import { AArrowDown, AArrowUp, ArrowLeft, ArrowRight, BookOpenText, ChevronDown, ChevronUp, List, Moon, Search, X, ZoomIn, ZoomOut } from 'lucide-react'
import type { Attachment, Book, Place } from '@shared/api'
import { attach, attempt, set, toast } from '../app/store'
import { ask, on } from '../bridge'
import { ReaderError, type Chapter, type Engine, type Hooks, type Selected, type View } from './engine'
import type { Found } from './finder'
import { shorten } from './match'
import { setTaste, taste, type Taste } from './memory'
import { pageLabel, typedPage } from './pages'
import './reader.css'

type State = { at: 'opening' | 'open' } | { at: 'locked'; again: boolean; answer: (password: string) => void } | { at: 'failed'; text: string }
type Act = (what: 'explain' | 'chat' | 'note' | 'copy') => void
const answered = new Map<string, number>() // the newest jump each book has made, so that coming back to a tab does not jump again
const NOTHING: Found = { query: '', count: 0, at: 0, done: true, empty: false }

/** Shows a PDF or EPUB. `jump` grows whenever someone asks to go to `place`, even if it is the same place again.
 *  A place with page 0 opens the book where you left it. */
export function Reader({ book, place, jump, active }: { book: Book; place?: Place; jump: number; active: boolean }) {
  const root = useRef<HTMLElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const engine = useRef<Engine | null>(null)
  const [state, setState] = useState<State>({ at: 'opening' })
  const [view, setView] = useState<View>({ page: 1, pages: 0, zoom: 'Fit', back: false, forward: false })
  const [selected, setSelected] = useState<Selected | null>(null)
  const [dragging, setDragging] = useState(false)
  const [note, setNote] = useState('')
  const [finding, setFinding] = useState(false)
  const [found, setFound] = useState<Found>(NOTHING)
  const [like, setLike] = useState<Taste>(taste)
  const open = state.at === 'open'

  const wanted = (): { page: number; quote?: string } | null => {
    if (!place || answered.get(book.id) === jump) return null
    answered.set(book.id, jump)
    return place.page > 0 ? place : null
  }
  const link = (url: string): void => { if (/^https:/i.test(url)) void attempt(ask('app:external', { url })); else toast('Only secure links (https) are opened from a book.') }
  const key = useEffectEvent((event: KeyboardEvent) => onKey(event))

  useEffect(() => {
    let gone = false
    let mine: Engine | null = null
    const hooks: Hooks = {
      view: setView, selected: setSelected, found: setFound, key: (event) => key(event), say: setNote, link,
      password: (again, answer) => setState({ at: 'locked', again, answer: (password) => { setState({ at: 'opening' }); answer(password) } }),
    }
    void (async () => {
      try {
        const Kind = book.kind === 'pdf' ? (await import('./pdf')).PdfEngine : (await import('./epub')).EpubEngine
        if (gone) return
        engine.current = mine = new Kind(host.current!, book, hooks)
        mine.dark(like.dark)
        await mine.open(wanted())
        if (gone) return
        setState({ at: 'open' })
        if (document.activeElement === document.body) mine.focus()
      } catch (error) {
        if (gone) return
        if (!(error instanceof ReaderError)) console.error(error)
        setState({ at: 'failed', text: error instanceof ReaderError ? error.message : 'This book could not be opened.' })
      }
    })()
    return () => { gone = true; engine.current = null; mine?.close() }
  }, [book.id])

  useEffect(() => {
    const to = open ? wanted() : null
    if (to) void engine.current?.go(to.page, to.quote)
  }, [jump, open])

  const change = (part: Partial<Taste>): void => {
    const next = { ...like, ...part }
    setLike(next)
    setTaste(next)
    if (part.dark !== undefined) engine.current?.dark(part.dark)
    if (part.paged !== undefined) engine.current?.paged?.(part.paged)
  }
  const startFind = (): void => {
    setFinding(true)
    requestAnimationFrame(() => root.current?.querySelector<HTMLInputElement>('.reader-find input')?.select())
  }
  const endFind = (): void => { setFinding(false); setFound(NOTHING); engine.current?.endFind() }

  const menu = useEffectEvent((action: string) => { if (action === 'find' && active && open) startFind() })
  useEffect(() => on('menu', ({ action }) => menu(action)), [])
  useEffect(() => {
    if (!active) return
    const listen = (event: KeyboardEvent): void => { if (event.target === document.body || root.current?.contains(event.target as Node)) key(event) }
    const up = (): void => setDragging(false)
    window.addEventListener('keydown', listen)
    window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('keydown', listen); window.removeEventListener('pointerup', up) }
  }, [active])
  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(''), 9000)
    return () => clearTimeout(timer)
  }, [note])

  function onKey(event: KeyboardEvent): void {
    const book = engine.current
    if (!book || !open || event.defaultPrevented) return
    const target = event.target as HTMLElement
    const typing = /^(input|textarea|select)$/i.test(target.localName ?? '')
    const command = event.ctrlKey || event.metaKey
    const done = (): void => event.preventDefault()
    if (event.key === 'Escape') { if (finding) endFind(); else { book.clear(); book.focus() } return done() }
    if (command && !event.altKey) {
      const how = ({ '+': 'in', '=': 'in', '-': 'out', '0': 'fit' } as const)[event.key as '+']
      if (how) { book.zoom(how); done() }
      return
    }
    if (event.altKey) {
      if (event.key === 'ArrowLeft') { book.back(); done() } else if (event.key === 'ArrowRight') { book.forward(); done() }
      return
    }
    if (event.key === 'F3' && finding) { book.step(event.shiftKey ? -1 : 1); return done() }
    if (typing || (target.localName === 'button' && (event.key === ' ' || event.key === 'Enter'))) return
    if (selected && (event.key === 'Enter' || event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))) {
      root.current?.querySelector<HTMLElement>('.reader-menu button')?.focus()
      return done()
    }
    if (event.shiftKey && event.key !== ' ') return // extends the selection
    if (book.move(event)) done()
  }

  const act: Act = (what) => {
    if (!selected) return
    const { text, quote, page } = selected
    const at: Place = { bookId: book.id, page, quote }
    if (what === 'copy') copy(text)
    else if (what === 'note') window.dispatchEvent(new CustomEvent('note-quote', { detail: { text, place: at, book } }))
    else {
      const start = shorten(text, 40)
      const item: Attachment = { kind: 'selection', label: `${book.title}, ${pageLabel(book, page)}: "${start}${start === text ? '' : '...'}"`, text, place: at }
      if (what === 'explain') { set({ chat: true }); window.dispatchEvent(new CustomEvent('chat-say', { detail: { text: 'Explain this passage.', mode: 'ask', attachments: [item] } })) } else attach(item)
    }
    engine.current?.clear()
    setSelected(null)
    if (what === 'copy') engine.current?.focus()
  }

  const pdf = book.kind === 'pdf'
  return (
    <section className="reader" ref={root} aria-label={book.title} onPointerDown={(event) => { if (!(event.target as Element).closest('.reader-menu')) setDragging(true) }}>
      <div className="reader-bar" role="toolbar" aria-label="Book">
        <Tool label="Contents" on={like.outline} off={!open} press={() => change({ outline: !like.outline })}><List size={16} /></Tool>
        <Tool label="Back (Alt+Left)" off={!open || !view.back} press={() => engine.current?.back()}><ArrowLeft size={16} /></Tool>
        <Tool label="Forward (Alt+Right)" off={!open || !view.forward} press={() => engine.current?.forward()}><ArrowRight size={16} /></Tool>
        <PageBox book={{ ...book, pages: book.pages || view.pages }} label={pageLabel(book, view.page)} off={!open} go={(page) => { void engine.current?.go(page); engine.current?.focus() }} />
        <span className="reader-gap" />
        <Tool label={pdf ? 'Smaller (Ctrl+-)' : 'Smaller text (Ctrl+-)'} off={!open} press={() => engine.current?.zoom('out')}>{pdf ? <ZoomOut size={16} /> : <AArrowDown size={16} />}</Tool>
        <button className="reader-zoom" disabled={!open} title={pdf ? 'Fit the width (Ctrl+0)' : 'Normal size (Ctrl+0)'} onClick={() => engine.current?.zoom('fit')}>{view.zoom}</button>
        <Tool label={pdf ? 'Larger (Ctrl++)' : 'Larger text (Ctrl++)'} off={!open} press={() => engine.current?.zoom('in')}>{pdf ? <ZoomIn size={16} /> : <AArrowUp size={16} />}</Tool>
        {!pdf && <Tool label="Turn pages instead of scrolling" on={like.paged} off={!open} press={() => change({ paged: !like.paged })}><BookOpenText size={16} /></Tool>}
        <Tool label="Dark paper" on={like.dark} off={!open} press={() => change({ dark: !like.dark })}><Moon size={16} /></Tool>
        <Tool label="Find in book (Ctrl+F)" on={finding} off={!open} press={() => (finding ? endFind() : startFind())}><Search size={16} /></Tool>
      </div>
      {finding && <FindBar found={found} find={(query) => engine.current?.find(query)} step={(by) => engine.current?.step(by)} close={endFind} />}
      {note && <p className="reader-note" role="status">{note}</p>}
      <div className="reader-body">
        {like.outline && open && <Contents book={book} engine={engine.current!} page={view.page} close={() => change({ outline: false })} />}
        <div className="reader-page" ref={host}>
          {state.at === 'opening' && <p className="reader-state reader-late" role="status">Opening {book.title}</p>}
          {state.at === 'failed' && <div className="reader-state" role="alert"><p>{state.text}</p></div>}
          {state.at === 'locked' && <Password again={state.again} answer={state.answer} />}
        </div>
      </div>
      {selected && !dragging && open && <Menu at={selected} root={root} act={act} leave={() => engine.current?.focus()} />}
    </section>
  )
}

function Tool({ label, on: pressed, off, press, children }: { label: string; on?: boolean; off?: boolean; press: () => void; children: ReactNode }) {
  return <button className="icon" title={label} aria-label={label} aria-pressed={pressed} disabled={off} onClick={press}>{children}</button>
}

function PageBox({ book, label, off, go }: { book: Book; label: string; off: boolean; go: (page: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const wrong = draft !== null && draft !== label && draft.trim() !== '' && typedPage(book, draft) === null
  const help = book.offset ? `Printed page, or "pdf 12" for page 12 of the file. The file has ${book.pages} pages.` : `1 to ${book.pages}`
  return (
    <>
      <input className="reader-number" aria-label={`Page. ${help}`} title={help} aria-invalid={wrong} disabled={off} spellCheck={false}
        value={draft ?? label} style={{ width: `${Math.max(7, (draft ?? label).length + 2)}ch` }}
        onFocus={(event) => { const field = event.currentTarget; setDraft(label); requestAnimationFrame(() => field.select()) }}
        onChange={(event) => setDraft(event.target.value)} onBlur={() => setDraft(null)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { event.stopPropagation(); event.currentTarget.blur() }
          if (event.key !== 'Enter' || draft === null) return
          event.stopPropagation()
          const page = typedPage(book, draft)
          if (page) { event.currentTarget.blur(); go(page) }
        }} />
      {!label.includes('(') && book.pages > 0 && <span className="reader-total faint">of {book.pages}</span>}
    </>
  )
}

function FindBar({ found, find, step, close }: { found: Found; find: (query: string) => void; step: (by: 1 | -1) => void; close: () => void }) {
  const [query, setQuery] = useState('')
  const asked = useRef('')
  const go = (text: string): void => { asked.current = text; find(text) }
  useEffect(() => {
    const timer = setTimeout(() => { if (query !== asked.current) go(query) }, 160)
    return () => clearTimeout(timer)
  }, [query])
  const status = (): string => {
    if (!query.trim()) return ''
    if (found.empty) return 'This book has no text to search'
    if (found.count) return `${found.at.toLocaleString('en')} of ${found.count.toLocaleString('en')}${found.done ? '' : '...'}`
    return found.done && found.query === query ? 'No matches' : 'Searching...'
  }
  return (
    <div className="reader-find" role="search">
      <input autoFocus aria-label="Find in book" placeholder="Find in book" value={query} spellCheck={false} onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          if (query !== asked.current) go(query); else step(event.shiftKey ? -1 : 1)
        }} />
      <span className="soft" role="status">{status()}</span>
      <Tool label="Previous match (Shift+Enter)" off={!found.count} press={() => step(-1)}><ChevronUp size={16} /></Tool>
      <Tool label="Next match (Enter)" off={!found.count} press={() => step(1)}><ChevronDown size={16} /></Tool>
      <Tool label="Close (Escape)" press={close}><X size={16} /></Tool>
    </div>
  )
}

function Contents({ book, engine, page, close }: { book: Book; engine: Engine; page: number; close: () => void }) {
  const [chapters, setChapters] = useState<Chapter[] | null>(null)
  const list = useRef<HTMLElement>(null)
  useEffect(() => {
    let gone = false
    void ask('books:sections', { id: book.id }).catch(() => []).then((sections) => engine.chapters(sections)).catch(() => []).then((all) => { if (!gone) setChapters(all) })
    return () => { gone = true }
  }, [book.id, engine])
  const here = chapters?.findLastIndex((chapter) => chapter.page < page || (chapter.page === page && (chapter.begun?.() ?? true))) ?? -1
  useEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [here])
  const move = (event: Key): void => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    event.stopPropagation()
    const all = [...list.current!.querySelectorAll('button')]
    all[all.indexOf(event.target as HTMLButtonElement) + by]?.focus()
  }
  const top = Math.min(9, ...(chapters ?? []).map((chapter) => chapter.level))
  return (
    <nav className="reader-contents" aria-label="Contents" ref={list} onKeyDown={move}>
      {chapters?.length === 0 && <p className="soft">This book has no table of contents.</p>}
      {chapters?.map((chapter, i) => (
        <button key={i} aria-current={i === here ? 'true' : undefined} style={{ paddingLeft: 12 + Math.min(chapter.level - top, 4) * 12 }}
          onClick={() => { chapter.go(); if (list.current && getComputedStyle(list.current).position === 'absolute') close() }}>
          <span>{chapter.title}</span><span className="faint">{book.kind === 'pdf' && book.offset !== null && chapter.page > book.offset ? chapter.page - book.offset : ''}</span>
        </button>
      ))}
    </nav>
  )
}

function Password({ again, answer }: { again: boolean; answer: (password: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <form className="reader-state" onSubmit={(event) => { event.preventDefault(); if (value) answer(value) }}>
      <label htmlFor="reader-password">This PDF is protected with a password.</label>
      <div><input id="reader-password" type="password" autoFocus value={value} onChange={(event) => setValue(event.target.value)} /><button className="go" disabled={!value}>Open</button></div>
      {again && <p className="bad" role="alert">That password is not right.</p>}
    </form>
  )
}

function Menu({ at, root, act, leave }: { at: Selected; root: RefObject<HTMLElement | null>; act: Act; leave: () => void }) {
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = menu.current!.getBoundingClientRect()
    const frame = root.current!.querySelector('.reader-page')!.getBoundingClientRect()
    const outer = root.current!.getBoundingClientRect()
    const above = at.top - box.height - 8
    const below = at.bottom + 8
    const top = above >= frame.top + 4 ? above : below + box.height <= frame.bottom - 4 ? below : frame.top + 8
    const left = Math.max(frame.left + 8, Math.min((at.left + at.right) / 2 - box.width / 2, frame.right - box.width - 20))
    Object.assign(menu.current!.style, { top: `${top - outer.top}px`, left: `${left - outer.left}px` })
  }, [at, root])
  const move = (event: Key): void => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); return leave() }
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!by) return
    event.preventDefault()
    event.stopPropagation()
    const all = [...menu.current!.querySelectorAll('button')]
    all[(all.indexOf(event.target as HTMLButtonElement) + by + all.length) % all.length]?.focus()
  }
  return (
    <div className="reader-menu" role="toolbar" aria-label="Selected text" ref={menu} onKeyDown={move} onMouseDown={(event) => event.preventDefault()}>
      <button onClick={() => act('explain')}>Explain</button><button onClick={() => act('chat')}>Add to chat</button>
      <button onClick={() => act('note')}>Add to note</button><button onClick={() => act('copy')}>Copy</button>
    </div>
  )
}

/** Copies the tidied text. The clipboard API would need a permission the app does not give. */
function copy(text: string): void {
  document.addEventListener('copy', (event) => {
    event.clipboardData?.setData('text/plain', text)
    event.preventDefault()
    event.stopImmediatePropagation()
  }, { capture: true, once: true })
  document.execCommand('copy')
}
