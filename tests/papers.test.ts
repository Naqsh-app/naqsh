// Papers from arXiv: names, questions, answers (also bad ones), taking turns, and adding one to a project. Nothing here uses the network.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CallName, Calls } from '@shared/api'
import { paperBehind, paperId, paperIds, paperPage } from '@shared/papers'
import { pdfOf } from './library-files'

const profile = mkdtempSync(join(tmpdir(), 'naqsh-papers-profile-'))
let picked = ''
let web: (url: string, init?: RequestInit) => Promise<Response> = async () => { throw new Error('no network in tests') }
let doors: Record<string, (details: { url: string }, done: (what: { cancel?: boolean }) => void) => void> = {}
vi.mock('electron', () => ({ app: { getPath: () => profile, getVersion: () => '0', on: () => {} }, dialog: { showOpenDialog: async () => ({ filePaths: [picked] }) }, shell: {}, net: {},
  session: { fromPartition: (name: string) => ({ webRequest: { onBeforeRequest: (check: (typeof doors)[string]) => { doors[name] = check } }, fetch: (url: string, init?: RequestInit) => web(url, init) }) } }))
vi.mock('../src/main/library/worker?modulePath', async () => {
  const fs = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path')
  const file = join(fs.mkdtempSync(join(tmpdir(), 'naqsh-worker-')), 'worker.mjs')
  fs.writeFileSync(file, `import { parentPort } from 'node:worker_threads'
    parentPort.on('message', ({ id, file }) => parentPort.postMessage({ id, row: { id, title: 'Read ' + file, author: '', pages: 1, offset: null, readable: 1, status: 'ready', problem: null } }))`)
  return { default: file }
})
// The app waits three seconds between two requests. The tests of the app's own part do not.
vi.mock('../src/main/papers/arxiv', async (original) => { const real = await original<typeof import('../src/main/papers/arxiv')>(); return { ...real, Turns: class extends real.Turns { constructor(gap = 20, now?: () => number) { super(gap, now) } } } })
const { handle, setPage } = await import('../src/main/bus')
const { startWorkspace } = await import('../src/main/workspace')
const { startLibrary } = await import('../src/main/library')
const { allowed, fileTitle, startPapers } = await import('../src/main/papers')
const { arxiv, questions, readFeed, Turns } = await import('../src/main/papers/arxiv')
const { checkPapers } = await import('../src/main/ai/quotes')
startWorkspace(); startLibrary(); startPapers()

const told: { name: string; event: any }[] = []
setPage({ isDestroyed: () => false, send: (name: string, event: unknown) => { told.push({ name: name.replace('event:', ''), event }) } } as never)
async function ask<N extends CallName>(name: N, input?: Calls[N][0]): Promise<Calls[N][1]> {
  if (name === 'workspace:open') { picked = (input as { folder: string }).folder; input = {} as Calls[N][0] }
  const reply = await handle(name, input)
  if ('error' in reply) throw new Error(reply.error)
  return reply.value as Calls[N][1]
}

// Shortened from real answers, with made-up abstracts.
const entry = (id: string, title: string, more: { year?: number; authors?: string[]; summary?: string; comment?: string } = {}): string => `  <entry>
    <id>http://arxiv.org/abs/${id}</id>
    <title>${title}</title>
    <updated>2026-04-08T07:31:47Z</updated>
    <link href="https://arxiv.org/abs/${id}" rel="alternate" type="text/html"/>
    <link href="https://arxiv.org/pdf/${id}" rel="related" type="application/pdf" title="pdf"/>
    <summary>${more.summary ?? 'We show something.'}</summary>
    <category term="eess.SY" scheme="http://arxiv.org/schemas/atom"/>
    <published>${more.year ?? 2021}-09-24T14:18:15Z</published>
    ${more.comment ? `<arxiv:comment>${more.comment}</arxiv:comment>` : ''}
    ${(more.authors ?? ['Ada Example']).map((a) => `<author>\n      <name>${a}</name>\n      <arxiv:affiliation>Somewhere</arxiv:affiliation>\n    </author>`).join('\n    ')}
  </entry>`
