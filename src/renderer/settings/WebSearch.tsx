// Settings: a service that searches the web, with a key of your own.
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import type { WebService } from '@shared/api'
import { attempt, toast } from '../app/store'
import { ask, on } from '../bridge'

export function WebSearch() {
  const [services, setServices] = useState<WebService[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(() => void ask('web:services').then(setServices, () => {}), [])
  useEffect(() => { load(); return on('web:services', load) }, [load])
  if (!services.length) return null
  return (
    <section className="web-search" aria-labelledby="web-search">
      <h2 id="web-search">Search the web</h2>
      <p>When your books, the free shelf and arXiv have nothing that fits, the AI can look online for articles, manuals, course notes and free books. This needs a free key from one of these services. The service gets the search words, at most 150 letters. It gets none of your books, notes or files. If you connect several, the next one takes over when one reaches its limit.</p>
      {services.map((s) => (
        <div className="provider" key={s.id}>
          <div className="provider-row">
            <div><h3>{s.name}{s.connected && <span className="good" style={{ fontWeight: 400 }}> · connected</span>}</h3><p className="soft">{s.note}</p></div>
            {s.connected ? <button className="alt" aria-label={`Disconnect ${s.name}`} onClick={() => void attempt(ask('web:disconnect', { service: s.id })).then((list) => { if (list) setServices(list) })}>Disconnect</button>
              : <button className="alt" aria-label={`Use a key for ${s.name}`} aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>Use a key</button>}
          </div>
          {s.problem && <p className="problem" style={{ marginTop: 5 }}>{s.problem}</p>}
          {open === s.id && !s.connected && <Key service={s} saved={(list) => { setServices(list); setOpen(null); toast('Connected. The AI can search the web now.') }} />}
        </div>
      ))}
    </section>
  )
}
function Key({ service, saved }: { service: WebService; saved(list: WebService[]): void }) {
  const [key, setKey] = useState(''), [checking, setChecking] = useState(false), [problem, setProblem] = useState('')
  const check = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setChecking(true); setProblem('')
    try { saved(await ask('web:key', { service: service.id, key })) } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); setChecking(false) }
  }
  return (
    <div className="provider-steps">
      <p>You need a key from {service.name}. <button className="link" onClick={() => void attempt(ask('app:external', { url: service.keyUrl }))}>Get a key</button></p>
      <form onSubmit={(e) => void check(e)}>
        <input type="password" aria-label={`Key for ${service.name}`} placeholder="Paste the key here" value={key} autoComplete="off" spellCheck={false} autoFocus onChange={(e) => setKey(e.target.value)} />
        <button className="go" disabled={checking || !key.trim()}>{checking ? 'Checking...' : 'Check and save'}</button>
      </form>
      {problem ? <p className="bad" role="alert">{problem}</p> : <p className="faint">NAQSH makes one search to see if the key works. The key stays on this computer.</p>}
    </div>
  )
}
