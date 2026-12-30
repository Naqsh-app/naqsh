// The graph: what is connected, what belongs together, and finding your way without a mouse.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Graph, ReadingPath, Term } from '../src/shared/api'
import { buildGraph, mentionsOf, within } from '../src/main/library/graph'
import { termKey } from '../src/main/library/terms'
import { GraphList } from '../src/renderer/graph/GraphList'
import { areasOf, arrange, groupOf, neighbourTo, search, wrap, type Dot } from '../src/renderer/graph/layout'

const path: ReadingPath = { goal: 'g', field: 'f', summary: '', firstBuild: '', steps: [
  { id: 'a', title: 'How feedback works', why: '', terms: ['feedback', 'Gain'], place: { bookId: 'fs', page: 12, to: 20 }, done: true },
  { id: 'b', title: 'Moving poles', why: '', terms: ['pole placement', 'gain'], place: { bookId: 'gone', page: 3 }, done: false }] }
const terms: Term[] = [
  { term: 'Feedback', meaning: '', state: 'explained', place: { bookId: 'fs', page: 13 } },
  { term: 'gain', meaning: '', state: 'new' },
  { term: 'pole', meaning: '', state: 'new', place: { bookId: 'gone', page: 1 } }]
const notes = [
  { path: 'notes/My loop.md', title: 'My loop', text: 'I use [[Gain|the gain]] and [[other note]]. Placing the poles: see [p. 14](naqsh://book/fs?page=14&quote=pole) and [model](../project/model.py).' },
  { path: 'notes/deep/Other note.md', title: 'Something', text: 'Pole placements move poles. `feedback` [feedback](naqsh://book/nothing?page=2) [[My loop]] [[nobody]]' },
  { path: 'notes/empty.md', title: 'empty', text: '' }]
const graph = buildGraph({ books: [{ id: 'fs', title: 'Feedback Systems' }], path, terms, notes, places: new Map([[termKey('gain'), { bookId: 'fs', page: 30 }]]) })
const has = (from: string, to: string): string | undefined => graph.edges.find((e) => e.from === from && e.to === to)?.kind

describe('building the graph', () => {
  it('joins terms, steps and books', () => {
    expect(has('term:Feedback', 'book:fs')).toBe('teaches')
    expect(has('term:gain', 'book:fs')).toBe('teaches') // the page our search found
    expect(has('step:a', 'step:b')).toBe('next')
    expect(has('step:a', 'book:fs')).toBe('source')
    expect(has('step:a', 'term:Feedback')).toBe('link')
    expect(has('step:b', 'term:gain')).toBe('link')
    expect(graph.nodes.find((n) => n.id === 'step:a')).toMatchObject({ state: 'done', open: { place: { bookId: 'fs', page: 12 } } })
  })
  it('shows terms of the path that nobody saved, and what is read', () => {
    const state = Object.fromEntries(graph.nodes.filter((n) => n.kind === 'term').map((n) => [n.label, n.state]))
    expect(state).toEqual({ Feedback: 'explained', gain: 'read', pole: 'new', 'pole placement': 'new' })
  })
  it('never points at a book that is not there', () => {
    expect(graph.nodes.find((n) => n.id === 'step:b')!.open).toEqual({})
    expect(graph.nodes.find((n) => n.id === 'term:pole')!.open).toEqual({})
    const ids = new Set(graph.nodes.map((n) => n.id))
    expect(graph.edges.every((e) => ids.has(e.from) && ids.has(e.to))).toBe(true)
  })
  it('follows links and plain mentions in notes', () => {
    expect(has('note:notes/My loop.md', 'term:gain')).toBe('link')
    expect(has('note:notes/My loop.md', 'note:notes/deep/Other note.md')).toBe('link')
    expect(has('note:notes/My loop.md', 'term:pole')).toBe('link')
    expect(has('note:notes/My loop.md', 'book:fs')).toBe('source')
    expect(has('note:notes/My loop.md', 'file:project/model.py')).toBe('link')
    expect(has('note:notes/deep/Other note.md', 'term:pole placement')).toBe('link')
    expect(has('note:notes/deep/Other note.md', 'term:Feedback')).toBe('link')
    expect(has('note:notes/deep/Other note.md', 'note:notes/My loop.md')).toBeUndefined() // one line is enough
    expect(graph.edges.some((e) => e.from === 'note:notes/empty.md')).toBe(false)
  })
  it('takes the longest term at a place and skips single letters', () => {
    const find = mentionsOf(['pole', 'pole placement', 'k', '反馈'].map(termKey))
    expect([...find('Pole placement with k')]).toEqual([termKey('pole placement')])
    expect([...find('什么是反馈')]).toEqual(['反 馈'])
  })
  it('stays inside the project', () => {
    expect(within('notes/a.md', '../project/x.py')).toBe('project/x.py')
    expect(within('notes/a.md', '../../secret')).toBeNull()
  })
  it('works with nothing', () => expect(buildGraph({ books: [], path: null, terms: [], notes: [] })).toEqual({ nodes: [], edges: [] }))
  it('is quick with much', () => {
    const many: Term[] = Array.from({ length: 600 }, (_, i) => ({ term: `term number${i} thing`, meaning: '', state: 'new' }))
    const text = many.map((t) => `about ${t.term}.`).join(' ')
    const start = performance.now()
    const big = buildGraph({ books: [], path: null, terms: many, notes: Array.from({ length: 50 }, (_, i) => ({ path: `notes/${i}.md`, title: String(i), text })) })
    expect(big.edges).toHaveLength(600 * 50)
    expect(performance.now() - start).toBeLessThan(2500)
  })
})

