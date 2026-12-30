// All your projects, the one you used last on top.
import { FolderOpen, Folder, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ask } from '../bridge'
import { openGuide, openProject, runCommand } from './commands'
import { set, useApp } from './store'

export function ProjectsPanel() {
  const open = useApp((s) => s.workspace?.folder)
  const [all, setAll] = useState<{ folder: string; name: string }[]>()
  useEffect(() => { let live = true; void ask('workspace:recent').catch(() => []).then((list) => { if (live) setAll(list) }); return () => { live = false } }, [open])
  const twice = (name: string): boolean => (all?.filter((p) => p.name === name).length ?? 0) > 1 // then the folder tells them apart
  const files = () => set({ left: 'explorer' }) // what you want to see next
  return (
    <div className="explorer projects">
      <section className="section"><header><h2 className="grow">Projects</h2>
        <button className="icon small" aria-label="New project" title="New project (Ctrl+Shift+N)" onClick={() => { runCommand('new-project'); files() }}><Plus size={14} /></button>
        <button className="icon small" aria-label="Open a folder" title="Open a folder (Ctrl+O)" onClick={() => void openProject()}><FolderOpen size={14} /></button></header>
        {all?.map((p) => <button key={p.folder} className={`node ${p.folder === open ? 'on' : ''}`} aria-current={p.folder === open || undefined} title={p.folder} onClick={() => { if (p.folder === open) files(); else void openProject(p.folder).then(files) }}>
          <Folder size={13} /><span>{p.name}{twice(p.name) && <em>{p.folder.split(/[\\/]/).at(-2)}</em>}</span></button>)}
        {all && !all.length && <div className="empty"><p>No projects yet. Say in the chat what you want to build, and the first one begins.</p></div>}
        <div className="empty"><button className="link" onClick={() => void openGuide()}>Open a shared path</button></div>
      </section>
    </div>
  )
}
