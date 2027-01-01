// The conversation beside the book: three modes, your context, your model, your voice.
import { ArrowUp, BookOpen, FileText, History, Mic, Plus, Quote, Square, Trash2, Volume2, VolumeX, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Attachment, ChatMessage, Mode, Study, ToolCall } from '@shared/api'
import { nameFrom, newProject } from '../app/commands'
import { get, openPlace, set, toast, useApp } from '../app/store'
import { on } from '../bridge'
import { AutoButton } from './Auto'
import { outcome, problem, summary } from './activity'
import { Markdown } from './Markdown'
import { ChangesBar } from './Changes'
import { ModelPicker, useModels } from './ModelPicker'
import { useChat, type Waiting } from './useChat'
import { hush, speak, useSpeaking } from './speech'
import { choicesIn, StudyButton, StudyLine, StudyMenu, type Way, wayOf } from './study'
import { useDictation } from './useDictation'
import { spoken, useVoice } from '../settings/Voice'
import { canHear, MISSED } from '@shared/speech'
import './chat.css'

const MODES: { id: Mode; name: string; hint: string; box: string }[] = [
  { id: 'guide', name: 'Guide', hint: 'Plan your first build and find the pages behind it', box: 'What do you want to build?' },
  { id: 'ask', name: 'Ask', hint: 'Talk about what you are reading', box: 'Ask about the page, a word, an idea' },
  { id: 'build', name: 'Build', hint: 'Work in the project folder. You choose what needs your yes', box: 'Say what to build, with the words you learned' },
]

const EVERY: Record<string, string> = { run_command: 'Allow all commands in this chat', write_note: 'Allow all notes in this chat', save_terms: 'Allow all meanings in this chat' }
/** The buttons wake up after a moment: a double click on one question must not answer the next one, which takes its place. */
function Approve({ tool, question, decide }: { tool: ToolCall; question: string; decide: (id: string, answer: 'once' | 'always' | 'no') => void }) {
  const [ready, setReady] = useState(false)
  useEffect(() => { const timer = setTimeout(() => setReady(true), 600); return () => clearTimeout(timer) }, [])
  return (
    <div className="approve" role="alertdialog" aria-label="Approval">
      <p>{question}</p>
      <button className="go" disabled={!ready} onClick={() => decide(tool.id, 'once')}>Allow</button>
      <button className="alt" disabled={!ready} onClick={() => decide(tool.id, 'always')}>{EVERY[tool.name] ?? 'Allow all file changes in this chat'}</button>
      <button className="alt" onClick={() => decide(tool.id, 'no')}>No</button>
    </div>
  )
}
function Tool({ tool, waiting, decide }: { tool: ToolCall; waiting?: Waiting; decide: (id: string, answer: 'once' | 'always' | 'no') => void }) {
  const box = useRef<HTMLPreElement>(null)
  const [more, setMore] = useState(false) // part of what you decide on is out of view
  useLayoutEffect(() => setMore(!!waiting && !!box.current && (box.current.scrollHeight > box.current.clientHeight + 4 || box.current.scrollWidth > box.current.clientWidth + 4)), [waiting])
  const lines = tool.detail?.split('\n') ?? []
  const result = outcome(tool)
  return (
    <div className={`tool ${tool.state}${problem(tool) ? ' issue' : ''}`}>
      <details open={!!waiting}>
        <summary><span className="dot" aria-hidden /><span>{tool.title}{tool.state === 'refused' ? ' (you said no)' : tool.state === 'failed' ? ' (failed)' : ''}
          {result && <strong className="exit" title="Recorded command outcome. This does not verify the project."> · {result}</strong>}
          {tool.name === 'search_web' && tool.state === 'done' && ' (snippets only)'}</span></summary>
        {tool.detail && <pre className="detail" ref={box}>{lines.length > 5000 ? tool.detail /* colours for so many would stop the window */
          : lines.map((line, i) => <div key={i} className={/^\+(?!\+\+)/.test(line) ? 'plus' : /^-(?!--)/.test(line) ? 'minus' : ''}>{line || ' '}</div>)}</pre>}
      </details>
      {tool.places?.length ? <div className="places">{tool.places.slice(0, 6).map((p, i) => <button key={i} className="link" onClick={() => openPlace(p)}>page {p.page}</button>)}</div> : null}
      {more && <p className="bad unseen">Part of this is out of view. Scroll in the box to read all of it ({lines.length} {lines.length === 1 ? 'line' : 'lines'}).</p>}
      {waiting && <Approve tool={tool} question={waiting.question} decide={decide} />}
    </div>
  )
}
const ICONS = { place: BookOpen, selection: Quote, note: FileText, file: FileText }
function Chip({ item, remove }: { item: Attachment; remove?: () => void }) {
  const Icon = ICONS[item.kind]
  return <span className="chip" title={item.text ?? item.label}><Icon size={12} /><button onClick={() => item.place && openPlace(item.place)}>{item.label}</button>{remove && <button aria-label={`Remove ${item.label}`} onClick={remove}><X size={12} /></button>}</span>
}
/** A question from a button somewhere in the app. It brings its own attachments. What waits in the message box goes only with the message box.
 *  alone: it does not wait for a running answer, and when it cannot be sent it leaves nothing in the message box. */
