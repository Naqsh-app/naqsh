// The terminals of the open project. They live outside the parts of the window, so they go on while the panel is closed.
import { FitAddon } from '@xterm/addon-fit'
import { type ILink, Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import type { Attachment, Mode } from '@shared/api'
import { attempt, get, openFile, set, toast } from '../app/store'
import { ask, on, platform } from '../bridge'
import { saveOpen } from '../editor/Editor'
import { PLACE, placeIn } from './place'

interface Open { term: Terminal; fit: FitAddon; folder: string; tail: string } // tail: the last words, for the AI
const open = new Map<string, Open>()
const early = new Map<string, string>() // came before the terminal was ready
const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]+(?: +[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]+)*/g

function colours() {
  const css = getComputedStyle(document.documentElement), v = (name: string) => css.getPropertyValue(name).trim(), light = document.documentElement.dataset.theme === 'light'
  return { background: v('--bg'), foreground: v('--ink'), cursor: v('--ink'), selectionBackground: light ? '#00000026' : '#ffffff33',
    ...(light ? { black: '#2b2b2b', red: '#b3261e', green: '#2f6f2a', yellow: '#8a5a00', blue: '#1f5fa8', magenta: '#7c3f98', cyan: '#0f6e78', white: '#5c5c5c', brightBlack: '#6e6e6e', brightWhite: '#1a1a1a' } : {}) }
}
new MutationObserver(() => { for (const { term } of open.values()) term.options.theme = colours() }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'style', 'class'] })