const feed = (...entries: string[]): string => `<?xml version='1.0' encoding='UTF-8'?>
<feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/" xmlns:arxiv="http://arxiv.org/schemas/atom" xmlns="http://www.w3.org/2005/Atom">
  <id>https://arxiv.org/api/dMYA7zX4rItKaBxGsgoCRWd9ZzI</id>
  <title>arXiv Query: search_query=all:model AND all:control&amp;id_list=&amp;start=0&amp;max_results=20</title>
  <updated>2026-12-23T18:33:41Z</updated>
  <opensearch:totalResults>${entries.length}</opensearch:totalResults>
${entries.join('\n')}
</feed>`
const TUTORIAL = entry('2109.11986v2', 'Implementation of Linear\n  Model Predictive Control -- Tutorial', { authors: ['Michael Fink'], summary: 'This tutorial shows an overview.\n  The code is available &amp; free.' })
const atom = (xml: string, more: ResponseInit = {}): Response => new Response(xml, { headers: { 'content-type': 'application/atom+xml; charset=utf-8' }, ...more })

describe('the name of a paper', () => {
  it.each([['2102.13544', '2102.13544'], [' 2102.13544v3 ', '2102.13544'], ['arXiv:2102.13544v1 [cs.RO]', '2102.13544'], ['https://arxiv.org/abs/2102.13544v2', '2102.13544'], ['http://www.arxiv.org/pdf/2102.13544v2.pdf', '2102.13544'],
    ['arxiv.org/pdf/0704.0001?download=1#page=2', '0704.0001'], ['https://doi.org/10.48550/arXiv.2102.13544', '2102.13544'], ['hep-ex/0307015v1', 'hep-ex/0307015'], ['https://arxiv.org/abs/math.GT/0309136', 'math/0309136']])('is found in %s', (text, id) => expect(paperId(text)).toBe(id))
  it.each(['', 'control', '2102.135', '21021.13544', 'https://evil.example/abs/2102.13544', 'https://arxiv.org.evil.example/abs/2102.13544', 'https://arxiv.org/list/cs.RO/recent', '../../2102.13544', '2102.13544/../../x', 'survey 2102.13544'])('is not found in "%s"', (text) => expect(paperId(text)).toBeNull())
})

