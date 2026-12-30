// Reading books: words, headings, page numbers, PDF, EPUB and files that are broken.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decode } from '../src/main/library/both'
import { blocks, entities, readEpub } from '../src/main/library/epub'
import { sensibleAuthor, sensibleTitle, titleFromFile } from '../src/main/library/names'
import { linesOf, tables } from '../src/main/library/pdf'
import { offsetOfLabels, readBook } from '../src/main/library/read'
import { pageOffset, structure } from '../src/main/library/structure'
import { acronyms, stem, stems } from '../src/main/library/words'
import { epubOf, pdfFrom, pdfOf, zipOf } from './library-files'

const folder = mkdtempSync(join(tmpdir(), 'naqsh-read-'))
const file = (name: string, bytes: Buffer | string): string => { writeFileSync(join(folder, name), bytes); return join(folder, name) }
const FILLER = 'The closed loop is computed from the matrices of the plant and the text goes on for some lines.'

describe('words', () => {
  it('brings forms of a word together but keeps ideas apart', () => {
    for (const [a, b] of [['controllable', 'controllability'], ['estimator', 'estimation'], ['linearized', 'linearization'], ['poles', 'pole'], ['placing', 'placement'], ['observer', 'observation'], ['stable', 'stability']] as const) expect(stem(a), a).toBe(stem(b))
    for (const [a, b] of [['observer', 'observability'], ['stability', 'stabilizability'], ['state', 'static']] as const) expect(stem(a), a).not.toBe(stem(b))
  })
  it('knows other alphabets, accents and possessives', () => {
    expect(stems("Ackermann's ﬁnal café")).toEqual([stem('ackermann'), 'final', 'caf'])
    expect(stems('反馈控制 x2')).toEqual(['反', '馈', '控', '制', 'x', '2'])
    expect(stems('обратная связь')).toEqual(['обратная', 'связь'])
  })
  it('learns short names only when the letters fit', () => {
    expect(acronyms('the linear quadratic regulator (LQR) and Quality of Service (QoS), a cell (ATP) here')).toEqual([['lqr', 'linear quadratic regulator']])
    expect(acronyms('use of adenosine triphosphate (ATP)')).toEqual([])
  })
})

const CONTENTS = ['Contents', '1 Feedback', '1', '1.1 State Feedback', '2', '1.2 Eigenvalue Assignment', '3', '1.3 Exercises', '4', '2 Observation', '5', '2.1 State Observers', '6', '2.2 Kalman Filter', '7', '2.3 Exercises', '8',
  ...Array.from({ length: 7 }, (_, n) => `3.${n + 1} Extra Topic ${'abcdefg'[n]}`), ...Array.from({ length: 7 }, (_, n) => String(n + 9))].join('\n')
