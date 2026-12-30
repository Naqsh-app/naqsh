// Everything you can do by name, by key or by menu ends up here.
import { ask } from '../bridge'
import { flip } from '../look/look'
import { runnable } from '@shared/code'
import { openShelf } from '../shelf/part'
import { WAYS } from '../chat/study'
import { attempt, closeTab, enter, get, leave, moveToOther, openFile, openView, set, toast, why } from './store'

export async function newProject(name: string, prompt: string): Promise<boolean> {
  const workspace = await attempt(ask('workspace:create', { name }))
  if (workspace) await attempt(enter(workspace, { text: prompt }))
  return !!workspace
}
/** A folder name from the first words of the goal. */
export const nameFrom = (goal: string): string => goal.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim().split(/\s+/).slice(0, 7).join(' ').slice(0, 50) || 'New project'
/** Books and notes need a folder. Without a project they get a new one. */
export async function someProject(): Promise<boolean> {
  if (get().workspace) return true
  const workspace = await attempt(ask('workspace:create', { name: 'New project' }))
  if (workspace) await attempt(enter(workspace))
  return !!workspace
}
export async function openProject(folder?: string): Promise<void> {
  const workspace = await attempt(ask('workspace:open', { folder }))
  if (workspace) await attempt(enter(workspace))
}
/** At the start. A project that stopped the window right after it was opened is not opened again by itself: you could never get out of it. */
export async function openLast(): Promise<void> {
  const [last] = await ask('workspace:recent').catch(() => [])
  if (!last || get().workspace) return
  const mark = 'opening', done = () => localStorage.removeItem(mark)
  if (localStorage.getItem(mark) === last.folder) { done(); return toast(`"${last.name}" was not opened, because the window stopped right after it last time. You find it under Projects.`, true) }
  localStorage.setItem(mark, last.folder)
  setTimeout(done, 10_000); window.addEventListener('pagehide', done)
  await openProject(last.folder)
}
export async function addBooks(files?: string[]): Promise<void> {
  if (!(await someProject())) return
  const before = get().books.length
  const books = await attempt(ask('books:add', { files }))
  if (books && books.length > before) toast(`${books.length - before === 1 ? 'One book' : `${books.length - before} books`} added.`)
  else if (books && files) toast(files.length === 1 ? 'You have this book already.' : 'You have these books already.')
}
export const addFolder = async (): Promise<void> => { if (await someProject()) await attempt(ask('books:addFolder')) }
export async function newNote(name?: string, side?: 0 | 1): Promise<string | null> {
  if (!(await someProject())) return null
  const day = new Date().toLocaleDateString('en-CA')
  for (let n = 1; n < 100; n++) {
    const path = `notes/${(name ?? `Note ${day}`).replace(/[\\/:*?"<>|]/g, '-')}${n > 1 ? ` ${n}` : ''}.md`
    try { await ask('files:create', { path }); openFile(path, side); return path } catch (error) { if (!String(error).includes('already')) { toast(why(error), true); return null } if (name) { openFile(path, side); return path } }
  }
  return null
}
export async function shareGuide(): Promise<void> {
  const saved = await attempt(ask('guide:export', {}))
  if (saved) toast('Saved. The file holds the path and the words, not the books or your notes.')
}
export async function openGuide(): Promise<void> {
  const workspace = await attempt(ask('guide:open', {}))
  if (workspace) await attempt(enter(workspace))
}
const terminals = () => import('../code/terminals') // with the terminal itself, so only when it is needed
/** Runs the file you have open. */
export async function runFile(path?: string): Promise<void> {
  const s = get(), tab = s.sides[s.focused].tabs.find((t) => t.id === s.sides[s.focused].active), file = path ?? (tab?.kind === 'file' ? tab.path : undefined)
  if (!file?.startsWith('project/') || !runnable(file)) { toast('Open a program of your project first, for example a .py or .c file.'); return }
  await (await terminals()).startTerminal(file)
}
export async function toggleTerminal(): Promise<void> {
  if (get().terminal) return set({ terminal: false })
  if (get().terminals.length) return set({ terminal: true })
  await (await terminals()).startTerminal()
}
export interface Command { id: string; name: string; keys?: string; run: () => unknown; project?: boolean }
export const COMMANDS: Command[] = [
  { id: 'path', name: 'Project path', run: () => openView('path'), project: true },
  { id: 'graph', name: 'Graph', keys: 'Ctrl+G', run: () => openView('graph'), project: true },
  { id: 'shelf', name: 'Free books', run: () => openShelf('books'), project: true },
  { id: 'papers', name: 'Find a paper', run: () => openShelf('papers'), project: true },
  { id: 'recall', name: 'Remember: answer today\'s words', run: () => openView('recall'), project: true },
  ...WAYS.map((w) => ({ id: `study-${w.id}`, name: `Study: ${w.name}`, run: () => { set({ chat: true }); window.dispatchEvent(new CustomEvent('chat-study', { detail: w.id })) }, project: true })),
  { id: 'new-note', name: 'New note', keys: 'Ctrl+N', run: () => newNote() },
  { id: 'add-books', name: 'Add books', run: () => addBooks() },
  { id: 'add-folder', name: 'Add a folder of books', run: addFolder },
  { id: 'search', name: 'Search all books and notes', keys: 'Ctrl+Shift+F', run: () => { set({ left: 'search' }); setTimeout(() => window.dispatchEvent(new Event('focus-search'))) }, project: true },
  { id: 'split', name: 'Move tab to the other side', keys: 'Ctrl+\\', run: () => { const s = get(); const id = s.sides[s.focused].active; if (id) moveToOther(id) }, project: true },
  { id: 'close-tab', name: 'Close tab', keys: 'Ctrl+W', run: () => { const s = get(); const id = s.sides[s.focused].active; if (id) closeTab(id) }, project: true },
  { id: 'toggle-left', name: 'Show or hide the left panel', keys: 'Ctrl+B', run: () => set((s) => ({ left: s.left ? null : 'explorer' })) },
  { id: 'toggle-right', name: 'Show or hide the chat', keys: 'Ctrl+J', run: () => set((s) => ({ chat: !s.chat })) },
  { id: 'run', name: 'Run this file', keys: 'F5', run: () => runFile(), project: true },
  { id: 'terminal', name: 'Show or hide the terminal', keys: 'Ctrl+`', run: toggleTerminal, project: true },
  { id: 'new-terminal', name: 'New terminal', run: async () => (await terminals()).startTerminal(), project: true },
  { id: 'share', name: 'Share this project path', run: shareGuide, project: true },
  { id: 'open-guide', name: 'Open a shared project path', run: openGuide },
  { id: 'projects', name: 'Projects', run: () => set({ left: 'projects' }) },
  { id: 'open-project', name: 'Open project', keys: 'Ctrl+O', run: () => openProject() },
  { id: 'new-project', name: 'New project', keys: 'Ctrl+Shift+N', run: leave },
  { id: 'settings', name: 'Settings and AI models', keys: 'Ctrl+,', run: () => openView('settings') },
  { id: 'theme', name: 'Light or dark', run: flip },
]
export const runCommand = (id: string): void => { const c = COMMANDS.find((x) => x.id === id); if (c && (!c.project || get().workspace)) void c.run() }
