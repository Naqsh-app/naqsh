// Books, words, notes and steps, and how they connect. The picture shows what you really know: only a term you
// explained in your own words is filled and shines.
import { List, Maximize, Search, Waypoints } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Book, Graph, GraphNode } from '@shared/api'
import { attempt, get, openFile, openPlace, openView, set, toast, useApp } from '../app/store'
import { ask, on } from '../bridge'
import { GraphCanvas, type Kept, type Pointed } from './canvas'
import { GraphList, GROUP_HINT, GROUP_NAME, Sign } from './GraphList'
import { groupOf, GROUPS, search, type Group } from './layout'
import './graph.css'

const load = <T,>(key: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback } catch { return fallback } }
const save = (key: string, value: unknown): void => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* full: the picture is only arranged again */ } }

/** Asks for the graph, and again when something in it may have changed. */
function useGraph(folder: string): Graph | null {
  const [graph, setGraph] = useState<Graph | null>(null)
  useEffect(() => {
    let live = true; let timer = 0
    const fetch = async (): Promise<void> => { const next = await attempt(ask('graph:get')); if (live && next) setGraph(next) }
    const soon = (): void => { clearTimeout(timer); timer = window.setTimeout(() => void fetch(), 300) }
    // Books tell their progress several times a second; only a finished one can change the graph.
    const sum = (books: Book[]): string => books.map((b) => `${b.id} ${b.title} ${b.status === 'ready'}`).join()
    let books = sum(get().books)
    void fetch()
    const stops = [on('path:changed', soon), on('terms:changed', soon), on('files:changed', ({ paths }) => { if (paths.some((p) => p.startsWith('notes'))) soon() }),
      on('books:changed', (now) => { if (sum(now) !== books) { books = sum(now); soon() } })]
    return () => { live = false; clearTimeout(timer); stops.forEach((stop) => stop()) }
  }, [folder])
  return graph
}

function open(node: GraphNode): void {
  if (node.open.place) {
    openPlace(node.open.place)
    const term = node.kind === 'term' && get().terms.find((t) => t.term === node.label)
    if (term && term.state === 'new') void attempt(ask('terms:save', { ...term, state: 'read' })) // as in the list of terms
  } else if (node.open.note) openFile(node.open.note)
  else if (node.kind === 'step') openView('path')
  else { set({ left: 'terms' }); toast(`No page of your books explains "${node.label}" yet.`) }
}

export function GraphView() {
  const folder = useApp((s) => s.workspace?.folder ?? '')
  const graph = useGraph(folder)
  const [query, setQuery] = useState('')
  const [asList, setAsList] = useState(() => load('graph:list', false))
  const [hidden, setHidden] = useState(() => new Set<Group>(load<Group[]>(`graph:hidden:${folder}`, [])))
  const at = useRef(0) // which search result Enter shows next
  const canvas = useRef<GraphCanvas | null>(null)
  const matches = useMemo(() => (graph && query.trim() ? search(graph.nodes.filter((n) => !hidden.has(groupOf(n))), query) : null), [graph, query, hidden])
  const found = useMemo(() => matches && new Set(matches.map((n) => n.id)), [matches])
  const count = useMemo(() => { const all = {} as Record<Group, number>; for (const n of graph?.nodes ?? []) all[groupOf(n)] = (all[groupOf(n)] ?? 0) + 1; return all }, [graph])
  useEffect(() => { at.current = 0 }, [query])
  const toggle = (group: Group): void => setHidden((old) => { const next = new Set(old); if (!next.delete(group)) next.add(group); save(`graph:hidden:${folder}`, [...next]); return next })
  const list = (): void => { setAsList(!asList); save('graph:list', !asList) }

  if (graph && !graph.nodes.length) return <div className="page-empty"><Waypoints size={34} /><p>Your books, notes and the words you learn appear here, and connect as you read, write and explain.</p></div>
  const bare = graph && !graph.nodes.some((n) => n.kind !== 'book')
  return (
    <div className="graph">
      <div className="graph-bar">
        <div className="graph-find"><Search size={13} /><input type="search" placeholder="Find in the graph" aria-label="Find in the graph" value={query} onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setQuery('')
            if (e.key !== 'Enter' || !matches?.length) return
            const n = matches[(at.current + (e.shiftKey ? matches.length - 2 : 0)) % matches.length]!
            at.current = (matches.indexOf(n) + 1) % matches.length
            canvas.current?.show(n.id)
          }} />{matches && <span aria-live="polite">{matches.length || 'none'}</span>}</div>
        <div className="graph-groups" role="group" aria-label="Show">
          {GROUPS.filter((g) => count[g]).map((g) => <button key={g} aria-pressed={!hidden.has(g)} title={GROUP_HINT[g]} onClick={() => toggle(g)}><Sign group={g} />{GROUP_NAME[g]}<em>{count[g]}</em></button>)}
        </div>
        <div>{!asList && <button className="icon" title="Show everything" aria-label="Show everything" onClick={() => canvas.current?.fit()}><Maximize size={15} /></button>}
          <button className="icon" title="Show as a list" aria-label="Show as a list" aria-pressed={asList} onClick={list}><List size={16} /></button></div>
      </div>
      {graph && (asList ? <GraphList graph={graph} hidden={hidden} found={found} open={open} />
        : <Stage key={folder} graph={graph} hidden={hidden} found={found} name={folder} hold={(c) => { canvas.current = c }} />)}
      {bare && !asList && <p className="graph-hint">Say in the chat what you want to build, and the words you need appear between your books.</p>}
    </div>
  )
}

