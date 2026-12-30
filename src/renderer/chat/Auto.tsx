// What the AI may do without asking each time. Beside the modes, because it is about what happens next.
import { ShieldCheck, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Auto } from '@shared/api'
import { attempt } from '../app/store'
import { ask } from '../bridge'

const LEVELS: { id: Auto; name: string; short: string; hint: string }[] = [
  { id: 'ask', name: 'Ask me first', short: 'Asks first', hint: 'You see each change and each command, and decide.' },
  { id: 'files', name: 'Change files by itself', short: 'Auto: files', hint: 'Only in the project folder. You see the changes afterwards and can undo them. Commands still ask.' },
  { id: 'all', name: 'Change files and run commands', short: 'Auto: all', hint: 'Commands are locked in: they change only this project, and get no internet and none of your other files. NAQSH still asks when one needs the internet, or when the project has files with keys, such as .env.' },
]
export function AutoButton() {
  const [now, setNow] = useState<{ level: Auto; locked: boolean } | null>(null)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { void ask('ai:auto').then(setNow, () => {}) }, [])
  useEffect(() => {
    if (!open) return
    box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus()
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', away)
    return () => window.removeEventListener('pointerdown', away)
  }, [open])
  if (!now) return null
  const level = LEVELS.find((l) => l.id === now.level)!
  const pick = async (id: Auto) => { setOpen(false); const next = await attempt(ask('ai:auto', { level: id })); if (next) setNow(next) }
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); return setOpen(false) }
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key], items = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitemradio]')]
    if (by && open) { e.preventDefault(); items[(items.indexOf(document.activeElement as HTMLElement) + by + items.length) % items.length]?.focus() }
  }
  return (
    <div className="auto" ref={box} onKeyDown={key}>
      <button className={`with-icon auto-open ${now.level === 'ask' ? '' : 'on'}`} aria-haspopup="menu" aria-expanded={open} title="What the AI may do without asking" onClick={() => setOpen(!open)}>
        {now.level === 'ask' ? <ShieldCheck size={14} /> : <Zap size={14} />}<span>{level.short}</span></button>
      {open && <div className="popover study-menu auto-menu" role="menu" aria-label="What the AI may do without asking">
        {LEVELS.map((l) => <button key={l.id} role="menuitemradio" aria-checked={l.id === now.level} className={l.id === now.level ? 'on' : ''} onClick={() => void pick(l.id)}><strong>{l.name}</strong>
          <span className="soft">{l.id === 'all' && !now.locked ? 'This computer cannot lock commands in, so NAQSH still asks before each one.' : l.hint}</span></button>)}
        <p className="faint small">For this project, on this computer.</p>
      </div>}
    </div>
  )
}
