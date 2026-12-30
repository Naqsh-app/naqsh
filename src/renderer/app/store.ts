// What the window knows. One small store; every part reads it with useApp() and changes it with these functions.
import { useSyncExternalStore } from 'react'
import type { Attachment, Book, Place, ReadingPath, Term, TreeNode, Workspace } from '@shared/api'
import type { BuildChange, BuildLog, CheckDraft } from '@shared/build-log'
import { ask, on } from '../bridge'

export type View = 'path' | 'graph' | 'settings' | 'shelf' | 'recall'
export type Tab =
  | { id: string; kind: 'book'; bookId: string; place?: Place; jump: number } // jump grows with every request to go somewhere
  | { id: string; kind: 'file'; path: string; line?: number; jump?: number }
  | { id: string; kind: View }
export interface Side { tabs: Tab[]; active: string | null }
export interface AppState {
  workspace: Workspace | null
  books: Book[]
  tree: TreeNode[]
  path: ReadingPath | null
  log: BuildLog | null
  checkDraft: (CheckDraft & { id?: string }) | null
  savingCheck: boolean
  terms: Term[]
  sides: [Side, Side] // two editor groups beside each other; the second is empty when not split
  focused: 0 | 1
  left: 'projects' | 'explorer' | 'search' | 'terms' | null
  chat: boolean
  attachments: Attachment[] // waiting in the chat box
  toasts: { id: number; text: string; bad: boolean }[]
  terminal: boolean // the panel below the editor
  terminals: { id: string; title: string; run?: string; ended?: number }[] // run: the file. ended: the exit code
  shown: string | null
  first: { text: string } | null // the first prompt, on its way to the chat of the project it made
}
const noLog = { log: null, checkDraft: null, savingCheck: false }
let state: AppState = { workspace: null, books: [], tree: [], path: null, terms: [], ...noLog, sides: [{ tabs: [], active: null }, { tabs: [], active: null }],
  focused: 0, left: 'explorer', chat: true, attachments: [], toasts: [], terminal: false, terminals: [], shown: null, first: null }
const listeners = new Set<() => void>()
export function set(change: Partial<AppState> | ((state: AppState) => Partial<AppState>)): void {
  state = { ...state, ...(typeof change === 'function' ? change(state) : change) }
  listeners.forEach((run) => run())
}
export const get = (): AppState => state
export function useApp<T>(pick: (state: AppState) => T): T {
  return useSyncExternalStore((run) => { listeners.add(run); return () => listeners.delete(run) }, () => pick(state))
}

let toastId = 0
export function toast(text: string, bad = false): void {
  const id = ++toastId
  set((s) => ({ toasts: [...s.toasts, { id, text, bad }] }))
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), bad ? 9000 : 4000)
}
/** For things that open over the window. Call it when one opens, and the answer when it closes: you go on where you were, unless something else took the focus. */
export function focusBack(): () => void {
  const before = document.activeElement
  return () => { if (document.activeElement === document.body && before instanceof HTMLElement) before.focus() }
}
export const why = (error: unknown): string => (error instanceof Error ? error.message : String(error))
/** Runs something that may fail and shows the reason. */
export async function attempt<T>(job: Promise<T>): Promise<T | undefined> {
  try { return await job } catch (error) { toast(why(error), true); return undefined }
}

// ---------- tabs ----------
/** Shows a tab. With `side` it goes to that side, also when it was open on the other one. */
function place(tab: Tab, side?: 0 | 1): void {
  const home = () => state.sides.findIndex((g) => g.tabs.some((t) => t.id === tab.id))
  if (side !== undefined && home() >= 0 && home() !== side) moveToOther(tab.id)
  set((s) => {
    const target = (home() >= 0 ? home() : s.sides[0].tabs.length ? side ?? s.focused : 0) as 0 | 1 // never an empty left side
    const sides = s.sides.map((group, i) => i !== target ? group : {
      tabs: group.tabs.some((t) => t.id === tab.id) ? group.tabs.map((t) => (t.id === tab.id ? tab : t)) : [...group.tabs, tab], active: tab.id }) as [Side, Side]
    return { sides, focused: target }
  })
}
let jumps = 0
/** Opens a book at a page, and scrolls to the quoted words when there are any. */
export function openPlace(to: Place, side?: 0 | 1): void {
  place({ id: `book:${to.bookId}`, kind: 'book', bookId: to.bookId, place: to, jump: ++jumps }, side)
}
/** line: goes there, counted from 1. */
export const openFile = (path: string, side?: 0 | 1, line?: number): void => place({ id: `file:${path}`, kind: 'file', path, ...(line ? { line, jump: ++jumps } : {}) }, side)
export const openView = (kind: View, side?: 0 | 1): void => place({ id: kind, kind }, side)
export function closeTab(id: string): void {
  set((s) => {
    const sides = s.sides.map((group) => {
      const at = group.tabs.findIndex((t) => t.id === id)
      if (at < 0) return group
      const tabs = group.tabs.filter((t) => t.id !== id)
      return { tabs, active: group.active === id ? (tabs[Math.min(at, tabs.length - 1)]?.id ?? null) : group.active }
    }) as [Side, Side]
    if (!sides[0].tabs.length && sides[1].tabs.length) return { sides: [sides[1], { tabs: [], active: null }], focused: 0 }
    return { sides, focused: sides[1].tabs.length ? s.focused : 0 }
  })
}
/** A file or folder got a new name: its open tabs go with it. */
export function renamed(from: string, to: string): void {
  const now = (id: string | null): string | null => (id === `file:${from}` || id?.startsWith(`file:${from}/`) ? `file:${to}${id.slice(5 + from.length)}` : id)
  set((s) => ({ sides: s.sides.map((g) => ({ active: now(g.active), tabs: g.tabs.map((t) => (t.kind === 'file' ? { ...t, id: now(t.id)!, path: now(t.id)!.slice(5) } : t)) })) as [Side, Side] }))
}
export const activate = (id: string, side: 0 | 1): void =>
  set((s) => ({ focused: side, sides: s.sides.map((g, i) => (i === side ? { ...g, active: id } : g)) as [Side, Side] }))
