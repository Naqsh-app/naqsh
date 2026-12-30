// A PDF or EPUB from the web: as a link in an answer and in a step of the reading path. A click adds it to the library.
import { type ReactNode, useEffect, useSyncExternalStore } from 'react'
import { attempt, toast } from '../app/store'
import { ask, on } from '../bridge'
import { Adder, FindPages } from './FreeBook'
import { percent } from './useShelf'
import './shelf.css'

export interface WebFileRef { id: string; link: string; title: string }
interface Now { state: 'free' | 'loading' | 'added'; progress?: number }
const FREE: Now = { state: 'free' }
let files = new Map<string, Now>()
const listeners = new Set<() => void>()
let stops: (() => void)[] = [], soon = false
function load(): void {
  if (soon) return // twenty links that appear together ask once
  soon = true
  queueMicrotask(() => { soon = false; void ask('web:here').then((list) => { files = new Map(list.map(({ id, ...now }) => [id, now])); listeners.forEach((run) => run()) }, () => {}) })
}
function subscribe(run: () => void): () => void {
  listeners.add(run)
  if (listeners.size === 1) stops = [on('web:changed', load), on('books:changed', load)]
  return () => { listeners.delete(run); if (!listeners.size) { stops.forEach((stop) => stop()); stops = [] } }
}
function useWebFile(id: string): Now {
  const now = () => files.get(id) ?? FREE
  useEffect(load, [])
  return useSyncExternalStore(subscribe, now, now)
}
const siteOf = (link: string): string => { try { return new URL(link).hostname.replace(/^www\./, '') } catch { return '' } }
const add = ({ link, title }: WebFileRef): Promise<unknown> => attempt(ask('web:add', { link, title }))

/** The words on a link can say anything, so the site is always beside them. */
export function WebLink({ file, children }: { file: WebFileRef; children: ReactNode }) {
  const { state, progress } = useWebFile(file.id)
  const go = (): void => { if (state === 'loading') return; if (state === 'free') toast(`Adding the file from ${siteOf(file.link)}. This takes a moment.`); void add(file) }
  return <span className="link paper-link" role="button" tabIndex={0} title={{ free: `Add this file to your library: ${file.link}`, loading: 'This file is on its way', added: 'Open this file' }[state]} onClick={go} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go() } }}>{children}
    <span className="faint"> ({state === 'loading' ? progress === undefined ? 'waiting' : percent(progress) : state === 'added' ? 'in your library' : `${siteOf(file.link)}, click to add`})</span></span>
}
/** In the reading path: add the file, then ask the guide for the pages. The same as FreeBook. */
export function FreeFile({ file, find }: { file: WebFileRef; find: () => void }) {
  const { state, progress } = useWebFile(file.id)
  const button = <Adder title={file.title} state={state} progress={progress} text="Add this file" main add={() => void add(file)} cancel={() => void attempt(ask('web:cancel', { id: file.id }))} />
  if (state !== 'added') return <div className="row shelf-step">{button}<button className="link" onClick={() => void ask('app:external', { url: file.link })}>Look at it in the browser</button></div>
  return <FindPages what="file" find={find}>{button}</FindPages>
}
