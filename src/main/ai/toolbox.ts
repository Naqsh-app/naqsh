// The only door to every tool, for every model. Approval is asked here, so no provider can go around it.
import { randomUUID } from 'node:crypto'
import type { ChatEvent, ChatMessage, ToolCall } from '@shared/api'
import { Problem } from '../bus'
import { workspace } from '../workspace'
import { autoIn } from './auto'
import { clip, visible } from './files'
import type { ToolHost } from './gate'
import { type Around, type Kind, type Plan, toolsFor } from './tools'

export type Answer = 'once' | 'always' | 'no'
export interface Desk {
  chatId: string
  message: ChatMessage // the answer being written; it lists the tools it used
  waiting: Map<string, { question: string; give: (answer: Answer) => void }>
  allowed: Set<Kind> // what the user allowed for this whole chat
  signal: AbortSignal
  say(event: ChatEvent): void
  halt?(why: string): void // ends the whole answer
}
export const MOST = 200 // steps in one answer. A model that was led astray, or a broken server, would go on for ever, and you pay for it
export const TOO_MANY = `Stopped after ${MOST} steps. Say "go on" if it should continue.`
/** What you said once for this project, in the chat box. Notes and meanings are not in it: who writes those is another choice. */
// A command in a project with key files has a kind of its own ("... with keys"), which is never in here.
const freely = (kind: Kind, folder: string): boolean => { const level = autoIn(folder); return (kind === 'files' && level !== 'ask') || (kind === 'locked command' && level === 'all') }
const COLOURS = /\u001b\[[\d;]*m/g // what programs send to colour a terminal

export function toolHost(desk: Desk, around: Around): ToolHost {
  const tools = toolsFor(around.mode, around.notes, around.reading)
  const { folder } = workspace()
  const show = (tool: ToolCall): void => desk.say({ chatId: desk.chatId, type: 'tool', messageId: desk.message.id, tool: { ...tool } })
  return {
    tools: tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
    async run(name, input, outer) {
      const signal = AbortSignal.any([outer, desk.signal])
      const tool = tools.find((t) => t.name === name)
      if (!tool) return { text: `There is no tool ${name} here.`, failed: true }
      if (signal.aborted) return { text: 'Stopped by the user.', failed: true }
      if ((desk.message.tools?.length ?? 0) >= MOST) { desk.halt?.(TOO_MANY); return { text: TOO_MANY, failed: true } }
      const call: ToolCall = { id: randomUUID(), name, title: name.replaceAll('_', ' '), state: 'running' }
      const finish = (state: ToolCall['state'], text: string, detail?: string): { text: string; failed: boolean } => {
        call.state = state
        if (detail !== undefined) call.detail = clip(visible(detail.replace(COLOURS, '')), 12_000)
        if (!desk.signal.aborted) show(call)
        return { text, failed: state !== 'done' }
      }
      ;(desk.message.tools ??= []).push(call)
      let plan: Plan
      try {
        const { validateToolArguments } = await import('@earendil-works/pi-ai')
        const checked: unknown = validateToolArguments({ name, description: '', parameters: tool.parameters as never }, { type: 'toolCall', id: call.id, name, arguments: (input ?? {}) as Record<string, never> })
        plan = await tool.plan(checked, { ...around, locked: autoIn(folder) === 'all' })
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        return finish('failed', why, why)
      }
      call.title = visible(plan.title)
      const detail = plan.detail && visible(plan.detail)
      if (plan.places) call.places = plan.places
      if (plan.approve && !desk.allowed.has(plan.approve.kind) && !freely(plan.approve.kind, folder)) {
        if (detail) call.detail = detail // all of it: nobody can allow what was left out
        const answer = await ask(desk, call, visible(plan.approve.question), signal)
        if (detail) call.detail = clip(detail, 40_000)
        if (signal.aborted) return finish('refused', 'Stopped by the user.')
        if (answer !== 'once' && answer !== 'always') return finish('refused', 'The user said no. Do not try to do the same in another way. Ask what they want instead.')
        if (answer === 'always') desk.allowed.add(plan.approve.kind)
        call.state = 'running'
      } else if (detail) call.detail = clip(detail, 40_000)
      if (signal.aborted) return finish('failed', 'Stopped by the user.')
      if (workspace().folder !== folder) return finish('failed', 'Another project was opened meanwhile, so nothing was done.')
      show(call)
      try {
        const done = await plan.run(signal)
        if (done.places) call.places = done.places
        if (name === 'run_command' && done.commandResult) call.commandResult = done.commandResult
        return finish('done', done.text, done.detail)
      } catch (error) {
        if (!(error instanceof Problem)) console.error(`[tool ${name}]`, error)
        const why = error instanceof Error ? error.message : String(error)
        return finish('failed', why, detail ? `${detail}\n\n${why}` : why)
      }
    },
  }
}

function ask(desk: Desk, call: ToolCall, question: string, signal: AbortSignal): Promise<Answer> {
  return new Promise((done) => {
    const give = (answer: Answer): void => { desk.waiting.delete(call.id); signal.removeEventListener('abort', refuse); done(answer) }
    const refuse = (): void => give('no')
    signal.addEventListener('abort', refuse, { once: true })
    call.state = 'waiting'
    desk.waiting.set(call.id, { question, give })
    desk.say({ chatId: desk.chatId, type: 'approve', messageId: desk.message.id, tool: { ...call }, question })
  })
}
