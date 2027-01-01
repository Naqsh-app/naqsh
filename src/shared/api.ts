// The contract between the app's two halves. Main (Node) owns files, books, AI and voice. The renderer (the window)
// owns what you see. Everything they say to each other is typed here, and nowhere else.

import type { BuildChange, BuildLog } from './build-log'
import type { Own } from './speech'

// ---------- workspace: a normal folder ----------
//   books/     PDF and EPUB files (or links to files elsewhere, listed in .naqsh/library.json)
//   notes/     .md files with [[wiki links]]
//   project/   what you build
//   .naqsh/ our own state: path.json, terms.json, chats/, settings.json. The index of the books is with the settings of the app

export interface Workspace {
  folder: string
  name: string
  settings: WorkspaceSettings
}
export type NoteTaking = 'me' | 'together' | 'ai' // who writes the notes. 'me' is the default: that is how you learn
export interface CodeProblem { line: number; column: number; end?: number; message: string; kind: 'error' | 'warning' } // counted from 1. end: the column after it
/** What the AI may do in the project folder without asking each time. all: files, and commands that are locked in. */
export type Auto = 'ask' | 'files' | 'all'
export interface WorkspaceSettings {
  noteTaking: NoteTaking
}
export interface TreeNode {
  path: string // relative to the workspace, with forward slashes
  name: string
  dir: boolean
  children?: TreeNode[]
}

// ---------- books ----------
export type BookKind = 'pdf' | 'epub'
export interface Book {
  id: string // stable: hash of the file's content
  title: string
  author?: string
  kind: BookKind
  file: string // absolute path
  linked: boolean // true: lives outside the workspace and is only read
  pages: number // PDF pages, or EPUB sections
  offset: number | null // PDF page minus the number printed on the page, when known
  status: 'waiting' | 'reading' | 'ready' | 'no-text' | 'failed'
  progress?: number // 0..1 while being indexed
  problem?: string // why it cannot be read, in plain words
}
export interface Place {
  bookId: string
  page: number // PDF page (1-based), or EPUB section (1-based)
  quote?: string // exact words to highlight and scroll to
}
export interface Section {
  title: string
  page: number
  level: number
}
export interface Hit extends Place {
  bookTitle: string
  section?: string // heading the page belongs to
  text: string // the passage around the match
  teaches: boolean // looks like it explains the term, rather than mentions it
}
export interface NoteHit {
  path: string
  line: number
  text: string
}
/** A book you do not have yet, found in a public catalogue, so it certainly exists. */
export interface CatalogBook {
  title: string
  authors: string[]
  year?: number
  link: string // catalogue page
  freeLink?: string // legal, openly available copy
  cover?: string
  shelfId?: string // on our shelf of free books: one click adds it
  paperId?: string // a paper on arXiv: one click adds it
  site?: string // something from the web: where it is. Then nobody checked that it is a good source
  file?: string // a PDF or EPUB on the web: one click adds it. The id of web:here
}
export type WebServiceId = 'tavily' | 'exa' | 'brave'
export interface WebService { id: WebServiceId; name: string; note: string; keyUrl: string; connected: boolean; problem?: string }
/** Something that a search on the web found. */
export interface WebFound {
  id: string
  title: string
  site: string // "control.lth.se"
  link: string // always https
  text: string // a few words from it
  kind?: 'pdf' | 'epub' // a file that can be added
  year?: number
}
/** A research paper on arXiv. Everyone may read it; the PDF comes from arxiv.org. */
export interface Paper {
  id: string // "2102.13544v3"
  title: string
  authors: string[]
  year: number
  summary: string // the authors' own abstract
  link: string // its page on arxiv.org
  state: 'free' | 'loading' | 'added'
  progress?: number // 0 to 1 while loading
}
/** A free, openly licensed book that NAQSH can add with one click. We link to the publisher's own file. */
export interface ShelfBook {
  id: string
  title: string
  authors: string[]
  field: string // "Programming", "Control engineering"
  level: 'start' | 'next' | 'deep'
  why: string // what it helps you build, one short sentence
  licence: string // "CC BY 4.0"
  home: string // the book's own page
  kind: BookKind
  megabytes: number
  pages?: number
  state: 'free' | 'loading' | 'added'
  progress?: number
}

