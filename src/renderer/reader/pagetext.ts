// The text of an HTML page with a way back from a position in it to the page. Paragraphs end with a new line.
export interface PageText { raw: string; nodes: Text[]; starts: number[] }

const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'td', 'th', 'tr', 'ul'])
const SKIP = new Set(['script', 'style', 'template', 'head', 'title', 'noscript', 'rt', 'rp', 'iframe', 'object'])

export function readPage(doc: Document): PageText {
  const text: PageText = { raw: '', nodes: [], starts: [] }
  const parts: string[] = []
  let length = 0
  const add = (piece: string): void => { parts.push(piece); length += piece.length }
  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE) {
      if (!node.nodeValue) return
      text.nodes.push(node as Text)
      text.starts.push(length)
      return add(node.nodeValue.replace(/\n/g, ' ')) // a new line in the source is only a space
    }
    const name = (node as Element).localName?.toLowerCase()
    if (!name || SKIP.has(name)) return
    const block = BLOCK.has(name)
    if (block) add('\n')
    for (let child = node.firstChild; child; child = child.nextSibling) walk(child)
    if (block) add('\n')
  }
  const root = doc.body ?? doc.documentElement
  if (root) walk(root)
  text.raw = parts.join('')
  return text
}
/** Index of the last piece that starts at or before this character. */
export function pieceAt(starts: number[], at: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle]! <= at) low = middle; else high = middle - 1 }
  return low
}
export function rangeAt({ nodes, starts }: PageText, start: number, end: number): Range | null {
  const from = pieceAt(starts, start)
  const to = pieceAt(starts, Math.max(start, end - 1))
  const [first, last] = [nodes[from], nodes[to]]
  if (!first || !last) return null
  const range = first.ownerDocument.createRange()
  range.setStart(first, Math.min(first.length, Math.max(0, start - starts[from]!)))
  range.setEnd(last, Math.min(last.length, Math.max(0, end - starts[to]!)))
  return range
}
/** Position in the text of a place in the page. */
export function offsetOf({ nodes, starts }: PageText, node: Node, offset: number): number {
  const at = nodes.indexOf(node as Text)
  if (at >= 0) return starts[at]! + offset
  const next = node.childNodes[offset] ?? node
  const after = nodes.findIndex((text) => next.contains(text) || !!(next.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING))
  return after >= 0 ? starts[after]! : 0
}
