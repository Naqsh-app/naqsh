// Go to anything: commands, books, notes, files.
import { useEffect, useMemo, useState } from 'react'
import type { TreeNode } from '@shared/api'
import { COMMANDS } from './commands'
import { focusBack, openFile, openPlace, useApp } from './store'

const files = (nodes: TreeNode[]): string[] => nodes.flatMap((n) => (n.dir ? files(n.children ?? []) : [n.path]))
/** Letters of the query in order; earlier, tighter matches score better. Null when they are not all there. */
export function fuzzy(query: string, text: string): number | null {
  const q = query.toLowerCase().replace(/\s+/g, ''), t = text.toLowerCase()
  const whole = t.indexOf(query.toLowerCase().trim())
  if (whole >= 0) return whole
  let at = -1, score = 50
  for (const c of q) { const next = t.indexOf(c, at + 1); if (next < 0) return null; score += next - at - 1; at = next }
  return score
}
export function Palette({ close }: { close: () => void }) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const [back] = useState(focusBack)
  useEffect(() => back, [back])
  const books = useApp((s) => s.books), tree = useApp((s) => s.tree), workspace = useApp((s) => s.workspace)
  const all = useMemo(() => [
    ...COMMANDS.filter((c) => !c.project || workspace).map((c) => ({ id: c.id, name: c.name, side: c.keys ?? '', run: c.run })),
    ...(workspace ? books.map((b) => ({ id: b.id, name: b.title, side: 'book', run: () => openPlace({ bookId: b.id, page: 0 }) })) : []),
    ...(workspace ? files(tree).filter((p) => !p.startsWith('books/')).map((p) => ({ id: p, name: p.replace(/^notes\//, '').replace(/\.md$/, ''), side: p.startsWith('notes/') ? 'note' : 'file', run: () => openFile(p) })) : []),
  ], [books, tree, workspace])
  const shown = (query.trim() ? all.map((x) => [fuzzy(query, x.name), x] as const).filter((x): x is readonly [number, (typeof all)[0]] => x[0] !== null).sort((a, b) => a[0] - b[0]).map((x) => x[1]) : all).slice(0, 40)
  const run = (i: number) => { const item = shown[i]; close(); if (item) setTimeout(() => void item.run()) }
  return (
    <div className="veil" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="palette" role="dialog" aria-label="Go to anything">
        <input autoFocus aria-label="Go to a book, a note, a file or a command" placeholder="Go to a book, a note, a file or a command" value={query} role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={`p${at}`}
          onChange={(e) => { setQuery(e.target.value); setAt(0) }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') close()
            if (e.key === 'Enter') run(at)
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(shown.length, 1)) }
          }} />
        <div id="palette-list" role="listbox">{shown.map((x, i) => (
          <button key={x.side + x.id} id={`p${i}`} role="option" aria-selected={i === at} tabIndex={-1} ref={(el) => { if (i === at) el?.scrollIntoView({ block: 'nearest' }) }} onPointerMove={() => setAt(i)} onClick={() => run(i)}><span>{x.name}</span><span className="faint">{x.side}</span></button>))}
          {!shown.length && <p className="soft pad">Nothing with that name.</p>}</div>
      </div>
    </div>
  )
}
