// Notes and code. Saves by itself; [[links]] are clickable; quotes from books arrive with their page.
import { autocompletion, pickedCompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete'
import { indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { HighlightStyle, LanguageDescription, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { openSearchPanel } from '@codemirror/search'
import { Compartment, EditorState, type Text } from '@codemirror/state'
import { Decoration, EditorView, keymap, MatchDecorator, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { basicSetup } from 'codemirror'
import { BookOpen, Eye, MessageSquarePlus, Pencil, Play } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { runnable } from '@shared/code'
import { attach, attempt, get, toast } from '../app/store'
import { runFile } from '../app/commands'
import { ask, on, platform } from '../bridge'
import { followLink, Markdown } from '../chat/Markdown'
import { codeSetup, indentName, indentOf } from './code'
import './editor.css'

const colours = HighlightStyle.define([
  { tag: tags.heading1, fontSize: '1.45em', fontWeight: '650' }, { tag: tags.heading2, fontSize: '1.22em', fontWeight: '650' }, { tag: tags.heading, fontWeight: '650' },
  { tag: tags.strong, fontWeight: '700' }, { tag: tags.emphasis, fontStyle: 'italic' }, { tag: tags.link, color: 'var(--accent)' }, { tag: tags.url, color: 'var(--faint)' },
  { tag: [tags.processingInstruction, tags.meta, tags.comment], color: 'var(--faint)' }, { tag: tags.quote, color: 'var(--soft)' }, { tag: tags.monospace, fontFamily: 'var(--mono)' },
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: 'var(--code-word)' }, { tag: [tags.string, tags.special(tags.string)], color: 'var(--code-text)' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--code-number)' }, { tag: [tags.function(tags.variableName), tags.definition(tags.variableName), tags.className], color: 'var(--code-name)' },
  { tag: [tags.typeName, tags.namespace, tags.definition(tags.typeName)], color: 'var(--code-type)' }, { tag: [tags.propertyName, tags.attributeName], color: 'var(--code-part)' }, { tag: [tags.self, tags.atom, tags.standard(tags.variableName)], color: 'var(--code-number)' },
  { tag: [tags.controlKeyword, tags.moduleKeyword, tags.definitionKeyword], color: 'var(--code-word)' }, { tag: tags.escape, color: 'var(--code-number)' }, { tag: tags.invalid, color: 'var(--bad)' },
])
const LINK = /\[\[([^[\]\n]+)\]\]|\]\((naqsh:\/\/[^)\s]+|https:\/\/[^)\s]+)\)/g
const marker = new MatchDecorator({ regexp: LINK, decoration: (m) => Decoration.mark({ class: 'cm-go', attributes: { title: 'Ctrl+click to open', 'data-go': m[1] ? `naqsh://note/${encodeURIComponent(m[1].split('|')[0]!.trim())}` : m[2]! } }) })
const links = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = marker.createDeco(view) }
  update(u: ViewUpdate) { this.decorations = marker.updateDeco(u, this.decorations) }
}, { decorations: (p) => p.decorations, eventHandlers: { mousedown(e) {
  const go = (e.target as HTMLElement).closest<HTMLElement>('[data-go]')?.dataset.go
  if (go && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void followLink(go) }
} } })
/** The address behind a page link is long. It shows only on the line you are editing. */
class Hidden extends WidgetType {
  constructor(readonly go: string) { super() }
  eq(other: Hidden) { return other.go === this.go }
  toDOM() { const el = document.createElement('span'); el.className = 'cm-open'; el.textContent = 'open'; el.title = 'Open the page'; el.onmousedown = (e) => { e.preventDefault(); void followLink(this.go) }; return el }
}
const addresses = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = this.build(view) }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged) this.decorations = this.build(u.view) }
  build(view: EditorView): DecorationSet {
    const found = [], line = view.hasFocus ? view.state.doc.lineAt(view.state.selection.main.head) : null
    for (const { from, to } of view.visibleRanges) for (const m of view.state.sliceDoc(from, to).matchAll(/\]\((naqsh:\/\/[^)\s]+)\)/g)) {
      const start = from + m.index + 1, end = from + m.index + m[0].length
      if (!line || start > line.to || end < line.from) found.push(Decoration.replace({ widget: new Hidden(m[1]!) }).range(start, end))
    }
    return Decoration.set(found, true)
  }
}, { decorations: (p) => p.decorations })
/** After [[ offer notes, words and books. */
async function complete(context: CompletionContext) {
  const before = context.matchBefore(/\[\[[^\]\n]*/)
  if (!before) return null
  const notes = await ask('notes:list').catch(() => [])
  return { from: before.from + 2, options: [...new Set([...notes.map((n) => n.path.replace(/^.*\//, '').replace(/\.md$/, '')), ...get().terms.map((t) => t.term)])].map((label) => ({ label, apply: insertLink })) }
}
/** The editor closes brackets by itself, so the ]] may be there already. */
function insertLink(view: EditorView, choice: Completion, from: number, to: number): void {
  const after = /^\]{0,2}/.exec(view.state.sliceDoc(to, to + 2))![0].length, insert = `${choice.label}]]`
  view.dispatch({ changes: { from, to: to + after, insert }, selection: { anchor: from + insert.length }, annotations: pickedCompletion.of(choice) })
}
/** Each line runs in the direction of its own text: Arabic from the right, English from the left. */
const directions = [EditorView.perLineTextDirection.of(true), ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = this.build(view) }
  update(u: ViewUpdate) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view) }
  build({ state, visibleRanges }: EditorView): DecorationSet {
    const starts = new Set<number>()
    for (const { from, to } of visibleRanges) for (let at = from; at <= to;) { const line = state.doc.lineAt(at); starts.add(line.from); at = line.to + 1 }
    return Decoration.set([...starts].map((at) => Decoration.line({ attributes: { dir: 'auto' } }).range(at)), true)
  }
}, { decorations: (p) => p.decorations })]
/** Keys of the app that the editor would take: the graph, and dictating. In code Ctrl+D selects the next place with the same word, as in other editors. */
const forApp = (note: boolean) => (e: KeyboardEvent): void => { if ((platform === 'darwin' ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && (note ? ['g', 'd'] : ['g']).includes(e.key.toLowerCase())) e.stopPropagation() }

/** Editors whose text is not on the disk yet, by whole path. The window closes only when they are done. */
const unsaved = new Map<string, (leaving: boolean) => Promise<boolean>>()
/** Text of editors that are gone and could not save it, and what the file held then. Open the note again, and it is there. */
const waiting = new Map<string, { doc: Text; disk: string | null }>()
/** Before a file gets another name: what you just wrote belongs into it. */
export const saveOpen = async (): Promise<void> => { await Promise.all([...unsaved.values()].map((save) => save(false))) }
let closing = false
window.addEventListener('beforeunload', (event) => {
  if (!unsaved.size || closing) return
  event.preventDefault()
  closing = true // asked a second time, it closes whatever happens
  void Promise.all([...unsaved.values()].map((save) => save(true))).then((done) => {
    if (done.every(Boolean)) return window.close()
    toast('Close the window again to leave without saving.', true)
    setTimeout(() => { closing = false }, 10_000)
  })
})
/** The text of a file. null: there is no such file. undefined: it is there, but cannot be read now. */
const read = (path: string): Promise<string | null | undefined> => ask('files:read', { path }).catch((error: Error) => (error.message.includes('not there any more') ? null : undefined))
/** The file changed elsewhere too, and there is nobody left to ask. So your text goes beside it, under a name that is free. */
async function keepBeside(path: string, text: string): Promise<boolean> {
  const [, start = path, end = ''] = /^(.*[^/\\])(\.[^./\\]+)$/.exec(path) ?? []
  for (let n = 1; n < 100; n++) {
    const other = `${start} (my version${n > 1 ? ` ${n}` : ''})${end}`
    try { await ask('files:create', { path: other }) } catch (error) { if (String(error).includes('already')) continue; toast(String(error), true); return false }
    if (!await attempt(ask('files:write', { path: other, text }).then(() => true))) return false
    toast(`This file also changed outside the editor. Your text is in "${other.replace(/^.*[/\\]/, '')}".`, true)
    return true
  }
  return false
}

export function Editor({ path, active, line, jump }: { path: string; active: boolean; line?: number; jump?: number }) {
  const isNote = path.endsWith('.md')
  const [at, setAt] = useState({ line: 1, column: 1, lines: 0 }), [about, setAbout] = useState('') // about: the language and how it is indented
  const target = useRef(line)
  target.current = line
  const [full] = useState(() => `${get().workspace!.folder}/${path}`) // the whole path: when you open another project, the text still goes where it belongs
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const disk = useRef<string | null>(null) // what the file holds, as far as we know
  const same = useRef<Text | null>(null) // the same as text in the editor. Line ends may differ, and opening a file must not change it
  const [reading, setReading] = useState(false)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [state, setState] = useState<'saved' | 'changed' | 'failed' | 'gone' | 'conflict'>('saved')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null), since = useRef(0) // since: the first letter that is not saved yet
  const turn = useRef<Promise<unknown>>(Promise.resolve())

  const store = async (doc: Text, leaving: boolean): Promise<boolean> => {
    if (same.current?.eq(doc)) return true
    const windows = /\r\n/.test(disk.current ?? '') && !/(?:^|[^\r])\n/.test(disk.current ?? '') // every line ends as on Windows
    const now = windows ? doc.toString().replaceAll('\n', '\r\n') : doc.toString()
    const on = await read(full)
    // Something else changed the file: never overwrite it silently.
    if (on === undefined || (on !== null && on !== disk.current && on !== now)) { if (leaving) return keepBeside(full, now); setState('conflict'); return false }
    if (!await attempt(ask('files:write', { path: full, text: now }).then(() => true))) { setState('failed'); return false }
    disk.current = now; same.current = doc
    return true
  }
  /** One after the other. True when nothing is left to save. The text is the one of this moment, also when the editor goes away. */
  const save = useRef((leaving = false): Promise<boolean> => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const doc = view.current?.state.doc ?? waiting.get(full)?.doc
    if (!doc) return turn.current.then(() => !unsaved.has(full))
    const next = turn.current.then(() => store(doc, leaving)).then((done) => {
      if (done && (!view.current || view.current.state.doc.eq(doc))) { unsaved.delete(full); waiting.delete(full); setState('saved') }
      if (!done && !view.current && !waiting.has(full)) { waiting.set(full, { doc, disk: disk.current }); toast(`Your text in ${path.replace(/^.*\//, '')} is not saved yet. It is kept until you close NAQSH. Open the file again to save it.`, true) }
      return done
    })
    turn.current = next.catch(() => {})
    return next
  })
  useEffect(() => {
    let live = true
    // The editor that had this file before (on the other side) may still be saving. Read what it wrote, not what was there before.
    void Promise.resolve(unsaved.get(full)?.(false)).then(() => ask('files:read', { path: full })).then(async (content) => {
      if (!live || !host.current) return
      const language = new Compartment()
      view.current = new EditorView({
        parent: host.current,
        state: EditorState.create({ doc: content, extensions: [
          ...(isNote ? [] : [codeSetup(path, content)]), basicSetup, ...(isNote ? [keymap.of([indentWithTab]), EditorView.lineWrapping] : []), syntaxHighlighting(colours), language.of(isNote ? markdown({ base: markdownLanguage, codeLanguages: languages }) : []),
          ...(isNote ? [links, addresses, directions, autocompletion({ override: [complete] })] : []), EditorView.contentAttributes.of({ 'aria-label': path }),
          // A file that is dropped here is for the window, which adds books. The editor would write what is in it into your text.
          EditorView.domEventHandlers({ drop: (event) => Boolean(event.dataTransfer?.files.length) }),
          EditorView.updateListener.of((u) => {
            if (!isNote && (u.selectionSet || u.docChanged)) { const { head, from, to } = u.state.selection.main, on = u.state.doc.lineAt(head); setAt({ line: on.number, column: head - on.from + 1, lines: from === to ? 0 : u.state.doc.lineAt(to).number - u.state.doc.lineAt(from).number + 1 }) }
            if (!u.docChanged) return
            if (isNote) setText(u.state.doc.toString())
            if (same.current?.eq(u.state.doc)) return
            setState('changed'); unsaved.set(full, save.current)
            if (timer.current) clearTimeout(timer.current)
            else since.current = Date.now()
            timer.current = setTimeout(() => void save.current(), Math.min(700, since.current + 3000 - Date.now())) // in a pause, or while you write without one
          }),
        ] }),
      })
      disk.current = content; same.current = view.current.state.doc; if (isNote) setText(content)
      const mine = waiting.get(full)
      if (mine) { waiting.delete(full); disk.current = mine.disk; view.current.dispatch({ changes: { from: 0, to: view.current.state.doc.length, insert: mine.doc } }) }
      if (!isNote) { const found = LanguageDescription.matchFilename(languages, path); setAbout([found?.name, indentName(indentOf(content, path))].filter(Boolean).join(', ')); goLine(); if (found) { const loaded = await found.load(); view.current?.dispatch({ effects: language.reconfigure(loaded) }) } }
      if (active) view.current?.focus()
    }).catch((error: Error) => live && setProblem(error.message))
    return () => { live = false; if (unsaved.has(full)) void save.current(true); if (timer.current) clearTimeout(timer.current); view.current?.destroy(); view.current = null }
  }, [path]) // eslint-disable-line
  const goLine = () => {
    const v = view.current
    if (!v || !target.current) return
    const place = v.state.doc.line(Math.min(target.current, v.state.doc.lines))
    v.dispatch({ selection: { anchor: place.from + (/^\s*/.exec(place.text)?.[0].length ?? 0) }, effects: EditorView.scrollIntoView(place.from, { y: 'center' }) }); v.focus()
  }
  useEffect(goLine, [line, jump]) // eslint-disable-line
  /** What you selected goes to the chat with its lines. Without a selection the whole file does. */
  const toChat = () => {
    const name = path.replace(/^.*\//, ''), v = view.current, range = v?.state.selection.main
    if (isNote || !v || !range || range.empty) return attach({ kind: isNote ? 'note' : 'file', label: name, path })
    const [a, b] = [v.state.doc.lineAt(range.from).number, v.state.doc.lineAt(range.to).number]
    attach({ kind: 'selection', label: `${name}, ${a === b ? `line ${a}` : `lines ${a}-${b}`}`, path, text: v.state.sliceDoc(range.from, range.to) })
  }
  const load = (content: string) => {
    const v = view.current
    if (!v) return
    disk.current = content; same.current = v.state.toText(content)
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: same.current } })
    unsaved.delete(full); setState('saved')
  }
  const look = async () => {
    if (!view.current) return
    const content = await read(full)
    if (content === undefined || content === disk.current || !view.current) return
    if (content === null) { disk.current = null; setState('gone') }
    else if (same.current?.eq(view.current.state.doc)) load(content) // the AI or another program wrote it, and you had not changed it
    else if (!view.current.state.toText(content).eq(view.current.state.doc)) setState('conflict')
  }
  // In turn with our own saves: what was read just before one of them would look like a change by somebody else.
  useEffect(() => on('files:changed', ({ paths }) => { if (paths.includes(path)) turn.current = turn.current.then(look).catch(() => {}) }), [path]) // eslint-disable-line
  /** You decided: this version goes over the other one. */
  const keepMine = async () => { const other = await read(full); if (other !== undefined) disk.current = other; same.current = null; void save.current() }
  useEffect(() => active ? on('menu', ({ action }) => { if (action === 'save') void save.current(); if (action === 'find' && view.current && !reading) openSearchPanel(view.current); if (action === 'chat' && !isNote && view.current && !view.current.state.selection.main.empty) toChat() }) : undefined, [active, reading])

  if (problem) return <div className="page-empty"><p>{problem}</p></div>
  return (
    <div className={`editor ${isNote ? 'note' : 'source'}`}>
      <div className="editor-bar">
        {(state === 'saved' || state === 'changed') && <span className="faint">{state === 'changed' ? 'Saving...' : 'Saved'}</span>}
        {state === 'gone' && <span className="bad">This file was moved or deleted. If you write here, it is made again.</span>}
        {state === 'failed' && <span className="bad">Not saved. <button className="link" onClick={() => void save.current()}>Try again</button></span>}
        {state === 'conflict' && <span className="bad">This file also changed outside the editor. <button className="link" onClick={() => void attempt(ask('files:read', { path: full })).then((content) => { if (content !== undefined) load(content) })}>Use that version</button> <button className="link" onClick={() => void keepMine()}>Keep mine</button></span>}
        <span className="grow" />
        {!isNote && <span className="faint where">{at.lines > 1 ? `${at.lines} lines selected` : `Line ${at.line}, column ${at.column}`}{about && <i>{about}</i>}</span>}
        <button className="icon" title={isNote ? 'Add to chat' : 'Add to chat. Select lines to send only those (Ctrl+L)'} aria-label="Add to chat" onClick={toChat}><MessageSquarePlus size={15} /></button>
        {!isNote && path.startsWith('project/') && runnable(path) && <button className="alt with-icon run" title="Run this file (F5)" onClick={() => void runFile(path)}><Play size={13} />Run</button>}
        {isNote && <button className="icon" title={reading ? 'Write' : 'Read'} aria-label={reading ? 'Write' : 'Read'} aria-pressed={reading} onClick={() => setReading(!reading)}>{reading ? <Pencil size={15} /> : <Eye size={15} />}</button>}
      </div>
      {isNote && !text.trim() && !reading && <p className="note-hint faint"><BookOpen size={13} /> Write it in your own words. Select text in a book and choose "Add to note" to quote it with its page.</p>}
      <div ref={host} className="cm-host" hidden={reading} onKeyDownCapture={forApp(isNote)} />
      {reading && <div className="note-read"><Markdown text={text} /></div>}
    </div>
  )
}

