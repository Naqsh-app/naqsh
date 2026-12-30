// Remember: one word at a time. You say it first, then you see the meaning, compare, and choose. Then it stops.
import { Mic } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Place, RecallCard } from '@shared/api'
import { usePageName } from '../app/SearchPanel'
import { attempt, closeTab, get, openPlace, set, toast, useApp } from '../app/store'
import { ask } from '../bridge'
import { useDictation } from '../chat/useDictation'
import { afterAnswer, comesBack, dayOf, follow, fresh, isFirst, isRepeat, nextWord, question, weekDays, when, words, type Grade, type Session } from './session'
import { useRecall } from './useRecall'
import './recall.css'

const GRADES: { grade: Grade; name: string }[] = [{ grade: 'good', name: 'I knew it' }, { grade: 'hard', name: 'Almost' }, { grade: 'again', name: 'Not yet' }]
// A hidden tab is taken down. What you typed stays here until you come back.
const sittings = new Map<string, Session>()

export function Week({ week, today }: { week: number[]; today: string }) {
  if (!week.some(Boolean)) return null
  const most = Math.max(12, ...week)
  return (
    <section className="recall-week">
      <h2 id="recall-week">Answers in the last 7 days</h2>
      <ol aria-labelledby="recall-week">{weekDays(week, today).map((day, i) => (
        <li key={i}><span className="recall-count">{day.count}</span><i aria-hidden style={{ height: day.count ? 4 + Math.round((day.count / most) * 28) : 2 }} className={day.count ? '' : 'none'} /><span>{day.name}</span></li>))}</ol>
    </section>
  )
}
export function Rest({ session, week, later, next, today, leave }: { session: Session; week: number[]; later: number; next: string | null; today: string; leave: () => void }) {
  const ended = session.done.length > 0 || (week.at(-1) ?? 0) > 0
  const close = <button className="alt recall-land" onClick={leave}>Close</button>
  if (!ended && !later) return <div className="recall-rest"><h1>No words yet</h1><p>A word comes here one day after you finish a step of your project path that teaches it, or explain it in your own words.</p><div className="recall-row">{close}</div></div>
  const known = session.done.some((d) => d.due === next)
  return (
    <div className="recall-rest">
      <h1>{ended ? 'That is all for today.' : 'Nothing to do today.'}</h1>
      {session.done.length > 0 && <ul className="recall-done">{[...session.done].sort((a, b) => a.due.localeCompare(b.due)).map((d) => <li key={d.term}><strong>{d.term}</strong><span>comes back {when(d.due, today)}</span></li>)}</ul>}
      {next && !known && <p className="soft">{session.done.length ? 'Other words come' : 'The next word comes'} back {when(next, today)}.</p>}
      <Week week={week} today={today} />
      <div className="recall-row">{close}</div>
    </div>
  )
}
const Said = ({ name, children }: { name: string; children: string }) => <section><h2>{name}</h2><blockquote dir="auto">{children}</blockquote></section>

export function Compare({ card, said, today, link, replace, replaced, choose }: { card: RecallCard; said: string; today: string; link: ReactNode; replace: () => void; replaced: boolean; choose: (grade: Grade) => void }) {
  return (
    <div className="recall-compare">
      {said && <Said name="You said today">{said}</Said>}
      <section><h2>The meaning</h2>{card.meaning.trim() ? <p className="recall-meaning" dir="auto">{card.meaning}</p> : <p className="soft">No meaning is saved for this word. Compare with the page.</p>}</section>
      {card.yourWords && <Said name="Your earlier words">{card.yourWords}</Said>}
      <div className="recall-links">{link}{said && card.yourWords && said !== card.yourWords.trim() && <button className="link" onClick={replace}>{replaced ? 'Go back to my earlier words' : 'Keep today\'s words instead of the earlier ones'}</button>}</div>
      <div className="recall-grades" role="group" aria-label="Did you know it?">{GRADES.map(({ grade, name }, i) => (
        <button key={grade} aria-keyshortcuts={String(i + 1)} onClick={() => choose(grade)}><span><kbd aria-hidden>{i + 1}</kbd>{name}</span><small>comes back {when(comesBack(card, grade, today), today)}</small></button>))}</div>
    </div>
  )
}

