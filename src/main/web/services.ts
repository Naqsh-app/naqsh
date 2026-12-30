// The search services that you can connect with your own key. Each gets your search words and nothing else.
import { createHash } from 'node:crypto'
import type { WebFound, WebServiceId } from '@shared/api'
import { Problem } from '../problem'
import { localHost } from '../shelf/hosts'

interface Raw { title?: unknown; url?: unknown; text?: unknown; date?: unknown }
export interface Service {
  id: WebServiceId; name: string; note: string; keyUrl: string
  request(key: string, query: string, most: number, files: boolean): { url: string; init: RequestInit }
  read(reply: any): Raw[]
}
const post = (url: string, headers: Record<string, string>, body: object) => ({ url, init: { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } })
const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])

/** Known for copies that nobody allowed, or for solutions to homework. Their pages are left out, and nothing is added from them. */
const UNWANTED = /(^|\.)(libgen|z-?lib(rary)?|1lib|b-ok|booksc|annas-archive|sci-hub|pdfdrive|oceanofpdf|vdoc|dokumen|epdf|ebin|pdfcoffee|scribd|coursehero|chegg|studocu)\.(lol|[a-z]{2,8})(\.[a-z]{2})?$/i
export const unwanted = (host: string): boolean => (UNWANTED.test(host) && !/(^|\.)zlib\.net$/i.test(host)) || /(^|\.)library\.lol$/i.test(host) || /(^|\.)(libgen|sci-hub|annas-archive|z-lib(rary)?)[\w-]*\./i.test(host)
const LEFT_OUT = ['scribd.com', 'pdfdrive.com', 'dokumen.pub', 'vdoc.pub', 'epdf.pub', 'coursehero.com', 'chegg.com', 'studocu.com']

export const SERVICES: Service[] = [
  { id: 'tavily', name: 'Tavily', note: 'Made for AI programs. 1,000 free searches a month (December 2026).', keyUrl: 'https://app.tavily.com/home',
    request: (key, query, most, files) => post('https://api.tavily.com/search', { authorization: `Bearer ${key}` }, { query: files && !/\bpdf\b/i.test(query) ? `${query} pdf` : query, max_results: most, search_depth: 'basic', exclude_domains: LEFT_OUT }),
    read: (reply) => list(reply?.results).map((r) => ({ title: r?.title, url: r?.url, text: r?.content })) },
  { id: 'exa', name: 'Exa', note: 'Searches by meaning, not only by words. $10 of free credits a month (December 2026).', keyUrl: 'https://dashboard.exa.ai/api-keys',
    request: (key, query, most, files) => post('https://api.exa.ai/search', { 'x-api-key': key }, { query: files && !/\bpdf\b/i.test(query) ? `${query} pdf` : query, numResults: most, type: 'auto', excludeDomains: LEFT_OUT, contents: { highlights: true } }),
    read: (reply) => list(reply?.results).map((r) => ({ title: r?.title, url: r?.url, text: list(r?.highlights).join(' ... '), date: r?.publishedDate })) },
  { id: 'brave', name: 'Brave Search', note: 'Its own index of the web. $5 of free credits a month (December 2026).', keyUrl: 'https://api-dashboard.search.brave.com/app/keys',
    request: (key, query, most, files) => ({ url: `https://api.search.brave.com/res/v1/web/search?${new URLSearchParams({ q: files ? `${query} filetype:pdf` : query, count: String(most), text_decorations: 'false', safesearch: 'strict' })}`, init: { headers: { accept: 'application/json', 'x-subscription-token': key } } }),
    read: (reply) => list(reply?.web?.results).map((r) => ({ title: r?.title, url: r?.url, text: [r?.description, ...list(r?.extra_snippets)].filter((t) => typeof t === 'string').join(' ... '), date: r?.page_age })) },
]