/** A quote from a book goes to the note you have open, or to a new one named after the book. */
export function listenForQuotes(newNote: (name: string) => Promise<string | null>): () => void {
  const add = async (e: Event) => {
    const { text, place, book } = (e as CustomEvent<{ text: string; place: { bookId: string; page: number; quote?: string }; book: { title: string; offset: number | null; kind: string } }>).detail
    const open = get().sides.flatMap((s) => s.tabs.filter((t) => t.id === s.active)).find((t) => t.kind === 'file' && t.path.endsWith('.md'))
    const path = open?.kind === 'file' ? open.path : await newNote(book.title.slice(0, 60))
    if (!path) return
    const page = book.kind === 'epub' ? `section ${place.page}` : `p. ${place.page - (book.offset ?? 0)}`
    const link = `naqsh://book/${encodeURIComponent(place.bookId)}?page=${place.page}&quote=${encodeURIComponent((place.quote ?? '').slice(0, 200)).replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`
    await unsaved.get(`${get().workspace!.folder}/${path}`)?.(false) // what you just wrote there comes first
    const now = await attempt(ask('files:read', { path })) // a note we cannot read is never replaced
    if (now === undefined) return
    // The words of a book are text: signs that would make a link or a heading out of them are shown as they are.
    const asText = (words: string): string => words.trim().replace(/\s*\n\s*/g, ' ').replace(/([\\[\]])/g, '\\$1')
    const title = asText(book.title)
    if (!await attempt(ask('files:write', { path, text: `${now.trimEnd()}${now.trim() ? '\n\n' : `# ${title}\n\n`}> ${asText(text)}\n>\n> [${title}, ${page}](${link})\n\n` }).then(() => true))) return
    toast(`Added to ${path.replace(/^notes\//, '').replace(/\.md$/, '')}.`)
  }
  let last = Promise.resolve() // one after the other, or the second of two quick ones would replace the first
  const next = (e: Event) => { last = last.then(() => add(e)).catch((error) => toast(String(error), true)) }
  window.addEventListener('note-quote', next)
  return () => window.removeEventListener('note-quote', next)
}