interface ChatAction { text: string; mode: Mode; study?: Study | null; alone?: boolean; attachments?: Attachment[] }
/** own: what goes with the words. Left out: it is the message box that is sent, with all that waits in it. */
interface Sending { study?: Study | null; own?: Attachment[]; alone?: boolean; spoken?: boolean }
const NONE: string[] = []
const EXAMPLES = ['Make my motor stop shaking', 'Build a weather station that sends data to my phone', 'Write a small game with physics', 'Understand and train a neural network from scratch']
function Message({ message, waiting, decide, live, canSpeak, chatId, changed, choose }: { choose?: (answer: string) => void; canSpeak: boolean; chatId: string | null; changed: (message: ChatMessage) => void; message: ChatMessage; waiting: Waiting[]; decide: Parameters<typeof Tool>[0]['decide']; live: boolean }) {
  const speaking = useSpeaking() === message.id
  if (message.role === 'you') return <div className="you">{message.attachments?.length ? <div className="chips">{message.attachments.map((a, i) => <Chip key={i} item={a} />)}</div> : null}{message.text}</div>
  const { text, choices } = choicesIn(message.text)
  const asking = message.tools?.filter((t) => waiting.some((w) => w.tool.id === t.id)) ?? [], done = message.tools?.filter((t) => !asking.includes(t)) ?? []
  return (
    <div className="ai">
      {!live && done.length > 2 ? <details className={done.some(problem) ? 'tool issue' : 'tool done'}><summary><span className="dot" aria-hidden />{summary(done)}</summary><div className="folded">{done.map((t) => <Tool key={t.id} tool={t} decide={decide} />)}</div></details>
        : done.map((t) => <Tool key={t.id} tool={t} decide={decide} />)}
      {text ? <Markdown text={text} papers={message.papers ?? NONE} files={message.files} /> : live && !message.tools?.some((t) => t.state === 'running' || t.state === 'waiting') ? <p className="faint thinking">Thinking...</p> : null}
      {asking.map((t, i) => <Tool key={t.id} tool={t} waiting={i ? undefined : waiting.find((w) => w.tool.id === t.id)} decide={decide} />) /* one question at a time */}
      {choose && choices.length > 0 && <div className="answers" role="group" aria-label="Answers">{choices.map((c, i) => <button key={i} className="alt" dir="auto" onClick={() => choose(c)}>{c}</button>)}</div>}
      {message.changes && chatId && <ChangesBar chatId={chatId} message={message} changed={changed} />}
      {message.error && <p className="bad" role="alert">{message.error}</p>}
      {!live && <p className="faint small under">{message.model}{canSpeak && message.text && <button className="icon small" aria-label={speaking ? 'Stop reading aloud' : 'Read aloud'} title={speaking ? 'Stop' : 'Read aloud'} onClick={() => (speaking ? hush() : void speak(message.id, message.text))}>{speaking ? <VolumeX size={13} /> : <Volume2 size={13} />}</button>}</p>}
    </div>
  )
}

