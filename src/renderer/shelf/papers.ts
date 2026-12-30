// Which papers of this project are here or on their way. Every button and link for a paper reads it, so they always agree.
import { useEffect, useSyncExternalStore } from 'react'
import type { Paper } from '@shared/api'
import { paperId } from '@shared/papers'
import { attempt, get, toast } from '../app/store'
import { ask, on } from '../bridge'

export type Now = Pick<Paper, 'state' | 'progress'>
const FREE: Now = { state: 'free' }
let papers = new Map<string, Now>()
const listeners = new Set<() => void>()
const change = (next: Map<string, Now>): void => { papers = next; listeners.forEach((run) => run()) }

let stops: (() => void)[] = []
let soon = false
function load(): void {
  if (soon) return // twenty buttons that appear together ask once
  soon = true
  queueMicrotask(() => { soon = false; void ask('papers:here').then((list) => change(new Map(list.map(({ id, ...now }) => [id, now]))), () => {}) })
}
function subscribe(run: () => void): () => void {
  listeners.add(run)
  if (listeners.size === 1) stops = [on('papers:changed', ({ id, ...now }) => change(new Map(papers).set(id, now))), on('books:changed', load)] // a paper you throw away can be added again
  return () => { listeners.delete(run); if (!listeners.size) { stops.forEach((stop) => stop()); stops = [] } }
}
/** id: with or without its version. */
export function usePaper(id: string): Now {
  const now = () => papers.get(paperId(id) ?? '') ?? FREE
  useEffect(load, []) // another project draws everything anew
  return useSyncExternalStore(subscribe, now, now)
}

/** Adds the paper, or opens it when you have it. says: for a link in a text, where nothing else shows what happens. */
export async function addPaper(id: string, says = false): Promise<void> {
  const name = paperId(id), { state } = papers.get(name ?? '') ?? FREE, folder = get().workspace?.folder
  if (state === 'loading') return
  if (says && state === 'free') toast('Adding the paper from arXiv. This takes a moment.')
  const done = await attempt(ask('papers:add', { id }).then(() => true))
  if (!done || !says || state === 'added') return
  const here = await ask('papers:here').catch(() => []) // you may have cancelled it
  if (get().workspace?.folder === folder && here.some((p) => p.id === name && p.state === 'added')) toast('The paper is in your library. Click its name again to open it.')
}
export const cancelPaper = (id: string): void => void attempt(ask('papers:cancel', { id }))
