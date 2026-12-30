// Papers on arXiv: search, read what each is about, add it with one click.
import { useEffect, useRef, useState } from 'react'
import type { Paper } from '@shared/api'
import { PaperButton, PaperPage } from './PaperButton'
import { findPapers, keep, useKept } from './part'

const EXAMPLES = ['legged robots survey', 'model predictive control tutorial', 'reinforcement learning introduction']
const names = (authors: string[]): string => authors.slice(0, 3).join(', ') + (authors.length > 3 ? ` and ${authors.length - 3} more` : '')

export function PaperSearch() {
  const { words, state, papers, problem, focus } = useKept()
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => { if (focus) { field.current?.focus(); keep({ focus: false }) } }, [focus])
  return (
    <>
      <p className="soft">A paper is a short report in which researchers show something new. It is harder to read than a book. A survey is a good start: it explains what is known about a subject.</p>
      <form className="shelf-filters" role="search" onSubmit={(e) => { e.preventDefault(); void findPapers() }}>
        <input ref={field} id="paper-words" type="search" maxLength={200} value={words} onChange={(e) => keep({ words: e.target.value })} placeholder="A few words in English, or a title" aria-label="Search for papers" />
        <button className="alt" disabled={!words.trim()}>Search</button>
      </form>
      <p className={state === 'failed' ? 'bad' : 'soft'} role="status">{state === 'busy' ? 'Searching arXiv...' : state === 'failed' ? problem : state !== 'done' ? ''
        : !papers.length ? 'arXiv has no paper with all these words. Try fewer words, in English, as an author would write them.' : papers.length === 1 ? 'One paper.' : `${papers.length} papers. The best fit comes first.`}</p>
      {state === 'idle' && <div className="shelf-tries"><span className="soft">For example:</span>{EXAMPLES.map((e) => <button key={e} className="link" onClick={() => { keep({ words: e }); void findPapers() }}>{e}</button>)}</div>}
      {state === 'done' && papers.length > 0 && <ul aria-label="Papers">{papers.map((p) => <Row key={p.id} paper={p} />)}</ul>}
      <p className="faint shelf-thanks">Thank you to arXiv for use of its open access interoperability. Your search words are sent to arxiv.org.</p>
    </>
  )
}
function Row({ paper }: { paper: Paper }) {
  return (
    <li><div><h3 dir="auto">{paper.title}</h3><p className="soft">{[names(paper.authors), paper.year].filter(Boolean).join(', ')}</p>
      <About paper={paper} /></div>
      <PaperButton id={paper.id} title={paper.title} /></li>
  )
}
/** Three lines, and the rest when you want it. */
function About({ paper: { id, title, summary } }: { paper: Paper }) {
  const box = useRef<HTMLParagraphElement>(null)
  const [open, setOpen] = useState(false), [long, setLong] = useState(false)
  useEffect(() => {
    const p = box.current!
    const look = new ResizeObserver(() => { if (p.classList.contains('short')) setLong(p.scrollHeight > p.clientHeight + 1) })
    look.observe(p)
    return () => look.disconnect()
  }, [])
  return <><p ref={box} className={`paper-text ${open ? '' : 'short'}`} dir="auto">{summary}</p>
    <p className="shelf-facts">{long && <button className="link" aria-expanded={open} aria-label={`${open ? 'Less' : 'More'} about ${title}`} onClick={() => setOpen(!open)}>{open ? 'less' : 'more'}</button>}<PaperPage id={id} title={title} /></p></>
}