export function ChatPanel({ first }: { first: { text: string } | null }) {
  const folder = useApp((s) => s.workspace?.folder ?? '') // "": no project yet. The first message makes one
  const attachments = useApp((s) => s.attachments)
  const path = useApp((s) => s.path)
  const chat = useChat(folder)
  const models = useModels()
  const [mode, setMode] = useState<Mode>('guide')
  const draft = `draft:${folder}` // what you typed and did not send stays when you open another project or close the window
  const [text, setText] = useState(() => localStorage.getItem(draft) ?? '')
  useEffect(() => { try { if (text) localStorage.setItem(draft, text); else localStorage.removeItem(draft) } catch { /* no room: it stays only while this project is open */ } }, [draft, text])
  const [history, setHistory] = useState(false)
  const [menu, setMenu] = useState(false) // the ways to study
  const [chosen, choose] = useState<Study | null | undefined>(undefined) // a way that begins with your next message. undefined: as the chat is
  const now = chat.list.find((c) => c.id === chat.id)?.study
  const way = wayOf(chosen === undefined ? now : chosen)
  useEffect(() => choose(undefined), [chat.id, now])
  const box = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)
  const stick = useRef(true), was = useRef(0) // where the chat was scrolled to
  const voice = useVoice()
  const [handsFree, setHandsFree] = useState(false) // what you say is sent at once, and the answer is read aloud
  const [making, setMaking] = useState(false) // the project for the first message
  useEffect(() => { if (!folder) box.current?.focus() }, [folder])
  const sendRef = useRef<(say: string, as: Mode, how?: Sending) => Promise<boolean>>(async () => false)
  const gone = useRef(false)
  useEffect(() => { gone.current = false; return () => { gone.current = true } }, [])
  /** What you said is never lost, and never sent from another project than the one you said it in. */
  const keep = (said: string): void => {
    const beside = (t: string) => (t.trim() ? `${t.trimEnd()} ${said}` : said)
    if (!gone.current) return setText(beside)
    try { localStorage.setItem(draft, beside(localStorage.getItem(draft) ?? '')); toast('You left while you were speaking. Your words wait in the message box of that project.') } catch { /* no room */ }
  }
  // Hands-free only talks: a word that was heard wrong must not change files, and what waits in the message box stays there.
  const dictation = useDictation((said, began: { handsFree: boolean; chat: string | null; model: string | null }) => {
    if (!handsFree || !began.handsFree || gone.current) return keep(said)
    if (began.chat !== chat.id || began.model !== models.current) { keep(said); return toast(`You changed the ${began.chat !== chat.id ? 'chat' : 'model'} while you were speaking. Your words wait in the message box.`) }
    if (said.includes(MISSED)) return keep(said) // it is not all there: read it first
    if (chat.busy || making || !folder || !models.models.length) { keep(said); return toast(chat.busy ? 'The AI is still answering. Your words wait in the message box.' : 'Your words are in the message box.') }
    void sendRef.current(said, 'ask', { own: [], alone: true, spoken: true }).then((ok) => { if (!ok) keep(said) })
  }, () => ({ handsFree, chat: chat.id, model: models.current }))

  const send = useCallback(async (say: string, as: Mode, { study, own, alone = false, spoken = false }: Sending = {}): Promise<boolean> => {
    const words = say.trim()
    if (!words || chat.busy || making) return false
    const back = (t: string) => (t.trim() && t.trim() !== words ? `${t.trimEnd()}\n\n${words}` : words) // beside what you were typing, never instead of it
    /** It could not be sent: words and attachments go to the message box, beside what waits there. */
    const giveBack = () => {
      if (alone) return
      if (gone.current) { try { localStorage.setItem(draft, back(localStorage.getItem(draft) ?? '')) } catch { /* no room */ } return } // never into another project
      setText(back)
      const items = own ?? waited
      set((s) => ({ attachments: [...s.attachments.filter((a) => !items.some((b) => b.label === a.label)), ...items].slice(-8) }))
    }
    const waited = own ? [] : get().attachments
    if (!models.models.length) { giveBack(); window.dispatchEvent(new Event('need-model')); return false }
    if (!folder) { setMaking(true); if (await newProject(nameFrom(words), words)) localStorage.removeItem(draft); else setMaking(false); return true }
    if (!own) { setText((t) => (t.trim() === words ? '' : t)); set({ attachments: [] }) }
    stick.current = true
    const ok = await chat.send(words, as, own ?? waited, study === undefined ? chosen : study, spoken)
    if (!ok) giveBack()
    return ok
  }, [chat, chosen, models.models.length, folder, making, draft])
  /** After reading, the guesses from before reading are worth a lot. Go on in the chat where they are. */
  const toGuesses = async (study?: Study) => {
    const guesses = study === 'after' && now !== 'before' ? chat.list.find((c) => c.study === 'before') : undefined
    if (guesses) await chat.open(guesses.id)
  }
  /** Begins a way to study. What you typed already is the topic; without it most ways know where to begin. */
  const begin = async (next: Way, own?: Attachment[]) => {
    const topic = text.trim().startsWith('/') ? '' : text.trim()
    setMenu(false); if (!topic) setText('')
    if (!topic && !next.start) { choose(next.id); box.current?.focus(); return }
    await toGuesses(next.id)
    await sendRef.current(topic || next.start!, 'ask', { study: next.id, own })
  }

  sendRef.current = send
  const later = useRef<{ chat: string | null; action: ChatAction } | null>(null) // asked from another part of the app while the AI was busy
  useEffect(() => {
    const next = later.current
    if (chat.busy || !next) return
    later.current = null
    if (next.chat !== chat.id) return toast('Your question was not sent, because you opened another chat.')
    void sendRef.current(next.action.text, next.action.mode, { study: next.action.study, own: next.action.attachments ?? [] })
  }, [chat.busy, chat.id])
  useEffect(() => { if (dictation.state === 'starting' || dictation.state === 'listening') hush() }, [dictation.state]) // it stops talking when you start
  const read = useRef<string | null>(null)
  useEffect(() => {
    const last = chat.messages.at(-1)
    if (handsFree && !chat.busy && last?.role === 'ai' && last.text && read.current !== last.id) { read.current = last.id; const { text: said, choices } = choicesIn(last.text); void speak(last.id, [said, ...choices].join('\n\n')) }
  }, [handsFree, chat.busy, chat.messages])
  useEffect(() => hush, [chat.id])

  // The very first prompt comes from the start screen. It waits here until a model is connected.
  const started = useRef(false)
  useEffect(() => {
    if (!first || started.current) return
    if (models.models.length) { started.current = true; void send(first.text, 'guide') } else setText((t) => t || first.text)
  }, [first, models.models.length, send])
  useEffect(() => { if (path && mode === 'guide' && !chat.busy && chat.messages.length > 1) setMode('ask') }, [path === null, chat.busy]) // eslint-disable-line
  useEffect(() => {
    const say = (e: Event) => {
      const d = (e as CustomEvent<ChatAction>).detail
      // Never queue a path action behind an approval or send it in a different chat.
      if (d.alone && chat.busy) return toast('Wait for this answer to finish, then try again.')
      if (d.study === null) choose(null)
      setMode(d.mode)
      if (chat.busy) { later.current = { chat: chat.id, action: d }; toast('Your question is sent when this answer is done.') } else void toGuesses(d.study ?? undefined).then(() => sendRef.current(d.text, d.mode, { study: d.study, alone: d.alone, own: d.attachments ?? [] }))
    }
    const focus = () => box.current?.focus()
    const study = (e: Event) => { const next = wayOf((e as CustomEvent<Study>).detail); if (next && !chat.busy) void begin(next, []) } // from the palette, where you do not see what waits in the message box
    window.addEventListener('chat-study', study)
    window.addEventListener('chat-say', say); window.addEventListener('focus-chat', focus)
    const stop = on('menu', ({ action }) => { if (action === 'chat') { set({ chat: true }); setTimeout(focus) } if (action === 'dictate') dictation.toggle() })
    return () => { window.removeEventListener('chat-say', say); window.removeEventListener('focus-chat', focus); window.removeEventListener('chat-study', study); stop() }
  }, [send, dictation])
  useEffect(() => {
    const down = () => { if (stick.current) end.current?.scrollIntoView({ block: 'end' }) }
    down()
    const again = requestAnimationFrame(down) // a question gets its last line after it was measured
    return () => cancelAnimationFrame(again)
  }, [chat.messages, chat.waiting])
  useEffect(() => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 260)}px` } }, [text])

  const slash = /^\/([\p{L} ]{0,20})$/u.exec(text)
  return (
    <section className="chat" aria-label="Chat">
      <header className="chat-head">
        <strong>{chat.list.find((c) => c.id === chat.id)?.title ?? 'New chat'}</strong>
        <button className="icon" aria-label="Earlier chats" aria-expanded={history} onClick={() => setHistory(!history)}><History size={15} /></button>
        <button className="icon" aria-label="New chat" onClick={() => { void chat.open(null); box.current?.focus() }}><Plus size={16} /></button>
      </header>
      {history && <div className="history">{chat.list.map((c) => (
        <div key={c.id} className="option"><button className="grow" onClick={() => { void chat.open(c.id); setHistory(false) }}>{c.title}</button>
          <button className="star" aria-label={`Delete ${c.title}`} onClick={() => void chat.remove(c.id)}><Trash2 size={13} /></button></div>))}
        {!chat.list.length && <p className="soft pad">No chats yet.</p>}</div>}
      <div className="messages" onScroll={(e) => { // only going up is you leaving the end. Farther from the end alone may be an answer that grew
        const el = e.currentTarget
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 60) stick.current = true; else if (el.scrollTop < was.current) stick.current = false
        was.current = el.scrollTop
      }}>
        {!chat.messages.length && <div className="chat-empty"><p>{path ? models.models.length ? 'Ask about a decision, a source or your next build.' : 'You can read and run code without AI. Connect a model to ask questions.' : 'Say what you want to build. Get a first step and the pages behind it.'}</p>
          {!folder && <div className="examples"><span className="faint">For example</span>{EXAMPLES.map((e) => <button key={e} className="line" onClick={() => { setText(e); box.current?.focus() }}>{e}</button>)}</div>}
          {path && !!models.models.length && !way && <p className="small faint">Choose Study below to practise.</p>}</div>}
        {chat.messages.map((m, i) => <Message key={m.id} message={m} waiting={chat.waiting} decide={chat.decide} canSpeak={voice.speaking === 'ready'} chatId={chat.id} changed={chat.replace} live={chat.busy && i === chat.messages.length - 1} choose={!chat.busy && i === chat.messages.length - 1 ? (answer) => void send(answer, mode, { own: [], alone: true }) : undefined} />)}
        {chat.busy && chat.messages.at(-1)?.role === 'you' && <p className="faint thinking">Thinking...</p>}
        <div ref={end} />
      </div>
      <div className="composer">
        {attachments.length > 0 && <div className="chips">{attachments.map((a) => <Chip key={a.label} item={a} remove={() => set({ attachments: attachments.filter((x) => x !== a) })} />)}</div>}
        <textarea ref={box} rows={2} value={text} aria-label="Message" placeholder={chosen === 'teach' ? 'What do you want to understand?' : way?.box ?? MODES.find((m) => m.id === mode)!.box} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text, mode) } if (e.key === 'Escape' && chat.busy) chat.stop() }} />
        <div className="composer-row">
          {folder && (menu || slash) && !chat.busy && <StudyMenu typed={slash?.[1] ?? null} pick={(w) => void begin(w)} close={() => { setMenu(false); if (slash) setText('') }} />}
          {!folder ? null : way ? <StudyLine way={way} end={() => { choose(undefined); if (now) void chat.endStudy() }} /> : <><div className="modes" role="radiogroup" aria-label="Mode">{MODES.map((m) => <button key={m.id} role="radio" aria-checked={mode === m.id} title={m.hint} onClick={() => setMode(m.id)}>{m.name}</button>)}</div><StudyButton open={menu} toggle={() => setMenu(!menu)} /></>}
          <span className="grow" />
          {voice.speaking === 'ready' && canHear(voice, spoken()) && <button className="icon" aria-pressed={handsFree} aria-label="Hands-free: send what I say and read the answers aloud" title="Hands-free: send what I say as a question, read the answers aloud. It changes no notes, files or path" onClick={() => { read.current = chat.messages.at(-1)?.id ?? null; setHandsFree(!handsFree); if (handsFree) hush() }}><Volume2 size={16} /></button>}
          <button className={`icon mic ${dictation.state}`} aria-label={dictation.state === 'listening' ? 'Stop dictating' : 'Dictate'} aria-busy={dictation.state === 'starting'} title={dictation.hint} aria-pressed={dictation.state === 'listening'} onClick={dictation.toggle}><Mic size={16} /></button>
          {chat.busy ? <button className="send" aria-label="Stop" onClick={chat.stop}><Square size={13} /></button>
            : <button className="send" aria-label="Send" disabled={!text.trim() || making} onClick={() => void send(text, mode)}><ArrowUp size={16} /></button>}
        </div>
        <div className="composer-row"><ModelPicker {...models} />{mode === 'build' && !way && <AutoButton />}<span className="grow" />{chat.cost.tokens ? <span className="faint small">{Math.round(chat.cost.tokens / 100) / 10}k tokens{chat.cost.cost ? ` · $${chat.cost.cost.toFixed(3)}` : ''}</span> : null}</div>
      </div>
    </section>
  )
}
