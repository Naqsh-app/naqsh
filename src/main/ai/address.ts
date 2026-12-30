// A model server at an address: Ollama, or anything that speaks the OpenAI protocol (llama.cpp, LM Studio, vLLM).
import type { ModelRuntime, ProviderConfig } from '@earendil-works/pi-coding-agent'
import type { Model } from '@shared/api'
import { Problem } from '../bus'
import { send } from './boundary'
import { usable } from './choice'
import { NO_KEY, OLLAMA, ollamaStream, withoutKey } from './ollama'

export const ADDRESS = 'address'
export const OLLAMA_URL = 'http://127.0.0.1:11434'
const ROOM = 16_384 // tokens. More would need memory that many computers do not have
interface Served { id: string; room: number; tools: boolean | null; thinks: boolean; images: boolean; away?: string } // tools null: the server does not say. away: Ollama passes it on
export interface Server { url: string; kind: 'ollama' | 'openai'; models: Served[] }

/** A clean address, or a reason why not. */
export function cleanUrl(raw: string): string {
  const text = raw.trim()
  let url: URL
  try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`) } catch { throw new Problem('That is not an address. It looks like this: http://127.0.0.1:11434') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Problem('The address has to start with http:// or https://')
  if (url.username || url.password) throw new Problem('Put the key in the field for the key, not in the address.')
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1' // how a server says "every address of this computer"
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}
/** Only an address that cannot leave this computer counts. */
export const isHere = (url: string): boolean => { const { hostname } = new URL(url); return hostname === 'localhost' || hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(hostname) }

/** Where your messages go, in plain words. */
export function whereTo({ url, kind, models }: Server): string {
  const { host, protocol } = new URL(url)
  if (!isHere(url)) return `Your messages are sent to ${host}${protocol === 'http:' ? ', without encryption' : ''}. NAQSH cannot see what that server does with them.`
  if (kind === 'openai') return `The server at ${host} runs on this computer. NAQSH sends nothing out; only the server itself could pass messages on.`
  return `Ollama runs on this computer, nothing is sent out.${models.some((m) => m.away) ? ' Except with the models that say so: Ollama sends those messages on.' : ''}`
}
export const serverName = ({ url, kind }: Server): string => `${kind === 'ollama' ? 'Ollama' : 'Model server'} (${isHere(url) ? 'this computer' : new URL(url).host})`

async function get(url: string, key: string, body?: object): Promise<Record<string, any> | null> {
  const reply = await send(url, { signal: AbortSignal.timeout(8000), headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) })
  if (reply.status === 421 && key) throw new Problem('This address sends NAQSH on to another one. Enter that other address, if you trust it.') // asking on at other paths would send the key again
  if (reply.status === 401 || reply.status === 403) throw new Problem(key ? 'The server did not accept this key.' : 'This server wants a key.')
  const value: unknown = reply.ok ? await reply.json().catch(() => null) : null
  return value && typeof value === 'object' ? value : null
}
const older = (version: string, than: number[]): boolean => {
  const parts = version.split(/[.-]/).map(Number)
  for (const [i, n] of than.entries()) if ((parts[i] ?? 0) !== n) return (parts[i] ?? 0) < n
  return false
}

async function askOllama(url: string, key: string, version: string): Promise<Server> {
  if (older(version, [0, 6, 4])) throw new Problem(`This Ollama is too old for NAQSH (${version}). Install the newest one from ollama.com/download, then try again.`)
  const listed: Record<string, any>[] = (await get(`${url}/api/tags`, key))?.models ?? []
  const models = await Promise.all(listed.map(async (m): Promise<Served | null> => {
    const id = String(m.model ?? m.name)
    const about = await get(`${url}/api/show`, key, { model: id }).catch(() => null)
    const can: string[] = about?.capabilities ?? []
    if (!about || !can.includes('completion')) return null // for searching, not for chats
    const room = Number(Object.entries(about.model_info ?? {}).find(([name]) => name.endsWith('.context_length'))?.[1]) || ROOM
    const away = m.remote_host ?? about.remote_host ?? (/[:-]cloud$/.test(id) ? 'ollama.com' : undefined)
    return { id, room: Math.min(room, ROOM), tools: can.includes('tools'), thinks: can.includes('thinking'), images: can.includes('vision'), ...(away ? { away: String(away).replace(/^https?:\/\//, '').replace(/:443$/, '') } : {}) }
  }))
  return { url, kind: 'ollama', models: models.filter((m) => m !== null).sort((a, b) => Number(Boolean(a.away)) - Number(Boolean(b.away))) } // the first one is chosen for you, so it is one that stays here
}

/** Asks a server what it is and which models it has. */
export async function findServer(raw: string, key = ''): Promise<Server> {
  const url = cleanUrl(raw)
  const base = url.replace(/\/v1$/, '')
  let answered = false
  const attempt = async (path: string): Promise<Record<string, any> | null> => {
    try { const value = await get(path, key); answered = true; return value } catch (error) {
      if (error instanceof Problem) throw error
      if ((error as Error).name === 'TimeoutError') throw new Problem(`Nothing answers at ${url}. Check the address, and that the server is running.`)
      return null
    }
  }
  // Ollama speaks both languages. Its own one is better for us, so it is asked first, without a key it does not need.
  const version = (await attempt(`${base}/api/version`).catch((error: Error) => { if (/key/.test(error.message)) return null; throw error }))?.version
  let server: Server | null = null
  if (typeof version === 'string' && Array.isArray((await attempt(`${base}/api/tags`))?.models)) server = await askOllama(base, key, version)
  else {
    for (const at of [`${base}/v1`, url]) {
      const list = (await attempt(`${at}/models`))?.data
      if (!Array.isArray(list)) continue
      server = { url: at, kind: 'openai', models: list.map((m) => ({ id: String(m.id), room: Number(m.max_model_len ?? m.meta?.n_ctx) || 32_768, tools: null, thinks: false, images: false })).filter((m) => usable(m.id)) }
      break
    }
  }
  if (!server) throw new Problem(answered ? `Something answers at ${url}, but it is not a model server that NAQSH knows.` : `Nothing answers at ${url}. Start the server, then try again.${url === OLLAMA_URL ? ' For Ollama, open a terminal and run: ollama serve' : ''}`)
  if (!server.models.length) throw new Problem(server.kind === 'ollama' ? 'Ollama answers, but it has no chat model yet. Get one first, for example in a terminal: ollama pull qwen3:4b (about 2.5 GB). Then try again.' : 'The server answers, but it has no model loaded.')
  return server
}

const title = (m: Served): string => `${m.id}${m.away ? `, runs at ${m.away}` : ''}${m.tools === false ? ', cannot use tools' : ''}`
export const serverModels = (server: Server): Model[] => server.models.map((m) => ({ ref: `${ADDRESS}/${m.id}`, name: title(m), provider: serverName(server), thinking: m.thinks ? ['off', 'medium'] : [], images: m.images }))
/** False only when the server says so. */
export const canUseTools = (server: Server | undefined, id: string): boolean => server?.models.find((m) => m.id === id)?.tools !== false

/** The usual way to talk to such a server, but a redirect is an error: your messages go to the address you gave, and to no other. */
async function direct(): Promise<ProviderConfig['streamSimple']> {
  const { streamSimple } = await import('@earendil-works/pi-ai/api/openai-completions')
  return (model, context, options) => streamSimple(model as never, context, { ...options, fetch: async (to, init) => withoutKey(await send(to, init), options?.apiKey) })
}
/** Makes the server known to pi's library, which then runs the chat like any other. */
export async function register(pi: ModelRuntime, server: Server | undefined): Promise<void> {
  pi.unregisterProvider(ADDRESS) // else the new one would be mixed with the old one
  if (!server) return
  const ollama = server.kind === 'ollama'
  pi.registerProvider(ADDRESS, {
    name: serverName(server), baseUrl: server.url, apiKey: NO_KEY, api: ollama ? OLLAMA : 'openai-completions', streamSimple: ollama ? ollamaStream(await import('@earendil-works/pi-ai')) : await direct(),
    models: server.models.map((m) => ({
      id: m.id, name: title(m), reasoning: m.thinks, input: m.images ? ['text', 'image'] : ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: m.room, maxTokens: Math.min(8192, Math.floor(m.room / 2)),
      ...(m.thinks ? { thinkingLevelMap: { minimal: null, low: null, high: null } } : {}),
      // Only what every such server understands.
      ...(ollama ? {} : { compat: { supportsStore: false, supportsDeveloperRole: false, supportsReasoningEffort: false, maxTokensField: 'max_tokens' as const } }),
    })),
  })
}

/** Errors of a server you run yourself have other cures than those of a provider. */
export function explainServer(raw: string, said: string, { url }: Server): string {
  if (/tool/i.test(raw) && /support|jinja|parser|enable-auto-tool/i.test(raw)) return 'This model, or its server, cannot use tools. NAQSH needs them to read your books and to work on files. Choose another model.'
  if (/context|too long|too many tokens|exceed/i.test(raw)) return 'The chat does not fit into the memory of this model. Start a new chat. If that does not help, give the server a larger context: NAQSH needs 16,000 tokens or more.'
  if (/\b404\b|not found/i.test(raw)) return 'The model server does not have this model any more. Choose another one.'
  if (/fetch failed|connection|econn|network|terminated/i.test(raw)) return `The model server at ${new URL(url).host} does not answer, or it stopped. Start it, then try again.`
  if (/not enough|memory|\boom\b/i.test(raw)) return 'This model needs more memory than the computer has free. Close other programs, or choose a smaller model.'
  return said
}
