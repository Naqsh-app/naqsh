// Searching online, with a service and a key of your own, and adding a PDF or EPUB from the web with one click.
import { randomUUID } from 'node:crypto'
import { chmod, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import type { WebFound, WebService, WebServiceId } from '@shared/api'
import { send } from '../ai/boundary'
import { answer, Problem, tell } from '../bus'
import { remember } from '../keys'
import { replace } from '../replace'
import { Adding, libraryIds } from '../shelf/adding'
import { door } from '../shelf/door'
import { fetchBook } from '../shelf/download'
import { workspace } from '../workspace'
import { fileKind, Refused, searchWith, SERVICES, webAddress, webId } from './services'

// ---------- keys ----------
// In your profile, never in a project, and only your user account can read it. Commands of the AI cannot open this folder.
type Keys = Partial<Record<WebServiceId, string>>
const keyFile = (): string => join(app.getPath('userData'), 'web.json')
let keys: Keys | null = null
async function load(): Promise<Keys> {
  if (keys) return keys
  const saved: unknown = await readFile(keyFile(), 'utf8').then(JSON.parse).catch(() => ({}))
  const read: Keys = {}
  for (const { id } of SERVICES) { const key = saved && typeof saved === 'object' ? (saved as Record<string, unknown>)[id] : null; if (typeof key === 'string' && KEY.test(key)) { read[id] = key; remember(key) } }
  return (keys ??= read)
}
const KEY = /^[\w.\-:+/=~]{8,400}$/
async function save(next: Keys): Promise<void> {
  const part = `${keyFile()}.${randomUUID().slice(0, 8)}.tmp`
  try { await writeFile(part, JSON.stringify(next), { mode: 0o600, flag: 'wx' }); await replace(part, keyFile()); await chmod(keyFile(), 0o600).catch(() => {}) }
  catch (error) { await rm(part, { force: true }); throw error }
  keys = next
}
const problems = new Map<WebServiceId, string>()
const services = async (): Promise<WebService[]> => { const now = await load(); return SERVICES.map(({ id, name, note, keyUrl }) => ({ id, name, note, keyUrl, connected: Boolean(now[id]), ...(now[id] && problems.has(id) ? { problem: problems.get(id)! } : {}) })) }
const changed = async (): Promise<WebService[]> => { tell('web:services', undefined); return services() }

/** The first service that answers. Another one that you connected takes over when a limit is reached. */
export async function searchWeb(query: string, options: { files?: boolean; signal?: AbortSignal } = {}): Promise<{ by: string; found: WebFound[] }> {
  const now = await load(), ready = SERVICES.filter((s) => now[s.id])
  if (!ready.length) throw new Problem('No search service is connected.')
  let last: Error | null = null
  for (const service of ready) {
    try {
      const found = await searchWith(service, now[service.id]!, query, { ...options, get: send })
      if (problems.delete(service.id)) tell('web:services', undefined)
      return { by: service.name, found }
    } catch (error) {
      if (!(error instanceof Refused)) throw error
      last = error; problems.set(service.id, error.message); tell('web:services', undefined)
    }
  }
  throw last!
}
export const canSearch = async (): Promise<boolean> => Object.keys(await load()).length > 0

// ---------- files ----------
/** Only out on the internet and encrypted, also after the site sent us on, and also where its name really leads. */
const outside = door('web', (url) => url.protocol === 'https:' && webAddress(url.href, 8000) !== null, true)
const get = ((url: string, init?: RequestInit) => outside(url, { ...init, credentials: 'omit' })) as typeof fetch
let telling = false
const adding = new Adding('web', 'file', () => { // at most a few times a second
  if (telling) return
  telling = true
  setTimeout(() => { telling = false; tell('web:changed', undefined) }, 200)
})

async function here(folder: string): Promise<Map<string, { state: 'loading' | 'added'; progress?: number; book?: string }>> {
  const ids = await libraryIds(), all = new Map<string, { state: 'loading' | 'added'; progress?: number; book?: string }>()
  for (const [id, book] of Object.entries(await adding.saved(folder))) if (/^[\da-f]{16}$/.test(id) && ids.has(book)) all.set(id, { state: 'added', book })
  for (const [id, { progress }] of adding.loading(folder)) all.set(id, { state: 'loading', ...(progress === undefined ? {} : { progress }) })
  return all
}
async function add(link: string, title: string): Promise<void> {
  const url = webAddress(link), kind = url && fileKind(url)
  if (!url || !kind) throw new Problem('This address does not lead to a PDF or an EPUB that can be added. Open its page, save the file yourself, and drop it into this window.')
  const { folder } = workspace(), id = webId(url.href)
  const book = (await here(folder)).get(id)?.book
  if (book) { tell('open:place', { bookId: book, page: 0 }); return }
  const name = [...title.replace(/[\p{C}]/gu, ' ').trim()].slice(0, 60).join('') || url.hostname
  await adding.add(folder, id, async (half, options) => ({ sum: await fetchBook({ url: url.href, kind, most: 200_000_000 }, half, { ...options, fetcher: get }), title: `${name} (${url.hostname.replace(/^www\./, '').slice(0, 40)})`, kind }))
}

export function startWeb(): void {
  answer('web:services', services)
  answer('web:key', async ({ service: id, key: raw }) => {
    const service = SERVICES.find((s) => s.id === id), key = String(raw).trim()
    if (!service) throw new Problem('There is no such service.')
    if (!KEY.test(key)) throw new Problem('That does not look like a key. Copy it again, without spaces or quotes.')
    remember(key)
    problems.delete(service.id)
    try { await searchWith(service, key, 'open textbook', { most: 1, get: send }) } catch (error) {
      if (!(error instanceof Refused) || error.why !== 'limit') throw new Problem(`${error instanceof Error ? error.message : String(error)} Nothing was saved.`)
      problems.set(service.id, error.message) // the key is right, only its limit is reached
    }
    await save({ ...await load(), [service.id]: key })
    return changed()
  })
  answer('web:disconnect', async ({ service }) => { const { [service]: _, ...others } = await load(); await save(others); return changed() })
  answer('web:here', async () => [...await here(workspace().folder)].map(([id, { state, progress }]) => ({ id, state, ...(progress === undefined ? {} : { progress }) })))
  answer('web:add', ({ link, title }) => add(String(link), String(title ?? '')))
  answer('web:cancel', ({ id }) => adding.stop(workspace().folder, String(id)))
}