// ---------- the reading path: the answer to the first prompt ----------
export interface PathStep {
  id: string
  title: string // "How feedback removes an error"
  why: string // what it lets you build, one sentence
  terms: string[]
  minutes?: number
  place?: Place & { to?: number } // when it is in one of your books: first page, and last page
  wanted?: CatalogBook & { part?: string } // when you do not have the book: which chapters
  done: boolean
}
export interface ReadingPath {
  goal: string
  field: string // "Control engineering"
  summary: string // two or three sentences: what you will be able to build
  steps: PathStep[]
  firstBuild: string // the smallest thing worth building after the first steps
}
export interface Term {
  term: string
  meaning: string
  place?: Place
  state: 'new' | 'read' | 'explained' // explained: you said it in your own words
  yourWords?: string
}

/** A reading path as a file for others. No book text beyond short quotes, no notes, nothing personal. */
export interface Guide {
  format: 1
  title: string
  goal: string
  field: string
  summary: string
  firstBuild: string
  author?: string
  made: string
  books: { id: string; title: string; author?: string; kind: BookKind; link?: string; freeLink?: string; web?: boolean }[] // web: a source from the internet, with its own link
  steps: { title: string; why: string; terms: string[]; minutes?: number; book?: string; page?: number; to?: number; quote?: string; part?: string }[]
  terms: { term: string; meaning: string; book?: string; page?: number; quote?: string }[]
}

// ---------- remembering ----------
/** A word on its way into long-term memory. */
export interface RecallCard {
  term: string
  meaning: string
  yourWords?: string
  place?: Place
  due: string // day, YYYY-MM-DD
  seen: number // times answered
  step: number // days until the next time, after the last answer
}
export interface RecallState {
  due: RecallCard[] // to answer today
  later: number // words that are resting
  next: string | null // the next day with something to do
  week: number[] // answers on each of the last 7 days, today last
}

// ---------- graph ----------
export interface GraphNode {
  id: string // "book:<id>", "note:<path>", "term:<name>", "step:<id>", "file:<path>"
  kind: 'book' | 'note' | 'term' | 'step' | 'file'
  label: string
  state?: Term['state'] | 'done' | 'open'
  open: { note?: string; place?: Place } // what a click opens
}
export interface GraphEdge {
  from: string
  to: string
  kind: 'link' | 'source' | 'teaches' | 'next'
}
export interface Graph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

// ---------- AI ----------
export interface Provider {
  id: string
  name: string // "ChatGPT", "Claude (Claude Code)", "Google Gemini"
  note: string // "your Plus or Pro plan", "API key"
  ways: ('login' | 'key' | 'app' | 'address')[] // app: a program on this computer that you signed in to yourself. address: a model server, such as Ollama
  keyUrl?: string
  connected: boolean
  via?: 'login' | 'key' | 'app' | 'environment'
  found?: string // a key that lies on this computer, such as OPENAI_API_KEY. It is used only after you say so
  problem?: string // why it does not work, in plain words
}
export interface Model {
  ref: string // "provider/model"
  name: string
  provider: string
  thinking: string[] // levels it supports, [] when it has none
  images: boolean
  favourite?: boolean
  older?: boolean // there are three newer versions of the same kind
}
export type LoginStep =
  | { kind: 'open'; url: string; text: string }
  | { kind: 'code'; url: string; code: string }
  | { kind: 'ask'; id: string; text: string; secret?: boolean; options?: { value: string; label: string }[] }
  | { kind: 'done' }
  | { kind: 'failed'; text: string }

// guide: what to read and which words. ask: talk about what you read. build: work in project/.
export type Mode = 'guide' | 'ask' | 'build'
/** A way to practise that lasts until you end it. teach: step by step from what you know. quiz: questions, never the answer first.
 *  before: guesses before you read. after: what you remember with the book closed. check: a fresh look at what you built. */
export type Study = 'teach' | 'quiz' | 'before' | 'after' | 'check'
export interface ChatInfo {
  id: string
  title: string
  updated: number
  study?: Study
}
export interface Attachment {
  kind: 'place' | 'selection' | 'note' | 'file'
  label: string
  place?: Place
  text?: string
  path?: string
}
export interface ToolCall {
  id: string
  name: string
  title: string // "Read pages 239-241 of Feedback Systems"
  detail?: string // command, diff or result, plain text
  state: 'running' | 'waiting' | 'done' | 'failed' | 'refused'
  places?: Place[] // pages it touched, so they can be opened
  commandResult?: { code: number | null; ended: 'exit' | 'timeout' | 'stopped' } // the process outcome, not a verdict on the project
}
export interface ChatMessage {
  id: string
  role: 'you' | 'ai'
  text: string // markdown; pages are cited as [label](naqsh://book/<id>?page=12&quote=...) and notes as [[name]]
  attachments?: Attachment[]
  tools?: ToolCall[]
  model?: string
  files?: { id: string; link: string; title: string }[] // PDFs and EPUBs on the web that a search found and it names. A click adds them
  papers?: string[] // ids of the papers it names that were really found, or that you named. Only these become links
  error?: string
  changes?: Changes
}
/** What the AI changed in project/ for one answer, so it can be taken back. */
export interface Changes {
  files: { path: string; kind: 'new' | 'changed' | 'deleted'; plus: number; minus: number }[]
  undone: boolean
}
export type ChatEvent =
  | { chatId: string; type: 'start'; message: ChatMessage }
  | { chatId: string; type: 'text'; messageId: string; delta: string }
  | { chatId: string; type: 'tool'; messageId: string; tool: ToolCall } // new or changed
  | { chatId: string; type: 'approve'; messageId: string; tool: ToolCall; question: string }
  | { chatId: string; type: 'end'; message: ChatMessage; tokens?: number; cost?: number }

