// Fetches one book to a half file, checks it, and puts it into books/. An interrupted download continues.
import { createHash } from 'node:crypto'
import { constants, createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, link, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Problem } from '../problem'
import { replace } from '../replace'
import type { Source } from './books'

/** Without bytes nobody knows how large the file is, only that it is not larger than `most`. */
export type Wanted = Pick<Source, 'url' | 'kind'> & Partial<Pick<Source, 'bytes' | 'sha256' | 'changes'>> & { most?: number }
export interface Options { signal: AbortSignal; progress(done: number): void; fetcher: typeof fetch; wait?: number; silence?: number; mark?: string; what?: 'book' | 'paper' | 'file'; check?(): void } // check: throws when the half may not lie there any more
export class Cancelled extends Error {}

const ATTEMPTS = 5
const size = (file: string): Promise<number> => stat(file).then((s) => s.size, () => 0)
async function checksum(file: string): Promise<string> {
  const sum = createHash('sha256')
  await pipeline(createReadStream(file), sum)
  return sum.digest('hex')
}
/** How large the file may be. A book that is replaced now and then may grow or shrink, within reason. */
const limits = ({ bytes, changes, most = 100_000_000 }: Wanted): [number, number] => (bytes === undefined ? [1, most] : changes ? [Math.round(bytes / 2), bytes * 2] : [bytes, bytes])

const looksLike = (start: Buffer, kind: Wanted['kind']): boolean =>
  kind === 'pdf' ? start.subarray(0, 5).toString('latin1') === '%PDF-' : start.subarray(0, 4).toString('latin1') === 'PK\x03\x04' && start.subarray(30, 58).toString('latin1') === 'mimetypeapplication/epub+zip'
/** The right type, and whole: a PDF ends with %%EOF, an EPUB with the list of what is in it. */
async function complete(file: string, kind: Wanted['kind']): Promise<boolean> {
  const handle = await open(file)
  try {
    const { size: length } = await handle.stat()
    const start = Buffer.alloc(58), end = Buffer.alloc(Math.min(length, 4096))
    await handle.read(start, 0, start.length, 0)
    await handle.read(end, 0, end.length, length - end.length)
    return looksLike(start, kind) && end.includes(kind === 'pdf' ? '%%EOF' : 'PK\x05\x06')
  } finally { await handle.close() }
}
const offline = (error: unknown): boolean => {
  const { message, cause } = error as Error & { cause?: { code?: string } }
  return /INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|ENOTFOUND|EAI_AGAIN|ENETUNREACH/.test(`${message} ${cause?.code}`)
}

/** Downloads into `half` and returns its checksum. Throws Cancelled when stopped: the half file stays, to continue later.
 *  `mark` is the file that says which version of the book the half belongs to. */
