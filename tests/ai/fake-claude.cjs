#!/usr/bin/env node
// Behaves like Claude Code for the tests: answers "auth status", and talks to our tools over the bridge it is given.
const { spawn } = require('node:child_process')
const { readFileSync, appendFileSync } = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 'auth') { console.log(JSON.stringify({ loggedIn: process.env.FAKE_SIGNED_OUT !== '1', email: 'someone@example.com', subscriptionType: 'pro' })); process.exit(0) }
const option = (name) => args[args.indexOf(name) + 1]
const out = (value) => process.stdout.write(`${JSON.stringify(value)}\n`)
const text = (words) => { out({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text', text: '' } } }); out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: words } } }) }
const prompt = readFileSync(0, 'utf8')
if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ args, prompt, system: readFileSync(option('--system-prompt-file'), 'utf8'), keys: Object.keys(process.env).filter((k) => /API_KEY/.test(k)), readsFiles: process.env.CLAUDE_CODE_DISABLE_FILE_MENTIONS !== '1' || process.env.CLAUDE_CODE_DISABLE_ATTACHMENTS !== '1' })}\n`)
const end = (extra = {}) => { out({ type: 'result', subtype: 'success', is_error: false, result: '', total_cost_usd: 0.01, usage: { input_tokens: 5, output_tokens: 7 }, ...extra }); process.exit(extra.is_error ? 1 : 0) }
if (prompt.includes('OWN TOOLS')) { out({ type: 'system', subtype: 'init', tools: ['Bash', 'mcp__naqsh__read_pages'] }); text('I ran something'); setTimeout(() => end(), 8000) }
else if (prompt.endsWith('LIMIT')) end({ is_error: true, subtype: 'error', result: "You've hit your usage limit, resets 3pm" })
else {
  const { command, args: more, env } = JSON.parse(readFileSync(option('--mcp-config'), 'utf8')).mcpServers.naqsh
  const server = spawn(command, more, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] })
  let rest = '', last = 0
  const waiting = new Map()
  server.stdout.on('data', (chunk) => { const lines = (rest + chunk).split('\n'); rest = lines.pop(); for (const l of lines) { const r = JSON.parse(l); waiting.get(r.id)(r.result) } })
  const call = (method, params) => new Promise((done) => { waiting.set(++last, done); server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: last, method, params })}\n`) })
  void (async () => {
    await call('initialize', { protocolVersion: '2025-06-18' })
    out({ type: 'system', subtype: 'init', tools: (await call('tools/list')).tools.map((t) => `mcp__naqsh__${t.name}`) })
    if (prompt.endsWith('WRITE')) {
      text('I will write it.')
      const reply = await call('tools/call', { name: 'write_file', arguments: { path: 'hello.txt', text: 'hello\n' } })
      text(`Result: ${reply.content[0].text}`)
    } else text('Answer from Claude.')
    end()
  })()
}
