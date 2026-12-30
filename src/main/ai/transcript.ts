// What the model gets to read: the state of the app, what the user attached, and the chat so far.
import type { Attachment, Book, ChatMessage, Mode, ReadingPath, Term, Workspace } from '@shared/api'
import { clip } from './files'
import { printed, shortId } from './library'

/** Text from outside cannot end the block it stands in. */
const safe = (text: string): string => text.replace(/<(\/?)(app-state|attachment|chat-so-far|user|assistant)\b/gi, '‹$1$2')
const attribute = (text: string): string => text.replace(/["<>\n]/g, ' ')

export function stateText(workspace: Workspace, mode: Mode, books: Book[], path: ReadingPath | null, terms: Term[], takenBack: string[] = []): string {
  const lines = [`Project: ${workspace.name}. Mode: ${mode}. Who writes notes: ${workspace.settings.noteTaking}.`]
  const describe = (b: Book): string => `${shortId(b.id)} = ${b.title}${b.author ? ` by ${b.author}` : ''} (${b.pages} ${b.kind === 'epub' ? 'sections' : 'pages'}${b.offset ? `, printed page = PDF page - ${b.offset}` : ''}${b.status === 'ready' ? '' : `, not searchable: ${b.status}`})`
  lines.push(books.length ? `Books the user has (${books.length}): ${books.slice(0, 40).map(describe).join('; ')}${books.length > 40 ? '; use list_books for the rest' : ''}.` : 'The user has no books yet.')
  if (path) {
    lines.push(`Reading path for "${path.goal}":`)
    for (const [i, step] of path.steps.entries()) {
      const book = step.place && books.find((b) => b.id === step.place!.bookId)
      const where = step.place
        ? `${book?.title ?? 'a book'} (${shortId(step.place.bookId)}), PDF page ${step.place.page}${step.place.to ? `-${step.place.to}` : ''}${book ? `, printed ${printed(book, step.place.page)}` : ''}`
        : `${step.wanted?.title ?? '?'} (not in the library), ${step.wanted?.part ?? ''}`
      lines.push(`  ${i + 1}. [${step.done ? 'read' : 'not read yet'}] ${step.title}: ${where}. Terms: ${step.terms.join(', ')}`)
    }
    lines.push(`  First thing to build: ${path.firstBuild}`)
  } else lines.push('There is no reading path yet.')
  const by = (state: Term['state']): string => terms.filter((t) => t.state === state).slice(0, 60).map((t) => t.term).join(', ')
  if (terms.length) lines.push(`Terms the user explained in their own words: ${by('explained') || 'none'}. Read about: ${by('read') || 'none'}. New to them: ${by('new') || 'none'}.`)
  if (takenBack.length) lines.push(`The user took back changes you made earlier to: ${[...new Set(takenBack)].slice(0, 30).join(', ')}. Read a file again before you rely on it, and do not repeat those changes unless they ask.`)
  return `<app-state>\n${safe(lines.join('\n'))}\n</app-state>`
}

export function attachmentText(items: { attachment: Attachment; text: string; book?: Book }[]): string {
  return items.map(({ attachment: a, text, book }) => {
    const place = book && a.place ? ` book="${attribute(book.title)}" bookId="${shortId(book.id)}" pdf-page="${a.place.page}" printed-page="${printed(book, a.place.page)}"` : ''
    return `<attachment kind="${a.kind}" label="${attribute(a.label)}"${place}${a.path ? ` path="${attribute(a.path)}"` : ''}>\n${safe(clip(text, 16_000))}\n</attachment>`
  }).join('\n')
}

/** The chat as text, for a model that was not there. The newest messages stay; the oldest go first. */
export function chatSoFar(messages: ChatMessage[], limit = 60_000): string {
  const parts: string[] = []
  let used = 0
  for (const m of [...messages].reverse()) {
    const work = (m.tools ?? []).map((t) => {
      const how = t.state === 'done' ? '' : t.state === 'refused' ? ': the user said no' : ': did not work'
      return `(${t.title}${how}${t.detail?.startsWith('$ ') ? `\n${clip(t.detail, 1200)}` : ''})`
    })
    const attached = (m.attachments ?? []).map((a) => `(attached: ${a.label}${a.text ? `: ${clip(a.text, 600)}` : ''})`)
    const name = m.role === 'you' ? 'user' : 'assistant'
    const part = `<${name}>\n${safe([...attached, ...work, clip(m.text, 12_000), m.error ? `(stopped: ${m.error})` : ''].filter(Boolean).join('\n'))}\n</${name}>`
    if (used + part.length > limit && parts.length) { parts.push('(older messages are left out)'); break }
    used += part.length
    parts.push(part)
  }
  return parts.length ? `<chat-so-far>\n${parts.reverse().join('\n')}\n</chat-so-far>` : ''
}

// Chats lie in the project, and a project may come from someone else. A message with values of another kind would leave the chat without its panel.
type Raw = Record<string, any>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null
const words = (from: Raw, ...names: string[]): boolean => names.every((name) => typeof from[name] === 'string')
const maybe = (from: Raw, ...names: string[]): boolean => names.every((name) => from[name] === undefined || typeof from[name] === 'string')
const each = (list: unknown, good: (item: Raw) => boolean): boolean => list === undefined || (Array.isArray(list) && list.every((item) => isObject(item) && good(item)))
const isPlace = (place: Raw): boolean => words(place, 'bookId') && Number.isFinite(place.page) && maybe(place, 'quote')
export const isMessage = (m: unknown): m is ChatMessage => isObject(m) && words(m, 'id', 'text') && ['you', 'ai'].includes(m.role) && maybe(m, 'model', 'error')
  && (m.files === undefined || (Array.isArray(m.files) && m.files.every((f: any) => f && typeof f.id === 'string' && typeof f.link === 'string' && typeof f.title === 'string')))
  && (m.papers === undefined || (Array.isArray(m.papers) && m.papers.every((id: unknown) => typeof id === 'string')))
  && each(m.attachments, (a) => ['place', 'selection', 'note', 'file'].includes(a.kind) && words(a, 'label') && maybe(a, 'text', 'path') && each(a.place && [a.place], isPlace))
  && each(m.tools, (t) => {
    const result = t.commandResult
    return words(t, 'id', 'name', 'title', 'state') && maybe(t, 'detail') && each(t.places, isPlace)
      && (result === undefined || (m.role === 'ai' && t.name === 'run_command' && t.state === 'done' && isObject(result)
        && (result.ended === 'exit' ? result.code === null || Number.isSafeInteger(result.code)
          : (result.ended === 'timeout' || result.ended === 'stopped') && result.code === null)))
  })
  && (m.changes === undefined || (isObject(m.changes) && Array.isArray(m.changes.files) && each(m.changes.files, (f) => words(f, 'path', 'kind') && Number.isFinite(f.plus) && Number.isFinite(f.minus))))

export function titleFrom(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= 56) return line || 'New chat'
  const cut = line.slice(0, 56)
  return `${cut.slice(0, Math.max(30, cut.lastIndexOf(' ')))}...`
}
