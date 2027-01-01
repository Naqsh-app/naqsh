// Chats: kept per project, streamed to the window.
import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'
import type { Attachment, Calls, CatalogBook, ChatEvent, ChatInfo, ChatMessage, Mode, Study, ToolCall } from '@shared/api'
import { paperIds } from '@shared/papers'
import { webSource } from '../web/services'
import { answer, Problem, tell } from '../bus'
import { Linked, own, verified, whyNot } from '../contained'
import { inside, onLinks, onOpen, readJson, saveJson, statePath, workspace } from '../workspace'
import { autoIn } from './auto'
import { withoutKeys } from './boundary'
import { CLAUDE, runClaude } from './claude'
import { agentFolder, type Choice, currentChoice, runtime } from './connect'
import { explain, type Outcome, type Turn } from './engine'
import { notSecretLink, projectFile } from './files'
import { bookBy, call } from './library'
import { runLibrary } from './library-session'
import { PI, runPi } from './pi-program'
import { NUDGE, SPOKEN, systemPrompt } from './prompts'
import { checkCitations, checkPapers } from './quotes'
import { type Answer, type Desk, MOST, TOO_MANY, toolHost } from './toolbox'
import type { Kind } from './tools'
import { STUDIES } from './study'
import { attachmentText, chatSoFar, isMessage, stateText, titleFrom } from './transcript'
import { forget, move, Recorder, tidy } from './undo'

interface Saved {
  id: string
  title: string
  updated: number
  messages: ChatMessage[]
  study?: Study // the practice that is going on
  pi?: { file?: string; seen: number } // pi's own record, and how many of our messages it covers
  running?: boolean // saved in the middle of an answer
}
interface Chat extends Saved {
  file: string
  gone?: boolean
  allowed: Set<Kind> // forgotten when the app closes
  catalog: Map<string, CatalogBook>
}
interface Run { stop: AbortController; desk: Desk; changes: Recorder; done: Promise<void>; why?: string } // why: it was not you who stopped it

const LONGEST = 300_000 // letters in one answer. No good answer comes near; a broken server never ends
const chats = new Map<string, Chat>()
const runs = new Map<string, Run>()
const say = (event: ChatEvent): void => tell('chat:event', event)

const unsaved = new Set<Chat>() // their file lies behind a link that came into the project. They go on, and are saved when it is gone
const writes = new Map<string, Promise<void>>()
/** One write after the other, so an older state never lands on top of a newer one. */
function keep({ file, gone, id, title, updated, messages, study, pi }: Chat, current?: ChatMessage): Promise<void> {
  if (gone) return Promise.resolve()
  const copy = structuredClone<Saved>({ id, title, updated, messages: current ? [...messages, current] : messages, ...(study ? { study } : {}), ...(pi ? { pi } : {}), ...(current ? { running: true } : {}) })
  const next = (writes.get(file) ?? Promise.resolve()).catch(() => {}).then(() => saveJson(file, copy))
  writes.set(file, next)
  return next
}

async function load(): Promise<void> {
  await stopChats() // their answers are still saved in the project they belong to
  chats.clear(); unsaved.clear()
  await tidy(workspace().folder)
  const folder = own(workspace().folder, '.naqsh', 'chats')
  for (const name of await readdir(folder).catch(() => [])) {
    if (!/^[\w-]+\.json$/.test(name)) continue
    const file = join(folder, name)
    const saved = await readJson<Saved | null>(file, null).catch((error) => { console.error('[chat]', error); return null }) // one that cannot be read does not cost the others
    if (!saved || !Array.isArray(saved.messages) || `${saved.id}.json` !== name) continue
    saved.messages = saved.messages.filter(isMessage)
    // The id decides what is shown, the link what is loaded. They must be the same file.
    for (const m of saved.messages) if (m.files) m.files = m.files.filter((f) => { const web = webSource(f.link); return web?.link === f.link && web.file === f.id })
    const last = saved.messages.at(-1)
    if (saved.running && last?.role === 'ai') {
      last.error = 'The app was closed during this answer.'
      for (const t of last.tools ?? []) if (t.state === 'running' || t.state === 'waiting') t.state = 'failed'
    }
    delete saved.running
    if (!STUDIES.includes(saved.study!)) delete saved.study
    chats.set(saved.id, { ...saved, title: String(saved.title), updated: Number(saved.updated) || 0, file, gone: false, allowed: new Set(), catalog: new Map() })
  }
}
const need = (id: string): Chat => {
  const chat = chats.get(id)
  if (!chat) throw new Problem('That chat is not there any more.')
  return chat
}

