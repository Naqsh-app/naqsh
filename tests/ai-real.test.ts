// Talks to a real model, so it only runs when asked:
// NAQSH_REAL=claude-code/haiku NAQSH_ASK="..." NAQSH_PDF=book.pdf NAQSH_OFFSET=12 npx vitest run tests/ai-real.test.ts
// NAQSH_ASK may hold several messages with | between them, each with its own mode: "guide: ... | ask: ...". Every change is allowed.
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import type { CatalogBook, Mode } from '@shared/api'
import { ask, events, FEEDBACK, library, project, until } from './ai/setup'

const { startConnections } = await import('../src/main/ai/connect')
const { startChats } = await import('../src/main/ai/chats')
const model = process.env.NAQSH_REAL ?? ''

if (model && process.env.NAQSH_PDF) {
  const text = execFileSync('pdftotext', ['-layout', process.env.NAQSH_PDF, '-'], { maxBuffer: 1e8 }).toString().split('\f')
  library.pages = Object.fromEntries(text.map((page, i) => [i + 1, page]))
  library.book = { ...FEEDBACK, pages: text.length - 1, offset: Number(process.env.NAQSH_OFFSET ?? 0) || null }
  library.find = async (query): Promise<CatalogBook[]> => {
    const reply = await fetch(`https://openlibrary.org/search.json?limit=5&fields=key,title,author_name,first_publish_year&q=${encodeURIComponent(query)}`)
    const { docs } = await reply.json() as { docs: { key: string; title: string; author_name?: string[]; first_publish_year?: number }[] }
    return docs.map((d) => ({ title: d.title, authors: d.author_name ?? [], ...(d.first_publish_year ? { year: d.first_publish_year } : {}), link: `https://openlibrary.org${d.key}` }))
  }
}

describe.skipIf(!model)('a real model', () => {
  it('works through the messages', async () => {
    startConnections(); startChats()
    const folder = await project()
    if (process.env.NAQSH_NOTES) await ask('workspace:settings', { noteTaking: process.env.NAQSH_NOTES as 'ai' })
    await ask('ai:login', { provider: model.split('/')[0]! })
    expect(await until('ai:login', (s) => s.kind === 'done' || s.kind === 'failed', 60)).toEqual({ kind: 'done' })
    await ask('ai:choose', { model, thinking: process.env.NAQSH_THINKING ?? 'low' })
    let id: string | null = null
    for (const line of (process.env.NAQSH_ASK ?? 'ask: What is overshoot?').split('|')) {
      const [, mode, text] = /^\s*(guide|ask|build):\s*([\s\S]*)$/.exec(line) ?? [null, 'guide', line]
      events.length = 0
      const started = Date.now()
      const chat: { id: string } = await ask('chat:send', { id, mode: mode as Mode, attachments: [], text: text!.trim() })
      id = chat.id
      const allowed = new Set<string>()
      const allow = setInterval(() => {
        for (const e of events) if (e.name === 'chat:event' && e.event.type === 'approve' && !allowed.has(e.event.tool.id)) { allowed.add(e.event.tool.id); void ask('chat:approve', { chatId: chat.id, toolId: e.event.tool.id, answer: 'once' }) }
      }, 50)
      const end = await until('chat:event', (e) => e.type === 'end', 280)
      clearInterval(allow)
      if (end.type !== 'end') return
      console.log([`\n##### ${mode}: ${text!.trim()}  (${Math.round((Date.now() - started) / 1000)} s, ${end.tokens} tokens, $${end.cost?.toFixed(3)})`,
        ...(end.message.tools ?? []).map((t) => `  [${t.state}] ${t.title}${t.state === 'failed' ? `\n${t.detail}` : ''}`), end.message.text, end.message.error ?? ''].join('\n'))
      const path = events.findLast((e) => e.name === 'path:changed')
      if (path) console.log(JSON.stringify(path.event, null, 1))
    }
    console.log('project folder:', folder)
    expect(id).toBeTruthy()
  }, 900_000)
})
