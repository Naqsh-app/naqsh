// Ollama's own chat interface. Its OpenAI-compatible one cannot set the size of the context, and the usual 4,000 tokens are
// already full after our tools and rules: the model would silently forget them.
import { randomUUID } from 'node:crypto'
import type { Api, AssistantMessage, AssistantMessageEventStream, Model, SimpleStreamOptions, TranscriptContext } from '@earendil-works/pi-ai'
import { send } from './boundary'
import { onLines, parse } from './programs'
import { Readable } from 'node:stream'

export const OLLAMA = 'ollama-chat'
export const NO_KEY = 'none'

/** Some servers repeat the key they got, for example in an error. It must not get into the chat, which is saved in the project. */
export function withoutKey(reply: Response, key = ''): Response {
  if (key.length < 8 || !reply.body) return reply // shorter ones are words like "none" or "ollama", which stand in normal answers too
  let rest = ''
  const hide = new TransformStream<string, string>({
    transform(text, out) {
      rest = (rest + text).replaceAll(key, '[key]')
      let open = Math.min(key.length - 1, rest.length) // letters at the end with which the key may begin
      while (open && !key.startsWith(rest.slice(-open))) open--
      out.enqueue(rest.slice(0, rest.length - open))
      rest = rest.slice(rest.length - open)
    },
    flush(out) { out.enqueue(rest) },
  })
  const { status, statusText, headers } = reply
  return new Response(reply.body.pipeThrough(new TextDecoderStream() as never).pipeThrough(hide).pipeThrough(new TextEncoderStream()), { status, statusText, headers })
}

type Library = typeof import('@earendil-works/pi-ai')
/** The chat in Ollama's words. */
export function toOllama({ contentText, getCurrentTools, getSystemMessageText }: Pick<Library, 'contentText' | 'getCurrentTools' | 'getSystemMessageText'>, { messages }: TranscriptContext): { messages: object[]; tools: object[] } {
  const images = (content: unknown): object => {
    const found = Array.isArray(content) ? content.filter((c) => c.type === 'image').map((c) => String(c.data)) : []
    return found.length ? { images: found } : {}
  }
  return {
    tools: getCurrentTools(messages).map(({ name, description, parameters }) => ({ type: 'function', function: { name, description, parameters } })),
    messages: messages.map((m) => {
      if (m.role === 'system') return { role: 'system', content: getSystemMessageText(m) }
      if (m.role === 'toolResult') return { role: 'tool', tool_name: m.toolName, content: contentText(m.content) }
      if (m.role === 'user') return { role: 'user', content: contentText(m.content), ...images(m.content) }
      const calls = m.content.flatMap((c) => (c.type === 'toolCall' ? [{ function: { name: c.name, arguments: c.arguments } }] : []))
      return { role: 'assistant', content: contentText(m.content.filter((c) => c.type === 'text')), ...(calls.length ? { tool_calls: calls } : {}) }
    }).filter((m) => m.role !== 'system' || m.content),
  }
}

export const ollamaStream = (library: Library) => (model: Model<Api>, context: TranscriptContext, options?: SimpleStreamOptions): AssistantMessageEventStream => {
  const stream = library.createAssistantMessageEventStream()
  const message: AssistantMessage = { role: 'assistant', content: [], api: model.api, provider: model.provider, model: model.id, stopReason: 'stop', timestamp: Date.now(),
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } }
  const partial = (): AssistantMessage => ({ ...message, content: [...message.content] })
  void (async () => {
    const { messages, tools } = toOllama(library, context)
    const reply = withoutKey(await send(`${model.baseUrl}/api/chat`, {
      method: 'POST', ...(options?.signal ? { signal: options.signal } : {}),
      headers: { 'content-type': 'application/json', ...(options?.apiKey && options.apiKey !== NO_KEY ? { authorization: `Bearer ${options.apiKey}` } : {}) },
      body: JSON.stringify({ model: model.id, messages, stream: true, ...(tools.length ? { tools } : {}), ...(model.reasoning ? { think: Boolean(options?.reasoning) } : {}), options: { num_ctx: model.contextWindow } }),
    }), options?.apiKey)
    if (!reply.ok || !reply.body) throw new Error(`${reply.status} ${(await reply.text()).slice(0, 500)}`)
    stream.push({ type: 'start', partial: partial() })
    let text = -1 // where the open piece of text is
    let ended = false
    const close = (): void => { const piece = message.content[text]; if (piece?.type === 'text') stream.push({ type: 'text_end', contentIndex: text, content: piece.text, partial: partial() }); text = -1 }
    const take = (line: string): void => {
      const data = parse(line)
      if (data?.error) throw new Error(String(data.error))
      const words = data?.message?.content
      if (typeof words === 'string' && words) {
        if (text < 0) { text = message.content.push({ type: 'text', text: '' }) - 1; stream.push({ type: 'text_start', contentIndex: text, partial: partial() }) }
        const piece = message.content[text] as { type: 'text'; text: string }
        piece.text += words
        stream.push({ type: 'text_delta', contentIndex: text, delta: words, partial: partial() })
      }
      for (const { function: call } of data?.message?.tool_calls ?? []) {
        close()
        const toolCall = { type: 'toolCall' as const, id: randomUUID(), name: String(call?.name), arguments: call?.arguments ?? {} }
        const contentIndex = message.content.push(toolCall) - 1
        stream.push({ type: 'toolcall_start', contentIndex, partial: partial() })
        stream.push({ type: 'toolcall_end', contentIndex, toolCall, partial: partial() })
        message.stopReason = 'toolUse'
      }
      if (data?.done) {
        ended = true
        const [input, output] = [Number(data.prompt_eval_count) || 0, Number(data.eval_count) || 0]
        Object.assign(message.usage, { input, output, totalTokens: input + output })
        if (data.done_reason === 'length' && message.stopReason === 'stop') message.stopReason = 'length'
      }
    }
    await new Promise<void>((done, fail) => {
      const body = Readable.fromWeb(reply.body as never)
      onLines(body, (line) => { try { take(line) } catch (error) { body.destroy(error as Error) } })
      body.on('error', fail).on('end', done)
    })
    close()
    if (!ended) throw new Error('The connection ended in the middle of the answer.')
    stream.push({ type: 'done', reason: message.stopReason as 'stop', message })
    stream.end(message)
  })().catch((error: unknown) => {
    const reason = options?.signal?.aborted ? 'aborted' : 'error'
    const why = error instanceof Error ? `${error.message}${error.cause instanceof Error ? ` (${error.cause.message})` : ''}` : String(error)
    const failed: AssistantMessage = { ...message, stopReason: reason, errorMessage: why }
    stream.push({ type: 'error', reason, error: failed })
    stream.end(failed)
  })
  return stream
}
