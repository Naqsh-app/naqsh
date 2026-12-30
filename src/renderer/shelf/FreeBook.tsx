// The one button for a free book, in the list and in a step of the reading path.
import { useEffect, useId, useRef } from 'react'
import type { ShelfBook } from '@shared/api'
import { ask } from '../bridge'
import { attempt, useApp } from '../app/store'
import { percent, size, useShelf } from './useShelf'
import './shelf.css'

export interface AdderProps { title: string; state: ShelfBook['state']; progress?: number; text?: string; main?: boolean; add: () => void; cancel: () => void }
/** Add, then how far it is, then Open. For books and papers. */
export function Adder({ title, state, progress, text = 'Add', main = false, add, cancel }: AdderProps) {
  const name = useId(), box = useRef<HTMLSpanElement>(null), used = useRef(false)
  // The button you pressed is replaced by the next one. The keyboard stays with it, unless you went somewhere else.
  useEffect(() => { if (used.current && document.activeElement === document.body) box.current?.querySelector('button')?.focus() }, [state])
  const press = (what: () => void) => () => { used.current = true; what() }
  const done = progress ?? 0
  return <span ref={box} className="adder">{state === 'loading'
    ? <span className="shelf-loading"><progress value={progress} max={1} aria-label={`Adding ${title}`} /><span className="soft">{progress === undefined ? 'Waiting' : done < 1 ? percent(done) : 'Almost there'}</span>
      {done < 1 && <button className="alt" aria-describedby={name} onClick={press(cancel)}>Cancel</button>}<span id={name} hidden>{title}</span></span>
    // A book you have is opened where you were.
    : <button className={main && state === 'free' ? 'go' : 'alt'} aria-label={`${state === 'added' ? 'Open' : text}: ${title}`} onClick={press(add)}>{state === 'added' ? 'Open' : progress ? `Continue, ${percent(progress)} is here` : text}</button>}</span>
}
export function AddButton({ book, text, main }: { book: ShelfBook; text?: string; main?: boolean }) {
  return <Adder title={book.title} state={book.state} progress={book.state === 'loading' ? book.progress ?? 0 : book.progress} text={text} main={main}
    add={() => void attempt(ask('shelf:add', { id: book.id }))} cancel={() => void attempt(ask('shelf:cancel', { id: book.id }))} />
}

/** In the reading path: add the book, then ask the guide for the pages. */
export function FreeBook({ id, find }: { id: string; find: () => void }) {
  const book = useShelf()?.find((b) => b.id === id)
  if (!book) return null
  if (book.state !== 'added') return <div className="row shelf-step"><AddButton book={book} text="Add this free book" main /><span className="faint">{size(book.megabytes)}, {book.licence}</span></div>
  return <FindPages what="book" find={find}><AddButton book={book} /></FindPages>
}
/** The step after adding: the guide can only choose pages when the text is read. */
export function FindPages({ what, find, children }: { what: 'book' | 'paper' | 'file'; find: () => void; children: React.ReactNode }) {
  const reading = useApp((s) => s.books.some((b) => b.status === 'reading' || b.status === 'waiting'))
  return <div className="row shelf-step"><button className="go" disabled={reading} onClick={find}>Find the pages</button>{children}
    <span className="faint">{reading ? `NAQSH is still reading the ${what}. This takes a moment.` : `The ${what} is in your library.`}</span></div>
}
