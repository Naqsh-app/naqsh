// Our tools for a program that runs outside this app. It gets them over a private local socket, in the MCP protocol,
// so the work and the approval always happen here, whatever that program does.
import { randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, type Socket } from 'node:net'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'
import { app } from 'electron'
import { onLines, parse } from './programs'

export interface ToolFace { name: string; description: string; parameters: object }
export interface ToolHost {
  tools: ToolFace[]
  run(name: string, input: unknown, signal: AbortSignal): Promise<{ text: string; failed: boolean }>
}
export interface Gate {
  folder: string // private, for the files this run needs
  empty: string // an empty working folder: no project files, no settings
  env: Record<string, string>
  bridge: string // small program that connects stdin and stdout to the socket
  close(): Promise<void>
}

const BRIDGE = `const s = require('node:net').connect(process.env.NAQSH_SOCKET, () => {
  s.write(process.env.NAQSH_TOKEN + '\\n'); process.stdin.pipe(s); s.pipe(process.stdout)
})
s.on('close', () => process.exit(0)); s.on('error', () => process.exit(1))
`

/** Only this user may enter, and a confined command cannot: it may write in /tmp, and could put its own program in place of the bridge. */
function quiet(): string {
  if (process.platform !== 'linux') return tmpdir() // of this user only, and no command is confined there
  const own = `/run/user/${userInfo().uid}`
  return process.env.XDG_RUNTIME_DIR === own ? own : app.getPath('userData')
}

export async function openGate(host: ToolHost): Promise<Gate> {
  const folder = await mkdtemp(join(quiet(), 'naqsh-'))
  const empty = join(folder, 'empty')
  await mkdir(empty)
  const token = randomBytes(24).toString('hex')
  const address = process.platform === 'win32' ? `\\\\.\\pipe\\naqsh-${randomBytes(12).toString('hex')}` : join(folder, 's')
  const bridge = join(folder, 'bridge.cjs')
  await writeFile(bridge, BRIDGE, { mode: 0o600 })
  const open = new Set<Socket>()
  const server = createServer((socket) => {
    open.add(socket)
    const gone = new AbortController()
    socket.on('close', () => { open.delete(socket); gone.abort() })
    socket.on('error', () => socket.destroy())
    let known = false
    onLines(socket, (line) => {
      if (!known) { if (line.trim() === token) known = true; else socket.destroy(); return }
      const request = parse(line)
      if (request) void answerMcp(host, request, gone.signal).then((reply) => { if (reply && !socket.destroyed) socket.write(`${JSON.stringify(reply)}\n`) })
    })
  })
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(address, done) })
  return {
    folder, empty, bridge, env: { NAQSH_SOCKET: address, NAQSH_TOKEN: token },
    async close() {
      for (const socket of open) socket.destroy()
      await new Promise<void>((done) => server.close(() => done()))
      await rm(folder, { recursive: true, force: true }).catch(() => {})
    },
  }
}

/** One MCP request. Notifications have no id and get no reply. */
export async function answerMcp(host: ToolHost, request: Record<string, any>, signal: AbortSignal): Promise<object | null> {
  const { id, method, params } = request
  if (id === undefined || id === null) return null
  const reply = (result: object): object => ({ jsonrpc: '2.0', id, result })
  switch (method) {
    case 'initialize': return reply({ protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'naqsh', version: '1' } })
    case 'ping': return reply({})
    case 'tools/list': return reply({ tools: host.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.parameters })) })
    case 'tools/call': {
      const { text, failed } = await host.run(String(params?.name), params?.arguments ?? {}, signal)
      return reply({ content: [{ type: 'text', text }], isError: failed })
    }
    default: return { jsonrpc: '2.0', id, error: { code: -32601, message: `unknown method ${String(method)}` } }
  }
}