const BOOK = [
  CONTENTS,
  `LECTURE 1\nFeedback\n1.1 State Feedback\nThe input is replaced by u = -Kx. ${FILLER}`,
  `2 LECTURE 1\n${FILLER}\n1.2 Eigenvalue Assignment\nTheorem 1.4 (Eigenvalue assignment). A gain exists.`,
  `FEEDBACK\n3\nThe proof continues here. ${FILLER}\n1.3 Exercises\n1.1 (Robot). Use eigenvalue assignment.`,
  `4 LECTURE 1\n1.2 (Motor). Repeat eigenvalue assignment for a motor. ${FILLER}`,
  `LECTURE 2\nObservation\n2.1 State Observers\nA system that rebuilds the state is called an observer. ${FILLER}`,
]
describe('structure', () => {
  const { pages } = structure(BOOK)
  it('takes headings from the contents page, which itself teaches nothing', () => {
    expect(pages[0]).toMatchObject({ teach: '', heads: [] })
    expect(pages[1]!.heads).toContain('State Feedback')
    expect(pages[2]).toMatchObject({ heads: ['Eigenvalue Assignment'], names: ['Eigenvalue assignment'] })
  })
  it('remembers the section that began earlier', () => {
    expect(pages[3]).toMatchObject({ heads: [], section: 'Eigenvalue Assignment', age: 1 })
    expect(pages[3]!.chapter.toLowerCase()).toBe('feedback')
  })
  it('keeps exercises apart until the next chapter, but searchable', () => {
    expect(pages[3]!.teach).toContain('proof continu')
    expect(pages[3]!.teach).not.toContain('robot')
    expect(pages[3]!.rest).toContain('robot')
    expect(pages[4]!.teach).toBe('')
    expect(pages[5]!.heads).toContain('State Observers')
  })
  it('uses bookmarks, letter size and chapter lines cut in two', () => {
    expect(structure(['Some text without any heading.'.repeat(4), 'More of the same text here.'.repeat(4)], new Map([[2, ['Rate of Decay']]])).pages[1]).toMatchObject({ heads: ['Rate of Decay'], section: 'Rate of Decay' })
    const body = Array.from({ length: 30 }, () => ({ text: FILLER, size: 10 }))
    const big = structure([[{ text: 'Chapter', size: 20 }, { text: '3', size: 20 }, { text: 'Yeast and Bread', size: 20 }, ...body], [...body, { text: 'Rising', size: 14 }, ...body, { text: 'Exercises', size: 14 }, { text: 'Bake it.', size: 10 }]])
    expect(big.pages.map((p) => p.heads)).toEqual([['Yeast and Bread'], ['Rising']])
    expect(big.pages[1]!.rest).toContain('bak')
    expect(big.sections.map((s) => s.title)).toEqual(['Yeast and Bread', 'Rising', 'Exercises'])
  })
  it('does not take the letter sizes of a scan for headings', () => {
    const scan = Array.from({ length: 80 }, (_, i) => ({ text: i % 9 ? FILLER : `Noise number ${i} here`, size: i % 9 ? 10 : 12 + i / 8 }))
    expect(structure([scan, scan]).pages[1]!.heads).toEqual([])
  })
  it('survives empty pages', () => {
    expect(structure(['', '\n\n', 'Text.']).pages).toHaveLength(3)
    expect(structure([]).pages).toEqual([])
  })
})
describe('printed page numbers', () => {
  const pages = (count: number, print: (i: number) => string): string[] => Array.from({ length: count }, (_, i) => `${print(i)}\n${FILLER}\nIn 2019 it was so.`)
  it('finds the offset when most pages agree', () => {
    expect(pageOffset(pages(60, (i) => (i < 15 ? 'xv' : `Chapter ${i - 14}`)))).toBe(15)
    expect(pageOffset(pages(60, (i) => String(i + 1)))).toBe(0)
  })
  it('knows a chapter that was cut out of a book', () => expect(pageOffset(pages(12, (i) => String(i + 239)))).toBe(-238))
  it('says nothing when it does not know', () => {
    expect(pageOffset(pages(60, () => ''))).toBeNull()
    expect(pageOffset(pages(60, (i) => `7-${i}`))).toBeNull()
    expect(pageOffset([])).toBeNull()
  })
  it('uses page labels unless they only count', () => {
    expect(offsetOfLabels(['i', 'ii', '1', '2', '3', '4'])).toBe(2)
    expect(offsetOfLabels(['1', '2', '3'])).toBeNull()
    expect(offsetOfLabels(null)).toBeNull()
  })
})

describe('names of books', () => {
  it('reads file names', () => {
    expect(titleFromFile('/x/Linear_Systems (2).pdf')).toBe('Linear Systems')
    expect(titleFromFile('/x/deep-work.epub')).toBe('deep work')
  })
  it('does not trust what programs leave in a file', () => {
    expect(sensibleTitle('Microsoft Word - thesis final.doc', 'a.pdf', '')).toBeNull()
    expect(sensibleTitle('untitled', 'a.pdf', 'untitled')).toBeNull()
    expect(sensibleTitle('Some Other Book', 'Feedback.pdf', 'Feedback Systems')).toBeNull()
    expect(sensibleTitle('Feedback Systems', 'a.pdf', 'FEEDBACK\nSYSTEMS\nAn introduction')).toBe('Feedback Systems')
    expect(sensibleAuthor('Karl Åström', 'a.pdf', 'by Karl Astrom')).toBe('Karl Åström')
    expect(sensibleAuthor('Administrator', 'a.pdf', 'Administrator')).toBe('')
  })
})