// ---------- voice ----------
export interface VoiceState {
  hearing: 'none' | 'missing' | 'installing' | 'ready' // speech to text, on this computer: Whisper, for all languages
  own?: Record<Own, 'missing' | 'installing' | 'ready'> // speech to text: a small model for one language
  speaking: 'none' | 'missing' | 'installing' | 'ready' // text to speech, on this computer
  progress?: number
  downloadMB?: number
  problem?: string
}

// ---------- calls: renderer asks, main answers ----------
export interface Calls {
  'workspace:recent': [void, { folder: string; name: string }[]]
  'workspace:open': [{ folder?: string }, Workspace | null] // no folder: ask with a dialog. null: cancelled
  'workspace:create': [{ name: string }, Workspace] // in ~/NAQSH
  'workspace:settings': [Partial<WorkspaceSettings>, WorkspaceSettings]

  'files:tree': [void, TreeNode[]]
  'files:read': [{ path: string }, string]
  'files:picture': [{ path: string }, Uint8Array] // PNG, JPEG, GIF or WebP, only to look at
  'files:write': [{ path: string; text: string }, void]
  'files:create': [{ path: string; dir?: boolean }, void]
  'files:rename': [{ path: string; to: string }, void]
  'files:trash': [{ path: string }, void]
  'files:reveal': [{ path: string }, void]

  'books:list': [void, Book[]]
  'books:add': [{ files?: string[]; link?: boolean }, Book[]] // no files: ask with a dialog. Returns the whole list
  'books:addFolder': [void, Book[]] // links every PDF and EPUB in a folder
  'books:remove': [{ id: string }, void] // forgets a linked book, moves a copied one to the trash
  'books:sections': [{ id: string }, Section[]]
  'books:text': [{ id: string; page: number }, string]
  'books:search': [{ query: string; bookId?: string; limit?: number }, Hit[]]
  'notes:search': [{ query: string }, NoteHit[]]
  'notes:list': [void, { path: string; title: string }[]]
  'catalog:find': [{ query: string }, CatalogBook[]]

  'shelf:list': [void, ShelfBook[]]
  'shelf:add': [{ id: string }, void] // downloads it into books/
  'shelf:cancel': [{ id: string }, void]
  'papers:find': [{ query: string }, Paper[]]
  'papers:add': [{ id: string }, void] // downloads the PDF into books/. A paper you have already is opened
  'papers:cancel': [{ id: string }, void]
  'papers:here': [void, { id: string; state: Paper['state']; progress?: number }[]] // papers of this project that are added or loading, by id without version. Asks nobody

  'build:get': [{ folder: string }, BuildLog]
  'build:update': [{ folder: string; revision: string; change: BuildChange }, BuildLog]
  'path:get': [void, ReadingPath | null]
  'path:done': [{ stepId: string; done: boolean }, ReadingPath]
  'terms:list': [void, Term[]]
  'terms:save': [Term, Term[]]
  'recall:get': [void, RecallState]
  'recall:answer': [{ term: string; grade: 'again' | 'hard' | 'good'; words?: string }, RecallState]
  'recall:back': [{ terms: string[] }, RecallState] // words that failed in a practice come back tomorrow
  'graph:get': [void, Graph]

  'ai:providers': [void, Provider[]]
  'ai:key': [{ provider: string; key: string }, Provider[]] // checks the key before saving it
  'ai:found': [{ provider: string }, Provider[]] // use the key that lies on this computer, see Provider.found
  'ai:address': [{ url: string; key?: string }, Provider[]] // a model server on this computer or your network
  'ai:login': [{ provider: string }, void] // progress arrives as 'ai:login' events
  'ai:answer': [{ id: string; value: string }, void]
  'ai:cancelLogin': [void, void]
  'ai:disconnect': [{ provider: string }, Provider[]]
  'ai:models': [void, { models: Model[]; current: string | null; thinking: string }]
  'ai:choose': [{ model?: string; thinking?: string; favourite?: string }, void]

