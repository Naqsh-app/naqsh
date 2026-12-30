// Ways to practise: the menu, and the line that shows which one is going on.
import { GraduationCap, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Study } from '@shared/api'

export interface Way { id: Study; name: string; hint: string; box: string; start?: string } // box: in the empty message box. start: what is sent when you write nothing yourself
export const WAYS: Way[] = [
  { id: 'teach', name: 'Teach me', hint: 'Step by step, from what you know to what you want to understand', box: 'Your answer. Short is fine' },
  { id: 'quiz', name: 'Quiz me', hint: 'Questions about what you have read. Never the answer first', box: 'Your answer, or a topic to be asked about', start: 'Quiz me on what I have read so far.' },
  { id: 'before', name: 'Before I read', hint: 'Guess first. Then the pages stick better', box: 'Your guess. A wrong one helps too', start: 'I am about to read the next step. Let me guess first.' },
  { id: 'after', name: 'After I read', hint: 'Close the book and see what stayed', box: 'What you remember, in your own words', start: 'I have read it. Ask me what I remember.' },
  { id: 'check', name: 'Check my work', hint: 'An honest look at what you built. Nothing is changed', box: 'Your answer', start: 'Look at what I built.' },
]
export const wayOf = (id: Study | null | undefined): Way | undefined => WAYS.find((w) => w.id === id)

/** Opens with the button, or with a "/" at the beginning of the message. */
export function StudyMenu({ typed, pick, close }: { typed: string | null; pick: (way: Way) => void; close: () => void }) {
  const words = (typed ?? '').toLowerCase().trim()
  const shown = WAYS.filter((w) => !words || `${w.id} ${w.name}`.toLowerCase().includes(words))
  const [at, setAt] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => setAt(0), [words])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return close() }
      if (!shown.length || e.isComposing) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); setAt((n) => (n + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length) }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); pick(shown[Math.min(at, shown.length - 1)]!) }
    }
    const away = (e: PointerEvent) => { if (!box.current?.parentElement?.contains(e.target as Node)) close() }
    window.addEventListener('keydown', key, true); window.addEventListener('pointerdown', away)
    return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', away) }
  })
  if (!shown.length) return null
  return (
    <div className="popover study-menu" role="menu" aria-label="Ways to study" ref={box}>
      {shown.map((w, i) => <button key={w.id} role="menuitem" className={i === at ? 'on' : ''} onPointerEnter={() => setAt(i)} onClick={() => pick(w)}><strong>{w.name}</strong><span className="soft">{w.hint}</span></button>)}
    </div>
  )
}
export const StudyButton = ({ open, toggle }: { open: boolean; toggle: () => void }) =>
  <button className="with-icon study-open" aria-haspopup="menu" aria-expanded={open} aria-label="Study" title="Ways to study. You can also type /" onClick={toggle}><GraduationCap size={15} /><span>Study</span></button>
export const StudyLine = ({ way, end }: { way: Way; end: () => void }) =>
  <div className="study-line"><GraduationCap size={15} /><strong>{way.name}</strong><button className="link with-icon" onClick={end}>End<X size={12} /></button></div>

const BLOCK = /\n?```choices[^\S\n]*\n((?:(?!```)[\s\S])*)(?:```\s*$|$)/
const EARLIER = /\n?```choices[^\S\n]*\n(?:(?!```)[\s\S])*```/g // an answer in two parts can have one in the middle. Only the last one counts
// Signs that cannot be seen. A few of them do something you see: they join or part Arabic and Indian letters, and make one emoji out of two.
const JOINED = '\\p{sc=Arab}\\p{sc=Syrc}\\p{sc=Mong}\\p{sc=Nkoo}\\p{sc=Deva}\\p{sc=Beng}\\p{sc=Guru}\\p{sc=Gujr}\\p{sc=Orya}\\p{sc=Taml}\\p{sc=Telu}\\p{sc=Knda}\\p{sc=Mlym}\\p{sc=Sinh}'
const EMOJI = '\\p{Extended_Pictographic}'
const UNSEEN = new RegExp(`(?<=[${JOINED}])[\\u200c\\u200d](?=[${JOINED}])|(?<=[${EMOJI}\\ufe0f\\u{1f3fb}-\\u{1f3ff}])\\u200d(?=${EMOJI})|(?<=${EMOJI})\\ufe0f|([\\p{Default_Ignorable_Code_Point}\\p{Cc}\\ufff9-\\ufffb])`, 'gu')
/** Only what a person can read on the button, because just that is sent. Letters that were turned around are put in the order in which they were seen. */
const seen = (words: string): string => words.replace(/\u202e([^\u202c]*)\u202c?/g, (_, turned: string) => [...turned].reverse().join('')).replace(UNSEEN, (sign, hidden?: string) => (hidden ? '' : sign)).trim()
/** The answers you can click stand in a block at the end of a message. While it is still being written it is not shown. */
export function choicesIn(text: string): { text: string; choices: string[] } {
  const found = BLOCK.exec(text)
  if (!found) return { text: text.replace(EARLIER, ''), choices: [] }
  const choices = [...new Set(found[1]!.split('\n').map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim()))].map(seen).filter((line) => line && line.length <= 200).slice(0, 5)
  return { text: text.slice(0, found.index).replace(EARLIER, '').trimEnd(), choices: /```\s*$/.test(found[0]) && choices.length > 1 ? choices : [] }
}