/** Opens the file that a line of output names, when it belongs to the project. */
function go(file: string, line: number): void {
  const root = `${get().workspace!.folder}/`.replaceAll('\\', '/'), name = file.replaceAll('\\', '/').replace(/^\.\//, '')
  const path = name.startsWith(root) ? name.slice(root.length) : /^(\/|[A-Za-z]:)/.test(name) ? null : `project/${name}`
  if (path) openFile(path, undefined, line); else toast('This file is not in the project.')
}
/** The last place in your own files that an error names. That is where most people have to look. */
export function placeOf(id: string): { file: string; line: number } | null {
  const o = open.get(id)
  return o ? placeIn(o.tail, o.folder) : null
}
export const goTo = (place: { file: string; line: number }): void => go(place.file, place.line)

export function listenToTerminals(): () => void {
  const stops = [
    on('term:data', ({ id, data }) => {
      const o = open.get(id)
      if (!o) { early.set(id, (early.get(id) ?? '') + data); return }
      write(id, o, data)
    }),
    on('term:end', ({ id, code }) => set((s) => ({ terminals: s.terminals.map((t) => (t.id === id ? { ...t, ended: code } : t)) }))),
  ]
  return () => stops.forEach((stop) => stop())
}
const PLAIN = /\u001b\[[\d;?]*[ -/]*[@-~]|\u001b\][^\u0007]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]|\r(?!\n)/g
function write(id: string, o: Open, data: string): void {
  o.tail = (o.tail + data.replace(PLAIN, '')).slice(-12_000)
  o.term.write(data, () => void ask('term:took', { id, count: data.length }).catch(() => {}))
}
/** Starts a file of the project, or a shell. */
export async function startTerminal(run?: string): Promise<void> {
  if (run) await saveOpen()
  const { terminals, workspace } = get(), again = run ? terminals.find((t) => t.run === run) : undefined
  if (again) closeTerminal(again.id) // the same file runs once at a time, in its own place
  const last = [...open.values()].at(-1)?.term
  const started = await attempt(ask('term:start', { ...(run ? { run } : {}), cols: last?.cols ?? 100, rows: last?.rows ?? 14 }))
  if (!started || get().workspace?.folder !== workspace?.folder) return
  const { id, title } = started
  const term = new Terminal({ fontFamily: 'ui-monospace, "JetBrains Mono", "Cascadia Code", Menlo, Consolas, monospace', fontSize: 13, lineHeight: 1.25, cursorBlink: true, scrollback: 5000, theme: colours(), macOptionIsMeta: true, allowProposedApi: true })
  const fit = new FitAddon()
  term.loadAddon(fit)
  term.onData((data) => void ask('term:write', { id, data }).catch(() => {}))
  term.onResize(({ cols, rows }) => void ask('term:size', { id, cols, rows }).catch(() => {}))
  term.attachCustomKeyEventHandler((e) => {
    const main = platform === 'darwin' ? e.metaKey : e.ctrlKey
    if (main && e.key === '`') return false // shows and hides the panel
    if (e.key === 'F5') return false
    if (main && e.shiftKey && e.key.toLowerCase() === 'c') { if (e.type === 'keydown') { e.preventDefault(); void navigator.clipboard.writeText(term.getSelection()) } return false }
    if (main && e.key.toLowerCase() === 'v') return false // the window pastes
    return true
  })
  term.registerLinkProvider({ provideLinks(y, give) {
    const words = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? ''
    const links: ILink[] = [...words.matchAll(PLACE)].map((m) => ({ text: m[0], range: { start: { x: m.index + 1, y }, end: { x: m.index + m[0].length, y } }, activate: () => go(m[1] ?? m[3]!, Number(m[2] ?? m[4])) }))
    give(links.length ? links : undefined)
  } })
  const o: Open = { term, fit, folder: workspace!.folder, tail: '' }
  open.set(id, o)
  const before = early.get(id)
  early.delete(id)
  if (before) write(id, o, before)
  set((s) => ({ terminal: true, shown: id, terminals: [...s.terminals.filter((t) => t.id !== id), { id, title, ...(run ? { run } : {}) }] }))
}
export function closeTerminal(id: string): void {
  void ask('term:stop', { id }).catch(() => {})
  open.get(id)?.term.dispose()
  open.delete(id); early.delete(id)
  set((s) => { const terminals = s.terminals.filter((t) => t.id !== id); return { terminals, shown: s.shown === id ? (terminals.at(-1)?.id ?? null) : s.shown, terminal: s.terminal && (terminals.length > 0 || s.shown !== id) } })
}
/** For another project: the old ones are ended by main. */
export function forgetTerminals(): void { for (const { term } of open.values()) term.dispose(); open.clear(); early.clear(); set({ terminals: [], shown: null, terminal: false }) }
/** Puts a terminal into its place in the window, and takes it out again. */
export function mount(id: string, into: HTMLElement): () => void {
  const o = open.get(id)
  if (!o) return () => {}
  if (o.term.element) into.append(o.term.element)
  else {
    o.term.open(into)
    // One cell for each letter would put Arabic and Hebrew in the wrong order, with letters that do not join. Drawn as one piece, they are right.
    o.term.registerCharacterJoiner((words) => [...words.matchAll(RIGHT_TO_LEFT)].map((m) => [m.index, m.index + m[0].length]))
  }
  const fit = () => { if (into.clientWidth > 40 && into.clientHeight > 20) try { o.fit.fit() } catch { /* not visible yet */ } }
  const watch = new ResizeObserver(fit)
  watch.observe(into); fit(); o.term.focus()
  return () => { watch.disconnect(); o.term.element?.remove() }
}
/** Sends the error with the file to the AI. Explain asks you first; fix goes to work. */
export function askAbout(id: string, how: 'explain' | 'fix'): void {
  const t = get().terminals.find((x) => x.id === id), o = open.get(id)
  if (!t?.run || !o) return
  const attachments: Attachment[] = [{ kind: 'file', label: t.title, path: t.run }, { kind: 'selection', label: `What ${t.title} said`, text: o.tail.trim().slice(-6000) }]
  set({ chat: true })
  window.dispatchEvent(new CustomEvent('chat-say', { detail: { attachments, ...(how === 'explain'
    ? { text: `My program ${t.title} stopped with this error. Ask me first, in one short question, what I think it means. Then explain it.`, mode: 'ask' satisfies Mode }
    : { text: `My program ${t.title} stopped with this error. Find the cause, tell me in one or two sentences what it is, and fix it.`, mode: 'build' satisfies Mode }) } }))
}
