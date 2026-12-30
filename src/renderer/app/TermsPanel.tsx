// The words of your field. A word is yours when you have said it in your own words.
import { useState } from 'react'
import type { Term } from '@shared/api'
import { ask } from '../bridge'
import { attempt, openPlace, set, useApp } from './store'
import { usePageName } from './SearchPanel'

const NAME: Record<Term['state'], string> = { new: 'new', read: 'read', explained: 'explained by you' }
export function TermsPanel() {
  const terms = useApp((s) => s.terms)
  const [open, setOpen] = useState<string | null>(null)
  const [words, setWords] = useState('')
  const pageName = usePageName()
  const known = terms.filter((t) => t.state === 'explained').length
  const check = (term: Term) => {
    set({ chat: true })
    window.dispatchEvent(new CustomEvent('chat-say', { detail: { mode: 'ask', text: `My explanation of "${term.term}": ${words.trim()}\n\nIs the idea right? If it is, mark the word as explained.` } }))
    setWords(''); setOpen(null)
  }
  if (!terms.length) return <p className="soft pad">The words you need appear here after your first prompt.</p>
  return (
    <div className="terms">
      <p className="soft pad">{known} of {terms.length} explained in your own words</p>
      {terms.map((t) => (
        <div key={t.term} className={`term ${t.state}`}>
          <button className="line" aria-expanded={open === t.term} onClick={() => { setOpen(open === t.term ? null : t.term); setWords('') }}><i aria-hidden /><strong>{t.term}</strong><em>{NAME[t.state]}</em></button>
          {open === t.term && <div className="term-in">
            {t.meaning ? <p>{t.meaning}</p> : <p className="soft">No meaning yet. Read the page, then say it in your own words.</p>}{t.yourWords && <blockquote>{t.yourWords}</blockquote>}
            {t.place && <button className="link" onClick={() => { openPlace(t.place!); if (t.state === 'new') void attempt(ask('terms:save', { ...t, state: 'read' })) }}>Read {pageName(t.place.bookId, t.place.page)}</button>}
            <textarea rows={2} aria-label={`Explain ${t.term} in your own words`} placeholder="Say it in your own words" value={words} onChange={(e) => setWords(e.target.value)} />
            <button className="alt" disabled={words.trim().length < 8} onClick={() => check(t)}>Check my explanation</button></div>}
        </div>))}
    </div>
  )
}