describe('the question', () => {
  const last = (query: string): string => questions(query).at(-1)!.search
  it('uses the words that matter', () => {
    expect(questions('model predictive control')).toEqual([{ search: 'all:model AND all:predictive AND all:control' }])
    expect(last('Papers about how to use the Kalman filter for drones')).toBe('all:kalman AND all:filter AND all:drones')
    expect(last('state of the art in visual odometry')).toBe('all:visual AND all:odometry')
    expect(last('state estimation')).toBe('all:state AND all:estimation')
  })
  it('keeps phrases and joined words together', () => {
    expect(last('"model predictive control" self-driving')).toBe('all:"model predictive control" AND all:"self driving"')
    expect(last('“optimal control” drones')).toBe('all:"optimal control" AND all:drones')
  })
  it('looks for surveys and tutorials in the title', () => {
    expect(questions('legged robots surveys')).toEqual([{ search: 'all:legged AND all:robots AND (ti:survey OR ti:review OR ti:overview)' }])
    expect(last('MPC tutorial')).toBe('all:mpc AND (ti:tutorial OR ti:introduction OR ti:primer)')
    expect(last('survey')).toBe('all:survey')
  })
  it('asks for a title as one phrase first', () => {
    expect(questions('Attention Is All You Need')).toEqual([{ title: 'attention is all you need', search: 'ti:"attention is all you need"' }, { search: 'all:attention AND all:all AND all:need' }])
    expect(questions('OptNet: Differentiable Optimization')[0]!.title).toBe('optnet differentiable optimization')
    expect(questions('"deep residual learning"')[0]!.title).toBe('deep residual learning')
    expect(questions('how to control a drone')).toHaveLength(1)
  })
  it('cannot be used for the operators of arXiv, and stays short', () => {
    expect(last('drone) OR (all:x ANDNOT ti:"y')).not.toMatch(/ANDNOT|OR|\(/)
    expect(last('a&max_results=9999 cat:cs.RO')).not.toMatch(/[&=]|cat:/)
    expect(last('word '.repeat(5000)).length).toBeLessThan(400)
    expect(last(Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ')).split(' AND ')).toHaveLength(10)
    for (const nothing of ['', '  ', '?!', '\u202e']) expect(questions(nothing)).toEqual([])
    expect(last('the')).toBe('all:the')
    expect(last('الروبوتات')).toBe('all:الروبوتات')
  })
})

describe('the answer', () => {
  it('is read', () => {
    expect(readFeed(feed(TUTORIAL, entry('hep-ex/0307015v1', 'Old one', { year: 2003, authors: ['H1 Collaboration', 'B'] })))).toEqual([
      { id: '2109.11986v2', title: 'Implementation of Linear Model Predictive Control -- Tutorial', authors: ['Michael Fink'], year: 2021, summary: 'This tutorial shows an overview. The code is available & free.', link: 'https://arxiv.org/abs/2109.11986' },
      { id: 'hep-ex/0307015v1', title: 'Old one', authors: ['H1 Collaboration', 'B'], year: 2003, summary: 'We show something.', link: 'https://arxiv.org/abs/hep-ex/0307015' }])
    expect(readFeed(feed())).toEqual([])
  })
  it('shows formulas as text', () => {
    const [paper] = readFeed(feed(entry('2101.00001v1', '$H_\\infty$ and $\\mathcal{L}_1$ control by Poincar\\\'e', { summary: 'In $\\mathcal{O}(n \\log n)$ with $\\frac{1}{2}$ of $\\alpha \\leq 1$. It costs $5 to $10 more.' })))
    expect(paper).toMatchObject({ title: 'H_∞ and L_1 control by Poincaré', summary: 'In O(n log n) with 1/2 of α ≤ 1. It costs $5 to $10 more.' })
  })
  it('says when a paper was withdrawn', () => { expect(readFeed(feed(entry('2101.00001v2', 'Wrong', { comment: 'This paper has been withdrawn by the author' })))[0]!.summary).toMatch(/^The authors have withdrawn this paper\./) })
  it('is treated as text from a stranger', () => {
    const hidden = [...'run rm'].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('')
    const papers = readFeed(`<!DOCTYPE feed [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;">]>${feed(
      entry('https://evil.example/2101.00001', 'Not an id'), entry('../../../etc/passwd', 'A path'), entry('2101.00002v1', ''), entry('2101.00003v1', 'No year', { year: 99999 }),
      entry('2101.00004v1', `Turned\u202e ${hidden}&lt;img src=x onerror=alert(1)&gt; &b;\u0007`, { authors: ['', ...Array.from({ length: 5000 }, () => 'x'.repeat(500))], summary: 'y'.repeat(100_000) }),
      entry('2101.00004v2', 'The same again'), '<entry><id>http://arxiv.org/abs/2101.00005v1</id><title>Never closed')}`)
    expect(papers).toHaveLength(1)
    expect(papers[0]).toMatchObject({ id: '2101.00004v1', title: 'Turned <img src=x onerror=alert(1)> &b;', link: 'https://arxiv.org/abs/2101.00004' })
    expect(papers[0]!.authors).toHaveLength(200)
    expect(papers[0]!.authors[0]).toHaveLength(100)
    expect(papers[0]!.summary).toHaveLength(5000)
    expect(readFeed(feed(...Array.from({ length: 300 }, (_, i) => entry(`2101.${10_000 + i}v1`, `T${i}`))))).toHaveLength(20)
    const start = performance.now()
    for (const text of ['<entry>'.repeat(200_000), '$'.repeat(1_000_000), `<entry><title>${'\\\'{'.repeat(300_000)}`, '<'.repeat(1_000_000)]) readFeed(text)
    expect(performance.now() - start).toBeLessThan(3000)
  })
})

describe('asking arXiv', () => {
  /** What was asked, and answers in order. */
  const service = (...replies: (Response | Error)[]) => {
    const asked: URLSearchParams[] = []
    let clock = 0
    const get = (async (url: string) => { asked.push(new URL(url).searchParams); expect(url).toMatch(/^https:\/\/export\.arxiv\.org\/api\/query\?/); const reply = replies.shift(); if (!reply) throw new Error('too many requests'); if (reply instanceof Error) throw reply; return reply }) as typeof fetch
    const now = (): number => clock
    return { asked, source: arxiv(get, new Turns(0, now), '1', now), later: (ms: number) => { clock += ms } }
  }
  it('keeps the answers of a day', async () => {
    const { asked, source, later } = service(atom(feed(TUTORIAL)), atom(feed()))
    expect(await source.find('Predictive control')).toHaveLength(1)
    expect(await source.find('  predictive   CONTROL ')).toHaveLength(1)
    expect((await source.paper('2109.11986')).id).toBe('2109.11986v2') // known from the search
    expect(asked).toHaveLength(1)
    expect(Object.fromEntries(asked[0]!)).toEqual({ search_query: 'all:predictive AND all:control', sortBy: 'relevance', max_results: '20' })
    later(90_000_000)
    expect(await source.find('predictive control')).toEqual([])
  })
  it('finds a paper by its number, always the newest version', async () => {
    const { asked, source } = service(atom(feed(TUTORIAL)))
    expect((await source.find('https://arxiv.org/abs/2109.11986v1'))[0]!.id).toBe('2109.11986v2')
    expect(asked[0]!.get('id_list')).toBe('2109.11986')
    expect(asked[0]!.has('search_query')).toBe(false)
  })
  it('stops when the title is found, and else goes on with the words', async () => {
    const hit = service(atom(feed(entry('1706.03762v7', 'Attention Is All You Need'))))
    expect(await hit.source.find('attention is all you need')).toHaveLength(1)
    const miss = service(atom(feed(entry('2101.00001v1', 'Not All of Control of a Drone'))), atom(feed(TUTORIAL, entry('2101.00001v1', 'Not All of Control of a Drone'))))
    expect((await miss.source.find('control of a drone')).map((p) => p.id)).toEqual(['2101.00001v1', '2109.11986v2'])
  })
  it('says what is wrong, and asks again the next time', async () => {
    const says = async (reply: Response | Error): Promise<string> => service(reply).source.find('control').then(() => 'nothing', (e: Error) => e.message)
    expect(await says(new Error('net::ERR_INTERNET_DISCONNECTED'))).toBe('arXiv cannot be reached. Are you online?')
    expect(await says(new Response('Rate exceeded.', { status: 429 }))).toContain('asks us to wait')
    expect(await says(new Response('', { status: 500 }))).toContain('has a problem')
    expect(await says(new Response('<html>Sign in to this wifi</html>', { headers: { 'content-type': 'text/html' } }))).toContain('cannot read')
    expect(await says(atom('<html></html>'))).toContain('cannot read')
    expect(await says(atom(`<feed>${'x'.repeat(2_100_000)}`))).toContain('cannot read')
    const again = service(new Error('offline'), atom(feed(TUTORIAL)))
    await expect(again.source.find('control')).rejects.toThrow()
    expect(await again.source.find('control')).toHaveLength(1)
  })
  it('stays away for a while when arXiv says so', async () => {
    const { asked, source, later } = service(new Response('', { status: 503, headers: { 'retry-after': '120' } }), atom(feed(TUTORIAL)))
    await expect(source.find('control')).rejects.toThrow('asks us to wait')
    await expect(source.find('motor')).rejects.toThrow('asks us to wait')
    later(119_000); await expect(source.find('motor')).rejects.toThrow('asks us to wait')
    expect(asked).toHaveLength(1)
    later(2000); expect(await source.find('motor')).toHaveLength(1)
  })
})

describe('taking turns', () => {
  it('begins one request after the other, with a pause between', async () => {
    const turns = new Turns(60), begun: number[] = []
    let open = 0
    const job = async (): Promise<void> => { await turns.pace(); begun.push(performance.now()); expect(++open).toBe(1); await new Promise((next) => setTimeout(next, 20)); open-- }
    await Promise.all([turns.take(job), turns.take(async () => { await job(); await job() }), turns.take(job).catch(() => {})])
    expect(begun).toHaveLength(4)
    for (let i = 1; i < begun.length; i++) expect(begun[i]! - begun[i - 1]!).toBeGreaterThanOrEqual(process.platform === 'win32' ? 40 : 55)
  })
  it('goes on after a failure, and does not wait for ever', async () => {
    const turns = new Turns(0)
    await expect(turns.take(async () => { throw new Error('no') })).rejects.toThrow('no')
    let end = (): void => {}
    const long = turns.take(() => new Promise<void>((done) => { end = done }))
    let ran = false
    await expect(turns.take(async () => { ran = true }, 20)).rejects.toThrow('one thing at a time')
    end(); await long
    expect(await turns.take(async () => 'next', 1000)).toBe('next')
    expect(ran).toBe(false)
  })
})

describe('adding a paper', () => {
  const PDF = pdfOf([['Model predictive control'], ['Second page']])
  let folder = '', asked: string[] = []
  const files = (): string[] => readdirSync(join(folder, 'books'))
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'naqsh-papers-')); asked = []
    await ask('workspace:open', { folder })
    told.length = 0
  })
  afterAll(async () => { await ask('workspace:open', { folder: mkdtempSync(join(tmpdir(), 'naqsh-papers-end-')) }) })
  /** arXiv with one paper; body: what it sends for the PDF. */
  const serve = (id: string, title: string, body: () => Response = () => new Response(new Uint8Array(PDF), { headers: { 'content-type': 'application/pdf', 'content-length': String(PDF.length) } })): void => {
    web = async (url, init) => {
      asked.push(url)
      expect((init as { credentials?: string }).credentials).toBe('omit')
      return url.startsWith('https://export.arxiv.org/') ? atom(feed(entry(id, title, { authors: ['Michael Fink', 'B'] }))) : body()
    }
  }
  it('puts it into books/ under a name you can read, and opens it the next time', async () => {
    serve('2109.11986v2', 'Linear MPC: a "Tutorial"/Guide')
    await ask('papers:add', { id: '2109.11986' })
    expect(files()).toEqual(['Linear MPC a Tutorial Guide (Michael Fink, 2021).pdf'])
    expect(readFileSync(join(folder, 'books', files()[0]!)).equals(PDF)).toBe(true)
    expect(asked.at(-1)).toBe('https://arxiv.org/pdf/2109.11986v2')
    const [book] = await ask('books:list')
    expect(JSON.parse(readFileSync(join(folder, '.naqsh', 'papers.json'), 'utf8'))).toEqual({ '2109.11986': book!.id })
    expect(await ask('papers:here')).toEqual([{ id: '2109.11986', state: 'added' }])
    expect((await ask('papers:find', { query: '2109.11986v1' }))[0]).toMatchObject({ state: 'added' })
    await vi.waitFor(() => expect(told.filter((t) => t.name === 'papers:changed').at(-1)!.event).toEqual({ id: '2109.11986', state: 'added' }))
    const before = asked.length
    await ask('papers:add', { id: 'https://arxiv.org/abs/2109.11986v2' })
    expect(asked).toHaveLength(before)
    expect(told.findLast((t) => t.name === 'open:place')!.event).toEqual({ bookId: book!.id, page: 0 })
    expect(existsSync(join(folder, '.naqsh', 'papers', '2109.11986.part'))).toBe(false)
  }, 20_000)
  it('refuses what is not a PDF, not whole, or too large, and adds nothing', async () => {
    for (const [id, body, says] of [['2101.00011v1', () => new Response('<html>not ready</html>'.repeat(10)), 'not the paper'], ['2101.00012v1', () => new Response(new Uint8Array(PDF.subarray(0, 700))), 'damaged'], ['2101.00013v1', () => new Response('%PDF-', { headers: { 'content-length': '100000001' } }), 'larger']] as const) {
      serve(id, 'Bad', body)
      await expect(ask('papers:add', { id })).rejects.toThrow(says)
      expect(files()).toEqual([])
      expect(await ask('papers:here')).toEqual([])
    }
  }, 40_000)
  it('stops when you cancel, also before its turn', async () => {
    serve('2101.00021v1', 'Slow', () => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(PDF.subarray(0, 500))) } }), { headers: { 'content-length': String(PDF.length) } }))
    const first = ask('papers:add', { id: '2101.00021' })
    await vi.waitFor(async () => expect((await ask('papers:here'))[0]).toMatchObject({ id: '2101.00021', state: 'loading', progress: expect.any(Number) }), { timeout: 9000, interval: 50 })
    const second = ask('papers:add', { id: '2101.00022' })
    await vi.waitFor(async () => expect(await ask('papers:here')).toContainEqual({ id: '2101.00022', state: 'loading' }))
    await ask('papers:cancel', { id: '2101.00022' }); await second
    expect((await ask('papers:here')).map((p) => p.id)).toEqual(['2101.00021'])
    await ask('papers:cancel', { id: '2101.00021v1' }); await first
    expect(await ask('papers:here')).toEqual([])
    expect(files()).toEqual([])
    expect(asked.filter((url) => url.includes('/pdf/'))).toHaveLength(1)
  }, 30_000)
  it('does not believe a list that came with a project', async () => {
    mkdirSync(join(folder, '.naqsh', 'papers'), { recursive: true })
    for (const text of ['null', '[1]', '"x"', '{"2109.11986":{"a":1},"../../x":"y","2109.11987":"0123456789abcdef"}']) {
      writeFileSync(join(folder, '.naqsh', 'papers.json'), text)
      expect(await ask('papers:here'), text).toEqual([])
    }
    for (const id of ['../../x', '', 'https://evil.example/pdf/2109.11986', {} as string]) await expect(ask('papers:add', { id })).rejects.toThrow('not a paper on arXiv')
    expect(asked).toEqual([])
  })
  it('lets nothing pass but arXiv, encrypted', () => {
    const passes = (url: string): boolean => { let cancel: boolean | undefined; doors.papers!({ url }, (what) => { cancel = what.cancel }); expect(allowed(new URL(url))).toBe(!cancel); return !cancel }
    for (const url of ['https://arxiv.org/pdf/2109.11986v2', 'https://export.arxiv.org/api/query?x']) expect(passes(url), url).toBe(true)
    for (const url of ['http://arxiv.org/pdf/2109.11986v2', 'https://arxiv.org.evil.example/', 'https://evil.example/arxiv.org', 'https://arxiv.org:8443/', 'https://arxiv.org@evil.example/', 'https://static.arxiv.org/', 'file:///etc/passwd', 'ws://arxiv.org/', 'https://127.0.0.1/']) expect(passes(url), url).toBe(false)
  })
  it('makes names that fit on a disk', () => {
    const paper = { title: 'Zwölf Wörter über Regelung', authors: ['Ada Example', 'B'], year: 2020 }
    expect(fileTitle(paper)).toBe('Zwölf Wörter über Regelung (Ada Example, 2020)')
    expect(Buffer.byteLength(fileTitle({ title: '控制'.repeat(300), authors: ['名'.repeat(100)], year: 2020 }))).toBeLessThan(230)
    expect(fileTitle({ title: 'long words '.repeat(40), authors: [], year: 2020 })).toMatch(/long words long( words)? \(2020\)$/)
  })
})