export async function fetchBook(book: Wanted, half: string, { signal, progress, fetcher, wait = 1500, silence = 45_000, mark = `${half}.json`, what = 'book', check = () => {} }: Options): Promise<string> {
  const [least, most] = limits(book)
  const unknown = book.changes || !book.sha256 // there is no checksum to compare with
  const forget = async (): Promise<void> => { check(); await rm(half, { force: true }); await rm(mark, { force: true }) }
  check()
  for (const file of [half, mark]) await mkdir(dirname(file), { recursive: true })
  let damaged = 0
  for (let attempt = 1; ; attempt++) {
    if (signal.aborted) throw new Cancelled()
    check()
    let have = await size(half)
    const version = have ? await readFile(mark, 'utf8').then((t) => (JSON.parse(t) as { version?: string }).version, () => undefined) : undefined
    // Without a checksum, halves of two versions could be joined. Then only a server that knows the version may continue.
    if (have > most || (unknown && have && !version)) { await forget(); have = 0 }
    const before = have
    const quiet = new AbortController()
    const stop = AbortSignal.any([signal, quiet.signal])
    let alarm = setTimeout(() => quiet.abort(), silence)
    try {
      if (unknown || have < least) {
        const reply = await fetcher(book.url, { signal: stop, headers: { 'Accept-Encoding': 'identity', ...(have ? { Range: `bytes=${have}-`, ...(version ? { 'If-Range': version } : {}) } : {}) } })
        if ([401, 403, 404, 410, 451].includes(reply.status)) throw new Problem(`The publisher does not offer this file at the moment (${reply.status}). Look at the ${what}'s own page.`)
        if (reply.status === 416) { await forget(); throw new Error('the site cannot continue this file') }
        if (!reply.ok || !reply.body) throw new Error(`the site answered ${reply.status}`)
        const range = /^bytes (\d+)-\d+\/(\d+)$/.exec(reply.headers.get('content-range') ?? '')
        const goesOn = reply.status === 206 && Number(range?.[1]) === have
        if (reply.status === 206 && !goesOn) { await forget(); throw new Error('the site sent another part') }
        if (!goesOn) have = 0
        const length = reply.headers.get('content-encoding') ? 0 : Number(reply.headers.get('content-length') ?? 0)
        const total = goesOn ? Number(range![2]) : length // 0: not said
        if (total > most) throw new Problem('The file on the site is larger than it should be. It was not added.')
        const etag = reply.headers.get('etag')
        if (!goesOn) await writeFile(mark, JSON.stringify({ version: (etag && !etag.startsWith('W/') ? etag : reply.headers.get('last-modified')) ?? undefined }))
        let got = have, start: Buffer | null = have ? null : Buffer.alloc(0)
        const guard = new Transform({ transform(chunk: Buffer, _, done) {
          clearTimeout(alarm)
          alarm = setTimeout(() => quiet.abort(), silence)
          got += chunk.length
          if (got > most) { done(new Problem('The file on the site is larger than it should be. It was not added.')); return }
          if (start) {
            start = Buffer.concat([start, chunk.subarray(0, 58)])
            if (start.length >= 58) {
              if (!looksLike(start, book.kind)) { done(new Problem(`The site sent something that is not the ${what}. Look at the ${what}'s own page.`)); return }
              start = null
            }
          }
          progress(Math.min(1, got / (total || book.bytes || most)))
          done(null, chunk)
        } })
        await pipeline(Readable.fromWeb(reply.body as Parameters<typeof Readable.fromWeb>[0]), guard, createWriteStream(half, { flags: have ? 'a' : 'w' }), { signal: stop })
        if (stop.aborted || got < total) throw new Error('the connection was cut') // a stopped answer may also just end
      }
    } catch (error) {
      if (signal.aborted) throw new Cancelled()
      if (error instanceof Problem) { await forget(); throw error }
      if ((error as NodeJS.ErrnoException).code === 'ENOSPC') { await forget(); throw new Problem(`There is not enough space on this disk for the ${what}.`) }
      if (['EACCES', 'EPERM', 'EROFS'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error // a folder that may not be changed: trying again does not help
      if (/BLOCKED_BY_CLIENT/.test((error as Error).message)) { await forget(); throw new Problem(`The site sent us to an address that is not allowed: it is not secure, or belongs to another site. The ${what} was not added.`) } // see door.ts
      if (/ERR_CERT_|ERR_SSL_|CERT_HAS_EXPIRED|SELF_SIGNED|UNABLE_TO_VERIFY/.test(`${(error as Error).message} ${(error as { cause?: { code?: string } }).cause?.code}`)) throw new Problem(`The site of this ${what} cannot prove that it is the right one: its certificate is not valid. The ${what} was not added.`) // trying again does not help
      if (offline(error)) throw new Problem(`The site of this ${what} cannot be reached. Are you online? A download that began continues where it was.`)
      if ((await size(half)) > before) attempt = Math.min(attempt, 2) // it moves forward, so go on
      if (attempt >= ATTEMPTS) throw new Problem(`The download stopped (${quiet.signal.aborted ? 'the site went silent' : error instanceof Error ? error.message : String(error)}). Try again: it continues where it was.`)
      await new Promise((next) => setTimeout(next, attempt * wait))
      continue
    } finally { clearTimeout(alarm) }

    check()
    const length = await size(half), sum = await checksum(half)
    if (length >= least && length <= most && (unknown || sum === book.sha256) && await complete(half, book.kind)) { await rm(mark, { force: true }); return sum }
    await forget()
    if (++damaged >= 2) throw new Problem(`${unknown ? 'The file arrived damaged.' : 'The file on the site is not the one we checked, or it arrived damaged.'} It was not added. Look at the ${what}'s own page.`)
  }
}

/** Moves the finished file into the folder under its title. Never replaces a file that is there. */
export async function shelve(half: string, folder: string, title: string, kind: Wanted['kind']): Promise<string> {
  await mkdir(folder, { recursive: true })
  const name = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '') || 'Book'
  for (let n = 1; ; n++) {
    const to = join(folder, `${name}${n > 1 ? ` ${n}` : ''}.${kind}`)
    if (existsSync(to)) continue
    try {
      await link(half, to) // fails when the name is taken, also in the last moment
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
      const part = `${to}.${process.pid}.tmp` // this disk has no hard links: copy, and show it when it is complete
      try {
        await copyFile(half, part, constants.COPYFILE_EXCL)
        if (existsSync(to)) { await rm(part, { force: true }); continue }
        await replace(part, to)
      } catch (problem) { await rm(part, { force: true }); throw problem }
    }
    await rm(half, { force: true })
    return to
  }
}
