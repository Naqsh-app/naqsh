// A paper on arXiv: its button in the list, in a step of the reading path, and as a link in an answer.
import type { ReactNode } from 'react'
import { PAPER_LINK, paperId, paperPage } from '@shared/papers'
import { ask } from '../bridge'
import { Adder, FindPages } from './FreeBook'
import { addPaper, cancelPaper, usePaper } from './papers'
import { percent } from './useShelf'
import './shelf.css'

export function PaperButton({ id, title, text, main }: { id: string; title: string; text?: string; main?: boolean }) {
  return <Adder title={title} {...usePaper(id)} text={text} main={main} add={() => void addPaper(id)} cancel={() => cancelPaper(id)} />
}
export const PaperPage = ({ id, title }: { id: string; title: string }) => (
  <button className="link" aria-label={`Page on arXiv: ${title}`} onClick={() => void ask('app:external', { url: paperPage(paperId(id) ?? '') })}>Page on arXiv</button>)

/** In the reading path: add the paper, then ask the guide for the pages. The same as FreeBook. */
export function FreePaper({ id, title, find }: { id: string; title: string; find: () => void }) {
  const { state } = usePaper(id)
  if (state !== 'added') return <div className="row shelf-step"><PaperButton id={id} title={title} text="Add this paper" main /><PaperPage id={id} title={title} /></div>
  return <FindPages what="paper" find={find}><PaperButton id={id} title={title} /></FindPages>
}

/** The id in naqsh://paper/2102.13544, or null. */
export const paperOf = (link: string): string | null => (link.startsWith(PAPER_LINK) ? paperId(link.slice(PAPER_LINK.length)) : null)
/** In an answer or a note: a click adds the paper, or opens it when it is here. */
export function PaperLink({ id, children }: { id: string; children: ReactNode }) {
  const { state, progress } = usePaper(id)
  const hint = { free: 'Add this paper from arXiv to your library', loading: 'This paper is on its way', added: 'Open this paper' }[state]
  const go = () => void addPaper(id, true)
  // Not a <button>: that is one block, and the name of a paper is long enough to need two lines.
  return <span className="link paper-link" role="button" tabIndex={0} title={hint} onClick={go} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } }}>{children}
    <span className="faint"> ({state === 'loading' ? progress === undefined ? 'waiting' : percent(progress) : state === 'added' ? 'paper, in your library' : 'paper, click to add'})</span></span>
}
