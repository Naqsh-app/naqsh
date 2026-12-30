// The workbench: rail, left panel, one or two editors, chat, status.
import { BookMarked, Columns2, Files, Folders, Layers, MessageSquare, Network, PanelLeft, Route, Search, Settings, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChatPanel } from '../chat/ChatPanel'
import { listenForQuotes } from '../editor/Editor'
import { isPicture } from '@shared/pictures'
import { finished } from '@shared/build-log'
import { Picture } from '../editor/Picture'
import { ask, pathOf } from '../bridge'
import { useRecall } from '../recall/useRecall'
import { addBooks, newNote, runCommand } from './commands'
import { Explorer } from './Explorer'
import { Guard } from './Guard'
import { Appearance } from '../look/Appearance'
import { Banner } from '../look/Banner'
import { flip, useLook } from '../look/look'
import { Logo } from '../look/Star'
import { Wall } from '../look/Wall'
import { PathView } from './PathView'
import { ProjectsPanel } from './ProjectsPanel'
import { SearchPanel } from './SearchPanel'
import { activate, attempt, closeTab, enter, get, moveToOther, openView, set, toast, useApp, type Tab } from './store'
import { TermsPanel } from './TermsPanel'
import './app.css'

const Reader = lazy(() => import('../reader/Reader').then((m) => ({ default: m.Reader })))
const GraphView = lazy(() => import('../graph/GraphView').then((m) => ({ default: m.GraphView })))
const Connections = lazy(() => import('../settings/Connections').then((m) => ({ default: m.Connections })))
const ShelfView = lazy(() => import('../shelf/ShelfView').then((m) => ({ default: m.ShelfView })))
const RecallView = lazy(() => import('../recall/RecallView').then((m) => ({ default: m.RecallView })))
const Voice = lazy(() => import('../settings/Voice').then((m) => ({ default: m.Voice })))
const TerminalPanel = lazy(() => import('../code/TerminalPanel'))
const Editor = lazy(() => import('../editor/Editor').then((m) => ({ default: m.Editor })))

