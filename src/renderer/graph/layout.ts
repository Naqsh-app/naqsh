// Where things are in the graph and what belongs together. No canvas and no React here.
import type { Graph, GraphEdge, GraphNode } from '@shared/api'

export interface Dot extends GraphNode {
  x: number; y: number; vx?: number; vy?: number; fx?: number | null; fy?: number | null
  area: number // index of the area it belongs to, -1 for none
  links: number
  step?: number // its number on the reading path
}
export interface Line { source: Dot; target: Dot; kind: GraphEdge['kind'] }
export interface Scene { dots: Dot[]; lines: Line[]; areas: string[]; near: Map<string, Set<string>> }
export type Spots = Record<string, [number, number]>

/** The groups you can show and hide. Terms are three groups, because the difference is what you know. */
export const GROUPS = ['step', 'explained', 'read', 'new', 'note', 'book', 'file'] as const
export type Group = (typeof GROUPS)[number]
export const groupOf = (node: GraphNode): Group => (node.kind === 'term' ? (node.state === 'explained' || node.state === 'read' ? node.state : 'new') : node.kind)

/**
 * A coloured area is one topic: a step of your path with its terms, and the notes about them. Without a path, or for
 * terms outside of it, it is the book that teaches them. Things that belong to nothing have no area.
 */
export function areasOf({ nodes, edges }: Graph): Map<string, string> {
  const kind = new Map(nodes.map((n) => [n.id, n.kind]))
  const home = new Map<string, string>()
  for (const n of nodes) if (n.kind === 'step') home.set(n.id, n.id)
  for (const e of edges) if (kind.get(e.from) === 'step' && kind.get(e.to) === 'term' && !home.has(e.to)) home.set(e.to, e.from)
  for (const e of edges) if (e.kind === 'teaches' && !home.has(e.from)) { home.set(e.from, e.to); home.set(e.to, e.to) }
  // Notes, then files and books: where most of their neighbours are.
  for (const now of ['note', 'file', 'book'] as const) {
    const votes = new Map<string, Map<string, number>>()
    const vote = (id: string, other: string): void => {
      const area = home.get(other)
      if (kind.get(id) !== now || home.has(id) || !area) return
      const own = votes.get(id) ?? votes.set(id, new Map()).get(id)!
      own.set(area, (own.get(area) ?? 0) + 1)
    }
    for (const e of edges) { vote(e.from, e.to); vote(e.to, e.from) }
    for (const [id, own] of votes) {
      if (now === 'book' && own.size > 1) continue // a book used everywhere belongs to no single step
      home.set(id, [...own].sort((a, b) => b[1] - a[1])[0]![0])
    }
  }
  return home
}

/** Puts the graph on the plane: known things where they were, new ones beside what they belong to. */
export function arrange(graph: Graph, spots: Spots): { scene: Scene; fresh: number } {
  const home = areasOf(graph)
  const steps = graph.nodes.filter((n) => n.kind === 'step').map((n) => n.id)
  const areas = [...new Set([...steps, ...home.values()])]
  const around = 60 + 24 * Math.sqrt(graph.nodes.length)
  // The areas lie on a circle in the order of the path, beginning at the top and going with the clock.
  const centre = new Map(areas.map((id, i): [string, [number, number]] => {
    const angle = (2 * Math.PI * i) / areas.length - Math.PI / 2
    return [id, areas.length > 1 ? [around * Math.cos(angle), around * Math.sin(angle)] : [0, 0]]
  }))
  for (const id of areas) if (spots[id]) centre.set(id, spots[id])
  let fresh = 0
  const dots = graph.nodes.map((node, i): Dot => {
    const known = spots[node.id]
    if (!known) fresh++
    const base = centre.get(home.get(node.id) ?? '') ?? (home.size ? [0, 0] : [around * 0.5 * Math.cos(i), around * 0.5 * Math.sin(i)])
    // The golden angle spreads new ones evenly, always in the same way.
    const turn = i * 2.39996; const far = node.id === home.get(node.id) ? 0 : home.has(node.id) ? 24 + (i % 7) * 9 : around * (0.3 + (i % 5) * 0.12)
    const [x, y] = known ?? [base[0]! + far * Math.cos(turn), base[1]! + far * Math.sin(turn)]
    const step = steps.indexOf(node.id)
    return { ...node, x, y, area: areas.indexOf(home.get(node.id) ?? ''), links: 0, ...(step >= 0 ? { step: step + 1 } : {}) }
  })
  const byId = new Map(dots.map((d) => [d.id, d]))
  const near = new Map<string, Set<string>>(dots.map((d) => [d.id, new Set()]))
  const lines = graph.edges.flatMap((e): Line[] => {
    const source = byId.get(e.from); const target = byId.get(e.to)
    if (!source || !target) return []
    source.links++; target.links++
    near.get(source.id)!.add(target.id); near.get(target.id)!.add(source.id)
    return [{ source, target, kind: e.kind }]
  })
  return { scene: { dots, lines, areas, near }, fresh }
}

const plain = (text: string): string => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** The things whose name has all these words, the best first: names that begin with them, then short names. */
export function search<T extends GraphNode>(nodes: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const rank = (name: string): number => (name.startsWith(words.join(' ')) ? 0 : 1)
  return nodes.map((node) => ({ node, name: plain(node.label) })).filter(({ name }) => words.every((w) => name.includes(w)))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.length - b.name.length).map(({ node }) => node)
}

export type Direction = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'
const TO: Record<Direction, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }
/** The next thing in this direction: near, and not too far to the side. */
export function neighbourTo(from: { x: number; y: number }, dots: Dot[], direction: Direction): Dot | null {
  const [dx, dy] = TO[direction]
  let best: Dot | null = null; let least = Infinity
  for (const dot of dots) {
    const ahead = (dot.x - from.x) * dx + (dot.y - from.y) * dy
    const aside = Math.abs((dot.x - from.x) * dy) + Math.abs((dot.y - from.y) * dx)
    if (ahead <= 0.01 || aside > 2 * ahead) continue
    const cost = ahead + 2 * aside
    if (cost < least) { least = cost; best = dot }
  }
  return best
}

/** Cuts a name into at most two short lines. */
export function wrap(label: string, width = 24): string[] {
  const lines: string[] = ['']
  for (const word of label.split(/\s+/)) {
    const last = lines.at(-1)!
    if (last && last.length + word.length + 1 > width) lines.push(word)
    else lines[lines.length - 1] = last ? `${last} ${word}` : word
  }
  const shown = lines.slice(0, 2).map((line) => (line.length > width + 4 ? `${line.slice(0, width + 2)}…` : line))
  if (lines.length > 2) shown[1] = `${shown[1]!.replace(/[….,:;]$/, '')}…`
  return shown
}
