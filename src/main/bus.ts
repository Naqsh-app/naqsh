// How the parts of main offer answers to the window and tell it about changes.
import type { WebContents } from 'electron'
import type { CallName, Calls, Events } from '@shared/api'
import { Problem } from './problem'

type Answer<N extends CallName> = (input: Calls[N][0]) => Calls[N][1] | Promise<Calls[N][1]>
const answers = new Map<string, (input: never) => unknown>()
let page: WebContents | null = null

export function answer<N extends CallName>(name: N, handler: Answer<N>): void {
  if (answers.has(name)) throw new Error(`two answers for ${name}`)
  answers.set(name, handler as (input: never) => unknown)
}
export function tell<N extends keyof Events>(name: N, event: Events[N]): void {
  if (page && !page.isDestroyed()) page.send(`event:${name}`, event)
}
export const setPage = (contents: WebContents | null): void => { page = contents }

export { Problem }

export async function handle(name: string, input: unknown): Promise<{ value: unknown } | { error: string }> {
  const handler = answers.get(name)
  if (!handler) return { error: `This version cannot do that yet (${name}).` }
  try {
    return { value: await handler(input as never) }
  } catch (error) {
    if (error instanceof Problem) return { error: error.message }
    console.error(`[${name}]`, error)
    return { error: `Something went wrong: ${error instanceof Error ? error.message : String(error)}` }
  }
}