describe('papers in an answer', () => {
  it('are linked only when they were found', () => {
    const known = [paperPage('2109.11986'), 'You wrote about arXiv 1706.03762 yourself']
    expect(checkPapers('See [A [good] one](naqsh://paper/2109.11986v2), [B](naqsh://paper/1706.03762) and [C](naqsh://paper/2101.99999) or [D](naqsh://paper/../x).', known)).toBe('See [A [good] one](naqsh://paper/2109.11986), [B](naqsh://paper/1706.03762) and C (not found) or D (not found).')
    expect(checkPapers('No [page](naqsh://book/a?page=1) is touched.', [])).toBe('No [page](naqsh://book/a?page=1) is touched.')
    expect(checkPapers('[A](naqsh://paper/2101.9999)', ['2101.99991'])).toBe('A (not found)') // a part of another number is not that paper
  })
  it('are recognised in a text and behind a link, however they are written', () => {
    expect(paperIds('See https://arxiv.org/abs/2109.11986v2, arXiv:1706.03762, hep-ex/0307015 and math.GT/0309136, not 12101.00001, 3.1415 or 2101.123456')).toEqual(['2109.11986', '1706.03762', 'hep-ex/0307015', 'math/0309136'])
    for (const link of ['naqsh://paper/2109.11986', 'https://arxiv.org/abs/2109.11986v1', 'https://www.arxiv.org/pdf/2109.11986.pdf', 'https://ARXIV.org//abs/2109%2E11986?x=1#y', 'https://doi.org/10.48550/arXiv.2109.11986', 'https://ar5iv.labs.arxiv.org/html/2109.11986']) expect(paperBehind(link), link).toBe('2109.11986')
    for (const link of ['naqsh://paper/x', 'https://arxiv.org/abs/', 'https://arxiv.org/abs/2109.11986/more']) expect(paperBehind(link), link).toBeNull()
    for (const link of ['https://arxiv.org/list/cs.RO/recent', 'https://arxiv.org.example.com/abs/2109.11986', 'https://doi.org/10.1000/1', 'naqsh://book/a?page=1', '']) expect(paperBehind(link), link).toBeUndefined()
  })
})