describe('PDF', () => {
  const read = (path: string) => readBook(path, 'pdf', () => {})
  it('refuses a small file that claims ten million pages', async () => {
    const kids = (n: number) => `/Kids[${`${n} 0 R `.repeat(10)}]`
    const objects = ['<</Type/Catalog/Pages 2 0 R>>', ...Array.from({ length: 7 }, (_, i) => `<</Type/Pages/Count ${10 ** (7 - i)}${kids(i + 3)}>>`), '<</Type/Page/MediaBox[0 0 9 9]>>']
    await expect(read(file('many.pdf', pdfFrom(objects)))).rejects.toThrow('too many pages')
  })
  it('reads text, title, outline and headings', async () => {
    const book = await read(file('a.pdf', pdfOf([['# Yeast and Bread', FILLER, FILLER, FILLER, FILLER, FILLER, FILLER, FILLER, FILLER, FILLER, FILLER], ['Page two (with brackets)', FILLER, FILLER]], { title: 'Yeast and Bread', outline: [['Rising', 2]] })))
    expect(book).toMatchObject({ title: 'Yeast and Bread', pages: 2, readable: 2, sections: [{ title: 'Rising', page: 2, level: 1 }] })
    expect(book.rows[0]!.heads).toEqual(['Yeast and Bread'])
    expect(book.rows[1]!.text).toContain('Page two (with brackets)\nThe closed')
  })
  it('reads Chinese text that needs a table', async () => {
    for (const name of ['UniGB-UCS2-H.bcmap', 'Adobe-GB1-UCS2.bcmap']) tables.set(name, join(import.meta.dirname, '../node_modules/pdfjs-dist/cmaps', name))
    expect((await read(file('cn.pdf', pdfOf([['反馈控制系统']], { chinese: true })))).rows[0]!.text).toContain('反馈控制系统')
  })
  it('explains files it cannot read', async () => {
    await expect(read(file('html.pdf', '<html>'))).rejects.toThrow('not a PDF')
    await expect(read(file('empty.pdf', ''))).rejects.toThrow('not a PDF')
    await expect(read(file('cut.pdf', '%PDF-1.4\nnothing'))).rejects.toThrow('damaged')
  })
  it('puts lines together and moves a running head that was written last to the top', () => {
    const item = (str: string, x: number, y: number, width: number, height = 10) => ({ str, transform: [height, 0, 0, height, x, y], width, height, hasEOL: false })
    expect(linesOf([item('The gain', 50, 700, 40), item('K', 94, 700, 6), item('r', 100, 698, 3, 7), item('is large.', 107, 700, 40), item('Next line', 50, 688, 50), item('Third', 50, 676, 50), item('CHAPTER 2', 50, 760, 50), item('17', 500, 760, 10)]).map((l) => l.text))
      .toEqual(['CHAPTER 2', '17', 'The gain Kr is large.', 'Next line', 'Third'])
  })
})

