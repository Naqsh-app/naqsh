import { useState } from 'react'
import type { ChatMessage } from '@shared/api'
import { openFile } from '../app/store'
import { ask } from '../bridge'
import './changes.css'

/** What the AI changed for this answer, with one button to take it back. */
export function ChangesBar({ chatId, message, changed }: { chatId: string; message: ChatMessage; changed: (message: ChatMessage) => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { files, undone } = message.changes!
  const move = async (): Promise<void> => {
    setBusy(true); setProblem('')
    try { changed(await ask('chat:undo', { chatId, messageId: message.id, undo: !undone })) } catch (error) { setProblem(error instanceof Error ? error.message : String(error)) }
    setBusy(false)
  }
  return (
    <div className="changes">
      <div className="changes-row">
        <details>
          <summary>{undone ? 'Took back changes to' : 'Changed'} {files.length} {files.length === 1 ? 'file' : 'files'}</summary>
          <ul>{files.map((f) => {
            const name = f.path.replace(/^project\//, '')
            const there = undone ? f.kind !== 'new' : f.kind !== 'deleted'
            return (
              <li key={f.path}>
                {there ? <button className="link" onClick={() => openFile(f.path)}>{name}</button> : <span className="soft">{name}</span>}
                {f.kind !== 'changed' && <span className="faint">{f.kind}</span>}
                {f.plus > 0 && <span className="plus" title="Lines added">+{f.plus}</span>}
                {f.minus > 0 && <span className="minus" title="Lines removed">-{f.minus}</span>}
              </li>
            )
          })}</ul>
        </details>
        <button className="alt" disabled={busy} onClick={() => void move()}>{undone ? 'Put back' : 'Undo'}</button>
      </div>
      {problem && <p className="bad" role="alert">{problem}</p>}
    </div>
  )
}
