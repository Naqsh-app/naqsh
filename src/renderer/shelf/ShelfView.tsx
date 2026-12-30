// What you can add with one click, in two parts: free books grouped by field, and papers.
import { useState } from 'react'
import type { ShelfBook } from '@shared/api'
import { ask } from '../bridge'
import { AddButton } from './FreeBook'
import { keep, type Part, useKept } from './part'
import { PaperSearch } from './PaperSearch'
import { licenceLink, size, useShelf } from './useShelf'
import './shelf.css'

const LEVELS: Record<ShelfBook['level'], string> = { start: 'For beginners', next: 'Some basics needed', deep: 'In depth' }
const plain = (text: string): string => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const outside = (url: string) => void ask('app:external', { url })

const PARTS: [Part, string][] = [['books', 'Free books'], ['papers', 'Papers']]
export function ShelfView() {
  const { part } = useKept()
  const choose = (next: Part) => { keep({ part: next }); document.getElementById(`shelf-${next}`)?.focus() }
  return (
    <div className="shelf">
      <div className="shelf-parts" role="tablist" aria-label="Free books or papers" onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') choose(part === 'books' ? 'papers' : 'books') }}>
        {PARTS.map(([id, name]) => <button key={id} id={`shelf-${id}`} role="tab" aria-selected={part === id} aria-controls="shelf-part" tabIndex={part === id ? 0 : -1} onClick={() => choose(id)}>{name}</button>)}</div>
      <div id="shelf-part" role="tabpanel" aria-labelledby={`shelf-${part}`}>{part === 'books' ? <FreeBooks /> : <PaperSearch />}</div>
    </div>
  )
}
function FreeBooks() {
  const books = useShelf()
  const [words, setWords] = useState(''), [field, setField] = useState(''), [level, setLevel] = useState('')
  if (!books) return null
  const wanted = plain(words).split(/\s+/).filter(Boolean)
  const shown = books.filter((b) => (!field || b.field === field) && (!level || b.level === level) && wanted.every((w) => plain([b.title, ...b.authors, b.field, b.why].join(' ')).includes(w)))
  const fields = [...new Set(books.map((b) => b.field))]
  return (
    <>
      <p className="soft">{books.length} good books that everyone may download. The files come straight from the authors and publishers.</p>
      <div className="shelf-filters">
        <input type="search" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Search by title, author or what you build" aria-label="Search the free books" />
        <select value={field} onChange={(e) => setField(e.target.value)} aria-label="Field"><option value="">All fields</option>{fields.map((f) => <option key={f}>{f}</option>)}</select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Level"><option value="">All levels</option>{Object.entries(LEVELS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </div>
      {!shown.length && <p className="soft" role="status">No book here fits. Try another word, or all fields.</p>}
      {fields.filter((f) => shown.some((b) => b.field === f)).map((f) => (
        <section key={f} aria-label={f}><h2>{f}</h2><ul>
          {shown.filter((b) => b.field === f).map((b) => (
            <li key={b.id}><div><h3 dir="auto">{b.title}</h3><span className="soft">{b.authors.join(', ')}</span><p>{b.why}</p>
              <p className="shelf-facts"><span>{LEVELS[b.level]}</span><span>{b.kind.toUpperCase()}, {size(b.megabytes)}{b.pages ? `, ${b.pages} pages` : ''}</span>
                <button className="link" onClick={() => outside(licenceLink(b))}>{b.licence}</button><button className="link" onClick={() => outside(b.home)}>About the book</button></p></div>
              <AddButton book={b} /></li>))}
        </ul></section>))}
    </>
  )
}
