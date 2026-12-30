// Where a key could leave its place. Each way out has one function here, and each is called from one place:
//   send          a request to a provider: it goes to that provider and to nobody else
//   guard         the library that makes these requests: it has to use send, and every key it uses is remembered
//   withoutKeys   the words of an answer, before they come into the chat, from every provider and program
//   cleanSession  the record that pi's library writes into the project by itself
// Errors of providers pass through explain in engine.ts, and all other files in .naqsh through saveFile in workspace.ts.
import type { ModelRuntime } from '@earendil-works/pi-coding-agent'
import { redact, redactor, remember } from '../keys'
import type { Outcome, Turn } from './engine'

export const REDIRECTED = 'It sent NAQSH on to another address. NAQSH does not follow, because your messages and your sign-in are only for the one you chose.'
/** Like fetch, but a redirect is an error. Not a failed connection: that would be tried again, and each time the key would go out once more. */
export const send: typeof fetch = async (to, init) => {
  const reply = await fetch(to, { ...init, redirect: 'manual' })
  if (reply.type !== 'opaqueredirect' && (reply.status < 300 || reply.status > 399)) return reply
  void reply.body?.cancel().catch(() => {})
  return new Response(JSON.stringify({ type: 'error', error: { type: 'redirect', message: REDIRECTED } }), { status: 421, headers: { 'content-type': 'application/json' } })
}

/** Everything the library asks a provider goes through these three methods, for a chat and when a key is tried. */
export function guard<T extends Pick<ModelRuntime, 'getAuth' | 'stream' | 'streamSimple'>>(pi: T): T {
  const { getAuth, stream, streamSimple } = pi as unknown as Record<string, (...input: any[]) => any>
  const safe = (own: typeof stream) => (model: unknown, context: unknown, options?: object) => own!.call(pi, model, context, { ...options, fetch: send })
  return Object.assign(pi, {
    stream: safe(stream), streamSimple: safe(streamSimple),
    async getAuth(which: unknown, more?: { apiKey?: string }) {
      remember(more?.apiKey)
      const found = await getAuth!.call(pi, which, more)
      remember(found?.auth.apiKey)
      for (const [name, value] of Object.entries(found?.auth.headers ?? {})) if (/auth|key|token/i.test(name)) remember(String(value).replace(/^Bearer\s+/i, ''))
      return found
    },
  })
}

/** Runs one turn. The model gets the same turn, only its words pass here first. */
export async function withoutKeys(turn: Turn, run: (turn: Turn) => Promise<Outcome>): Promise<Outcome> {
  let words = redactor()
  const rest = (): void => turn.text(words.end())
  try {
    return await run({ ...turn, text: (piece) => turn.text(words.push(piece)), paragraph() { rest(); turn.paragraph() }, retry() { words = redactor(); turn.retry() } })
  } finally { rest() }
}

/** Each line of the record is cleaned before the library keeps it or writes it. Without this door nothing may be written, so a new version of the library that has none stops here. */
export function cleanSession<T extends object>(session: T): T {
  const inner = session as { _appendEntry?: (entry: object) => void }
  const append = inner._appendEntry
  if (typeof append !== 'function') throw new Error('the record of the chat cannot be kept free of keys')
  inner._appendEntry = (entry) => {
    const line = JSON.stringify(entry), clean = redact(line)
    append.call(session, clean === line ? entry : JSON.parse(clean) as object)
  }
  return session
}
