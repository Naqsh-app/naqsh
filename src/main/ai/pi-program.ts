// The user's own `pi` program, run the same way as Claude Code: its tools off, ours over the gate.
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Model } from '@shared/api'
import { Problem } from '../bus'
import { explain, type Outcome, type Turn } from './engine'
import { openGate } from './gate'
import { findProgram, onLines, parse, programEnv, start } from './programs'
import { KNOWN, usable } from './choice'

export const PI = 'pi'
const WHO = 'Pi'
const BARE = ['--mode', 'rpc', '--no-session', '--no-extensions', '--no-skills', '--no-prompt-templates', '--no-context-files', '--no-themes', '--no-approve', '--no-builtin-tools', '--append-system-prompt', '']

// Loaded by pi. Offers our tools and refuses every other one.
const EXTENSION = `import { connect } from 'node:net'
import { readFileSync } from 'node:fs'
export default function (pi) {
  const tools = JSON.parse(readFileSync(process.env.NAQSH_TOOLS, 'utf8'))
  const names = tools.map((t) => t.name)
  const waiting = new Map()
  let last = 0, rest = ''
  const socket = connect(process.env.NAQSH_SOCKET, () => socket.write(process.env.NAQSH_TOKEN + '\\n'))
  socket.unref()
  const lose = () => { for (const give of waiting.values()) give({ content: [{ type: 'text', text: 'NAQSH closed the connection.' }], isError: true }); waiting.clear() }
  socket.on('error', lose); socket.on('close', lose)
  socket.setEncoding('utf8')
  socket.on('data', (chunk) => {
    const lines = (rest + chunk).split('\\n'); rest = lines.pop()
    for (const line of lines) { const reply = JSON.parse(line); waiting.get(reply.id)?.(reply.result); waiting.delete(reply.id) }
  })
  pi.on('tool_call', (event) => names.includes(event.toolName) ? undefined : { block: true, reason: 'Only the tools of NAQSH can be used here.' })
  for (const tool of tools) pi.registerTool({
    name: tool.name, label: tool.name, description: tool.description, parameters: tool.parameters,
    async execute(_, input) {
      const result = await new Promise((give) => { const id = ++last; waiting.set(id, give); socket.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: tool.name, arguments: input } }) + '\\n') })
      if (result.isError) throw new Error(result.content[0].text)
      return { content: result.content, details: {} }
    },
  })
}
`

export type PiEvent = { kind: 'text'; text: string } | { kind: 'paragraph' } | { kind: 'message'; tokens: number; cost: number; error?: string } | { kind: 'retry' } | { kind: 'settled' } | { kind: 'refused'; error: string }
/** Reads one event of a pi session. The program sends them as lines, the library as objects. */
export function readPi(data: Record<string, any> | null): PiEvent | null {
  if (data?.type === 'message_update') {
    const event = data.assistantMessageEvent
    if (event?.type === 'text_start') return { kind: 'paragraph' }
    if (event?.type === 'text_delta') return { kind: 'text', text: String(event.delta) }
  }
  if (data?.type === 'message_end' && data.message?.role === 'assistant') {
    const { usage, stopReason, errorMessage } = data.message
    return { kind: 'message', tokens: Number(usage?.totalTokens) || 0, cost: Number(usage?.cost?.total) || 0, ...(stopReason === 'error' ? { error: String(errorMessage ?? '') } : {}) }
  }
  if (data?.type === 'auto_retry_start') return { kind: 'retry' }
  if (data?.type === 'agent_settled') return { kind: 'settled' }
  if (data?.type === 'response' && data.success === false) return { kind: 'refused', error: String(data.error ?? '') }
  return null
}