function useTitle(): (tab: Tab) => string {
  const books = useApp((s) => s.books)
  return (tab) => tab.kind === 'book' ? (books.find((b) => b.id === tab.bookId)?.title ?? 'Book') : tab.kind === 'file' ? tab.path.replace(/^.*\//, '').replace(/\.md$/, '') : { path: 'Project path', graph: 'Graph', settings: 'Settings', shelf: 'Books and papers', recall: 'Remember' }[tab.kind]
}
function Body({ tab, active }: { tab: Tab; active: boolean }): ReactNode {
  const books = useApp((s) => s.books)
  if (tab.kind === 'book') {
    const book = books.find((b) => b.id === tab.bookId)
    return book ? <Reader book={book} place={tab.place} jump={tab.jump} active={active} /> : <div className="page-empty"><p>This book is not in the project any more.</p></div>
  }
  if (tab.kind === 'file' && isPicture(tab.path)) return <Picture path={tab.path} />
  if (tab.kind === 'file') return <Editor path={tab.path} active={active} line={tab.line} jump={tab.jump} />
  if (tab.kind === 'shelf') return <ShelfView />
  if (tab.kind === 'recall') return <RecallView />
  return tab.kind === 'graph' ? <GraphView /> : tab.kind === 'settings' ? <div className="settings-all"><Connections /><Voice /><Appearance /></div> : <PathView />
}
function Example() {
  const [busy, setBusy] = useState(false)
  const create = async () => {
    setBusy(true)
    const project = await attempt(ask('guide:example'))
    if (project) await attempt(enter(project))
    setBusy(false)
  }
  return <div className="example"><button className="alt" disabled={busy} onClick={() => void create()}>{busy ? 'Creating example...' : 'Try an example project'}</button>
    <p className="soft small">Creates a temperature logger with a PDF and Python code. No AI needed.</p></div>
}
function Group({ side }: { side: 0 | 1 }) {
  const group = useApp((s) => s.sides[side]), focused = useApp((s) => s.focused), terms = useApp((s) => s.terms), stars = useLook().wall === 'stars', project = useApp((s) => !!s.workspace)
  const title = useTitle()
  return (
    <div className={`group ${focused === side ? 'focused' : ''}`} onPointerDownCapture={() => { if (get().focused !== side) set({ focused: side }) }}>
      <div className="tabs" role="tablist">
        {group.tabs.map((t) => (
          <div key={t.id} className={`tab ${t.id === group.active ? 'on' : ''}`} onAuxClick={(e) => { if (e.button === 1) closeTab(t.id) }}>
            <button role="tab" aria-selected={t.id === group.active} title={title(t)} onClick={() => activate(t.id, side)}>{title(t)}</button>
            <button className="close" aria-label={`Close ${title(t)}`} onClick={() => closeTab(t.id)}><X size={12} /></button></div>))}
        <span className="grow" />
        {group.active && <button className="icon" title="Move to the other side" aria-label="Move tab to the other side" onClick={() => moveToOther(group.active!)}><Columns2 size={14} /></button>}
      </div>
      <div className="group-body">
        {group.tabs.map((t) => <div key={t.id} className="body" hidden={t.id !== group.active}><Guard name={title(t)}><Suspense fallback={null}>{(t.id === group.active || t.kind === 'book') && <Body tab={t} active={t.id === group.active && focused === side} />}</Suspense></Guard></div>)}
        {!group.tabs.length && !project && <><Wall /><div className="page-empty over"><div className="plate wide"><Banner width={440} /><p className="motto"><span lang="ar" dir="rtl">نقش</span> naqsh, to engrave: what you understand stays.</p><Example /></div></div></>}
        {!group.tabs.length && project && <><Wall terms={terms} /><div className="page-empty over"><div className="plate"><Logo size={46} /><p>Open a book on the left, or say in the chat what you want to build.</p><p className="faint">{terms.length ? `${stars ? 'Each star is a word. ' : ''}You explained ${terms.filter((t) => t.state === 'explained').length} of ${terms.length === 1 ? 'one word' : `${terms.length} words`}.` : 'Ctrl+P goes anywhere'}</p></div></div></>}
      </div>
    </div>
  )
}
function Handle({ name, edge }: { name: string; edge: 1 | -1 }) {
  const bar = useRef<HTMLDivElement>(null)
  const size = () => (edge === 1 ? bar.current!.previousElementSibling! : bar.current!.nextElementSibling!).getBoundingClientRect().width // what you see: in a narrow window that is less than you chose
  const apply = (px: number) => { const v = Math.round(Math.max(name === 'chat' ? 300 : 180, Math.min(px, innerWidth * 0.5))); document.documentElement.style.setProperty(`--${name}`, `${v}px`); localStorage.setItem(`size:${name}`, String(v)) }
  return <div ref={bar} className="handle" role="separator" aria-orientation="vertical" aria-label={`Width of the ${name} panel`} tabIndex={0}
    onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') apply(size() + (e.key === 'ArrowRight' ? 20 : -20) * edge) }}
    onPointerDown={(e) => { const from = e.clientX, was = size(), el = e.currentTarget; el.setPointerCapture(e.pointerId); el.onpointermove = (m) => apply(was + (m.clientX - from) * edge); el.onpointerup = () => { el.onpointermove = null } }} />
}
for (const [name, normal] of [['left', 260], ['chat', 420], ['terminal', 240]] as const) document.documentElement.style.setProperty(`--${name}`, `${Number(localStorage.getItem(`size:${name}`)) || normal}px`)

export function Workbench() {
  const workspace = useApp((s) => s.workspace), first = useApp((s) => s.first), left = useApp((s) => s.left), chat = useApp((s) => s.chat), split = useApp((s) => s.sides[1].tabs.length > 0)
  const path = useApp((s) => s.path), terms = useApp((s) => s.terms), books = useApp((s) => s.books), terminal = useApp((s) => s.terminal), running = useApp((s) => s.terminals.filter((t) => t.ended === undefined).length)
  useEffect(() => { let stop = () => {}, live = true; void import('../code/terminals').then((m) => { if (live) { const quiet = m.listenToTerminals(); stop = () => { quiet(); m.forgetTerminals() } } }); return () => { live = false; stop() } }, [])
  const log = useApp((s) => s.log), count = log?.checks.length ?? 0
  const [drop, setDrop] = useState(false)
  const recall = useRecall()[0], due = (workspace && recall?.due.length) || 0
  const depth = useRef(0)
  useEffect(() => listenForQuotes((name) => newNote(name, get().focused === 0 ? 1 : 0)), [])
  useEffect(() => { const need = () => { openView('settings'); toast('Connect an AI model first.') }; window.addEventListener('need-model', need); return () => window.removeEventListener('need-model', need) }, [])
  useEffect(() => { if (first) void ask('ai:models').then((m) => { if (!m.models.length) openView('settings') }).catch(() => {}) }, [first])
  const rail = (id: 'projects' | 'explorer' | 'search' | 'terms', label: string, icon: ReactNode) => <button className="icon" title={label} aria-label={label} aria-pressed={left === id} onClick={() => set({ left: left === id ? null : id })}>{icon}</button>
  const reading = books.filter((b) => b.status === 'reading' || b.status === 'waiting').length
  return (
    <div className="workbench" onDragEnter={(e) => { if (e.dataTransfer.types.includes('Files')) { depth.current++; setDrop(true) } }} onDragLeave={() => { if (--depth.current <= 0) { depth.current = 0; setDrop(false) } }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); depth.current = 0; setDrop(false); const files = [...e.dataTransfer.files].map(pathOf).filter((f) => /\.(pdf|epub)$/i.test(f)); if (files.length) void addBooks(files); else toast('Only PDF and EPUB files can be added as books.', true) }}>
      <header className="titlebar">
        <span className="brand"><Logo size={19} /></span><strong title={workspace?.folder}>{workspace?.name ?? 'No project'}</strong>
        <button className="goto" onClick={() => window.dispatchEvent(new Event('show-palette'))}><Search size={12} />Go to anything<kbd>Ctrl+P</kbd></button>
        <span className="tools"><button className="icon" aria-label="Left panel" aria-pressed={!!left} onClick={() => runCommand('toggle-left')}><PanelLeft size={15} /></button><button className="icon" aria-label="Chat panel" aria-pressed={chat} onClick={() => runCommand('toggle-right')}><MessageSquare size={15} /></button></span>
      </header>
      <div className="columns">
        <nav className="rail" aria-label="Panels">{rail('projects', 'Projects', <Folders size={18} />)}{rail('explorer', 'Books and files', <Files size={18} />)}{rail('search', 'Search (Ctrl+Shift+F)', <Search size={18} />)}{rail('terms', 'Words', <BookMarked size={18} />)}
          <button className="icon" title="Project path" aria-label="Project path" disabled={!workspace} onClick={() => openView('path')}><Route size={18} /></button><button className="icon" title="Graph (Ctrl+G)" aria-label="Graph" disabled={!workspace} onClick={() => openView('graph')}><Network size={18} /></button>
          <button className="icon" title={due ? `Remember: ${due} for today` : 'Remember'} aria-label={due ? `Remember, ${due} for today` : 'Remember'} disabled={!workspace} onClick={() => openView('recall')}><Layers size={18} />{due > 0 && <i className="due" aria-hidden />}</button>
          <span className="grow" /><button className="icon" title="Settings and AI models" aria-label="Settings" onClick={() => openView('settings')}><Settings size={18} /></button></nav>
        {left && <><aside className="left"><Guard key={left} name="This panel">{left === 'projects' ? <ProjectsPanel /> : left === 'explorer' ? <Explorer /> : left === 'search' ? <SearchPanel /> : <TermsPanel />}</Guard></aside><Handle name="left" edge={1} /></>}
        <div className="middle"><main className={`center ${split ? 'split' : ''}`}><Group side={0} />{split && <Group side={1} />}</main>
          {terminal && <Guard name="The terminal"><Suspense fallback={null}><TerminalPanel /></Suspense></Guard>}</div>
        <div className="right" hidden={!chat}><Handle name="chat" edge={-1} /><div className="right-in"><Guard name="The chat"><ChatPanel first={first} /></Guard></div></div>
      </div>
      <footer className="status">
        {path && <button onClick={() => openView('path')}>{finished(log, path) ? 'First build marked done' : 'First build'}{log && ` · ${count} ${count === 1 ? 'check' : 'checks'} recorded`}</button>}
        {!path && terms.length > 0 && <button onClick={() => set({ left: 'terms' })}>{terms.filter((t) => t.state === 'explained').length} of {terms.length} words explained</button>}
        {due > 0 && <button className="accent" onClick={() => openView('recall')}>{due === 1 ? '1 word' : `${due} words`} to remember</button>}
        {reading > 0 && <span>Reading {reading === 1 ? 'one book' : `${reading} books`} to make {reading === 1 ? 'it' : 'them'} searchable</span>}
        <span className="grow" />{workspace && <button onClick={() => runCommand('terminal')}>Terminal{running && !terminal ? ` (${running} running)` : ''}</button>}<button onClick={flip}>Light or dark</button>
      </footer>
      {drop && <div className="dropping"><p>Drop to add the books to {workspace ? 'this' : 'a new'} project</p></div>}
    </div>
  )
}