function Stage({ graph, hidden, found, name, hold }: { graph: Graph; hidden: Set<Group>; found: Set<string> | null; name: string; hold: (canvas: GraphCanvas | null) => void }) {
  const element = useRef<HTMLCanvasElement>(null)
  const own = useRef<GraphCanvas | null>(null)
  const [pointed, setPointed] = useState<Pointed | null>(null)
  const [said, setSaid] = useState('')
  useEffect(() => {
    const key = `graph:${name}`
    const kept = load<Kept>(key, { spots: {} })
    const made = new GraphCanvas(element.current!, {
      point: (next, by) => { setPointed(next); if (next && by === 'keys') setSaid(`${next.dot.label}, ${kindOf(next.dot)}`) },
      open, keep: (state) => save(key, state),
    }, { ...kept, spots: kept.spots ?? {} })
    own.current = made
    hold(made)
    return () => { made.close(); own.current = null; hold(null) }
  }, [name])
  useEffect(() => own.current?.load(graph), [graph, name])
  useEffect(() => own.current?.filter(hidden, found), [hidden, found, name])
  return (
    <div className="graph-stage">
      <canvas ref={element} tabIndex={0} role="application" aria-label="Graph. The arrow keys go from one thing to the next, Enter opens it. The same is available as a list." />
      <div className="sr" aria-live="polite">{said}</div>
      {pointed && <Card at={pointed} />}
    </div>
  )
}

const kindOf = (node: GraphNode): string => node.kind === 'term' ? ({ explained: 'explained by you', read: 'read, not explained yet', new: 'new to you' } as Record<string, string>)[groupOf(node)]!
  : node.kind === 'step' ? (node.state === 'done' ? 'step, done' : 'step of your path') : node.kind === 'file' ? 'file of your project' : `your ${node.kind}`
function Card({ at: { dot, x, y } }: { at: Pointed }) {
  const term = useApp((s) => (dot.kind === 'term' ? s.terms.find((t) => t.term === dot.label) : undefined))
  const step = useApp((s) => (dot.kind === 'step' ? s.path?.steps.find((p) => `step:${p.id}` === dot.id) : undefined))
  const books = useApp((s) => s.books)
  const book = dot.kind !== 'book' && dot.open.place && books.find((b) => b.id === dot.open.place!.bookId)
  const box = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState({ left: 0, top: 0 })
  const settle = useCallback(() => {
    const card = box.current; const stage = card?.parentElement
    if (!card || !stage) return
    const left = x + 18 + card.offsetWidth > stage.clientWidth - 8 ? x - 18 - card.offsetWidth : x + 18
    setSpot({ left: Math.max(8, left), top: Math.max(8, Math.min(y - 14, stage.clientHeight - card.offsetHeight - 8)) })
  }, [x, y])
  useEffect(settle, [settle, dot.id])
  return (
    <div ref={box} className="graph-card" style={spot} aria-hidden>
      <strong>{dot.label}</strong><span className="faint">{kindOf(dot)}</span>
      {term?.yourWords ? <p className="yours">{term.yourWords}</p> : term?.meaning ? <p>{term.meaning}</p> : step && <p>{step.why}</p>}
      {book && <p className="faint">{book.title}, {book.kind === 'epub' ? 'section' : 'page'} {dot.open.place!.page - (book.offset && dot.open.place!.page > book.offset ? book.offset : 0)}</p>}
    </div>
  )
}
