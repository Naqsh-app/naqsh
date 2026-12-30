import { useEffect, useRef, useState } from 'react'
import type { ReadingPath } from '@shared/api'
import { METHODS, type BuildCheck, type CheckDraft } from '@shared/build-log'
import { usePageName } from './SearchPanel'
import { openPlace, recordCheck, set, updateLog, useApp } from './store'
import './build-log.css'

function CheckForm({ path, draft }: { path: ReadingPath; draft: CheckDraft & { id?: string } }) {
  const saving = useApp((s) => s.savingCheck), books = useApp((s) => s.books)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    input.current?.form?.scrollIntoView({ block: 'nearest' })
  }, [])
  const change = (patch: Partial<CheckDraft>) => set({ checkDraft: { ...draft, ...patch } })
  const name = usePageName()
  const pages = path.steps.flatMap(({ place, title }) => {
    if (!place || !books.some((b) => b.id === place.bookId)) return []
    const { bookId, page } = place
    return [{ bookId, page, label: `${title}, ${name(bookId, page)}` }]
  })
  const linked = draft.page
  const book = books.find((b) => b.id === linked?.bookId)
  return <form className="check-form" onSubmit={(e) => {
    e.preventDefault()
    void updateLog({ action: 'record', id: draft.id, check: draft })
  }}>
    <fieldset disabled={saving}>
      <legend>{draft.id ? 'Edit check' : 'Record a check'}</legend>
      {draft.run && <p className="small soft">{draft.run.file} · Exit code {draft.run.code} <button type="button" className="link" onClick={() => change({ run: undefined })}>Unlink run</button></p>}
      <div className="check-pair">
        <label>What did you test?<input ref={input} required maxLength={240} value={draft.test} onChange={(e) => change({ test: e.target.value })} /></label>
        <label>How?<select value={draft.method} onChange={(e) => change({ method: e.target.value as CheckDraft['method'] })}>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
      </div>
      <label>Source or assumption<input required maxLength={2000} value={draft.source} onChange={(e) => change({ source: e.target.value })} /></label>
      {linked ? <p className="small soft">{book ? `${book.title}, ${name(book.id, linked.page)}` : 'Linked book unavailable'} <button type="button" className="link" onClick={() => change({ page: undefined })}>Unlink page</button></p>
        : !!pages.length && <select aria-label="Link a supporting page" value="" onChange={(e) => {
          const p = pages[Number(e.target.value)]
          if (p) change({ page: { bookId: p.bookId, page: p.page }, source: draft.source || p.label.slice(0, 2000) })
        }}><option disabled value="">Link a supporting page (optional)</option>{pages.map((p, i) => <option key={i} value={i}>{p.label}</option>)}</select>}
      <div className="check-pair">
        <label>Expected<textarea required rows={2} maxLength={2000} value={draft.expected} onChange={(e) => change({ expected: e.target.value })} /></label>
        <label>Observed<textarea required rows={2} maxLength={2000} value={draft.observed} onChange={(e) => change({ observed: e.target.value })} /></label>
      </div>
      <label>Next step (optional)<input maxLength={500} value={draft.next} onChange={(e) => change({ next: e.target.value })} /></label>
      <p className="soft small">Saved in this project. Not added to AI prompts or shared paths.</p>
      <div className="row"><button className="go" type="submit">Save check</button><button className="alt" type="button" onClick={() => set({ checkDraft: null })}>Cancel</button></div>
    </fieldset>
  </form>
}

function Check({ item, latest = false }: { item: BuildCheck; latest?: boolean }) {
  const [confirm, setConfirm] = useState(false)
  const busy = useApp((s) => s.savingCheck)
  const page = item.page, name = usePageName()
  const book = useApp((s) => s.books.find((b) => b.id === page?.bookId))
  return <details className="logged-check">
    <summary><strong dir="auto">{item.test}</strong> <span className="soft small">{item.method} · {new Date(item.at).toLocaleDateString()}</span></summary>
    <dl>
      <dt>Source or assumption</dt><dd dir="auto">{item.source}</dd>
      {page && <dd>{book ? <button className="link" onClick={() => openPlace(page)}>{book.title}, {name(book.id, page.page)}</button> : 'Linked book unavailable'}</dd>}
      {item.run && <><dt>Run</dt><dd>{item.run.file} · Exit code {item.run.code}</dd></>}
      <dt>Expected</dt><dd dir="auto">{item.expected}</dd>
      <dt>Observed</dt><dd dir="auto">{item.observed}</dd>
      {!latest && item.next && <><dt>Next step</dt><dd dir="auto">{item.next}</dd></>}
    </dl>
    <div className="row">{confirm ? <>
      <button disabled={busy} className="alt" onClick={() => void updateLog({ action: 'remove', id: item.id })}>Delete this check</button>
      <button disabled={busy} className="link" onClick={() => setConfirm(false)}>Keep it</button>
    </> : <>
      <button disabled={busy} className="link" onClick={() => set({ checkDraft: item })}>Edit check</button>
      <button disabled={busy} className="soft" onClick={() => setConfirm(true)}>Remove</button>
    </>}</div>
  </details>
}

export function BuildLog({ path }: { path: ReadingPath }) {
  const log = useApp((s) => s.log), draft = useApp((s) => s.checkDraft), saving = useApp((s) => s.savingCheck)
  if (!log) return <p className="soft">Build log unavailable. Reopen the project to try again.</p>
  if (draft) return <CheckForm path={path} draft={draft} />
  const [latest, ...older] = log.checks
  return <section className="build-log" aria-label="Build log">
    <div className="log-heading"><h2>Build log</h2><button className="link" disabled={saving} onClick={() => recordCheck()}>Record a check</button></div>
    {!latest ? <p className="small soft">Compare what you expected with what you observed.</p> : <>
      {latest.next && <p><strong>Next step: </strong><bdi>{latest.next}</bdi></p>}
      <Check key={latest.id} item={latest} latest />
      {!!older.length && <details><summary className="soft">Earlier checks ({older.length})</summary>{older.map((item) => <Check key={item.id} item={item} />)}</details>}
    </>}
  </section>
}
