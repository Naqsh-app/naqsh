// The same graph as a list: for screen readers, for the keyboard, and for everyone who likes lists.
import type { Graph, GraphNode } from '@shared/api'
import { groupOf, GROUPS, type Group } from './layout'

export const GROUP_NAME: Record<Group, string> = { step: 'Steps', explained: 'Explained', read: 'Read', new: 'New', note: 'Notes', book: 'Books', file: 'Files' }
export const GROUP_HINT: Record<Group, string> = { step: 'Steps of your project path. Filled: done', explained: 'Terms you explained in your own words', read: 'Terms you read about', new: 'Terms you do not know yet', note: 'Your notes', book: 'Your books', file: 'Files of your project that a note links to' }

/** The sign of a group, the same as in the picture. */
export function Sign({ group }: { group: Group }) {
  return (
    <svg className={`sign ${group}`} width="12" height="12" viewBox="-6 -6 12 12" aria-hidden>
      {group === 'book' ? <rect x="-3.4" y="-4.8" width="6.8" height="9.6" rx="1" /> : group === 'note' ? <path d="M0-5 5 0 0 5-5 0z" /> : group === 'file' ? <rect x="-3.6" y="-3.6" width="7.2" height="7.2" /> : <circle r={group === 'new' ? 3.4 : group === 'step' ? 4.9 : 4.1} />}
    </svg>
  )
}

export function GraphList({ graph, hidden, found, open }: { graph: Graph; hidden: Set<Group>; found: Set<string> | null; open: (node: GraphNode) => void }) {
  const names = new Map(graph.nodes.map((n) => [n.id, n.label]))
  const near = new Map<string, string[]>()
  for (const { from, to } of graph.edges) for (const [a, b] of [[from, to], [to, from]] as const) { const own = near.get(a); if (own) own.push(names.get(b) ?? ''); else near.set(a, [names.get(b) ?? '']) }
  const groups = GROUPS.filter((g) => !hidden.has(g)).map((g) => ({ g, nodes: graph.nodes.filter((n) => groupOf(n) === g && (!found || found.has(n.id))) })).filter(({ nodes }) => nodes.length)
  if (!groups.length) return <p className="soft graph-none">Nothing here has that name.</p>
  return (
    <div className="graph-list"><div>
      {groups.map(({ g, nodes }) => (
        <section key={g}><h2><Sign group={g} />{GROUP_NAME[g]} <span className="faint">{nodes.length}</span></h2>
          <ul>{nodes.map((n) => {
            const linked = near.get(n.id) ?? []
            return <li key={n.id}><button onClick={() => open(n)}>{n.label}{n.state === 'done' && <span className="sr">, done</span>}</button>
              {linked.length > 0 && <span className="faint">{linked.slice(0, 6).join(', ')}{linked.length > 6 ? ` and ${linked.length - 6} more` : ''}</span>}</li>
          })}</ul></section>))}
    </div></div>
  )
}
