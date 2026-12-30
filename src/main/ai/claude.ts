// Claude through the user's own Claude Code. Its own tools are off; it can only use ours, over the gate.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Model } from '@shared/api'
import { Problem } from '../bus'
import { explain, type Outcome, type Turn } from './engine'
import { openGate } from './gate'
import { ask, findProgram, onLines, onPath, parse, programEnv, start } from './programs'

export const CLAUDE = 'claude-code'
const WHO = 'Claude Code'
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']
/** Exact versions. Claude Code's own short names ("opus") mean whatever that copy of the program thinks is the newest. */
export const claudeModels = (known: { id: string; name: string; levels: string[] }[]): Model[] =>
  known.map(({ id, name, levels }) => ({ ref: `${CLAUDE}/${id}`, name: name.replace(/ \(latest\)$/, ''), provider: 'Claude (Claude Code)', thinking: LEVELS.filter((l) => levels.includes(l)), images: false }))

/** Often the program lies in a folder that a terminal does not know. Then only its whole name works. */
export const signIn = (file: string, windows = process.platform === 'win32', known = onPath(file)): string => known ? 'Claude Code is installed but not signed in. Open a terminal, run "claude" and sign in, then come back.'
  : `Claude Code is installed but not signed in. Open ${windows ? 'PowerShell' : 'a terminal'}, paste this line, press Enter and sign in, then come back: ${windows ? '& ' : ''}"${file}" auth login`
/** Asks the program itself whether it is signed in. Nothing of the login is read or kept. */
export async function claudeState(): Promise<{ file: string | null; ready: boolean; plan?: string; problem?: string }> {
  const file = await findProgram('claude')
  if (!file) return { file, ready: false, problem: 'Claude Code is not installed on this computer. Install it from claude.com/claude-code, sign in there, then come back.' }
  const status = parse((await ask(file, ['auth', 'status'], 60)).out.trim()) // the first start after a restart of the computer can be slow
  if (!status) return { file, ready: false, problem: 'Claude Code did not answer. Try again in a moment. If that does not help, start it once by yourself.' }
  if (status.loggedIn !== true) return { file, ready: false, problem: signIn(file) }
  return { file, ready: true, plan: typeof status.subscriptionType === 'string' ? status.subscriptionType : undefined }
}

export type ClaudeEvent = { kind: 'text'; text: string } | { kind: 'paragraph' } | { kind: 'tools'; names: string[] } | { kind: 'end'; tokens: number; cost: number; error?: string }
/** Reads one line of Claude Code's output. Lines we do not know are ignored. */
export function readClaude(line: string): ClaudeEvent | null {
  const data = parse(line)
  if (!data || data.parent_tool_use_id) return null
  if (data.type === 'system' && data.subtype === 'init') return { kind: 'tools', names: Array.isArray(data.tools) ? data.tools.map(String) : [] }
  if (data.type === 'stream_event') {
    const event = data.event
    if (event?.type === 'content_block_start' && event.content_block?.type === 'text') return { kind: 'paragraph' }
    if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta') return { kind: 'text', text: String(event.delta.text) }
  }
  if (data.type === 'result') {
    const usage = data.usage ?? {}
    const tokens = ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens', 'output_tokens'].reduce((sum, key) => sum + (Number(usage[key]) || 0), 0)
    const failed = data.is_error === true || (typeof data.subtype === 'string' && data.subtype !== 'success')
    return { kind: 'end', tokens, cost: Number(data.total_cost_usd) || 0, ...(failed ? { error: String(data.result || data.errors?.join?.(' ') || data.subtype || '') } : {}) }
  }
  return null
}
export const onlyOurs = (names: string[]): boolean => names.every((name) => name.startsWith('mcp__naqsh__'))

export async function runClaude(turn: Turn): Promise<Outcome> {
  const file = await findProgram('claude')
  if (!file) throw new Problem('Claude Code is not installed on this computer any more.')
  const gate = await openGate(turn.host)
  try {
    const system = join(gate.folder, 'system.txt'), servers = join(gate.folder, 'mcp.json')
    await writeFile(system, turn.system, { mode: 0o600 })
    await writeFile(servers, JSON.stringify({ mcpServers: { naqsh: { command: process.execPath, args: [gate.bridge], env: { ...gate.env, ELECTRON_RUN_AS_NODE: '1' } } } }), { mode: 0o600 })
    const ours = new AbortController()
    // Read(//**) is a second lock: without it, and without the switches in programs.ts, "@/some/file" on a book page sends that file.
    const { child, ended } = start(file, ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--model', turn.model, ...(turn.thinking ? ['--effort', turn.thinking] : []),
      '--system-prompt-file', system, '--tools', '', '--disallowedTools', 'Read(//**)', '--strict-mcp-config', '--mcp-config', servers, '--allowedTools', 'mcp__naqsh', '--permission-mode', 'dontAsk',
      '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence'],
    // The user may think for a long time before allowing a change, so our tools may be slow.
    { cwd: gate.empty, env: programEnv({ MCP_TOOL_TIMEOUT: '3600000', MCP_TIMEOUT: '30000' }), signal: AbortSignal.any([turn.signal, ours.signal]) })
    let result: Outcome | null = null
    onLines(child.stdout, (line) => {
      const event = readClaude(line)
      if (event?.kind === 'text') turn.text(event.text)
      if (event?.kind === 'paragraph') turn.paragraph()
      if (event?.kind === 'end') result = { tokens: event.tokens, cost: event.cost, ...(event.error === undefined ? {} : { error: explain(event.error, WHO) }) }
      if (event?.kind === 'tools' && !onlyOurs(event.names)) {
        result = { tokens: 0, cost: 0, error: 'Claude Code started with tools of its own, which could change files without asking you. NAQSH stopped it. Please report this with your Claude Code version.' }
        ours.abort()
      }
    })
    child.stdin.end(turn.prompt)
    const { errors } = await ended
    return result ?? { tokens: 0, cost: 0, error: explain(errors, WHO) }
  } finally { await gate.close() }
}