describe('arranging it', () => {
  it('makes one area for each step, and puts notes where their terms are', () => {
    const home = areasOf(graph)
    expect(home.get('term:Feedback')).toBe('step:a')
    expect(home.get('term:pole placement')).toBe('step:b')
    expect(home.get('note:notes/deep/Other note.md')).toBeDefined()
    expect(home.get('note:notes/empty.md')).toBeUndefined()
  })
  it('uses books as areas when there is no path', () => {
    const home = areasOf(buildGraph({ books: [{ id: 'fs', title: 'F' }], path: null, terms: [terms[0]!], notes: [] }))
    expect(home.get('term:Feedback')).toBe('book:fs')
  })
  it('leaves known things where they were and gives every new one its own place', () => {
    const { scene, fresh } = arrange(graph, { 'term:gain': [500, -20] })
    expect(scene.dots.find((d) => d.id === 'term:gain')).toMatchObject({ x: 500, y: -20 })
    expect(fresh).toBe(graph.nodes.length - 1)
    expect(new Set(scene.dots.map((d) => `${d.x.toFixed(2)} ${d.y.toFixed(2)}`)).size).toBe(graph.nodes.length)
    expect(scene.dots.find((d) => d.id === 'step:b')!.step).toBe(2)
    expect(scene.near.get('step:a')!.has('step:b')).toBe(true)
  })
  it('ignores lines to nowhere', () => expect(arrange({ nodes: [], edges: [{ from: 'x', to: 'y', kind: 'link' }] }, {}).scene.lines).toEqual([]))
})

describe('finding your way', () => {
  it('searches names', () => {
    expect(search(graph.nodes, 'POLE').map((n) => n.label).slice(0, 2)).toEqual(['pole', 'pole placement'])
    expect(search(graph.nodes, '  ')).toEqual([])
  })
  it('goes to the next thing in a direction', () => {
    const dot = (id: string, x: number, y: number): Dot => ({ id, kind: 'term', label: id, open: {}, x, y, area: -1, links: 0 })
    const dots = [dot('here', 0, 0), dot('right', 50, 5), dot('far', 200, 0), dot('up', 10, -60)]
    expect(neighbourTo(dots[0]!, dots, 'ArrowRight')?.id).toBe('right')
    expect(neighbourTo(dots[0]!, dots, 'ArrowUp')?.id).toBe('up')
    expect(neighbourTo(dots[0]!, dots, 'ArrowLeft')).toBeNull()
  })
  it('cuts long names', () => {
    expect(wrap('Gain')).toEqual(['Gain'])
    expect(wrap('Controllability is preserved under arbitrary state feedback')).toEqual(['Controllability is', 'preserved under…'])
    expect(wrap('Donaudampfschifffahrtsgesellschaftskapitän')[0]!.endsWith('…')).toBe(true)
  })
  it('lists the same things for a screen reader, as text', () => {
    const bad: Graph = { nodes: [...graph.nodes, { id: 'note:x', kind: 'note', label: '<img src=x>', open: {} }], edges: graph.edges }
    const html = renderToStaticMarkup(<GraphList graph={bad} hidden={new Set(['book'])} found={null} open={() => {}} />)
    expect(html).toContain('&lt;img src=x&gt;')
    expect(html).toContain('Explained')
    expect(html).not.toContain('Books')
    expect(groupOf(graph.nodes.find((n) => n.label === 'gain')!)).toBe('read')
    expect(renderToStaticMarkup(<GraphList graph={bad} hidden={new Set()} found={new Set()} open={() => {}} />)).toContain('Nothing here')
  })
})
