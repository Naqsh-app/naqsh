// The build log is the builder's own. The AI gets a check only when it is ticked here, and this shows every word of it.
import { useEffect, useState } from 'react'
import type { Attachment, ReadingPath } from '@shared/api'
import { checksText, finished, LOG_LABEL, MAX_SENT } from '@shared/build-log'
import { usePageName } from './SearchPanel'
import { useApp } from './store'

const LISTED = 20, TICKED = 5
export function SendChecks({ path, change }: { path: ReadingPath; change: (item: Attachment | null) => void }) {
  const log = useApp((s) => s.log), books = useApp((s) => s.books), name = usePageName()
  const checks = log?.checks ?? []
  const [off, setOff] = useState<Record<string, boolean>>({}) // what you changed: true is not sent
  const listed = checks.slice(0, LISTED)
  const picked = listed.filter((c, i) => !(off[c.id] ?? i >= TICKED))
  const text = checksText(picked, ({ page }) => { const book = page && books.find((b) => b.id === page.bookId); return book ? `${book.title}, ${name(book.id, page.page)}` : null }, finished(log, path))
  const full = text.length > MAX_SENT, ready = picked.length > 0 && !full
  useEffect(() => change(ready ? { kind: 'note', label: LOG_LABEL, text } : null), [ready, text]) // eslint-disable-line react-hooks/exhaustive-deps
  return <fieldset className="send-checks">
    <legend>Checks to send</legend>
    {listed.map((c) => <label key={c.id}><input type="checkbox" checked={picked.includes(c)} onChange={(e) => setOff({ ...off, [c.id]: !e.target.checked })} /><bdi>{c.test}</bdi></label>)}
    {checks.length > LISTED && <p className="soft small">These are the newest {LISTED}.</p>}
    {full ? <p className="bad small" role="alert">This is too much for one message. Send fewer checks.</p> : !picked.length ? <p className="soft small">Choose at least one check.</p>
      : <details><summary>See what will be sent</summary><pre dir="auto">{text}</pre></details>}
    <p className="soft small">This goes to the AI model you chose, and stays in the chat.</p>
  </fieldset>
}
