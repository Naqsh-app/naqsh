// Models we reach directly, through pi's library. Pi keeps its own full record of the chat, beside ours.
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { ModelRuntime } from '@earendil-works/pi-coding-agent'
import { cleanSession } from './boundary'
import type { Outcome, Turn } from './engine'
import { follow } from './pi-program'

export interface Memory { folder: string | null; file?: string; cwd: string; agent: string; once?: boolean } // folder: null when it may not be used now, then nothing is written. once: a server on this computer is not overloaded, it is broken or off
export async function runLibrary(modelRuntime: ModelRuntime, provider: string, turn: Turn, memory: Memory): Promise<Outcome & { file?: string }> {
  const pi = await import('@earendil-works/pi-coding-agent')
  const model = modelRuntime.getModel(provider, turn.model)
  if (!model) return { tokens: 0, cost: 0, error: 'This model is not available any more. Choose another one.' }
  if (memory.folder) await mkdir(memory.folder, { recursive: true })
  const known = memory.folder && memory.file ? join(memory.folder, basename(memory.file)) : undefined
  const sessionManager = cleanSession(!memory.folder ? pi.SessionManager.inMemory(memory.cwd)
    : known && existsSync(known) ? pi.SessionManager.open(known, memory.folder, memory.cwd) : pi.SessionManager.create(memory.cwd, memory.folder))
  const names = turn.host.tools.map((t) => t.name)
  const { session } = await pi.createAgentSession({
    cwd: memory.cwd, agentDir: memory.agent, model, modelRuntime, sessionManager,
    ...(turn.thinking ? { thinkingLevel: turn.thinking as 'low' } : {}),
    // A small model on your own computer has little room: a large reserve would leave nothing for the chat.
    settingsManager: pi.SettingsManager.inMemory({ compaction: { enabled: true, reserveTokens: Math.min(16_384, Math.floor(model.contextWindow / 4)), keepRecentTokens: Math.min(20_000, Math.floor(model.contextWindow / 3)) }, retry: { enabled: !memory.once, maxRetries: 3 } }),
    tools: names, // pi's own file and shell tools are not in this list, so they are off
    customTools: turn.host.tools.map((tool) => pi.defineTool({
      name: tool.name, label: tool.name, description: tool.description, parameters: tool.parameters as never,
      async execute(_id: string, input: unknown, signal: AbortSignal | undefined) {
        const { text, failed } = await turn.host.run(tool.name, input, signal ?? turn.signal)
        if (failed) throw new Error(text)
        return { content: [{ type: 'text' as const, text }], details: {} }
      },
    })),
    // Nothing is picked up from the disk: no extensions, skills or instruction files.
    resourceLoader: {
      getExtensions: () => ({ extensions: [], errors: [], runtime: pi.createExtensionRuntime() }), getSkills: () => ({ skills: [], diagnostics: [] }),
      getPrompts: () => ({ prompts: [], diagnostics: [] }), getThemes: () => ({ themes: [], diagnostics: [] }), getAgentsFiles: () => ({ agentsFiles: [] }),
      getSystemPrompt: () => turn.system, getSystemPromptSource: () => undefined, getAppendSystemPrompt: () => [], getAppendSystemPromptSources: () => [],
      extendResources: () => {}, reload: async () => {},
    },
  })
  const events = follow(turn, model.name)
  const unsubscribe = session.subscribe((event) => { events.take(event as never) })
  const stop = (): void => { void session.abort() }
  try {
    const strange = session.getActiveToolNames().filter((name) => !names.includes(name))
    if (strange.length) throw new Error(`unexpected tools: ${strange.join(', ')}`)
    if (turn.signal.aborted) return { tokens: 0, cost: 0 }
    turn.signal.addEventListener('abort', stop, { once: true })
    await session.prompt(turn.prompt, { expandPromptTemplates: false })
    return { ...events.outcome(), file: sessionManager.getSessionFile() }
  } finally {
    turn.signal.removeEventListener('abort', stop)
    unsubscribe()
    session.dispose()
  }
}
