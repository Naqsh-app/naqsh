// Below the editor: what your programs say, and a shell.
import { ChevronDown, Plus, RotateCw, Square, SquareTerminal, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { recordCheck, set, useApp } from '../app/store'
import { ask } from '../bridge'
import { askAbout, closeTerminal, goTo, mount, placeOf, startTerminal } from './terminals'
import './terminal.css'

export default function TerminalPanel() {
  const terminals = useApp((s) => s.terminals), shown = useApp((s) => s.shown)
  const canLog = useApp((s) => !!s.path && !!s.log && !s.savingCheck), drafting = useApp((s) => !!s.checkDraft)
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => (shown && host.current ? mount(shown, host.current) : undefined), [shown])
  const now = terminals.find((t) => t.id === shown)
  const failed = now?.ended !== undefined && now.ended !== 0, place = failed ? placeOf(now.id) : null
  const height = (px: number) => { const v = Math.round(Math.max(110, Math.min(px, innerHeight * 0.75))); document.documentElement.style.setProperty('--terminal', `${v}px`); localStorage.setItem('size:terminal', String(v)) }
  const size = () => host.current!.closest('.terminal-panel')!.getBoundingClientRect().height
  return (
    <section className="terminal-panel" aria-label="Terminal">
      <div className="sill" role="separator" aria-orientation="horizontal" aria-label="Height of the terminal" tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); height(size() + (e.key === 'ArrowUp' ? 20 : -20)) } }}
        onPointerDown={(e) => { const from = e.clientY, was = size(), el = e.currentTarget; el.setPointerCapture(e.pointerId); el.onpointermove = (m) => height(was + from - m.clientY); el.onpointerup = () => { el.onpointermove = null } }} />
      <div className="terminal-tabs" role="tablist" aria-label="Terminals">
        {terminals.map((t) => (
          <div key={t.id} className={`terminal-tab ${t.id === shown ? 'on' : ''}`}>
            <button role="tab" aria-selected={t.id === shown} onClick={() => set({ shown: t.id })}><i className={t.ended === undefined ? 'runs' : t.ended ? 'broke' : ''} aria-hidden />{t.title}</button>
            <button className="close" aria-label={`Close ${t.title}`} onClick={() => closeTerminal(t.id)}><X size={12} /></button></div>))}
        <button className="icon small" title="New terminal" aria-label="New terminal" onClick={() => void startTerminal()}><Plus size={14} /></button>
        <span className="grow" />
        {now?.run && now.ended === undefined && <button className="icon small" title="Stop" aria-label="Stop the program" onClick={() => void ask('term:stop', { id: now.id })}><Square size={12} /></button>}
        {now?.run && <button className="icon small" title="Run again" aria-label="Run again" onClick={() => void startTerminal(now.run)}><RotateCw size={13} /></button>}
        <button className="icon small" title="Hide (Ctrl+`)" aria-label="Hide the terminal" onClick={() => set({ terminal: false })}><ChevronDown size={15} /></button>
      </div>
      {now?.ended !== undefined && <div className={`verdict ${failed ? 'bad-side' : ''}`} role="status">
        <span>{!now.run ? 'This terminal has ended.' : failed ? `Ended with an error (code ${now.ended}).` : 'Ended without an error.'}</span>
        {canLog && now.run && <button className="link" onClick={() => recordCheck({ file: now.run!, code: now.ended! })}>{drafting ? 'Resume check' : 'Record a check'}</button>}
        {place && <button className="link" onClick={() => goTo(place)}>Go to line {place.line}</button>}
        {failed && now.run && <><button className="alt" onClick={() => askAbout(now.id, 'explain')}>Explain the error</button><button className="alt" onClick={() => askAbout(now.id, 'fix')}>Fix it</button></>}
      </div>}
      <div className="terminal-host" ref={host} />
      {!terminals.length && <div className="page-empty"><SquareTerminal size={22} /><button className="link" onClick={() => void startTerminal()}>Open a terminal</button></div>}
    </section>
  )
}
