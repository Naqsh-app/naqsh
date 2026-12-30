import { useEffect, useRef, useState } from 'react'
import type { Hit, NoteHit } from '@shared/api'
import { ask } from '../bridge'
import { openFile, openPlace, useApp } from './store'

/** Printed page number first, when the book has one. */
export function usePageName(): (bookId: string, page: number) => string {
  const books = useApp((s) => s.books)
  return (bookId, page) => {
    const book = books.find((b) => b.id === bookId)
    if (book?.kind === 'epub') return `section ${page}`
    const printed = book?.offset != null ? page - book.offset : 0
    return printed >= 1 && book?.offset ? `p. ${printed} (PDF ${page})` : `p. ${page}`
  }
}
export function SearchPanel() {
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [notes, setNotes] = useState<NoteHit[]>([])
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const box = useRef<HTMLInputElement>(null)
  const pageName = usePageName()
  useEffect(() => { const focus = () => box.current?.focus(); focus(); window.addEventListener('focus-search', focus); return () => window.removeEventListener('focus-search', focus) }, [])
  useEffect(() => {
    if (query.trim().length < 2) { setHits([]); setNotes([]); setState('idle'); return }
    let live = true
    const timer = setTimeout(async () => {
      setState('busy')
      const [books, own] = await Promise.all([ask('books:search', { query, limit: 25 }).catch(() => []), ask('notes:search', { query }).catch(() => [])])
      if (live) { setHits(books); setNotes(own); setState('done') }
    }, 220)
    return () => { live = false; clearTimeout(timer) }
  }, [query])
  return (
    <div className="search">
      <input ref={box} type="search" placeholder="Search all books and notes" aria-label="Search all books and notes" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div aria-live="polite" className="sr">{state === 'done' ? `${hits.length} pages, ${notes.length} notes` : ''}</div>
      {notes.length > 0 && <h3>Your notes</h3>}
      {notes.map((n, i) => <button key={i} className="hit" onClick={() => openFile(n.path)}><strong>{n.path.replace(/^notes\//, '').replace(/\.md$/, '')}</strong><span>{n.text}</span></button>)}
      {hits.length > 0 && <h3>Books</h3>}
      {hits.map((h, i) => <button key={i} className="hit" onClick={() => openPlace({ bookId: h.bookId, page: h.page, quote: h.quote })}><strong>{h.section ?? h.bookTitle}</strong><em>{h.bookTitle}, {pageName(h.bookId, h.page)}{h.teaches ? ' · explains it' : ''}</em><span>{h.text.replace(/\s+/g, ' ').slice(0, 180)}</span></button>)}
      {state === 'done' && !hits.length && !notes.length && <p className="soft pad">Not in your books or notes.</p>}
    </div>
  )
}