/** Applies pi's events to a turn. Used for the program and for the library. */
export function follow(turn: Turn, who: string): { take(data: Record<string, any> | null): PiEvent | null; outcome(): Outcome } {
  let tokens = 0, cost = 0
  let error: string | undefined
  return {
    take(data) {
      const event = readPi(data)
      if (event?.kind === 'text') turn.text(event.text)
      if (event?.kind === 'paragraph') turn.paragraph()
      if (event?.kind === 'message') { tokens += event.tokens; cost += event.cost; error = event.error; turn.round?.() }
      if (event?.kind === 'retry') turn.retry()
      if (event?.kind === 'refused') error = event.error
      return event
    },
    outcome: () => ({ tokens, cost, ...(error === undefined ? {} : { error: explain(error, who), raw: error }) }),
  }
}

/** Models the program can use. Empty when nobody signed in to it. */
export async function piModels(): Promise<{ models: Model[]; first?: string; problem?: string }> {
  const file = await findProgram('pi')
  if (!file) return { models: [], problem: 'Pi is not installed on this computer.' }
  const stop = new AbortController()
  const { child, ended } = start(file, [...BARE, '--offline'], { cwd: tmpdir(), env: programEnv(), signal: stop.signal })
  const timer = setTimeout(() => stop.abort(), 20_000)
  const replies: Record<string, any> = {}
  onLines(child.stdout, (line) => {
    const data = parse(line)
    if (data?.type === 'response') replies[data.command] = data.data
    if (replies.get_available_models && replies.get_state) child.stdin.end()
  })
  child.stdin.write('{"type":"get_available_models"}\n{"type":"get_state"}\n')
  const { errors } = await ended
  clearTimeout(timer)
  const { getSupportedThinkingLevels } = await import('@earendil-works/pi-ai')
  const levels = (m: Record<string, any>): string[] => (m.reasoning ? getSupportedThinkingLevels(m as never).map(String) : [])
  const maker = (m: Record<string, any>): string => (KNOWN.find((k) => k.id === m.provider)?.name ?? String(m.provider)).replace(' (API key)', '')
  const models = ((replies.get_available_models?.models ?? []) as Record<string, any>[]).filter((m) => usable(String(m.id)))
    .map((m) => ({ ref: `${PI}/${m.provider}/${m.id}`, name: String(m.name ?? m.id).replace(/^(Claude .*) \(latest\)$/, '$1'), provider: `${maker(m)} through Pi`, thinking: levels(m), images: Boolean(m.input?.includes('image')) }))
  const own = replies.get_state?.model
  return { models, ...(own ? { first: `${PI}/${own.provider}/${own.id}` } : {}), ...(models.length ? {} : { problem: errors ? explain(errors, WHO) : 'Pi is installed but not signed in. Open a terminal, run "pi" and type /login, then come back.' }) }
}

export async function runPi(turn: Turn): Promise<Outcome> {
  const file = await findProgram('pi')
  if (!file) throw new Problem('Pi is not installed on this computer any more.')
  const gate = await openGate(turn.host)
  try {
    const system = join(gate.folder, 'system.txt'), tools = join(gate.folder, 'tools.json'), extension = join(gate.folder, 'naqsh.js')
    await Promise.all([writeFile(system, turn.system, { mode: 0o600 }), writeFile(tools, JSON.stringify(turn.host.tools), { mode: 0o600 }), writeFile(extension, EXTENSION, { mode: 0o600 })])
    const { child, ended } = start(file, [...BARE, '--offline', '--extension', extension, '--tools', turn.host.tools.map((t) => t.name).join(','),
      '--system-prompt', system, '--model', turn.model, ...(turn.thinking ? ['--thinking', turn.thinking] : [])],
    { cwd: gate.empty, env: programEnv({ ...gate.env, NAQSH_TOOLS: tools }), signal: turn.signal })
    const events = follow(turn, WHO)
    let settled = false
    onLines(child.stdout, (line) => {
      const event = events.take(parse(line))
      if (event?.kind === 'settled' || event?.kind === 'refused') { settled = true; child.stdin.end() }
    })
    child.stdin.write(`${JSON.stringify({ type: 'prompt', message: turn.prompt })}\n`)
    const { errors } = await ended
    return settled || turn.signal.aborted ? events.outcome() : { ...events.outcome(), error: explain(errors, WHO) }
  } finally { await gate.close() }
}