export function moveToOther(id: string): void {
  set((s) => {
    const from = s.sides.findIndex((g) => g.tabs.some((t) => t.id === id))
    const tab = s.sides[from]?.tabs.find((t) => t.id === id)
    if (!tab || (from === 0 && s.sides[0].tabs.length === 1)) return {}
    const to = from === 0 ? 1 : 0
    const sides = s.sides.map((g, i) => {
      if (i === to) return { tabs: [...g.tabs, tab], active: id }
      const tabs = g.tabs.filter((t) => t.id !== id)
      return { tabs, active: g.active === id ? (tabs.at(-1)?.id ?? null) : g.active }
    }) as [Side, Side]
    return sides[0].tabs.length ? { sides, focused: to as 0 | 1 } : { sides: [sides[1], { tabs: [], active: null }], focused: 0 }
  })
}

// ---------- chat box ----------
/** Puts a page, a selection or a note into the chat box as context for the next message. */
export function attach(item: Attachment): void {
  set((s) => ({ chat: true, attachments: [...s.attachments.filter((a) => a.label !== item.label), item].slice(-8) }))
  window.dispatchEvent(new Event('focus-chat'))
}

// Keep the draft when switching between a book, the terminal and the path, but not between projects.
export function recordCheck(run?: CheckDraft['run']): void {
  if (!state.checkDraft) set({ checkDraft: { test: '', method: 'Software', source: '', expected: '', observed: '', next: '', run } })
  openView('path')
}
export async function updateLog(change: BuildChange): Promise<void> {
  const { workspace, log, savingCheck } = state
  if (!workspace || !log || savingCheck) return
  set({ savingCheck: true })
  const saved = await attempt(ask('build:update', { folder: workspace.folder, revision: log.revision, change }))
  if (state.log !== log || state.workspace?.folder !== workspace.folder) return
  set({ savingCheck: false, ...(saved && { log: saved, checkDraft: null }) })
}

// ---------- workspace ----------
const NONE: [Side, Side] = [{ tabs: [], active: null }, { tabs: [], active: null }]
/** The main window without a project. The next message makes one. */
export const leave = (): void => { set({ workspace: null, first: null, books: [], tree: [], path: null, terms: [], ...noLog, sides: NONE, focused: 0, attachments: [], chat: true }); setTimeout(() => window.dispatchEvent(new Event('focus-chat'))) }
export async function enter(workspace: Workspace, first: AppState['first'] = null): Promise<void> {
  set({ workspace, first, sides: NONE, focused: 0, attachments: [], path: null, terms: [], books: [], tree: [], ...noLog })
  const [tree, books, path, terms, log] = await Promise.all([
    ask('files:tree'), ask('books:list').catch(() => []), ask('path:get').catch(() => null), ask('terms:list').catch(() => []),
    attempt(ask('build:get', { folder: workspace.folder }))
  ])
  if (state.workspace?.folder !== workspace.folder) return // you opened another project in the meantime
  set({ tree, books, path, terms, log: log ?? null })
  if (path) openView('path')
}
export function listen(): () => void {
  /** Without a project in the window, news about the one you left is not for you. */
  const here = <T,>(run: (news: T) => void) => (news: T): void => { if (state.workspace) run(news) }
  const stops = [
    on('files:changed', () => { if (state.workspace) void ask('files:tree').then((tree) => set({ tree })) }),
    on('project:link', here(({ text }) => toast(text, true))),
    on('books:changed', here((books) => set({ books }))),
    on('path:changed', here((path) => {
      const fresh = path && path.goal !== state.path?.goal
      set({ path })
      if (fresh) openView('path', 0) // the answer to a first prompt is the path itself
    })),
    on('terms:changed', here((terms) => set({ terms }))),
    on('open:place', here((to) => openPlace(to))),
    on('open:file', here(({ path }) => openFile(path))),
  ]
  return () => stops.forEach((stop) => stop())
}