  'chat:list': [void, ChatInfo[]]
  'chat:open': [{ id: string }, ChatMessage[]]
  'chat:send': [{ id: string | null; text: string; mode: Mode; attachments: Attachment[]; study?: Study | null; folder?: string; spoken?: boolean }, { id: string }] // study: begins one, null ends it, left out changes nothing. folder: the project a new chat is for. spoken: hands-free, so the answer may only read
  'chat:study': [{ id: string; study: Study | null }, void]
  'chat:stop': [{ id: string }, void]
  'chat:approve': [{ chatId: string; toolId: string; answer: 'once' | 'always' | 'no' }, void]
  'chat:delete': [{ id: string }, void]
  'code:check': [{ path: string; text: string }, CodeProblem[]] // looks at the text, runs nothing
  'term:start': [{ run?: string; cols: number; rows: number }, { id: string; title: string }] // run: a file of the project. Without it, your shell
  'term:write': [{ id: string; data: string }, void]
  'term:size': [{ id: string; cols: number; rows: number }, void]
  'term:took': [{ id: string; count: number }, void] // so many letters are drawn
  'term:stop': [{ id: string }, void]
  'ai:auto': [{ level: Auto } | void, { level: Auto; locked: boolean }] // locked: this computer can lock commands in. Without that they are always asked about
  'chat:undo': [{ chatId: string; messageId: string; undo: boolean }, ChatMessage] // takes back the AI's changes, or puts them back

  'voice:state': [void, VoiceState]
  'voice:install': [{ part: 'hearing' | 'speaking' | Own }, void] // downloads the model after you agreed
  'voice:hear': [{ audio: Float32Array; rate: number; done: boolean; language?: string }, string] // text so far
  'voice:say': [{ text: string }, { audio: Float32Array; rate: number }]

  'web:services': [void, WebService[]]
  'web:key': [{ service: WebServiceId; key: string }, WebService[]] // tries the key with one search before saving it
  'web:disconnect': [{ service: WebServiceId }, WebService[]]
  'web:add': [{ link: string; title: string }, void] // downloads a PDF or EPUB into books/. One you have already is opened
  'web:cancel': [{ id: string }, void]
  'web:here': [void, { id: string; state: 'loading' | 'added'; progress?: number }[]] // files from the web in this project

  'guide:export': [{ author?: string }, { file: string } | null] // the reading path as a file to share. null: cancelled
  'guide:open': [{ file?: string }, Workspace | null] // a shared reading path becomes a new project
  'guide:example': [void, Workspace] // creates a separate project, never runs it

  'app:theme': [{ light: boolean; bar: string; ink: string; bg: string }, void] // the window buttons follow the theme
  'app:external': [{ url: string }, void] // opens https links in your browser
  'app:version': [void, string]
}

// ---------- events: main tells the renderer ----------
export interface Events {
  'files:changed': { paths: string[] }
  'project:link': { text: string } // something in the open project became a link to another place. For the user
  'books:changed': Book[]
  'path:changed': ReadingPath | null
  'terms:changed': Term[]
  'shelf:changed': ShelfBook[]
  'papers:changed': { id: string; state: Paper['state']; progress?: number } // id without version
  'web:changed': void
  'web:services': void
  'recall:changed': RecallState
  'open:place': Place // the AI opens a page beside the chat
  'open:file': { path: string }
  'term:data': { id: string; data: string }
  'term:end': { id: string; code: number }
  'ai:login': LoginStep
  'ai:changed': void
  'chat:event': ChatEvent
  'voice:changed': VoiceState
  'menu': { action: string }
}

export type CallName = keyof Calls
export type Ask = <N extends CallName>(name: N, ...input: Calls[N][0] extends void ? [] : [Calls[N][0]]) => Promise<Calls[N][1]>
export interface Bridge {
  ask: Ask
  on<N extends keyof Events>(name: N, listener: (event: Events[N]) => void): () => void
  /** Files dropped on the window have a path only the preload may read. */
  pathOf(file: File): string
  platform: 'linux' | 'darwin' | 'win32'
}

/** Address of a book's bytes for the reader. Served by main, only for books in the library. */
export const bookUrl = (id: string) => `naqsh-book://file/${id}`
