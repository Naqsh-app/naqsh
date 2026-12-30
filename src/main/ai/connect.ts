// Connections: keys, sign-in and the choice of model. Everything lives in our own folder, and secrets never leave main.
import { randomUUID } from 'node:crypto'
import { chmod, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { AuthPrompt, AuthEvent, Api, Model as PiModel } from '@earendil-works/pi-ai'
import type { ModelRuntime } from '@earendil-works/pi-coding-agent'
import type { LoginStep, Model, Provider } from '@shared/api'
import { answer, Problem, tell } from '../bus'
import { readJson, saveJson } from '../workspace'
import { guard } from './boundary'
import { ADDRESS, canUseTools, explainServer, findServer, OLLAMA_URL, register, type Server, serverModels, serverName, whereTo } from './address'
import { arrange, firstModel, FRONT, KNOWN, level, MORE, usable } from './choice'
import { CLAUDE, claudeModels, claudeState } from './claude'
import { explain } from './engine'
import { findProgram } from './programs'
import { PI, piModels } from './pi-program'

interface Settings { model: string | null; thinking: string; favourites: string[]; apps: string[]; found: string[]; // found: providers whose key from the environment you allowed
  device: string; server?: Server }
const home = (...parts: string[]): string => join(app.getPath('userData'), 'ai', ...parts)
let settings: Promise<Settings> | null = null
const load = (): Promise<Settings> => (settings ??= readJson<Partial<Settings>>(home('settings.json'), {}).then((saved) =>
  ({ model: null, thinking: 'medium', favourites: [], apps: [], found: [], device: randomUUID(), ...saved }), (error) => { settings = null; throw error })) // a file that was busy is read again next time
async function save(change: (now: Settings) => void): Promise<void> {
  const now = await load()
  change(now)
  await saveJson(home('settings.json'), now)
}
export const agentFolder = (): string => home('agent')

// ---------- providers pi reaches for us ----------
let running: Promise<ModelRuntime> | null = null
export const runtime = (): Promise<ModelRuntime> => (running ??= (async () => {
  await mkdir(home('agent'), { recursive: true, mode: 0o700 })
  const { ModelRuntime } = await import('@earendil-works/pi-coding-agent')
  const made = guard(await ModelRuntime.create({ authPath: home('auth.json'), modelsPath: null, modelsStorePath: home('models.json') }))
  await chmod(home('auth.json'), 0o600).catch(() => {})
  const { server } = await load()
  if (server) await register(made, server)
  return made
})().catch((error) => { running = null; throw error }))

// ---------- programs on this computer ----------
interface AppState { at: number; provider: Provider; models: Model[]; first?: string }
const appStates = new Map<string, Promise<AppState>>()
const PROGRAMS = new Map([[CLAUDE, 'Claude (Claude Code)'], [PI, 'Pi on this computer']])
const isProgram = (id: string): boolean => PROGRAMS.has(id)

async function checkProgram(id: string): Promise<AppState> {
  if (id === CLAUDE) {
    const state = await claudeState()
    const [pi, { getSupportedThinkingLevels }] = await Promise.all([runtime(), import('@earendil-works/pi-ai')])
    const known = pi.getModels('anthropic').filter((m) => usable(m.id)).map((m) => ({ id: m.id, name: m.name, levels: getSupportedThinkingLevels(m).map(String) }))
    return { at: Date.now(), models: state.ready ? claudeModels(known) : [], first: `${CLAUDE}/${firstModel('anthropic', known.map((m) => m.id))}`,
      provider: { id, name: PROGRAMS.get(id)!, ways: ['app'], connected: state.ready, note: `Runs the Claude Code program you signed in to yourself${state.plan ? ` (${state.plan} plan)` : ''}.`, ...(state.problem ? { problem: state.problem } : {}) } }
  }
  const state = await piModels()
  return { at: Date.now(), models: state.models, first: state.first,
    provider: { id, name: PROGRAMS.get(id)!, ways: ['app'], connected: state.models.length > 0, note: 'Runs the pi program you set up yourself, with the providers you chose there.', ...(state.problem ? { problem: state.problem } : {}) } }
}
async function program(id: string, fresh = false): Promise<AppState> {
  const known = await appStates.get(id)?.catch(() => null)
  if (known && !fresh && Date.now() - known.at < (known.provider.connected ? 600_000 : 15_000)) return known
  const next = checkProgram(id)
  appStates.set(id, next)
  return next
}
/** Nothing runs until you choose it: the program only counts after "Use it". */
async function programProvider(id: string): Promise<Provider | null> {
  const chosen = (await load()).apps.includes(id)
  if (id === PI && !chosen && !(await findProgram('pi'))) return null
  if (!chosen && id === PI) return { id, name: PROGRAMS.get(id)!, ways: ['app'], connected: false, note: 'Runs the pi program you set up yourself, with the providers you chose there.' }
  const { provider } = await program(id)
  return { ...provider, connected: chosen && provider.connected, ...(chosen && provider.connected ? { via: 'app' as const } : {}) }
}

// ---------- a model server at an address ----------
let asked = 0 // when the server was asked last
let serverProblem = ''
/** The server's models change when you add one there. A server that is off keeps its place in the list. */
async function refreshServer(wait: number): Promise<void> {
  const { server } = await load()
  const before = serverProblem
  if (!server || Date.now() - asked < wait) return
  asked = Date.now()
  const pi = await runtime()
  try {
    const now = await findServer(server.url, await serverKey())
    serverProblem = ''
    if (JSON.stringify(now) === JSON.stringify(server) || (await load()).server !== server) return
    await save((s) => { s.server = now })
    await register(pi, now)
    tell('ai:changed', undefined)
  } catch (error) { serverProblem = error instanceof Problem ? error.message : String(error) }
  finally { if (serverProblem !== before) tell('ai:changed', undefined) }
}
const serverKey = async (): Promise<string> => { const pi = await runtime(); return pi.getProviderAuthStatus(ADDRESS).source === 'stored' ? (await pi.getAuth(ADDRESS))?.auth.apiKey ?? '' : '' }
async function serverProvider(): Promise<Provider> {
  await Promise.race([refreshServer(2000), new Promise((later) => setTimeout(later, 1500))])
  const { server } = await load()
  if (server) return { id: ADDRESS, name: serverName(server), note: whereTo(server), ways: ['address'], connected: true, ...(serverProblem ? { problem: serverProblem } : {}) }
  const [running, installed] = await Promise.all([fetch(`${OLLAMA_URL}/api/version`, { signal: AbortSignal.timeout(500) }).then((r) => r.ok, () => false), findProgram('ollama')])
  return { id: ADDRESS, name: 'A model on your own computer', ways: ['address'], connected: false,
    note: `Ollama, or another model server. No account, and no cost per message.${running ? ' Ollama is running here.' : installed ? ' Ollama is installed here, but not running.' : ''}` }
}
async function saveServer(url: string, key: string): Promise<Provider[]> {
  // The library behind us runs a key that starts with ! as a command, and fills in $NAMES. A pasted key must never do that.
  if (key && (!/^[\x21-\x7e]{8,400}$/.test(key) || key.startsWith('!') || key.includes('$'))) throw new Problem('That does not look like a key. Copy it again, without spaces. A key needs at least 8 letters.')
  const server = await findServer(url, key)
  const pi = await runtime()
  await pi.logout(ADDRESS).catch(() => {}) // the key of another server must never go to this one
  await register(pi, server)
  if (key) await pi.login(ADDRESS, 'api_key', { prompt: async () => key, notify: () => {} })
  await save((s) => { s.server = server })
  asked = Date.now(); serverProblem = ''
  return changed(ADDRESS)
}

// ---------- the lists ----------
const limited = new Map<string, string>() // a key that is right, but cannot be used now
/** A key in an environment variable was put there for some other program, and using it may cost money. So it waits for your yes. */
const waits = (pi: ModelRuntime, now: Settings, id: string): boolean => pi.getProviderAuthStatus(id).source === 'environment' && !now.found.includes(id)
async function providers(): Promise<Provider[]> {
  const [pi, now] = await Promise.all([runtime(), load()])
  const known = new Set(pi.getProviders().map((p) => p.id))
  const list = (entries: typeof KNOWN): Provider[] => entries.filter((k) => known.has(k.id)).map((k) => {
    const state = pi.getProviderAuthStatus(k.id)
    const problem = limited.get(k.id), asks = waits(pi, now, k.id), on = state.configured && !asks
    return { id: k.id, name: k.name, note: k.note, ways: [...(k.login ? ['login' as const] : []), ...(k.key ? ['key' as const] : [])], ...(k.keyUrl ? { keyUrl: k.keyUrl } : {}), connected: on, ...(asks ? { found: state.label ?? 'an environment variable' } : {}),
      ...(on ? { via: state.source === 'environment' ? 'environment' as const : pi.isUsingOAuth(k.id) ? 'login' as const : 'key' as const } : {}), ...(on && problem ? { problem } : {}) }
  })
  const [claude, own, server] = await Promise.all([programProvider(CLAUDE), programProvider(PI), serverProvider()])
  return [claude, ...list(FRONT), server, own, ...list(MORE)].filter((p) => p !== null)
}

/** Until 0.4 the choice was only "opus", "sonnet" or "haiku". That becomes the newest version of the same kind. */
const newest = (all: Model[], ref: string | null): Model | null => {
  const short = new RegExp(`^${CLAUDE}/(opus|sonnet|haiku)$`).exec(ref ?? '')?.[1]
  return (short && all.find((m) => m.ref.startsWith(`${CLAUDE}/claude-${short}-`))) || null
}
const REF = (model: PiModel<Api>): string => `${model.provider}/${model.id}`
async function models(): Promise<{ models: Model[]; current: string | null; thinking: string }> {
  void refreshServer(60_000).catch(() => {}) // the list is not held up by a server that is off
  const [pi, now, { getSupportedThinkingLevels }] = await Promise.all([runtime(), load(), import('@earendil-works/pi-ai')])
  const names = new Map(KNOWN.map((k) => [k.id, k.name]))
  const fromPi = (await pi.getAvailable()).filter((m) => names.has(m.provider) && usable(m.id) && !waits(pi, now, m.provider)).map((m): Model => {
    const levels = getSupportedThinkingLevels(m).map(String)
    return { ref: REF(m), name: m.name, provider: names.get(m.provider)!, thinking: levels.length > 1 ? levels : [], images: m.input.includes('image') }
  })
  const fromPrograms = (await Promise.all(now.apps.map((id) => program(id).then((state) => state.models, () => [])))).flat()
  // Your own server's models stay as the server lists them: you put every one of them there.
  const all = [...arrange(fromPrograms), ...(now.server ? serverModels(now.server) : []), ...arrange(fromPi)].map((m) => (now.favourites.includes(m.ref) ? { ...m, favourite: true } : m))
  const chosen = all.find((m) => m.ref === now.model) ?? newest(all, now.model)
  return { models: all, current: chosen?.ref ?? null, thinking: chosen ? level(chosen.thinking, now.thinking) : now.thinking }
}
/** Keeps a working choice: after connecting something, and after the chosen provider is gone. */
async function settle(added?: string): Promise<void> {
  const { models: all, current } = await models()
  if (current) return
  const { server } = await load()
  const of = (id: string): Model[] => all.filter((m) => m.ref.startsWith(`${id}/`))
  const id = added && of(added).length ? added : all[0]?.ref.split('/')[0]
  if (!id) return
  const own = id === ADDRESS ? all.find((m) => m.ref.startsWith(`${id}/`) && canUseTools(server, m.ref.slice(id.length + 1)))?.ref : isProgram(id) ? (await program(id)).first : `${id}/${firstModel(id, of(id).map((m) => m.ref.slice(id.length + 1)))}`
  const pick = all.find((m) => m.ref === own) ?? of(id)[0]
  if (pick) await save((s) => { s.model = pick.ref })
}
const changed = async (added?: string): Promise<Provider[]> => { await settle(added); tell('ai:changed', undefined); return providers() }

export interface Choice { ref: string; provider: string; id: string; name: string; thinking: string; tools: boolean; explain?: (raw: string, said: string) => string }
export async function currentChoice(): Promise<Choice> {
  const { models: all, current, thinking } = await models()
  const model = all.find((m) => m.ref === current)
  if (!model) throw new Problem(all.length ? 'Choose a model first, at the bottom of the chat.' : 'Connect an AI model first. Open Settings and choose one.')
  const cut = model.ref.indexOf('/')
  const [provider, id] = [model.ref.slice(0, cut), model.ref.slice(cut + 1)]
  const server = provider === ADDRESS ? (await load()).server : undefined
  return { ref: model.ref, provider, id, name: model.name, thinking: level(model.thinking, thinking), tools: canUseTools(server, id), ...(server ? { explain: (raw: string, said: string) => explainServer(raw, said, server) } : {}) }
}

// ---------- keys ----------
/** Tries the key with the smallest possible question, on the cheapest models first. */
async function tryKey(provider: string, key: string, name: string): Promise<void> {
  const pi = await runtime()
  const price = (m: PiModel<Api>): number => m.cost.input + m.cost.output
  const cheap = [...pi.getModels(provider)].filter((m) => usable(m.id)).sort((a, b) => Number(price(a) === 0) - Number(price(b) === 0) || price(a) - price(b)).slice(0, 4)
  let last = ''
  for (const model of cheap) {
    const reply = await pi.completeSimple(model, { messages: [{ role: 'user', content: 'Say ok.', timestamp: Date.now() }] } as never, { apiKey: key, maxTokens: 32, signal: AbortSignal.timeout(30_000) })
      .catch((error: unknown) => ({ stopReason: 'error', errorMessage: String(error) }))
    if (reply.stopReason !== 'error' && reply.stopReason !== 'aborted') return
    last = reply.errorMessage ?? 'timed out' // it is only looked at here. What you read comes from explain
    if (!/\b40[04]\b|not.?found|not.*(supported|available)|deprecat/i.test(last) || /api.?key/i.test(last)) break // another model would not help
  }
  const reason = explain(last, name)
  // The key is right, only its limit is reached. Keep it and say so.
  if (/\b429\b|\b402\b|quota|credit|billing|rate.?limit|overloaded|\b5\d\d\b/i.test(last) && !/api.?key.*(not valid|invalid)/i.test(last)) limited.set(provider, reason)
  else throw new Problem(/did not accept/.test(reason) ? `${name} did not accept this key. Copy it again, or make a new one. Nothing was saved.` : `${reason} Nothing was saved.`)
}
async function saveKey(provider: string, raw: string): Promise<Provider[]> {
  const known = KNOWN.find((k) => k.id === provider && k.key)
  if (!known) throw new Problem('This provider does not use a key.')
  const key = raw.trim()
  if (!/^[\w.\-:+/=~]{8,400}$/.test(key)) throw new Problem('That does not look like a key. Copy it again, without spaces or quotes.')
  if (/^sk-ant-(oat|ort|sid)/.test(key)) throw new Problem('This is a Claude login, not an API key. Anthropic does not allow other apps to use it. Choose "Claude (Claude Code)" instead.')
  limited.delete(provider)
  await tryKey(provider, key, known.name)
  await (await runtime()).login(provider, 'api_key', { prompt: async () => key, notify: () => {} })
  return changed(provider)
}

// ---------- sign-in ----------
let login: { stop: AbortController; answers: Map<string, (value: string) => void> } | null = null
const step = (event: LoginStep): void => tell('ai:login', event)

/** Turns pi's sign-in questions into steps for the window. */
export function loginTalk(show: (step: LoginStep) => void, answers: Map<string, (value: string) => void>, signal: AbortSignal) {
  return {
    signal,
    notify(event: AuthEvent): void {
      if (event.type === 'auth_url') show({ kind: 'open', url: event.url, text: 'Open the sign-in page in your browser and allow access. Then come back here.' })
      if (event.type === 'device_code') show({ kind: 'code', url: event.verificationUri, code: event.userCode })
      if (event.type === 'info' && event.links?.[0]) show({ kind: 'open', url: event.links[0].url, text: event.message })
    },
    prompt(question: AuthPrompt): Promise<string> {
      if (question.type === 'select' && question.default) return Promise.resolve(question.default)
      const id = randomUUID()
      return new Promise((done, fail) => {
        const give = (): void => { answers.delete(id); fail(new Error('cancelled')) }
        answers.set(id, (value) => { answers.delete(id); signal.removeEventListener('abort', give); done(value) })
        signal.addEventListener('abort', give, { once: true })
        question.signal?.addEventListener('abort', give, { once: true })
        const text = question.type === 'manual_code' ? 'If the browser shows an error or a code instead of coming back, paste its address or the code here.'
          : /blank for github\.com/i.test(question.message) ? 'Leave this empty and press Continue. Fill it in only if your company has its own GitHub address.' : question.message
        show({ kind: 'ask', id, text, ...(question.type === 'secret' ? { secret: true } : {}), ...(question.type === 'select' ? { options: question.options.map((o) => ({ value: o.id, label: o.label })) } : {}) })
      })
    },
  }
}
async function startLogin(provider: string): Promise<void> {
  login?.stop.abort()
  const mine = { stop: new AbortController(), answers: new Map<string, (value: string) => void>() }
  login = mine
  const show = (event: LoginStep): void => { if (login === mine) step(event) }
  try {
    if (isProgram(provider)) {
      const state = await program(provider, true)
      if (!state.provider.connected) throw new Problem(state.provider.problem ?? 'The program does not answer.')
      await save((s) => { if (!s.apps.includes(provider)) s.apps.push(provider) })
    } else {
      // Anthropic does not let other apps handle Claude logins, so it is not in the list with login.
      if (!KNOWN.some((k) => k.id === provider && k.login)) throw new Problem('This provider has no sign-in for other apps.')
      const { device } = await load()
      await save(() => {}) // the same device id next time
      await (await runtime()).login(provider, 'oauth', loginTalk(show, mine.answers, mine.stop.signal), { getDeviceId: () => device, agentName: 'NAQSH' })
      limited.delete(provider)
    }
    if (mine.stop.signal.aborted) return
    await changed(provider)
    show({ kind: 'done' })
  } catch (error) {
    if (mine.stop.signal.aborted) return
    show({ kind: 'failed', text: error instanceof Problem ? error.message : explain(error instanceof Error ? error.message : String(error), KNOWN.find((k) => k.id === provider)?.name) })
  } finally { if (login === mine) login = null }
}

export function startConnections(): void {
  // Claude logins found in the environment belong to Claude Code. We do not use them.
  delete process.env.ANTHROPIC_OAUTH_TOKEN
  delete process.env.ANTHROPIC_AUTH_TOKEN
  answer('ai:providers', providers)
  answer('ai:key', ({ provider, key }) => saveKey(provider, key))
  answer('ai:found', async ({ provider }) => {
    if (!KNOWN.some((k) => k.id === provider)) throw new Problem('This provider is not known.')
    await save((s) => { if (!s.found.includes(provider)) s.found.push(provider) })
    return changed(provider)
  })
  answer('ai:address', ({ url, key }) => saveServer(url, key?.trim() ?? ''))
  answer('ai:login', ({ provider }) => { void startLogin(provider) })
  answer('ai:answer', ({ id, value }) => { login?.answers.get(id)?.(value) })
  answer('ai:cancelLogin', () => { login?.stop.abort(); login = null })
  answer('ai:disconnect', async ({ provider }) => {
    if (isProgram(provider)) await save((s) => { s.apps = s.apps.filter((id) => id !== provider) })
    else if (provider === ADDRESS) {
      const pi = await runtime()
      await pi.logout(ADDRESS).catch(() => {})
      await register(pi, undefined)
      await save((s) => { delete s.server })
    } else {
      const pi = await runtime()
      if (pi.getProviderAuthStatus(provider).source === 'environment') await save((s) => { s.found = s.found.filter((id) => id !== provider) }) // the key stays where it is, we just leave it alone
      else await pi.logout(provider)
      limited.delete(provider)
    }
    return changed()
  })
  answer('ai:models', async () => {
    let list = await models()
    if (!list.current && list.models.length) { await settle(); list = await models() }
    return list
  })
  answer('ai:choose', async ({ model, thinking, favourite }) => {
    if (model && !(await models()).models.some((m) => m.ref === model)) throw new Problem('That model is not available any more.')
    await save((s) => {
      if (model) s.model = model
      if (thinking) s.thinking = thinking
      if (favourite) s.favourites = s.favourites.includes(favourite) ? s.favourites.filter((f) => f !== favourite) : [...s.favourites, favourite]
    })
    tell('ai:changed', undefined)
  })
}