describe('EPUB', () => {
  it('follows the spine and keeps chapters, exercises and entities apart', () => {
    const book = readEpub(epubOf([
      `<h1>Yeast</h1><p>Yeast is a <b>living</b>&nbsp;thing &lt;b&gt; caf&eacute; &#x201c;ok&#8221;.</p><h2>Rising</h2><p>${FILLER}</p><script>alert(1)</script>`,
      '<h2>Exercises</h2><p>Bake a loaf.</p><h1>Flour</h1><p>Flour holds gluten.</p>',
    ]))
    expect(book).toMatchObject({ title: 'Bread & Science', author: 'Ada Example', count: 2 })
    expect(book.sections).toEqual([{ title: 'Part 1', page: 1, level: 1 }, { title: 'Part 2', page: 2, level: 1 }])
    expect(book.pages.map((p) => [p.page, p.part, p.heads, p.chapter])).toEqual([[1, 0, ['Yeast'], 'Yeast'], [1, 1, ['Rising'], 'Yeast'], [2, 0, [], 'Yeast'], [2, 1, ['Flour'], 'Flour']])
    expect(book.pages[0]!.text).toBe('Yeast\nYeast is a living thing <b> café “ok”.')
    expect(book.pages[2]).toMatchObject({ teach: '', rest: 'exerciz bak a loaf' })
    expect(JSON.stringify(book)).not.toMatch(/alert|Not text/)
  })
  it('counts sections like the reader: unusual pages count, unknown ones do not', () => {
    const opf = '<package><metadata/><manifest><item id="a" href="a.xhtml"/><item id="gone" href="gone.xhtml"/><item id="c" href="c.xhtml"/><item id="n" href="toc.ncx" media-type="application/x-dtbncx+xml"/></manifest><spine toc="n"><itemref idref="a" linear="no"/><itemref idref="nobody"/><itemref idref="gone"/><itemref idref="c"/></spine></package>'
    const book = readEpub(epubOf([], { 'OEBPS/book.opf': opf, 'OEBPS/a.xhtml': '<p>one</p>', 'OEBPS/c.xhtml': '<p>three</p>',
      'OEBPS/toc.ncx': '<ncx><navMap><navPoint><navLabel><text>Top</text></navLabel><content src="a.xhtml"/><navPoint><navLabel><text>Deep</text></navLabel><content src="c.xhtml#x"/></navPoint></navPoint></navMap></ncx>' }))
    expect(book.count).toBe(3)
    expect(book.pages.map((p) => [p.page, p.text])).toEqual([[1, 'one'], [2, ''], [3, 'three']])
    expect(book.sections).toEqual([{ title: 'Top', page: 1, level: 1 }, { title: 'Deep', page: 3, level: 2 }])
  })
  it('cuts long sections into parts at paragraphs', () => {
    const { pages } = readEpub(epubOf([`<h1>Long</h1>${`<p>${FILLER}</p>`.repeat(120)}`]))
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.every((p) => p.page === 1 && p.text.length <= 5000 && p.section === 'Long')).toBe(true)
  })
  it('says what is wrong with broken, protected and strange files', () => {
    const good = epubOf(['<p>text</p>'])
    expect(() => readEpub(Buffer.from('hello'))).toThrow('damaged')
    expect(() => readEpub(good.subarray(0, good.length - 60))).toThrow('damaged')
    expect(() => readEpub(zipOf({ 'a.txt': 'x' }))).toThrow('damaged')
    expect(() => readEpub(epubOf(['<p>text</p>'], { 'META-INF/encryption.xml': '<encryption><EncryptedData><CipherData><CipherReference URI="OEBPS/text/page%201.xhtml"/></CipherData></EncryptedData></encryption>' }))).toThrow('protected')
    expect(readEpub(epubOf(['<p>text</p>'], { 'META-INF/encryption.xml': '<encryption><CipherReference URI="OEBPS/font.otf"/></encryption>' })).count).toBe(1)
  })
  it('is quick and calm with hostile markup', () => {
    const start = Date.now()
    blocks('<'.repeat(300_000)); blocks(`<p ${'a'.repeat(500_000)}`); blocks('<p a="'.repeat(100_000)); blocks('<div>'.repeat(200_000)); blocks('<!--'.repeat(100_000)); blocks('<!>'.repeat(1_000_000)); blocks(`<a ${'b'.repeat(7900)}>`.repeat(300))
    expect(entities('&#0;&#xD800;&#x110000;&constructor;&__proto__;')).toBe('   &constructor;&__proto__;')
    expect(Date.now() - start).toBeLessThan(3000)
  })
  it('cuts a paragraph that is as long as a book', () => {
    const { pages } = readEpub(epubOf([`<h1>Log</h1><p>${'one two three '.repeat(20_000)}</p><p>${'x'.repeat(50_000)}</p>`]))
    expect(Math.max(...pages.map((p) => p.text.length))).toBeLessThanOrEqual(20_000)
    expect(pages.map((p) => p.text).join(' ').match(/one two three/g)).toHaveLength(20_000)
  })
  it('refuses a book of more pages than any book has', () => {
    const opf = `<package><manifest><item id="a" href="a.xhtml"/></manifest><spine>${'<itemref idref="a"/>'.repeat(50_001)}</spine></package>`
    expect(() => readEpub(epubOf([], { 'OEBPS/book.opf': opf, 'OEBPS/a.xhtml': '<p>x</p>' }))).toThrow('too many pages')
  })
  it('reads old encodings', () => {
    expect(decode(Buffer.from('<?xml version="1.0" encoding="iso-8859-1"?><p>caf\xe9</p>', 'latin1'))).toContain('café')
    expect(decode(Buffer.from('\ufeff<p>café</p>', 'utf16le'))).toContain('café')
    expect(decode(Buffer.from('<?xml version="1.0" encoding="made-up"?><p>café</p>'))).toContain('café')
  })
  it('stops an archive that unpacks to far too much', () => {
    const bomb = 'x'.repeat(60_000_000)
    expect(() => readEpub(epubOf([], { 'OEBPS/book.opf': '<package><manifest><item id="a" href="a.xhtml"/></manifest><spine><itemref idref="a"/></spine></package>', 'OEBPS/a.xhtml': bomb }))).toThrow('damaged')
  })
  it('reads from a file too', async () => {
    const path = file('b.epub', epubOf([`<p>${FILLER}</p>`]))
    expect(await readBook(path, 'epub', () => {})).toMatchObject({ pages: 1, readable: 1, offset: null, title: 'Bread & Science' })
    expect(readFileSync(path).length).toBeGreaterThan(0)
  })
})