/** Answer the words that are due today. */
export function RecallView() {
  const folder = useApp((s) => s.workspace!.folder), books = useApp((s) => s.books)
  const pageName = usePageName()
  const [state, setState] = useRecall()
  const [, redraw] = useState(0)
  const [status, setStatus] = useState('')
  const [replaced, setReplaced] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const busy = useRef(false), moved = useRef(true) // moved: you did something here, so the focus may follow
  const today = dayOf(new Date())
  const session = state && follow(sittings.get(folder) ?? fresh(today), state, today)
  useEffect(() => { if (session) sittings.set(folder, session) })
  const put = (next: Session) => { sittings.set(folder, next); redraw((n) => n + 1) }
  const dictation = useDictation((heard) => { const now = sittings.get(folder); if (now) put({ ...now, words: now.words ? `${now.words.trimEnd()} ${heard}` : heard }) })

  const card = session?.card ?? null, phase = session?.phase
  const checked = useApp((s) => s.terms.find((t) => t.term === card?.term)?.state === 'explained')
  const scene = session && (card ? `${card.term}:${phase}:${card.seen}` : 'rest')
  useEffect(() => {
    if (!scene || !moved.current) return
    moved.current = false
    root.current?.querySelector<HTMLElement>('.recall-land')?.focus()
    root.current?.scrollIntoView?.({ block: 'start' })
  }, [scene])

  if (!state || !session) return <div className="recall" />
  const go = (next: Session) => { moved.current = true; setReplaced(false); put(next) }
  const leave = () => closeTab('recall')
  const said = session.words.trim(), quiet = dictation.state === 'idle'

  const choose = async (grade: Grade, text = said) => {
    if (!card || busy.current) return
    busy.current = true
    const next = await attempt(ask('recall:answer', { term: card.term, grade, ...(text ? { words: text } : {}) }))
    busy.current = false
    if (!next) return
    setState(next)
    setStatus(`${card.term} comes back ${when(comesBack(card, grade, today), today)}.`)
    go(afterAnswer({ ...session, card }, grade, next, today))
  }
  const compare = (without = false) => {
    if (!card || !quiet) return
    if (!said && !without && !session.nudged) { setStatus('Try to say it first. Press Enter again to see the meaning.'); return put({ ...session, nudged: true }) }
    setStatus(`${card.meaning.trim() ? `The meaning: ${card.meaning}` : 'No meaning is saved.'} Press 1 if you knew it, 2 for almost, 3 for not yet.`)
    go({ ...session, phase: 'compare' })
  }
  const place = card?.place && books.some((b) => b.id === card.place!.bookId) ? card.place : null
  const nameOf = (p: Place) => `${pageName(p.bookId, p.page)} in ${books.find((b) => b.id === p.bookId)?.title ?? 'the book'}`
  /** Beside the word when there is room, otherwise in front of it. */
  const read = async () => {
    if (!card) return
    let to: Place | null = place
    if (!to) {
      const hits = await attempt(ask('books:search', { query: card.term, limit: 5 }))
      if (!hits) return
      const hit = hits.find((h) => h.teaches) ?? hits[0]
      if (!hit) return toast(`"${card.term}" is not in your books.`)
      to = { bookId: hit.bookId, page: hit.page, ...(hit.quote ? { quote: hit.quote } : {}) }
    }
    const here = get().sides[1].tabs.some((t) => t.id === 'recall') ? 1 : 0
    openPlace(to, (root.current?.clientWidth ?? 0) >= 800 || get().sides[1].tabs.length ? (here ? 0 : 1) : here)
  }
  const askAi = () => {
    if (!card) return
    set({ chat: true })
    window.dispatchEvent(new CustomEvent('chat-say', { detail: { mode: 'ask', text: question(card, said, place ? nameOf(place) : undefined) } }))
  }
  const checkAi = () => {
    if (!card) return
    set({ chat: true })
    window.dispatchEvent(new CustomEvent('chat-say', { detail: { mode: 'ask', text: `My explanation of "${card.term}": ${said}\n\nIs the idea right? If it is, mark the word as explained.` } }))
  }
  const keepToday = () => {
    if (!card?.yourWords) return
    const back = replaced
    void attempt(ask('terms:save', { term: card.term, meaning: '', state: 'read', yourWords: back ? card.yourWords : said })).then((ok) => { if (ok) { setReplaced(!back); setStatus(back ? 'Your earlier words are back.' : 'Today\'s words are saved.') } })
  }
  const keys = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') { e.preventDefault(); return leave() }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && phase === 'ask' && card) { e.preventDefault(); return dictation.toggle() } // otherwise it goes to the chat
    if (phase === 'compare' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && ['1', '2', '3'].includes(e.key)) { e.preventDefault(); void choose(GRADES[Number(e.key) - 1]!.grade) }
  }
  const first = card && isFirst(card)
  const finish = () => { if (quiet && said) void (first ? choose('hard') : compare()); else if (quiet && !first) compare(); else if (!quiet) dictation.state === 'listening' && dictation.toggle() }
  const pageLink = card && <button className="link" onClick={() => void read()}>{place ? `Read ${nameOf(place)}` : 'Find this word in your books'}</button>

  return (
    <div className="recall" ref={root} tabIndex={-1} onKeyDown={keys}>
      <p className="sr" role="status" aria-live="polite">{status}</p>
      {!card ? <Rest session={session} week={state.week} later={state.later} next={state.next} today={today} leave={leave} /> : (
        <article className="recall-in">
          <p className="soft recall-left">{phase === 'missed' ? 'Not yet' : isRepeat(card, today) ? 'Once more' : `${words(state.due.length)} left today`}</p>
          <h1 dir="auto">{card.term}</h1>
          {phase === 'ask' && <>
            <p id="recall-task">{first ? 'There is no meaning for this word yet. Read the page, then write your first explanation.' : 'What does it mean? Say it in your own words.'}</p>
            {first && <div className="recall-row"><button className="alt recall-land" onClick={() => void read()}>{place ? `Read ${nameOf(place)}` : 'Find this word in your books'}</button></div>}
            <div className="recall-box">
              <textarea key={`${card.term}:${card.seen}`} className={first ? '' : 'recall-land'} rows={4} dir="auto" value={session.words} aria-label={`${card.term}, in your own words`} aria-describedby="recall-task" onChange={(e) => put({ ...session, words: e.target.value })}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.repeat && !e.nativeEvent.isComposing) { e.preventDefault(); finish() } }} />
              <button className={`icon recall-mic ${dictation.state}`} aria-label={dictation.state === 'listening' ? 'Stop dictating' : 'Dictate'} title={dictation.hint} aria-pressed={dictation.state === 'listening'} onClick={dictation.toggle}><Mic size={16} /></button>
            </div>
            <p className="soft recall-hint">{!quiet ? dictation.hint : session.nudged && !said ? 'Try to say it first. Press Enter again to see the meaning.' : ''}</p>
            {first ? <div className="recall-row"><button className="go" disabled={!said || !quiet} onClick={finish}>Save my words</button><button className="alt" onClick={askAi}>Ask the AI</button><button className="alt" disabled={!quiet} onClick={() => void choose('hard', '')}>Tomorrow</button></div>
              : <div className="recall-row"><button className="go" disabled={!said || !quiet} onClick={finish}>Compare</button><button className="alt" disabled={!quiet} onClick={() => compare(true)}>Show the meaning</button></div>}
          </>}
          {phase === 'compare' && <div className="recall-land recall-focus" tabIndex={-1}><Compare card={card} said={said} today={today} link={pageLink} replace={keepToday} replaced={replaced} choose={(grade) => void choose(grade)} />{said && !checked && <p className="soft recall-hint">This word is not fully yours yet. <button className="link" onClick={checkAi}>Let the AI check my explanation</button></p>}</div>}
          {phase === 'missed' && <>
            {card.meaning.trim() && <p className="recall-meaning" dir="auto">{card.meaning}</p>}
            <p className="soft">{state.due.some((c) => c.term === card.term) ? 'It is asked once more today, and comes back tomorrow.' : 'It comes back tomorrow.'}</p>
            <div className="recall-row"><button className="go recall-land" onClick={() => go(nextWord(session, state, today))}>{state.due.length ? 'Next word' : 'Done'}</button>
              <button className="alt" onClick={() => void read()}>{place ? 'Read the page again' : 'Find this word in your books'}</button><button className="alt" onClick={askAi}>Ask the AI</button></div>
          </>}
        </article>)}
    </div>
  )
}
