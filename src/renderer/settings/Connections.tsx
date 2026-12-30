// Settings: which AI models you use, and who writes the notes.
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import type { LoginStep, NoteTaking, Provider } from '@shared/api'
import { attempt, get, set, toast, useApp } from '../app/store'
import { ask, on } from '../bridge'
import { WebSearch } from './WebSearch'
import './connections.css'

const FRONT = new Set(['claude-code', 'openai', 'google', 'anthropic', 'github-copilot', 'xai', 'address', 'pi'])
type AskStep = Extract<LoginStep, { kind: 'ask' }>
type PageStep = Extract<LoginStep, { kind: 'open' | 'code' }>
interface Login { provider: string; page?: PageStep; ask?: AskStep; failed?: string }

/** `first`: the very first screen, before any project. It has its own heading and nothing about notes. */
export function Connections({ first = false }: { first?: boolean }) {
  const [providers, setProviders] = useState<Provider[] | null>(null)
  const [login, setLogin] = useState<Login | null>(null)
  const [keyFor, setKeyFor] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const load = useCallback(() => void attempt(ask('ai:providers')).then((list) => { if (list) setProviders(list) }), [])
  useEffect(() => { load(); return on('ai:changed', load) }, [load])
  useEffect(() => on('ai:login', (step) => {
    if (step.kind === 'done') { setLogin(null); toast('Connected.'); return }
    setLogin((now) => now && (step.kind === 'ask' ? { ...now, ask: step } : step.kind === 'failed' ? { provider: now.provider, failed: step.text } : { ...now, page: step }))
  }), [])
  useEffect(() => () => { void ask('ai:cancelLogin').catch(() => {}) }, []) // leaving the page ends an open sign-in

  const connect = (provider: string): void => { setKeyFor(null); setLogin({ provider }); void attempt(ask('ai:login', { provider })) }
  const cancel = (): void => { setLogin(null); void attempt(ask('ai:cancelLogin')) }
  const disconnect = async (provider: string): Promise<void> => { const list = await attempt(ask('ai:disconnect', { provider })); if (list) setProviders(list) }
  const takeFound = async (provider: string): Promise<void> => { setKeyFor(null); const list = await attempt(ask('ai:found', { provider })); if (list) { setProviders(list); toast('Connected.') } }
  const row = (p: Provider) => (
    <ProviderRow key={p.id} provider={p} login={login?.provider === p.id ? login : null} keyOpen={keyFor === p.id}
      openKey={() => { if (login) cancel(); setKeyFor(keyFor === p.id ? null : p.id) }} connect={() => connect(p.id)} takeFound={() => void takeFound(p.id)} cancel={cancel}
      disconnect={() => void disconnect(p.id)} saved={(list) => { setProviders(list); setKeyFor(null); toast('Connected.') }}
      answered={() => setLogin((now) => now && { ...now, ask: undefined })} />
  )
  const connected = providers?.filter((p) => p.connected) ?? []
  const others = providers?.filter((p) => !p.connected) ?? []
  const front = others.filter((p) => FRONT.has(p.id))
  const rest = others.filter((p) => !FRONT.has(p.id))
  return (
    <section className="connections">
      {!first && <h1>AI models</h1>}
      <p>{first ? '' : 'Connect one or more. You can change the model in the chat at any time. '}Your messages, the pages and notes the AI reads, and in Build mode your project files, are sent to the provider of the model you use. Your keys and sign-ins stay on this computer.</p>
      {!providers && <p className="faint" style={{ marginTop: 24 }}>Looking for what is connected...</p>}
      {connected.length > 0 && <><h2>Connected</h2>{connected.map(row)}</>}
      {front.length > 0 && <><h2>{connected.length ? 'Connect another' : 'Choose one to start'}</h2>{front.map(row)}</>}
      {rest.length > 0 && (more ? <><h2>More providers</h2>{rest.map(row)}</> : <button className="link more" onClick={() => setMore(true)}>More providers</button>)}
      {!first && <WebSearch />}
      <Notes />
    </section>
  )
}