async function readAttachments(items: Attachment[]): Promise<string> {
  const books = items.some((a) => a.place) ? await call('books:list').catch(() => []) : []
  const read = async (a: Attachment): Promise<{ attachment: Attachment; text: string; book?: (typeof books)[number] }> => {
    const book = a.place && bookBy(books, a.place.bookId)
    let text = a.text ?? ''
    if (a.kind === 'place' && a.place && book) text = await call('books:text', { id: book.id, page: a.place.page }).catch(() => text)
    if ((a.kind === 'note' || a.kind === 'file') && a.path && !text) {
      try {
        if (a.kind === 'note' && !inside(a.path).startsWith(inside('notes') + sep)) throw new Problem('not a note')
        await notSecretLink(a.kind === 'file' ? await projectFile(a.path) : inside(a.path))
        text = await call('files:read', { path: a.path })
      } catch (error) { text = `(could not be read: ${(error as Error).message})` }
    }
    return { attachment: a, text: text || '(empty)', ...(book ? { book } : {}) }
  }
  return attachmentText(await Promise.all(items.slice(0, 8).map(read)))
}

/** One or two short plain sentences before a tool call. Anything with structure, a link or a question is content. */
export const isStatus = (text: string): boolean => { const t = text.trim(); return t.length > 0 && t.length < 260 && !/\n\s*\n|^\s*([-*#>|]|\d+\.)|\]\(|```|\?/m.test(t) }
/** A question right after adding a book should wait a moment for it, not page through it by hand. */
async function booksReady(signal: AbortSignal, say: (text: string | null) => void): Promise<void> {
  const until = Date.now() + 60_000
  for (let told = false; Date.now() < until && !signal.aborted; await new Promise((r) => setTimeout(r, 400))) {
    const busy = (await call('books:list').catch(() => [])).filter((b) => b.status === 'waiting' || b.status === 'reading')
    if (!busy.length) { if (told) say(null); return }
    say(`Reading ${busy.length === 1 ? `"${busy[0]!.title}"` : `${busy.length} books`} for the first time, ${Math.round((busy.reduce((n, b) => n + (b.progress ?? 0), 0) / busy.length) * 100)}%`); told = true
  }
  say(null)
}

/** One answer: gathers what the model needs, runs it, and checks what it cites. */
async function produce(chat: Chat, run: Run, choice: Choice, mode: Mode, question: ChatMessage, spoken: boolean): Promise<Outcome> {
  const open = workspace()
  const { desk } = run
  const { message, signal } = desk
  if (mode === 'guide' || chat.study) { // both work from the pages
    const wait: ToolCall = { id: 'wait-books', name: 'wait', title: '', state: 'running' }
    await booksReady(signal, (text) => {
      if (text) { wait.title = text; if (!message.tools?.includes(wait)) message.tools = [...(message.tools ?? []), wait] } else { wait.title = 'Read your new books'; wait.state = 'done' }
      if (message.tools?.includes(wait)) say({ chatId: chat.id, type: 'tool', messageId: message.id, tool: { ...wait } })
    })
  }
  const [books, path, terms, attached] = await Promise.all([call('books:list').catch(() => []), call('path:get').catch(() => null), call('terms:list').catch(() => []), readAttachments(question.attachments ?? [])])
  const mine = chat.messages.filter((m) => m.role === 'you').map((m) => m.text)
  const all = toolHost(desk, { mode, notes: open.settings.noteTaking, mine, catalog: chat.catalog, changes: run.changes, reading: spoken })
  const host = choice.tools ? all : { ...all, tools: [] }
  let piece = 0 // where the newest piece of the answer starts
  let gap = false
  let rounds = 0
  const turn = (prompt: string): Turn => ({
    system: systemPrompt(mode, open.settings.noteTaking, choice.tools, chat.study, autoIn(open.folder)) + (spoken ? `\n\n${SPOKEN}` : ''), prompt, model: choice.id, thinking: choice.thinking, host, signal,
    text(delta) {
      if (signal.aborted || !delta) return
      if (message.text.length > LONGEST) return desk.halt?.('The answer did not end, so NAQSH stopped it.')
      const words = gap && message.text ? `\n\n${delta}` : delta
      gap = false
      message.text += words
      say({ chatId: chat.id, type: 'text', messageId: message.id, delta: words })
    },
    paragraph() {
      // "Let me look at chapter 3" is a status, not an answer. It was on screen while it was true; now it goes.
      if (isStatus(message.text.slice(piece))) {
        message.text = message.text.slice(0, piece).trimEnd()
        say({ chatId: chat.id, type: 'start', message: structuredClone(message) })
      }
      piece = message.text.length; gap = true
    },
    retry() {
      message.text = message.text.slice(0, piece)
      gap = true
      say({ chatId: chat.id, type: 'start', message: structuredClone(message) })
    },
    round() { if (++rounds > MOST) desk.halt?.(TOO_MANY) },
  })
  // Programs start fresh every time, so they get the whole chat. Pi's library remembers what it saw itself.
  const direct = choice.provider !== CLAUDE && choice.provider !== PI
  // Its record lies in the project too. While a link is in the way it gets the whole chat like the programs, and writes nothing down.
  const record = ['.naqsh', 'chats', 'pi']
  const remembers = direct && !whyNot(open.folder, ...record, ...(chat.pi?.file ? [basename(chat.pi.file)] : []))
  const earlier = chat.messages.slice(0, -1)
  const takenBack = chat.messages.flatMap((m) => (m.changes?.undone ? m.changes.files.map((f) => f.path) : []))
  const state = stateText(open, mode, books, path, terms, takenBack)
  const go = (parts: string[]): Promise<Outcome> => withoutKeys(turn(parts.filter(Boolean).join('\n\n')), async (next) => {
    if (choice.provider === CLAUDE) return runClaude(next)
    if (choice.provider === PI) return runPi(next)
    const { file, ...result } = await runLibrary(await runtime(), choice.provider, next, { folder: remembers ? own(open.folder, ...record) : null, cwd: join(open.folder, 'project'), agent: agentFolder(), once: Boolean(choice.explain), ...(chat.pi?.file ? { file: chat.pi.file } : {}) })
    if (file) chat.pi = { file: basename(file), seen: chat.messages.length }
    return result
  })
  let result = await go([chatSoFar(remembers ? earlier.slice(chat.pi?.seen ?? 0) : earlier), state, attached, question.text])
  const shown = message.tools?.some((t) => t.name === 'propose_path' && t.state === 'done')
  if (mode === 'guide' && choice.tools && !path && !shown && !result.error && !signal.aborted && !message.text.trimEnd().endsWith('?')) {
    gap = true
    const again = await go(remembers ? [NUDGE] : [chatSoFar([...earlier, question, message]), state, NUDGE])
    result = { ...again, tokens: result.tokens + again.tokens, cost: result.cost + again.cost }
  }
  if (result.error && choice.explain) result.error = choice.explain(result.raw ?? '', result.error)
  if (!choice.tools && mode !== 'ask' && !result.error && !signal.aborted) message.text += `\n\n*This model cannot use tools, so it cannot ${mode === 'guide' ? 'look into your books or make a reading path' : 'read or change files'}. Choose another model for that.*`
  if (message.text.includes('naqsh://book/')) message.text = await checkCitations(message.text, books)
  // A number in an earlier answer proves nothing: the AI wrote it. Real are the papers that a search found, in this chat or before, and those you named.
  const real = [...chat.catalog.keys(), ...mine, ...chat.messages.flatMap((m) => m.papers ?? [])].flatMap(paperIds)
  message.text = checkPapers(message.text, real)
  const papers = paperIds(message.text).filter((id) => real.includes(id))
  if (papers.length) message.papers = papers
  // The same for files on the web: only what a search found gets a button.
  const files = new Map([...chat.messages.flatMap((m) => m.files ?? []), ...[...chat.catalog.values()].flatMap((b) => (b.file ? [{ id: b.file, link: b.link, title: b.title }] : []))].map((f) => [f.id, f]))
  const named = [...files.values()].filter((f) => message.text.includes(f.link))
  if (named.length) message.files = named
  return result
}

const practise = (chat: Chat, study: Study | null): void => { if (study && STUDIES.includes(study)) chat.study = study; else delete chat.study }
async function send({ id, text, mode, attachments, study, folder, spoken }: Calls['chat:send'][0]): Promise<{ id: string }> {
  const here = folder ?? workspace().folder
  if (!text.trim() && !attachments.length) throw new Problem('Write a message first.')
  if (id && runs.has(id)) throw new Problem('Wait for the answer, or stop it first.')
  const choice = await currentChoice()
  const same = (): void => { if (workspace().folder !== here) throw new Problem('Another project was opened meanwhile, so this was not sent.') }
  same()
  // The first message of a project is always answered with what to read.
  // Not when you ask about a file you wrote: then you are past the beginning.
  const first = ![...chats.values()].some((c) => c.messages.length) && !attachments.some((a) => a.path?.startsWith('project/')) && !(await call('path:get').catch(() => null))
  same()
  const fresh = randomUUID()
  const chat: Chat = id ? need(id) : { id: fresh, title: titleFrom(text || attachments[0]?.label || ''), updated: 0, messages: [], file: statePath('chats', `${fresh}.json`), allowed: new Set(), catalog: new Map() }
  if (runs.has(chat.id)) throw new Problem('Wait for the answer, or stop it first.')
  if (study !== undefined) practise(chat, study)
  const question: ChatMessage = { id: randomUUID(), role: 'you', text, ...(attachments.length ? { attachments } : {}) }
  const message: ChatMessage = { id: randomUUID(), role: 'ai', text: '', model: choice.name }
  const stop = new AbortController()
  const desk: Desk = { chatId: chat.id, message, waiting: new Map(), allowed: chat.allowed, signal: stop.signal, say(event) {
    say(event)
    if (event.type === 'approve' || (event.type === 'tool' && event.tool.state !== 'running')) void keep(chat, message).catch(() => {}) // so a crash loses little
  }, halt(why) { run.why ??= why; stop.abort() } }
  const changes = new Recorder(message.id, (now) => {
    if (!now && !message.changes) return
    if (now) message.changes = now; else delete message.changes
    say({ chatId: chat.id, type: 'start', message: structuredClone(message) })
  })
  const run: Run = { stop, desk, changes, done: Promise.resolve() }
  runs.set(chat.id, run)
  chats.set(chat.id, chat)
  chat.messages.push(question)
  chat.updated = Date.now()
  await keep(chat, message).catch((error: unknown) => { // with the empty answer, so that closing the app now does not leave a question without one
    if (error instanceof Linked) return // you can go on, and at the end you are told that it is not saved
    chat.messages.pop()
    runs.delete(chat.id)
    if (!id) chats.delete(chat.id)
    throw error
  })
  run.done = work(chat, run, choice, chat.study || spoken ? 'ask' : first ? 'guide' : mode, question, spoken === true) // while you practise, nothing is built
  return { id: chat.id }
}
async function work(chat: Chat, run: Run, choice: Choice, mode: Mode, question: ChatMessage, spoken: boolean): Promise<void> {
  const { message } = run.desk
  // The window learns the id of a new chat from the answer to its call, so the events come after that.
  await new Promise((later) => setTimeout(later, 30))
  say({ chatId: chat.id, type: 'start', message: structuredClone(message) })
  const result = await produce(chat, run, choice, mode, question, spoken).catch((error: unknown): Outcome => {
    if (error instanceof Problem) return { tokens: 0, cost: 0, error: error.message }
    console.error('[chat]', error)
    return { tokens: 0, cost: 0, error: explain(error instanceof Error ? error.message : String(error), choice.name) }
  })
  const stopped = run.stop.signal.aborted
  if (stopped) message.error = run.why ?? 'Stopped.'
  else if (result.error) message.error = result.error
  else if (!message.text.trim() && !message.tools?.some((t) => t.name === 'propose_path' && t.state === 'done')) message.error = 'The model gave an empty answer. Try again, or choose another model.'
  for (const t of message.tools ?? []) if (t.state === 'running' || t.state === 'waiting') t.state = stopped ? 'refused' : 'failed'
  await run.changes.close().catch((error) => console.error('[undo]', error))
  if (run.changes.gaps) message.text = `${message.text.trimEnd()}\n\n${run.changes.gaps}`.trimStart()
  chat.messages.push(message)
  if (chat.pi?.seen === chat.messages.length - 1) chat.pi.seen++ // pi wrote this answer itself
  chat.updated = Date.now()
  await keep(chat).catch((error) => {
    console.error('[chat] not saved', error)
    if (!(error instanceof Linked)) return
    unsaved.add(chat)
    tell('project:link', { text: `This chat is not saved yet. ${error.message}` })
  })
  runs.delete(chat.id)
  say({ chatId: chat.id, type: 'end', message: structuredClone(message), tokens: result.tokens, cost: result.cost })
}

export function startChats(): void {
  onOpen(load)
  onLinks(() => { for (const chat of [...unsaved]) if (!runs.has(chat.id)) void keep(chat).then(() => unsaved.delete(chat), () => {}) })
  answer('chat:list', () => [...chats.values()].map(({ id, title, updated, study }): ChatInfo => ({ id, title, updated, ...(study ? { study } : {}) })).sort((a, b) => b.updated - a.updated))
  answer('chat:open', ({ id }) => {
    const chat = need(id)
    const run = runs.get(id)
    if (!run) return chat.messages
    // Still working: show where it is, and ask again what is waiting for an answer.
    const { message, waiting } = run.desk
    setTimeout(() => {
      if (runs.get(id) !== run) return
      say({ chatId: id, type: 'start', message: structuredClone(message) })
      for (const [toolId, { question }] of waiting) {
        const tool = message.tools?.find((t) => t.id === toolId)
        if (tool) say({ chatId: id, type: 'approve', messageId: message.id, tool: { ...tool }, question })
      }
    }, 40)
    return [...chat.messages, message]
  })
  answer('chat:send', send)
  answer('chat:study', async ({ id, study }) => { const chat = need(id); practise(chat, study); if (!runs.has(id)) await keep(chat) }) // an answer that is running saves it when it ends
  answer('chat:stop', async ({ id }) => { const run = runs.get(id); run?.stop.abort(); await run?.done })
  answer('chat:approve', ({ chatId, toolId, answer: decision }: { chatId: string; toolId: string; answer: Answer }) => { runs.get(chatId)?.desk.waiting.get(toolId)?.give(decision) })
  answer('chat:undo', async ({ chatId, messageId, undo }) => {
    const chat = need(chatId)
    const message = chat.messages.find((m) => m.id === messageId)
    if (runs.size) throw new Problem('Wait for the answer, or stop it first.')
    if (!message?.changes) throw new Problem('This answer changed no files.')
    message.changes = await move(messageId, undo)
    await keep(chat)
    return message
  })
  answer('chat:delete', async ({ id }) => {
    const chat = need(id)
    const root = workspace().folder
    verified(chat.file) // before anything is taken away
    const run = runs.get(id)
    run?.stop.abort()
    await run?.done
    chat.gone = true
    chats.delete(id)
    await writes.get(chat.file)?.catch(() => {})
    await rm(verified(chat.file), { force: true })
    for (const m of chat.messages) if (m.changes) await forget(root, m.id)
    if (chat.pi?.file) await rm(own(root, '.naqsh', 'chats', 'pi', basename(chat.pi.file)), { force: true })
  })
}
/** Before the app closes: nothing may keep running without a window, and what a command did until now must be saved, so that it can be taken back. */
export async function stopChats(): Promise<void> {
  for (const run of runs.values()) run.stop.abort()
  await Promise.all([...runs.values()].map((run) => run.done))
}
export const chatsBusy = (): boolean => runs.size > 0
