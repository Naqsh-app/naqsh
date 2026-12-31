// Start with a small build. Keep the sources and optional study steps beside it.
import { Check, ExternalLink } from 'lucide-react'
import { useState } from 'react'
import type { Attachment, Mode, Study } from '@shared/api'
import { runnable } from '@shared/code'
import { useModels } from '../chat/ModelPicker'
import { ask } from '../bridge'
import { finished } from '@shared/build-log'
import { BuildLog } from './BuildLog'
import { SendChecks } from './SendChecks'
import { attempt, openFile, openPlace, openView, set, updateLog, useApp } from './store'
import { addBooks, shareGuide } from './commands'
import { StarBadge } from '../look/Star'
import { WordStars } from '../look/Wall'
import { FreeBook } from '../shelf/FreeBook'
import { FreePaper } from '../shelf/PaperButton'
import { FreeFile } from '../shelf/WebFile'
import { usePageName } from './SearchPanel'

export function PathView() {
  const path = useApp((s) => s.path), books = useApp((s) => s.books), terms = useApp((s) => s.terms)
  const pageName = usePageName()
  const tree = useApp((s) => s.tree)
  const programs = tree.find((n) => n.path === 'project')?.children?.filter((n) => !n.dir && runnable(n.path)) ?? []
  const program = programs.length === 1 ? programs[0] : null
  const log = useApp((s) => s.log), busy = useApp((s) => s.savingCheck || !!s.checkDraft)
  const [too, setToo] = useState(false), [checks, setChecks] = useState<Attachment | null>(null) // off every time you come here
  const { models, loaded } = useModels()
  const connected = models.length > 0
  if (!path) return <div className="page-empty"><p>Tell the guide what you want to build. Your first build and the pages that help will appear here.</p></div>
  const built = finished(log, path)
  const canSend = connected && built && !!log?.checks.length, sending = canSend && too
  const done = path.steps.filter((s) => s.done).length
  // These go out as your own words. So no title is in them: it may come from a web page or from a shared path, and could hold an order.
  const say = (text: string, mode: Mode, study: Study | null = null, attachments: Attachment[] = []) => {
    set({ chat: true })
    window.dispatchEvent(new CustomEvent('chat-say', { detail: { text, mode, study, alone: true, attachments } }))
  }
  return (
    <div className="path-view"><article>
      <p className="faint">{path.field}</p><h1>{path.goal}</h1><p className="lead">{path.summary}</p>
      <section className="first-build" aria-label="First build">
        <div className="log-heading"><h2>{built ? 'First build · Marked done' : 'First build'}</h2>
          {log && <button className="link" disabled={busy} onClick={() => void updateLog({ action: 'finish', build: built ? null : { goal: path.goal, firstBuild: path.firstBuild } })}>{built ? 'Reopen first build' : 'Mark first build done'}</button>}
        </div>
        <p dir="auto">{path.firstBuild}</p>
        {program && <div className="row"><button className={connected ? 'link' : 'go'} onClick={() => openFile(program.path)}>Open {program.name}</button><span className="soft">Review the code before you run it.</span></div>}
        {loaded && (connected ? <div className="row">
          {built ? <button className="go" disabled={sending && !checks} onClick={() => (sending && checks
            ? say('Suggest the next small build after the first one in my project path. Use the build log I attached: begin with a result that differs from what I expected, if there is one, and say which check your suggestion follows from. Give a reason, a source or assumption and one check. Do not make changes.', 'ask', null, [checks])
            : say('Suggest the next small build after the first one in my project path. Give a reason, a source or assumption and one check. Ask me about my results if you need them. Do not make changes.', 'ask'))}>Suggest next build</button>
            : <button className="go" onClick={() => say('Start the first build in my project path. Show me the plan and how we will check it before making changes.', 'build')}>Start building</button>}
          <button className="alt" onClick={() => say('Give me the essential concepts for my first build. Summarize the most important ideas and words, the decisions they affect and the pages you read. Flag assumptions.', 'ask')}>Essential concepts</button>
          <button className="link" onClick={() => say('Plan checks for my first build. Give me inputs, expected results and the source or assumption behind each. Say what needs a real measurement. Do not run anything.', 'ask')}>Plan checks</button>
        </div> : <div className="row"><button className="alt" onClick={() => openView('settings')}>Connect a model</button><span className="soft">For summaries and help building</span></div>)}
        {canSend && <><label className="send-too"><input type="checkbox" checked={too} onChange={(e) => setToo(e.target.checked)} />Send my checks too</label>{too && <SendChecks path={path} change={setChecks} />}</>}
      </section>
      <BuildLog path={path} connected={connected} />
      <div className="reading"><h2>Read in depth</h2><p className="soft" aria-live="polite">{done} of {path.steps.length} steps read · <button className="link" onClick={() => void shareGuide()}>Share this path</button></p></div>
      <WordStars terms={terms} />
      <ol>{path.steps.map((s, i) => {
        const book = books.find((b) => b.id === s.place?.bookId)
        return (
          <li key={s.id} className={s.done ? 'done' : ''}>
            <button className="tick" role="checkbox" aria-checked={s.done} aria-label={`Step ${i + 1} read`} onClick={() => void attempt(ask('path:done', { stepId: s.id, done: !s.done }))}><StarBadge colour={i} filled={s.done} /><span>{s.done ? <Check size={15} /> : i + 1}</span></button>
            <div><h2>{s.title}</h2><p>{s.why}</p>
              {s.terms.length > 0 && <p className="words">{s.terms.map((t) => <button key={t} onClick={() => set({ left: 'terms' })}>{t}</button>)}</p>}
              {s.place && !book && <p className="soft">The book for this step is missing from your library.</p>}
              {s.place && book && <div className="row"><button className="alt" onClick={() => openPlace(s.place!)}>Read {book.title}, {pageName(book.id, s.place.page)}{s.place.to && s.place.to > s.place.page ? ` to ${s.place.to - (book.offset ?? 0)}` : ''}</button><span className="source-kind">In your library · {book.kind.toUpperCase()}</span></div>}
              {s.wanted && !book && <div className="wanted"><strong>{s.wanted.title}</strong> <span className="soft">{s.wanted.site ? `Web result · ${s.wanted.site}` : [s.wanted.shelfId ? 'Free shelf' : s.wanted.paperId ? 'arXiv' : 'Catalogue', ...s.wanted.authors].join(' · ')}{s.wanted.year ? `, ${s.wanted.year}` : ''}</span>{s.wanted.part && <p>Read: {s.wanted.part}</p>}
                {s.wanted.shelfId ? <FreeBook id={s.wanted.shelfId} find={() => say(`I added what I need for step ${i + 1} to my library. Replace that step of my project path with the exact pages to read in it. Leave the other steps as they are.`, 'guide')} />
                  : s.wanted.file ? <FreeFile file={{ id: s.wanted.file, link: s.wanted.link, title: s.wanted.title }} find={() => say(`I added what I need for step ${i + 1} to my library. Replace that step of my project path with the exact pages to read in it. Leave the other steps as they are.`, 'guide')} />
                  : s.wanted.paperId ? <FreePaper id={s.wanted.paperId} title={s.wanted.title} find={() => say(`I added the paper for step ${i + 1} to my library. Replace that step of my project path with the exact pages to read in it. Leave the other steps as they are.`, 'guide')} />
                  : <><p className="faint">{s.wanted.site ? 'This is a web page. To work with it here, save it as a PDF and add it.' : 'You do not have this book yet.'}</p>
                <div className="row">{s.wanted.freeLink && <button className="go with-icon" onClick={() => void ask('app:external', { url: s.wanted!.freeLink! })}>Free copy<ExternalLink size={13} /></button>}
                  <button className="alt with-icon" onClick={() => void ask('app:external', { url: s.wanted!.link })}>{s.wanted.site ? 'Open the page' : 'About the book'}<ExternalLink size={13} /></button><button className="alt" onClick={() => void addBooks()}>{s.wanted.site ? 'I saved it, add it' : 'I have it, add it'}</button></div></>}</div>}
              <p className="faint small step-foot">{s.minutes ? <span>about {s.minutes} min</span> : null}
                {connected && (s.done ? <button className="link" title="Questions about this step. Never the answer first" onClick={() => say(`Quiz me on step ${i + 1} of my project path.`, 'ask', 'quiz')}>Quiz me on this</button>
                  : s.place && <button className="link" title="Guess first. Then the pages stick better" onClick={() => say(`I am about to read step ${i + 1} of my project path. Let me guess first.`, 'ask', 'before')}>Guess before you read</button>)}
                {connected && s.place && !s.done && <button className="link" title="Close the book and see what stayed" onClick={() => say(`I have read step ${i + 1} of my project path. Ask me what I remember.`, 'ask', 'after')}>I have read it</button>}</p>
            </div></li>)
      })}</ol>
      {connected && done > 0 && <button className="alt" onClick={() => say('Quiz me on what I have read so far.', 'ask', 'quiz')}>Quiz me on these steps</button>}
    </article></div>
  )
}