const VIA = { login: 'signed in', key: 'API key', app: 'program on this computer', environment: 'key found on this computer' }
function ProviderRow({ provider: p, login, keyOpen, openKey, connect, takeFound, cancel, disconnect, saved, answered }: {
  provider: Provider; login: Login | null; keyOpen: boolean; openKey(): void; connect(): void; takeFound(): void; cancel(): void; disconnect(): void; saved(list: Provider[]): void; answered(): void
}) {
  const busy = login !== null && !login.failed
  return (
    <div className="provider">
      <div className="provider-row">
        <div>
          <h3>{p.name}{p.connected && p.via && <span className="good" style={{ fontWeight: 400 }}> · {VIA[p.via]}</span>}</h3>
          <p className="soft">{p.note}</p>
          {p.found && <p className="soft">A key for this lies on this computer, in the setting {p.found}. NAQSH uses it only if you want. It may cost money. <button className="link" onClick={takeFound}>Use that key</button></p>}
        </div>
        {p.connected ? <button className="alt" onClick={disconnect}>{p.via === 'app' || p.via === 'environment' ? 'Stop using it' : 'Disconnect'}</button> : (
          <>
            {p.ways.includes('login') && <button className="alt" disabled={busy} onClick={connect}>Sign in</button>}
            {p.ways.includes('app') && <button className="alt" disabled={busy} onClick={connect}>{busy ? 'Checking...' : p.problem ? 'Check again' : 'Use it'}</button>}
            {p.ways.includes('key') && <button className="alt" aria-expanded={keyOpen} onClick={openKey}>Use a key</button>}
            {p.ways.includes('address') && <button className="alt" aria-expanded={keyOpen} onClick={openKey}>Connect</button>}
          </>
        )}
      </div>
      {p.problem && !login?.failed && <p className={p.connected ? 'problem' : 'soft'} style={{ marginTop: 5 }}>{p.problem}</p>}
      {login?.failed && <p className="problem" role="alert">{login.failed}</p>}
      {busy && p.ways.includes('app') && <p className="soft" role="status" style={{ marginTop: 5 }}>Starting the program and asking if you are signed in. The first time can take up to a minute.</p>}
      {busy && !p.ways.includes('app') && <Steps login={login} cancel={cancel} answered={answered} />}
      {keyOpen && !p.connected && (p.ways.includes('address') ? <Address saved={saved} /> : <Key provider={p} saved={saved} />)}
    </div>
  )
}

function Steps({ login, cancel, answered }: { login: Login; cancel(): void; answered(): void }) {
  const { page, ask: question } = login
  return (
    <div className="provider-steps" role="status">
      {!page && !question && <p className="soft">Starting the sign-in...</p>}
      {page?.kind === 'open' && <><p>{page.text}</p><button className="go" onClick={() => void attempt(ask('app:external', { url: page.url }))}>Open the sign-in page</button></>}
      {page?.kind === 'code' && (
        <>
          <p>1. Copy this code.</p>
          <div className="choices" style={{ alignItems: 'center' }}><output>{page.code}</output><button className="alt" onClick={() => void navigator.clipboard.writeText(page.code).then(() => toast('Copied.'), () => toast('Select the code and copy it yourself.', true))}>Copy</button></div>
          <p>2. Open the page, enter the code and allow access.</p>
          <button className="go" onClick={() => void attempt(ask('app:external', { url: page.url }))}>Open the page</button>
        </>
      )}
      {page && <p className="faint">{login.provider === 'openai' ? 'The page asks you to allow an app called NAQSH.' : 'The page may show the name "pi". That is the open source library NAQSH uses to sign in.'} This window goes on by itself when you are done.</p>}
      {question && <Question key={question.id} step={question} quiet={Boolean(page)} answered={answered} />}
      <button className="link" onClick={cancel}>Cancel</button>
    </div>
  )
}

function Question({ step, quiet, answered }: { step: AskStep; quiet: boolean; answered(): void }) {
  const [value, setValue] = useState('')
  const give = (answer: string): void => { answered(); void attempt(ask('ai:answer', { id: step.id, value: answer })) }
  if (step.options) return <><p>{step.text}</p><div className="choices">{step.options.map((o) => <button key={o.value} className="alt" onClick={() => give(o.value)}>{o.label}</button>)}</div></>
  return (
    <form onSubmit={(e) => { e.preventDefault(); give(value) }} style={{ flexWrap: 'wrap' }}>
      <label htmlFor={step.id} className={quiet ? 'soft' : ''}>{step.text}</label>
      <input id={step.id} type={step.secret ? 'password' : 'text'} value={value} autoComplete="off" spellCheck={false} autoFocus={!quiet} onChange={(e) => setValue(e.target.value)} />
      <button className="alt">Continue</button>
    </form>
  )
}

