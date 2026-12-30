// The model choice at the bottom of the chat, like in Cursor.
import { Check, ChevronDown, Star } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as Key } from 'react'
import type { Model, Provider } from '@shared/api'
import { attempt, openView } from '../app/store'
import { ask, on } from '../bridge'

const WELL_KNOWN = ['claude-code', 'openai', 'google', 'xai', 'github-copilot']

export function useModels() {
  const [state, setState] = useState<{ models: Model[]; current: string | null; thinking: string; loaded: boolean }>({ models: [], current: null, thinking: '', loaded: false })
  const load = useCallback(() => void ask('ai:models').then((s) => setState({ ...s, loaded: true })).catch(() => setState((s) => ({ ...s, loaded: true }))), [])
  useEffect(() => { load(); return on('ai:changed', load) }, [load])
  const choose = async (input: { model?: string; thinking?: string; favourite?: string }) => { await attempt(ask('ai:choose', input)); load() }
  return { ...state, choose }
}
export function ModelPicker({ models, current, thinking, choose }: ReturnType<typeof useModels>) {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [older, setOlder] = useState(false)
  const [others, setOthers] = useState<Provider[]>([]) // well-known providers that are not connected yet
  const box = useRef<HTMLDivElement>(null), pill = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => { if (e instanceof KeyboardEvent) { if (e.key === 'Escape') leave() } else if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', close); window.addEventListener('keydown', close)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', close) }
  }, [open])
  useEffect(() => { if (open) void ask('ai:providers').then((all) => setOthers(all.filter((p) => !p.connected && WELL_KNOWN.includes(p.id)))).catch(() => {}) }, [open])
  useEffect(() => { if (open) box.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' }) }, [open, others]) // the model you use now
  const leave = () => { setOpen(false); pill.current?.focus() }
  const take = (ref: string) => { void choose({ model: ref }); leave() }
  const connect = () => { setOpen(false); openView('settings') }
  /** The arrow keys go up and down the list, from the search box too. */
  const move = (e: Key) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const rows = [...box.current!.querySelectorAll<HTMLElement>('.popover input, .popover .grow, .popover .offered button, .popover > .link, .popover-list > .link')]
    const at = rows.findIndex((row) => row === document.activeElement || row.parentElement === document.activeElement?.parentElement && row.matches('.grow'))
    rows[(at + by + rows.length) % rows.length]?.focus()
  }
  const now = models.find((m) => m.ref === current)
  if (!models.length) return <button className="pill" onClick={() => openView('settings')}>Connect a model</button>
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = models.filter((m) => words.every((w) => `${m.name} ${m.provider} ${m.ref}`.toLowerCase().includes(w)))
  const old = (m: Model): boolean => Boolean(m.older) && !older && !words.length && m.ref !== current && !m.favourite // a search finds everything
  const listed = shown.filter((m) => !old(m)), hidden = shown.length - listed.length
  const groups = [['Favourites', listed.filter((m) => m.favourite)] as const, ...[...new Set(listed.map((m) => m.provider))].map((p) => [p, listed.filter((m) => m.provider === p)] as const)]
  const top = groups.find(([, list]) => list.length)?.[1][0] // Enter takes the first one you see
  const offered = others.filter((p) => words.every((w) => p.name.toLowerCase().includes(w)))
  return (
    <div className="picker" ref={box}>
      <button ref={pill} className="pill" title={now?.name} aria-haspopup="dialog" aria-expanded={open} onClick={() => { setOpen(!open); setFilter(''); setOlder(false) }}>
        <span className="model-name">{now?.name ?? 'Choose a model'}</span><ChevronDown size={13} />
      </button>
      {now && now.thinking.length > 0 && (
        <select className="pill" aria-label="Thinking level" value={thinking} onChange={(e) => void choose({ thinking: e.target.value })}>
          {now.thinking.map((level) => <option key={level} value={level}>{level === 'off' ? 'no thinking' : level}</option>)}
        </select>
      )}
      {open && (
        <div className="popover" role="dialog" aria-label="Models" onKeyDown={move}>
          <input autoFocus placeholder="Find a model" aria-label="Find a model" value={filter} onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); if (top) take(top.ref); else if (offered.length) connect() }} />
          <div className="popover-list">
            {groups.filter(([, list]) => list.length).map(([name, list]) => (
              <div key={name}><h3>{name}</h3>{list.map((m) => (
                <div className="option" key={m.ref}>
                  <button className="grow" title={m.name} aria-current={m.ref === current || undefined} onClick={() => take(m.ref)}>
                    {m.ref === current ? <Check size={13} /> : <span className="gap" />}<span className="model-name">{m.name}</span>
                  </button>
                  <button className={`star ${m.favourite ? 'on' : ''}`} aria-label={`${m.favourite ? 'Remove from' : 'Add to'} favourites: ${m.name}`} onClick={() => void choose({ favourite: m.ref })}><Star size={13} /></button>
                </div>))}</div>
            ))}
            {!shown.length && !offered.length && <p className="soft pad">No model matches.</p>}
            {hidden > 0 && <button className="link pad" onClick={() => setOlder(true)}>Show {hidden} older {hidden === 1 ? 'version' : 'versions'}</button>}
          </div>
          {offered.length > 0 && <div className="offered"><h3>Not connected yet</h3>{offered.map((p) => <button key={p.id} className="with-end" onClick={connect}>{p.name}<span className="link">Connect</span></button>)}</div>}
          <button className="link pad" onClick={connect}>All providers</button>
        </div>
      )}
    </div>
  )
}
