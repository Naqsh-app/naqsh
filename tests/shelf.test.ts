// The shelf of free books: the list, what fits a search, and downloads from a server that behaves badly.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir(), on: () => {} }, dialog: {}, shell: {}, net: {} }))
vi.stubGlobal('window', { naqsh: {} })
const { BOOKS } = await import('../src/main/shelf/books')
const { onShelf } = await import('../src/main/shelf/match')
const { Cancelled, fetchBook, shelve } = await import('../src/main/shelf/download')
const { shelfFirst } = await import('../src/main/library/catalog')
const { licenceLink } = await import('../src/renderer/shelf/useShelf')

describe('the list', () => {
  it('is complete and unambiguous', () => {
    for (const pick of ['id', 'title', 'home', 'url', 'sha256'] as const) expect(new Set(BOOKS.map((b) => b[pick])).size, pick).toBe(BOOKS.length)
    for (const b of BOOKS) {
      for (const link of [b.url, b.home, b.licenceAt, licenceLink(b)]) expect(new URL(link).protocol, `${b.id} ${link}`).toBe('https:')
      expect(b.id).toMatch(/^[a-z0-9-]+$/)
      expect(b.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(b.authors.length && b.licence.length && b.topics.length, b.id).toBeGreaterThan(0)
      expect(b.bytes).toBeGreaterThan(100_000)
      if (b.kind === 'pdf') expect(b.pages, b.id).toBeGreaterThan(50)
      expect(b.why).toMatch(/\.$/)
      expect(b.why).not.toMatch(/[—!]/)
    }
  })
  it('links to the text of the licence', () => {
    expect(licenceLink({ licence: 'CC BY-NC-SA 3.0 US', home: 'h' })).toBe('https://creativecommons.org/licenses/by-nc-sa/3.0/us/')
    expect(licenceLink({ licence: 'Free preprint from the authors, for personal use', home: 'h' })).toBe('h')
    for (const b of BOOKS.filter((b) => b.licence.startsWith('CC '))) expect(licenceLink(b), b.id).toContain('creativecommons.org')
  })
})

describe('what fits a search', () => {
  const first = (query: string) => onShelf(query)[0]?.id
  it('finds books by subject', () => {
    expect(first('PID control')).toBe('feedback-systems')
    expect(first('inverted pendulum balancing robot')).toBe('feedback-systems')
    expect(first('learn Python for beginners')).toBe('python-for-everybody')
    expect(first('Arduino microcontroller')).toBe('embedded-controllers')
    expect(first('make a game in python')).toBe('making-games')
    expect(first('SQL database design')).toBe('postgresql-manual')
    expect(first('git version control')).toBe('pro-git')
    expect(first('بايثون')).toBe('python-arabic')
    expect(first('apprendre Python en français')).toBe('cours-de-python')
  })
  it('finds books by title and author', () => {
    expect(first('Feedback Systems Astrom Murray')).toBe('feedback-systems')
    expect(first('Algorithms')).toBe('algorithms-erickson')
    expect(first('Lynch Park Modern Robotics: Mechanics, Planning')).toBe('modern-robotics')
  })
  it('gives nothing rather than a poor match', () => {
    for (const query of ['', 'bread baking', 'medieval history', 'organic chemistry', 'introduction to cooking for beginners', 'Pride and Prejudice']) expect(onShelf(query), query).toEqual([])
  })
  it('puts the shelf before the catalogue, once', () => {
    const other = { title: 'Robotics, Vision and Control', authors: ['Peter Corke'], link: 'https://openlibrary.org/works/OL2W' }
    const found = shelfFirst('modern robotics', [{ title: 'Modern Robotics: Mechanics', authors: [], link: 'https://openlibrary.org/works/OL1W' }, other])
    expect(found[0]).toMatchObject({ title: 'Modern Robotics', shelfId: 'modern-robotics' })
    expect(found.filter((b) => b.title.startsWith('Modern Robotics'))).toHaveLength(1)
    expect(found.at(-1)).toEqual(other)
    expect(shelfFirst('sourdough', [other])).toEqual([other])
  })
})

describe('downloading', () => {
  const file = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300_000, 'text '), Buffer.from('\n%%EOF\n')])
  const sha256 = createHash('sha256').update(file).digest('hex')
  let reply: (request: IncomingMessage, response: ServerResponse) => void
  let asked: (string | undefined)[] = []
  const server = createServer((request, response) => { asked.push(request.headers.range); reply(request, response) })
  let url = '', half = '', folder = ''
  beforeAll(() => new Promise<void>((ready) => { server.listen(0, '127.0.0.1', () => { url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/book.pdf`; ready() }) }))
  afterAll(() => { server.closeAllConnections(); server.close() })
  beforeEach(() => { asked = []; folder = mkdtempSync(join(tmpdir(), 'naqsh-shelf-')); half = join(folder, 'state', 'book.part') })

  const book = (more = {}) => ({ url, kind: 'pdf' as const, bytes: file.length, sha256, ...more })
  const options = (more = {}) => ({ signal: new AbortController().signal, progress: () => {}, fetcher: fetch, wait: 1, ...more })
  /** A good server; cut: the first answer stops after so many bytes. */
  const serve = (body: Buffer, { cut = 0, etag = '"one"' } = {}) => (request: IncomingMessage, response: ServerResponse): void => {
    const from = Number(/^bytes=(\d+)-/.exec(request.headers.range ?? '')?.[1] ?? 0)
    const same = !request.headers['if-range'] || request.headers['if-range'] === etag
    const part = from && same ? body.subarray(from) : body
    response.writeHead(from && same ? 206 : 200, { etag, 'content-length': part.length, ...(from && same ? { 'content-range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) })
    if (cut && asked.length === 1) { response.write(part.subarray(0, cut)); setTimeout(() => response.destroy(), 40) } else response.end(part)
  }

  it('checks the book and says how far it is', async () => {
    reply = serve(file)
    const seen: number[] = []
    expect(await fetchBook(book(), half, options({ progress: (n: number) => seen.push(n) }))).toBe(sha256)
    expect(readFileSync(half).equals(file)).toBe(true)
    expect(seen.at(-1)).toBe(1)
  })
  it('continues after the connection was cut', async () => {
    reply = serve(file, { cut: 100_000 })
    await fetchBook(book(), half, options())
    expect(asked).toEqual([undefined, 'bytes=100000-'])
    expect(readFileSync(half).equals(file)).toBe(true)
  })
  it('keeps the half when cancelled, and continues later', async () => {
    const stop = new AbortController()
    reply = (_, response) => { response.writeHead(200, { etag: '"one"', 'content-length': file.length }); response.write(file.subarray(0, 50_000)) }
    await expect(fetchBook(book(), half, options({ signal: stop.signal, progress: () => setTimeout(() => stop.abort(), 60) }))).rejects.toThrow(Cancelled)
    expect(readFileSync(half)).toHaveLength(50_000)
    reply = serve(file)
    expect(await fetchBook(book(), half, options())).toBe(sha256)
    expect(asked[1]).toBe('bytes=50000-')
  })
  it('keeps the half also when the stopped answer just ends and its length is unknown', async () => {
    const stop = new AbortController()
    const ends = (async () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(file.subarray(0, 50_000))); setTimeout(() => { c.close(); stop.abort() }, 30) } }), { headers: { etag: '"one"' } })) as typeof fetch
    await expect(fetchBook(book({ changes: true }), half, options({ signal: stop.signal, fetcher: ends }))).rejects.toThrow(Cancelled)
    expect(readFileSync(half)).toHaveLength(50_000)
  })
  it('never joins halves of two versions', async () => {
    const stop = new AbortController()
    reply = (_, response) => { response.writeHead(200, { etag: '"old"', 'content-length': file.length }); response.write(Buffer.concat([Buffer.from('%PDF-old '), Buffer.alloc(50_000, 'x')])) }
    await expect(fetchBook(book({ changes: true }), half, options({ signal: stop.signal, progress: () => setTimeout(() => stop.abort(), 60) }))).rejects.toThrow(Cancelled)
    reply = serve(file)
    expect(await fetchBook(book({ changes: true }), half, options())).toBe(sha256)
  })
  it('does not continue a half that came with a project', async () => {
    mkdirSync(join(folder, 'state')); writeFileSync(half, Buffer.from(file.subarray(0, -1)).fill('evil ', 9, 1000)); writeFileSync(`${half}.json`, JSON.stringify({ version: '"one"' }))
    reply = serve(file)
    expect(await fetchBook(book({ changes: true }), half, options({ mark: join(folder, 'profile', 'mark.json') }))).toBe(sha256)
    expect(asked).toEqual([undefined])
  })
  it('refuses another file, a web page, and too much', async () => {
    const other = Buffer.from(file); other[1000] = 1
    reply = serve(other)
    await expect(fetchBook(book(), half, options())).rejects.toThrow('not the one we checked')
    expect(await fetchBook(book({ changes: true }), half, options())).not.toBe(sha256) // a new edition is fine
    for (const [body, more, says] of [[Buffer.alloc(file.length, '<html>'), {}, 'not the book'], [Buffer.concat([file, file, file]), { changes: true }, 'larger'], [file.subarray(0, 200_000), { changes: true }, 'damaged']] as const) {
      reply = serve(Buffer.from(body), { etag: `"${says}"` })
      await expect(fetchBook(book(more), `${half}.${says}`, options()), says).rejects.toThrow(says)
      expect(existsSync(`${half}.${says}`)).toBe(false)
    }
  })
  it('says what is wrong', async () => {
    reply = (_, response) => { response.writeHead(404); response.end() }
    await expect(fetchBook(book(), half, options())).rejects.toThrow('does not offer')
    expect(asked).toHaveLength(1)
    reply = (_, response) => { response.writeHead(503); response.end() }
    await expect(fetchBook(book(), half, options())).rejects.toThrow('continues where it was')
    reply = () => {}
    await expect(fetchBook(book(), half, options({ silence: 30 }))).rejects.toThrow('silent')
    const blocked = (async () => { throw new Error('net::ERR_BLOCKED_BY_CLIENT') }) as typeof fetch
    await expect(fetchBook(book(), half, options({ fetcher: blocked }))).rejects.toThrow('not secure')
    await expect(fetchBook(book({ url: 'https://nowhere.invalid/x.pdf' }), half, options())).rejects.toThrow('Are you online?')
  })
  it('never replaces a file in books/', async () => {
    writeFileSync(join(folder, 'A B.pdf'), 'mine')
    const made = join(folder, 'half'); writeFileSync(made, file)
    expect(await shelve(made, folder, 'A/B', 'pdf')).toBe(join(folder, 'A B 2.pdf'))
    expect(readFileSync(join(folder, 'A B.pdf'), 'utf8')).toBe('mine')
    expect(readdirSync(folder).sort()).toEqual(['A B 2.pdf', 'A B.pdf'])
  })
})