function Key({ provider, saved }: { provider: Provider; saved(list: Provider[]): void }) {
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState('')
  const check = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setChecking(true); setProblem('')
    try { saved(await ask('ai:key', { provider: provider.id, key })) } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); setChecking(false) }
  }
  return (
    <div className="provider-steps">
      {provider.keyUrl && <p>You need a key from {provider.name.replace(/ \(.*\)$/, '')}. <button className="link" onClick={() => void attempt(ask('app:external', { url: provider.keyUrl! }))}>Get a key</button></p>}
      <form onSubmit={(e) => void check(e)}>
        <input type="password" aria-label={`Key for ${provider.name}`} placeholder="Paste the key here" value={key} autoComplete="off" spellCheck={false} autoFocus onChange={(e) => setKey(e.target.value)} />
        <button className="go" disabled={checking || !key.trim()}>{checking ? 'Checking...' : 'Check and save'}</button>
      </form>
      {problem ? <p className="bad" role="alert">{problem}</p> : <p className="faint">NAQSH sends one very small question to see if the key works.</p>}
    </div>
  )
}

/** True for http:// to another computer. Without a scheme the address becomes http://. */
function unprotected(raw: string): boolean {
  try {
    const url = new URL(raw.includes('://') ? raw.trim() : `http://${raw.trim()}`)
    return url.protocol === 'http:' && !/^(localhost|0\.0\.0\.0|127\.\d+\.\d+\.\d+|\[::1\])$/.test(url.hostname)
  } catch { return false }
}
function Address({ saved }: { saved(list: Provider[]): void }) {
  const [url, setUrl] = useState('http://127.0.0.1:11434')
  const [key, setKey] = useState('')
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState('')
  const check = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setChecking(true); setProblem('')
    try { saved(await ask('ai:address', { url, ...(key.trim() ? { key } : {}) })) } catch (error) { setProblem(error instanceof Error ? error.message : String(error)); setChecking(false) }
  }
  return (
    <div className="provider-steps">
      <form className="address" onSubmit={(e) => void check(e)}>
        <label>Address<input value={url} autoComplete="off" spellCheck={false} autoFocus onChange={(e) => setUrl(e.target.value)} /></label>
        <label>Key, only if the server wants one<input type="password" value={key} autoComplete="off" spellCheck={false} onChange={(e) => setKey(e.target.value)} /></label>
        <button className="go" disabled={checking || !url.trim()}>{checking ? 'Looking...' : 'Connect'}</button>
      </form>
      {unprotected(url) && <p className="problem">This connection is not encrypted. Others in the same network can read your messages and the key. Use https:// if the server has it.</p>}
      {problem ? <p className="bad" role="alert">{problem}</p> : <p className="faint">This is the usual address of Ollama. Small models follow long instructions less well than the large ones online.</p>}
    </div>
  )
}

const CHOICES: { value: NoteTaking; name: string; text: string }[] = [
  { value: 'me', name: 'I write them (recommended)', text: 'The AI asks you questions and points to pages. You learn the most this way.' },
  { value: 'together', name: 'Together', text: 'The AI proposes notes and meanings. You check and allow each one.' },
  { value: 'ai', name: 'The AI writes them', text: 'The AI writes summaries and terms with page links. It is faster, but you will remember less.' },
]
function Notes() {
  const workspace = useApp((s) => s.workspace)
  if (!workspace) return null
  const choose = async (noteTaking: NoteTaking): Promise<void> => {
    const settings = await attempt(ask('workspace:settings', { noteTaking }))
    const now = get().workspace
    if (settings && now) set({ workspace: { ...now, settings } })
  }
  return (
    <fieldset className="note-choice">
      <legend>Who writes the notes in this project?</legend>
      {CHOICES.map((c) => (
        <label key={c.value}>
          <input type="radio" name="note-taking" checked={workspace.settings.noteTaking === c.value} onChange={() => void choose(c.value)} />
          <span><b>{c.name}</b><br /><span className="soft">{c.text}</span></span>
        </label>
      ))}
    </fieldset>
  )
}
