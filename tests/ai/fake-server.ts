// A small model server on this computer: speaks like Ollama, or like any OpenAI-compatible server.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface Fake { url: string; asked: { path: string; key?: string; body: any }[]; close(): Promise<void> }
export async function fakeServer({ kind, version = '0.12.0', key, models = ['small:1b', 'plain:1b', 'embed:1b', 'big:120b-cloud'] }: { kind: 'ollama' | 'openai'; version?: string; key?: string; models?: string[] }): Promise<Fake> {
  const asked: Fake['asked'] = []
  const server = createServer((request, reply) => {
    let text = ''
    request.on('data', (chunk) => { text += chunk }).on('end', () => {
      const path = request.url ?? ''
      const body = text ? JSON.parse(text) : undefined
      const given = request.headers.authorization?.replace('Bearer ', '')
      asked.push({ path, body, ...(given ? { key: given } : {}) })
      const json = (value: object, status = 200): void => { reply.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value)) }
      if (key && given !== key) return json({ error: 'no' }, 401)
      const messages: { role: string; content: string }[] = body?.messages ?? []
      const last = messages.at(-1)
      if (kind === 'ollama') {
        if (path === '/api/version') return json({ version })
        if (path === '/api/tags') return json({ models: models.map((model) => ({ name: model, model, ...(model.endsWith('cloud') ? { remote_host: 'https://ollama.com:443' } : {}) })) })
        if (path === '/api/show') return json({ capabilities: body.model.startsWith('embed') ? ['embedding'] : body.model.startsWith('plain') ? ['completion'] : ['completion', 'tools', 'thinking'], model_info: { 'qwen3.context_length': 40960 } })
        if (path !== '/api/chat') return json({ error: 'not found' }, 404)
        if (last?.content.includes('BREAK')) return json({ error: 'model requires more system memory (5.5 GiB) than is available (2.0 GiB)' }, 500)
        reply.writeHead(200, { 'content-type': 'application/x-ndjson' })
        const line = (message: object, more = {}): void => { reply.write(`${JSON.stringify({ model: body.model, message: { role: 'assistant', content: '', ...message }, done: false, ...more })}\n`) }
        if (last?.content.endsWith('WRITE')) line({ tool_calls: [{ function: { name: 'write_file', arguments: { path: 'local.txt', text: 'from a small model\n' } } }] })
        else for (const word of last?.role === 'tool' ? ['The tool ', `said: ${last.content}`] : ['Hello ', 'from here.']) line({ content: word })
        line({}, { done: true, done_reason: 'stop', prompt_eval_count: 100, eval_count: 7 })
        return reply.end()
      }
      if (path === '/v1/models') return json({ object: 'list', data: models.map((id) => ({ id, object: 'model' })) })
      if (path !== '/v1/chat/completions') return json({ error: { message: 'not found' } }, 404)
      if (body.model.startsWith('plain')) return json({ error: { message: 'tools param requires --jinja flag' } }, 500)
      reply.writeHead(200, { 'content-type': 'text/event-stream' })
      const piece = (delta: object, finish_reason: string | null = null): void => { reply.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: body.model, choices: [{ index: 0, delta, finish_reason }] })}\n\n`) }
      if (last?.role === 'user' && JSON.stringify(last.content).includes('WRITE')) {
        piece({ role: 'assistant', tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'write_file', arguments: '{"path":"local.txt","text":"from a small model\\n"}' } }] })
        piece({}, 'tool_calls')
      } else { piece({ role: 'assistant', content: last?.role === 'tool' ? `The tool said: ${last.content}` : 'Hello from here.' }); piece({}, 'stop') }
      reply.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, asked, close: () => new Promise((done) => { server.closeAllConnections(); server.close(() => done()) }) }
}
