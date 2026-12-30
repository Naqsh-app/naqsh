// The left side: books first, then your notes, then what you build.
import { Book as BookIcon, ChevronRight, FilePlus, FileText, FolderPlus, Image, Plus, Library } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Book, TreeNode } from '@shared/api'
import { ask } from '../bridge'
import { saveOpen } from '../editor/Editor'
import { openShelf } from '../shelf/part'
import { runnable } from '@shared/code'
import { isPicture } from '@shared/pictures'
import { addBooks, addFolder, newNote, runFile, someProject } from './commands'
import { attach, attempt, focusBack, openFile, openPlace, renamed, toast, useApp } from './store'

interface Choice { name: string; run: () => unknown }
function useMenu() {
  const [menu, setMenu] = useState<{ x: number; y: number; choices: Choice[] } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    const back = focusBack(), items = [...box.current!.querySelectorAll('button')]
    items[0]?.focus()
    const close = () => setMenu(null)
    const key = (e: KeyboardEvent) => {
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (by) { e.preventDefault(); items[(items.indexOf(document.activeElement as HTMLButtonElement) + by + items.length) % items.length]?.focus() } else if (e.key !== 'Enter' && e.key !== ' ') { e.preventDefault(); close() }
    }
    window.addEventListener('pointerdown', close); window.addEventListener('blur', close); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('blur', close); window.removeEventListener('keydown', key); back() }
  }, [menu])
  return {
    show: (e: React.MouseEvent, choices: Choice[]) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: Math.min(e.clientX, innerWidth - 210), y: Math.min(e.clientY, innerHeight - choices.length * 30 - 20), choices }) },
    view: menu && <div ref={box} className="context" role="menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>{menu.choices.map((c) => <button key={c.name} role="menuitem" onClick={() => { setMenu(null); void c.run() }}>{c.name}</button>)}</div>,
  }
}
function Name({ value, hint, done }: { value: string; hint?: string; done: (name: string | null) => void }) {
  return <input className="rename" autoFocus aria-label="Name" placeholder={hint} defaultValue={value} onFocus={(e) => e.target.setSelectionRange(0, value.replace(/\.[^.]+$/, '').length)} onBlur={(e) => done(e.target.value)}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') done(e.currentTarget.value); if (e.key === 'Escape') done(null) }} />
}
function Section({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return <section className="section"><header><button className="grow" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronRight size={13} className={open ? 'turned' : ''} />{title}</button>{actions}</header>{open && children}</section>
}
const STATUS: Partial<Record<Book['status'], string>> = { waiting: 'waiting', 'no-text': 'scan, not searchable', failed: 'cannot be read' }

export function Explorer() {
  const books = useApp((s) => s.books), tree = useApp((s) => s.tree)
  const active = useApp((s) => s.sides[s.focused].active)
  const [shut, setShut] = useState<Set<string>>(new Set())
  const [renaming, setRenaming] = useState<string | null>(null)
  const menu = useMenu()

  const rename = async (node: TreeNode, name: string | null) => {
    setRenaming(null)
    const clean = name?.trim()
    if (!clean || clean === node.name) return
    if (/[\\/]/.test(clean)) return toast('A name cannot have / or \\ in it.', true)
    const to = node.path.slice(0, -node.name.length) + clean
    await saveOpen()
    if (await attempt(ask('files:rename', { path: node.path, to }).then(() => true))) renamed(node.path, to)
  }
  const [adding, setAdding] = useState<{ folder: string; dir: boolean } | null>(null)
  const create = (folder: string, dir: boolean) => { setShut((all) => { const next = new Set(all); next.delete(folder); return next }); setAdding({ folder, dir }) }
  /** First the name, then the file. "src/main.py" makes the folder too. */
  const add = async (name: string | null) => {
    const { folder, dir } = adding!
    setAdding(null)
    const clean = name?.trim().replaceAll('\\', '/').replace(/^\/+|\/+$/g, '')
    if (!clean) return
    if (!(await someProject())) return
    const path = `${folder}/${clean}`
    if (await attempt(ask('files:create', { path, dir }).then(() => true)) && !dir) openFile(path)
  }
  const naming = (folder: string, depth: number): ReactNode => adding?.folder === folder && <div style={{ paddingLeft: 12 + depth * 12 }}><Name value="" hint={adding.dir ? 'src' : folder.startsWith('project') ? 'main.py' : 'note.md'} done={(name) => void add(name)} /></div>
  /** A function and not a component: a component made here would be a new one at every change, and forget the name you are typing. */
  const row = (node: TreeNode, depth = 0): ReactNode => {
    const choices: Choice[] = [
      ...(node.dir ? [{ name: 'New file', run: () => create(node.path, false) }, { name: 'New folder', run: () => create(node.path, true) }] : [...(node.path.startsWith('project/') && runnable(node.path) ? [{ name: 'Run', run: () => runFile(node.path) }] : []), { name: 'Open beside', run: () => openFile(node.path, 1) }, { name: 'Add to chat', run: () => attach({ kind: node.path.startsWith('notes/') ? 'note' : 'file', label: node.name, path: node.path }) }]),
      { name: 'Rename', run: () => setRenaming(node.path) }, { name: 'Show in folder', run: () => attempt(ask('files:reveal', { path: node.path })) }, { name: 'Move to trash', run: async () => { await saveOpen(); await attempt(ask('files:trash', { path: node.path })) } }]
    if (renaming === node.path) return <div key={node.path} style={{ paddingLeft: 12 + depth * 12 }}><Name value={node.name} done={(name) => void rename(node, name)} /></div>
    if (node.dir) return <Fragment key={node.path}>
      <button className="node" aria-expanded={!shut.has(node.path)} style={{ paddingLeft: 8 + depth * 12 }} onContextMenu={(e) => menu.show(e, choices)}
        onClick={() => setShut((s) => { const next = new Set(s); if (!next.delete(node.path)) next.add(node.path); return next })}><ChevronRight size={13} className={shut.has(node.path) ? '' : 'turned'} />{node.name}</button>
      {!shut.has(node.path) && <>{naming(node.path, depth + 1)}{node.children?.map((c) => row(c, depth + 1))}</>}</Fragment>
    return <button key={node.path} className={`node ${active === `file:${node.path}` ? 'on' : ''}`} style={{ paddingLeft: 12 + depth * 12 }} onClick={(e) => openFile(node.path, e.ctrlKey || e.metaKey ? 1 : undefined)} onContextMenu={(e) => menu.show(e, choices)}>{isPicture(node.path) ? <Image size={13} /> : <FileText size={13} />}{node.name.replace(/\.md$/, '')}</button>
  }
  const part = (name: string) => tree.find((n) => n.path === name)?.children ?? []
  return (
    <div className="explorer">
      <Section title="Books" actions={<><button className="icon small" aria-label="Add books" title="Add books" onClick={() => void addBooks()}><Plus size={14} /></button><button className="icon small" aria-label="Add a folder of books" title="Add a folder of books" onClick={() => void addFolder()}><FolderPlus size={14} /></button><button className="icon small" aria-label="Free books and papers" title="Free books and papers" onClick={() => void someProject().then((ok) => { if (ok) openShelf('books') })}><Library size={14} /></button></>}>
        {books.map((b) => (
          <button key={b.id} className={`node book ${active === `book:${b.id}` ? 'on' : ''}`} title={`${b.title}${b.author ? `\n${b.author}` : ''}${b.problem ? `\n${b.problem}` : ''}\n${b.pages} ${b.kind === 'pdf' ? 'pages' : 'sections'}`} onClick={(e) => openPlace({ bookId: b.id, page: 0 }, e.ctrlKey || e.metaKey ? 1 : undefined)}
            onContextMenu={(e) => menu.show(e, [{ name: 'Open beside', run: () => openPlace({ bookId: b.id, page: 0 }, 1) }, { name: 'Add to chat', run: () => attach({ kind: 'place', label: b.title, place: { bookId: b.id, page: lastPage(b.id) } }) }, { name: b.linked ? 'Remove from project' : 'Move to trash', run: () => attempt(ask('books:remove', { id: b.id })) }])}>
            <BookIcon size={13} /><span>{b.title}{b.status === 'reading' ? <em>reading {Math.round((b.progress ?? 0) * 100)}%</em> : STATUS[b.status] ? <em>{STATUS[b.status]}</em> : null}</span></button>))}
        {!books.length && <div className="empty"><p>Drop PDF or EPUB files here, or</p><button className="link" onClick={() => void addBooks()}>add books</button> <button className="link" onClick={() => void addFolder()}>link a folder</button> <button className="link" onClick={() => void someProject().then((ok) => { if (ok) openShelf('books') })}>take a free one</button></div>}
      </Section>
      <Section title="Notes" actions={<button className="icon small" aria-label="New note" title="New note" onClick={() => void newNote()}><FilePlus size={14} /></button>}>
        {part('notes').map((n) => row(n))}
        {!part('notes').length && <div className="empty"><p>What you write while reading. Link notes with [[name]].</p></div>}
      </Section>
      <Section title="Project" actions={<><button className="icon small" aria-label="New file" title="New file" onClick={() => create('project', false)}><FilePlus size={14} /></button><button className="icon small" aria-label="New folder" title="New folder" onClick={() => create('project', true)}><FolderPlus size={14} /></button></>}>
        {naming('project', 0)}
        {part('project').map((n) => row(n))}
        {!part('project').length && <div className="empty"><p>What you build lands here.</p></div>}
      </Section>
      {menu.view}
    </div>
  )
}
/** Where you stopped in this book. The reader keeps it. */
export function lastPage(id: string): number {
  try { return Number((JSON.parse(localStorage.getItem(`reader:${id}`) ?? '{}') as { page?: number }).page) || 1 } catch { return 1 }
}