/** The name of a file on the web in this app. It holds no part of the address, so it can be a file name too. */
export const webId = (url: string): string => createHash('sha256').update(sameFile(url)).digest('hex').slice(0, 16)
/** The address without what only says when or from where somebody clicked. The same file is often found with different ones. */
const CLICK = /^(ts|utm_\w+|gclid|fbclid|msclkid|srsltid|_ga|_gl)$/i
function sameFile(link: string): string {
  let url: URL
  try { url = new URL(link) } catch { return link }
  if (![...url.searchParams.keys()].some((name) => CLICK.test(name))) return link // as it is: writing it anew could change other signs in it
  for (const name of [...url.searchParams.keys()]) if (CLICK.test(name)) url.searchParams.delete(name)
  return url.href
}
/** An address on the open internet, always encrypted, or null. */
export function webAddress(text: unknown, longest = 1500): URL | null {
  if (typeof text !== 'string' || text.length > longest) return null
  let url: URL
  try { url = new URL(text.trim()) } catch { return null }
  if (url.protocol === 'http:' && !url.port) url.protocol = 'https:' // the app opens nothing else. Most sites have both
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.') || localHost(url.hostname) || unwanted(url.hostname)) return null
  url.hash = ''
  return url
}
/** What a direct link says about itself. The file is looked at when it arrives. */
export const fileKind = (url: URL): 'pdf' | 'epub' | null => {
  const path = url.pathname.toLowerCase()
  return /\.epub$/.test(path) ? 'epub' : /\.pdf$|\/pdf(\/|$)/.test(path) || /(^|[?&])(format|type)=pdf(&|$)/i.test(url.search) ? 'pdf' : null
}
/** What a link says about a source, always worked out from the link itself. What a saved or shared file says about it could be a lie. */
export function webSource(link: unknown): { link: string; site: string; file?: string } | null {
  const url = webAddress(link)
  return url && { link: url.href, site: url.hostname.replace(/^www\./, ''), ...(fileKind(url) ? { file: webId(url.href) } : {}) }
}
const plain = (text: unknown, most: number): string => (typeof text !== 'string' ? '' : text.slice(0, most * 8).replace(/<[^>]{0,300}>/g, ' ').replace(/[\p{C}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, most))
/** Some results have their address for a title. Then the name of the file says more: "lm35.pdf". */
function titleOf(raw: unknown, url: URL): string {
  const title = plain(raw, 200).replace(/^\[?pdf\]?[\s:-]+/i, '').replace(/[[\]]/g, '')
  if (title && !/^(https?:\/\/|www\.)\S*$/i.test(title)) return title
  let file = url.pathname.split('/').filter(Boolean).pop() ?? ''
  try { file = decodeURIComponent(file) } catch { /* as it is */ }
  return plain(file.replace(/[[\]]/g, ''), 120) || url.hostname
}
/** The results in our own form. Whatever a service sends, only these few short texts come through. */
export function clean(raw: Raw[], most: number): WebFound[] {
  const found: WebFound[] = []
  for (const r of raw) {
    const url = webAddress(r?.url)
    if (!url || found.length >= most || found.some((f) => f.id === webId(url.href))) continue
    const kind = fileKind(url), year = Number(/^(19|20)\d\d/.exec(typeof r.date === 'string' ? r.date : '')?.[0])
    found.push({ id: webId(url.href), title: titleOf(r.title, url), site: url.hostname.replace(/^www\./, ''), link: url.href, text: plain(r.text, 500), ...(kind ? { kind } : {}), ...(year ? { year } : {}) })
  }
  return found
}

const LARGEST = 3_000_000
async function readAll(reply: Response): Promise<string> {
  const reader = reply.body?.getReader(), parts: Uint8Array[] = []
  for (let size = 0; reader;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > LARGEST) { void reader.cancel().catch(() => {}); throw new Error('too long') }
    parts.push(value)
  }
  return Buffer.concat(parts).toString('utf8')
}
export class Refused extends Problem { constructor(message: string, readonly why: 'key' | 'limit' | 'down') { super(message) } }
/** One search with one service. get: must not follow to another address, because the key would go there too. */
export async function searchWith(service: Service, key: string, query: string, { most = 6, files = false, get, signal }: { most?: number; files?: boolean; get: typeof fetch; signal?: AbortSignal }): Promise<WebFound[]> {
  const { url, init } = service.request(key, query, Math.min(20, most * 2), files)
  const over = AbortSignal.timeout(20_000)
  let status = 0, words = ''
  try {
    const reply = await get(url, { ...init, signal: signal ? AbortSignal.any([signal, over]) : over })
    status = reply.status; words = await readAll(reply)
  } catch {
    if (signal?.aborted) throw new Problem('Stopped.')
    throw new Refused(over.aborted ? `${service.name} did not answer in time.` : `${service.name} cannot be reached. Are you online?`, 'down')
  }
  if (status === 401 || status === 403 || (status === 422 && /TOKEN_INVALID/i.test(words)) || (status === 400 && /api.?key/i.test(words))) throw new Refused(`${service.name} did not accept the key.`, 'key')
  if ([402, 429, 432, 433, 434].includes(status)) throw new Refused(`The limit of your ${service.name} plan is reached, or it was asked too often.`, 'limit')
  if (status < 200 || status > 299) throw new Refused(`${service.name} answered with an error (${status}).`, 'down')
  let reply: unknown
  try { reply = JSON.parse(words) } catch { throw new Refused(`${service.name} sent something that is not an answer.`, 'down') }
  return clean(service.read(reply), most)
}
