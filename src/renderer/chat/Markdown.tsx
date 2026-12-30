// Markdown from the AI and from notes. React builds the elements, so text can never become raw HTML.
import { Children, Component, isValidElement, memo, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import type { Place } from '@shared/api'
import { paperBehind } from '@shared/papers'
import 'katex/dist/katex.min.css'
import { get, openFile, openPlace, toast } from '../app/store'
import { ask } from '../bridge'
import { PaperLink, paperOf } from '../shelf/PaperButton'
import { addPaper } from '../shelf/papers'
import { WebLink, type WebFileRef } from '../shelf/WebFile'

const decode = (text: string): string => { try { return decodeURIComponent(text) } catch { return text } }
const encode = (text: string): string => { try { return encodeURIComponent(text) } catch { return '' } }
/** naqsh://book/<id>?page=12&quote=... -> a place in a book. */
export function placeOf(link: string): Place | null {
  const match = /^naqsh:\/\/book\/([^?]+)\?(.*)$/.exec(link)
  if (!match) return null
  const query = new URLSearchParams(match[2])
  const page = Number(query.get('page'))
  return page >= 1 ? { bookId: decode(match[1]!), page, quote: query.get('quote') || undefined } : null
}
/** The file a [[link]] means: the note with that name, wherever it is in notes/. */
export function noteFor(name: string): string {
  const wanted = name.trim().toLowerCase().replace(/\.md$/, '')
  let found: string | null = null
  const walk = (nodes: ReturnType<typeof get>['tree']): void => nodes.forEach((n) => {
    if (n.dir) walk(n.children ?? [])
    else if (n.path.startsWith('notes/') && n.name.toLowerCase() === `${wanted}.md`) found ??= n.path
  })
  walk(get().tree)
  return found ?? `notes/${name.trim().replace(/[\\/:*?"<>|]/g, '-')}.md`
}
export async function followLink(link: string): Promise<void> {
  const place = placeOf(link)
  if (place) return get().books.some((b) => b.id === place.bookId) ? openPlace(place) : toast('That book is not in this project.', true)
  if (link.startsWith('naqsh://note/')) {
    const path = noteFor(decode(link.slice('naqsh://note/'.length)))
    await ask('files:create', { path }).catch(() => {}) // a link to a note that does not exist yet creates it, like in a wiki
    return openFile(path)
  }
  const paper = paperOf(link)
  if (paper) return addPaper(paper, true)
  if (link.startsWith('https://')) return ask('app:external', { url: link })
}
/** Signs that turn the direction of the text, and signs that cannot be seen at all: code would show other than it is copied. */
const TRICKS = /[\u202a-\u202e\u2066-\u2069]|[\u{e0000}-\u{e007f}]/gu
const withNoteLinks = (text: string): string => text.replace(TRICKS, '').split(/(```[\s\S]*?```|`[^`\n]*`)/).map((part, i) => i % 2 ? part
  : part.replace(/\[\[([^\][|\n]+)(?:\|([^\][\n]+))?\]\]/g, (_, name: string, label?: string) => `[${label ?? name}](naqsh://note/${encode(name.trim())})`)).join('')

function Code({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const inner = Children.toArray(children)[0]
  const text = isValidElement<{ children?: ReactNode; className?: string }>(inner) ? String(inner.props.children ?? '') : ''
  const language = isValidElement<{ className?: string }>(inner) ? /language-(\w+)/.exec(inner.props.className ?? '')?.[1] : undefined
  return (
    <div className="code">
      <div className="code-bar"><span>{language ?? 'text'}</span>
        <button onClick={() => { void navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>{copied ? 'Copied' : 'Copy'}</button></div>
      <pre>{children}</pre>
    </div>
  )
}
/** What a click opens. The words on a link can say anything, so its place is always beside them. An address that carries more than a page is shown whole: what you send with a click must be in view. */
export function goesTo(link: string, label: string): string {
  let url: URL
  try { url = new URL(link) } catch { return '' }
  if (url.protocol !== 'https:' || label === link) return ''
  // Everything that decides where it goes: a path or a # can carry data just as a query does.
  const all = url.host + (url.pathname === '/' ? '' : url.pathname) + url.search + url.hash
  return all.length > 400 ? `${all.slice(0, 400)}... (${all.length} letters)` : all
}
/** Drawing takes very long for some texts that nobody would write, and those would stop the whole window. */
const tooMuch = (text: string): boolean => text.length > 100_000 || (text.match(/\n/g)?.length ?? 0) > 5000 || /^[ \t]*(?:(?:[-+*>]|\d{1,9}[.)])[ \t]+){100}|[ \t]{3000}/m.test(text) || text.split(/\n\s*\n/).some((part) => (part.match(/[*_~`[\]$>]/g)?.length ?? 0) > 3000 || (part.match(/\|/g)?.length ?? 0) > 10_000)
/** An answer that cannot be drawn, for example with thousands of quotes in each other, is shown as it is. It must not take the chat with it. */
class OrPlain extends Component<{ text: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  override componentDidUpdate(before: { text: string }) { if (this.state.failed && before.text !== this.props.text) this.setState({ failed: false }) }
  override render() { return this.state.failed ? <div className="plain">{this.props.text}</div> : this.props.children }
}
/** files: PDFs and EPUBs on the web that a search found. A click adds them, where another link opens the browser.
 *  papers: in an answer, the ids of the real papers. A link to any other paper is shown as its words only, however it is written. */
export const Markdown = memo(function Markdown({ text, papers, files }: { text: string; papers?: string[]; files?: WebFileRef[] }) {
  const madeUp = (link: string): boolean => { const id = papers && paperBehind(link); return id === null || (id !== undefined && !papers!.includes(id)) }
  return (
    <div className="md"><OrPlain text={text}>{tooMuch(text) ? <div className="plain">{text}</div> : (
      <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false, maxSize: 30 }]]}
        urlTransform={(url) => (/^(https:|naqsh:\/\/(book|note|paper)\/)/.test(url) ? url : '')}
        components={{
          li: ({ node: _, ...props }) => <li dir="auto" {...props} />, // Arabic items have their bullets on the right
          pre: Code,
          a: ({ href, children }) => madeUp(href ?? '') ? <>{children}</> : paperOf(href ?? '') ? <PaperLink id={paperOf(href!)!}>{children}</PaperLink> : files?.some((f) => f.link === href) ? <WebLink file={files.find((f) => f.link === href)!}>{children}</WebLink> : <button className={`link ${href?.startsWith('naqsh://book') ? 'cite' : ''}`} onClick={() => void followLink(href ?? '')} title={placeOf(href ?? '')?.quote ?? (href?.startsWith('https:') ? href : undefined)}>{children}
            {goesTo(href ?? '', String(children)) && <span className="faint goes"> ({goesTo(href ?? '', String(children))})</span>}</button>,
          img: ({ alt }) => <span className="faint">[image: {alt}]</span>,
        }}>
        {withNoteLinks(text)}
      </ReactMarkdown>)}</OrPlain>
    </div>
  )
})
