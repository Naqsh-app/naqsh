// EPUB to text. Our own small reader: zip, package file, XHTML to plain text. It runs nothing and loads nothing.
// Sections follow the spine: section 1 is the first <itemref>, also when it is
// not linear or empty. Only an <itemref> without a file in the manifest is not counted. The reader counts the same way.
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import type { Section } from '@shared/api'
import { decode, MOST_PAGES, TOO_MANY } from './both'
import { Unreadable } from './names'
import { isSide, type PageText, type Structure } from './structure'
import { acronyms, squash, stems } from './words'
import { Zip } from './zip'

export interface EpubText extends Structure { title: string; author: string; count: number }

// ---------- XML and XHTML, as a list of tags and texts ----------
export interface Tag { kind: 'open' | 'close' | 'text'; name: string; attrs: Record<string, string>; text: string; empty: boolean }

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '', ensp: ' ', emsp: ' ', thinsp: ' ', zwj: '', zwnj: '',
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„', laquo: '«', raquo: '»', hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®',
  trade: '™', deg: '°', plusmn: '±', times: '×', divide: '÷', minus: '−', frac12: '½', frac14: '¼', frac34: '¾', sup2: '²', sup3: '³', micro: 'µ', para: '¶', sect: '§', euro: '€',
  pound: '£', yen: '¥', cent: '¢', szlig: 'ß', aelig: 'æ', AElig: 'Æ', oslash: 'ø', Oslash: 'Ø', eth: 'ð', thorn: 'þ', oelig: 'œ', OElig: 'Œ', infin: '∞', part: '∂', nabla: '∇',
  sum: '∑', prod: '∏', int: '∫', radic: '√', asymp: '≈', ne: '≠', equiv: '≡', le: '≤', ge: '≥', isin: '∈', notin: '∉', cap: '∩', cup: '∪', sub: '⊂', sup: '⊃', forall: '∀',
  exist: '∃', empty: '∅', rarr: '→', larr: '←', uarr: '↑', darr: '↓', harr: '↔', rArr: '⇒', hArr: '⇔', prime: '′', Prime: '″', lowast: '∗', sdot: '⋅', iexcl: '¡', iquest: '¿',
  ordf: 'ª', ordm: 'º', dagger: '†', Dagger: '‡', permil: '‰', thetasym: 'ϑ', piv: 'ϖ', sigmaf: 'ς' }
'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho  sigma tau upsilon phi chi psi omega'.split(' ').forEach((name, i) => {
  if (!name) return
  NAMED[name] = String.fromCharCode(0x3b1 + i); NAMED[name[0]!.toUpperCase() + name.slice(1)] = String.fromCharCode(0x391 + i)
})
const MARKS: Record<string, string> = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030a', cedil: '\u0327', caron: '\u030c' }
export function entities(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z][a-z0-9]{1,15}));/gi, (all, hex?: string, dec?: string, name?: string) => {
    if (name) {
      if (Object.hasOwn(NAMED, name)) return NAMED[name]!
      const accent = /^([a-z])(grave|acute|circ|tilde|uml|ring|cedil|caron)$/i.exec(name)
      return accent ? (accent[1]! + MARKS[accent[2]!]!).normalize('NFC') : all
    }
    const code = hex ? parseInt(hex, 16) : Number(dec)
    return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' '
  })
}
/** Splits markup into tags and texts. Goes forward only, so no input can make it slow. */
export function* tags(source: string): Generator<Tag> {
  let at = 0
  while (at < source.length) {
    const open = source.indexOf('<', at)
    if (open < 0) { yield { kind: 'text', name: '', attrs: {}, text: entities(source.slice(at)), empty: false }; return }
    if (open > at) yield { kind: 'text', name: '', attrs: {}, text: entities(source.slice(at, open)), empty: false }
    const skip = (end: string): number => { const to = source.indexOf(end, open); return to < 0 ? source.length : to + end.length }
    if (source.startsWith('<!--', open)) { at = skip('-->'); continue }
    if (source.startsWith('<![CDATA[', open)) { at = skip(']]>'); yield { kind: 'text', name: '', attrs: {}, text: source.slice(open + 9, Math.max(open + 9, at - 3)), empty: false }; continue }
    if (source.startsWith('<?', open)) { at = skip('?>'); continue }
    if (source.startsWith('<!', open)) { // a doctype may hold entity declarations in [ ]; they are never used
      const close = source.indexOf('>', open); const bracket = source.slice(open, close).indexOf('[') // looks only as far as the tag goes
      at = bracket > 0 ? (source.indexOf(']>', open) + 1 || source.length) + 1 : skip('>')
      continue
    }
    let end = open + 1
    let quote = ''
    for (; end < source.length; end++) {
      const c = source[end]!
      if (quote) { if (c === quote) quote = '' } else if (c === '"' || c === "'") quote = c
      else if (c === '>') break
    }
    const inner = source.slice(open + 1, end)
    at = end + 1
    const name = /^\/?\s*([^\s/>]+)/.exec(inner)?.[1]?.toLowerCase() ?? ''
    if (!name) continue
    if (inner[0] === '/') { yield { kind: 'close', name, attrs: {}, text: '', empty: false }; continue }
    const attrs: Record<string, string> = {}
    for (const m of inner.slice(name.length, 8000).matchAll(/(?<![^\s=/"'])([^\s=/"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[m[1]!.toLowerCase()] = entities(m[2] ?? m[3] ?? '')
    yield { kind: 'open', name, attrs, text: '', empty: inner.endsWith('/') }
  }
}
const local = (name: string): string => name.slice(name.indexOf(':') + 1)

const BLOCKS = new Set('p div section article aside header footer main nav h1 h2 h3 h4 h5 h6 ul ol li dl dt dd table caption tr figure figcaption blockquote pre hr br body address details summary'.split(' '))
const SILENT = new Set(['script', 'style', 'head', 'template', 'svg', 'annotation', 'annotation-xml', 'rp', 'rt', 'iframe', 'object', 'audio', 'video'])
const VOID = new Set(['br', 'hr', 'img', 'input', 'link', 'meta', 'col', 'area', 'base', 'wbr', 'source', 'embed'])
export interface Block { text: string; heading: number; side: boolean } // heading: 0, or 1..6
/** The text of an XHTML page, one block for each paragraph, heading, list item or table row. */
export function blocks(xhtml: string): Block[] {
  const out: Block[] = []
  let text = ''; let heading = 0; let side = 0
  const silent: string[] = []; const sides: { name: string; depth: number }[] = []
  let depth = 0; let pre = 0
  const flush = (): void => {
    const done = pre ? text.replace(/[^\S\n]+$/gm, '').replace(/^\n+|\n+$/g, '') : text.replace(/\s+/g, ' ').trim()
    if (done.trim()) out.push({ text: done, heading, side: side > 0 })
    text = ''
  }
  for (const tag of tags(xhtml)) {
    if (tag.kind === 'text') { if (!silent.length) text += tag.text; continue }
    const name = local(tag.name)
    const single = tag.empty || VOID.has(name)
    if (silent.length) {
      if (tag.kind === 'open' && name === silent.at(-1) && !single) silent.push(name)
      else if (tag.kind === 'close' && name === silent.at(-1)) silent.pop()
      continue
    }
    if (tag.kind === 'open' && SILENT.has(name)) { if (!single) silent.push(name); continue }
    if (BLOCKS.has(name)) flush()
    else if (name === 'td' || name === 'th') text += ' '
    if (tag.kind === 'open') {
      if (single) continue
      depth++
      const kind = `${tag.attrs['epub:type'] ?? ''} ${tag.attrs['role'] ?? ''}`
      if (/\b(?:toc|landmarks|page-list|index|bibliography|footnotes?|endnotes?|rearnotes?|doc-(?:toc|index|bibliography|endnotes|footnote))\b/.test(kind) && !/noteref/.test(kind)) { sides.push({ name, depth }); side++ }
      if (name === 'pre') pre++
      if (/^h[1-6]$/.test(name)) heading = Number(name[1])
    } else {
      if (sides.length && sides.at(-1)!.name === name && depth <= sides.at(-1)!.depth) { sides.pop(); side-- }
      depth = Math.max(0, depth - 1)
      if (name === 'pre') pre = Math.max(0, pre - 1)
      if (/^h[1-6]$/.test(name)) heading = 0
    }
  }
  flush()
  return out
}

// ---------- the package ----------
export const resolveHref = (base: string, href: string): string => {
  const path = href.split('#')[0]!.split('?')[0]!
  let decoded = path
  try { decoded = decodeURIComponent(path) } catch { /* used as it is written */ }
  return posix.normalize(posix.join(posix.dirname(base), decoded)).replace(/^(?:\.\.\/)+/, '').replace(/^\//, '')
}
const PIECE = 5000 // characters in one part of a section, at most (a longer paragraph stays whole)
const LONG = 20_000 // but not one as long as this. Each search looks through the whole part, and the app waits for it
function cut(block: Block): Block[] {
  const pieces: Block[] = []
  for (let at = 0; at < block.text.length;) {
    const end = at + LONG >= block.text.length ? block.text.length : block.text.lastIndexOf(' ', at + LONG) > at ? block.text.lastIndexOf(' ', at + LONG) + 1 : at + LONG
    pieces.push({ ...block, heading: 0, text: block.text.slice(at, end).trim() })
    at = end
  }
  return pieces
}
export function readEpub(input: string | Buffer, progress: (done: number, of: number) => void = () => {}): EpubText {
  let zip: Zip
  try { zip = new Zip(typeof input === 'string' ? readFileSync(input) : input) } catch { throw new Unreadable('This EPUB is damaged or not complete.') }
  const read = (name: string): string | null => { const bytes = zip.read(name); return bytes && decode(bytes) }
  const container = read('META-INF/container.xml')
  let root = ''
  for (const tag of tags(container ?? '')) if (tag.kind === 'open' && local(tag.name) === 'rootfile' && !root) root = resolveHref('x', tag.attrs['full-path'] ?? '')
  root ||= zip.names.find((n) => n.toLowerCase().endsWith('.opf')) ?? ''
  const opf = root && read(root)
  if (!opf) throw new Unreadable('This EPUB is damaged or not complete.')

  const manifest = new Map<string, { href: string; nav: boolean; type: string }>()
  const spine: string[] = []
  let ncx = ''; let title = ''; let author = ''; let inside = ''
  for (const tag of tags(opf)) {
    const name = local(tag.name)
    if (tag.kind === 'open') {
      inside = tag.empty ? '' : name
      if (name === 'item') manifest.set(tag.attrs.id ?? '', { href: resolveHref(root, tag.attrs.href ?? ''), nav: /\bnav\b/.test(tag.attrs.properties ?? ''), type: tag.attrs['media-type'] ?? '' })
      else if (name === 'itemref') spine.push(tag.attrs.idref ?? '')
      else if (name === 'spine') ncx = tag.attrs.toc ?? ''
    } else if (tag.kind === 'close') inside = ''
    else if (inside === 'title' && !title) title = tag.text.replace(/\s+/g, ' ').trim()
    else if (inside === 'creator' && tag.text.trim()) author += (author ? ', ' : '') + tag.text.replace(/\s+/g, ' ').trim()
  }
  const files = spine.flatMap((id) => manifest.get(id)?.href ?? [])
  if (!files.length) throw new Unreadable('This EPUB has no pages.')
  if (files.length > MOST_PAGES) throw new Unreadable(TOO_MANY)
  // encryption.xml also lists fonts that are only scrambled, so look at the pages themselves.
  const locked = new Set<string>()
  for (const tag of tags(read('META-INF/encryption.xml') ?? '')) if (tag.kind === 'open' && local(tag.name) === 'cipherreference') locked.add(resolveHref('x', tag.attrs.uri ?? ''))
  if (files.filter((f) => locked.has(f)).length > files.length / 2) throw new Unreadable('This EPUB is protected (DRM), so only the shop’s own program can open it.')

  const page = new Map<string, number>()
  files.forEach((file, i) => { if (!page.has(file)) page.set(file, i + 1) })
  const nav = [...manifest.values()].find((m) => m.nav)?.href ?? ''
  const ncxFile = manifest.get(ncx)?.href ?? [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml')?.href ?? ''
  let toc = nav ? fromNav(read(nav) ?? '', nav, page) : []
  if (!toc.length && ncxFile) toc = fromNcx(read(ncxFile) ?? '', ncxFile, page)

  const byPage = new Map<number, Section[]>()
  for (const s of toc) byPage.set(s.page, [...(byPage.get(s.page) ?? []), s])
  const pages: PageText[] = []; const headings: Section[] = []; const known: [string, string][] = []
  let chapter = ''; let missing = 0
  files.forEach((file, index) => {
    const number = index + 1
    const source = locked.has(file) ? null : read(file)
    if (source === null) missing++
    const inToc = new Map((byPage.get(number) ?? []).map((s) => [squash(s.title), s.level]))
    const list = blocks(source ?? '').flatMap((b) => (b.text.length > LONG ? cut(b) : b)).map((b) => ({ ...b, heading: b.heading || (b.text.length < 100 ? inToc.get(squash(b.text)) ?? 0 : 0) }))
    let current: PageText | null = null; let words: string[] = []
    let section = ''; let age = 0; let teaching = file !== nav; let sideLevel = 0; let part = 0
    const start = (): PageText => { current = { page: number, part: part++, text: '', heads: [], names: [], chapter, section: teaching ? section : '', age, teach: '', rest: '' }; pages.push(current); return current }
    const finish = (): void => {
      if (!current) return
      current.chapter = chapter
      const all = stems(words.join('\n')).join(' ')
      if (teaching) current.teach = all; else { current.rest = all; current.heads = []; current.section = '' }
      known.push(...acronyms(words.join(' ')))
      current = null; words = []
    }
    let hasText = false
    for (const block of list) {
      if (block.heading) {
        if (hasText) { finish(); hasText = false }
        headings.push({ title: block.text.slice(0, 200), page: number, level: block.heading })
        const side = isSide(block.text)
        if (side) { finish(); teaching = false; sideLevel = block.heading } else if (!teaching && file !== nav && (!sideLevel || block.heading <= sideLevel)) { finish(); teaching = true; sideLevel = 0 }
        if (teaching && (block.heading === 1 || !chapter)) chapter = block.text
        section = block.text; age = 0
      } else if (block.side && teaching) { // an index, a list of notes
        if (words.length) finish()
        teaching = false; sideLevel = 0
      } else if (!block.side && !teaching && !sideLevel && file !== nav) { finish(); teaching = true }
      if (current && !block.heading && (current as PageText).text.length + block.text.length > PIECE) { finish(); age++ }
      const row = current ?? start()
      row.text += (row.text ? '\n' : '') + block.text
      words.push(block.text)
      if (block.heading && teaching) row.heads.push(block.text)
      if (!block.heading) hasText = true
    }
    finish()
    if (!list.length) pages.push({ page: number, part: 0, text: '', heads: [], names: [], chapter: '', section: '', age: 0, teach: '', rest: '' })
    progress(number, files.length)
  })
  if (missing === files.length) throw new Unreadable('This EPUB is damaged or not complete.')
  return { pages, sections: toc.length ? toc : headings.filter((h) => h.level <= 3), acronyms: known, title, author, count: files.length }
}

function fromNav(source: string, file: string, page: Map<string, number>): Section[] {
  const out: Section[] = []
  let inToc = false; let level = 0; let href: string | null = null; let label = ''
  for (const tag of tags(source)) {
    const name = local(tag.name)
    if (name === 'nav') { inToc = tag.kind === 'open' && /\btoc\b/.test(tag.attrs['epub:type'] ?? tag.attrs.role ?? 'toc'); level = 0; continue }
    if (!inToc) continue
    if (name === 'ol') level += tag.kind === 'open' ? 1 : -1
    else if (name === 'a' && tag.kind === 'open') { href = tag.attrs.href ?? ''; label = '' }
    else if (name === 'a' && href !== null) {
      const to = page.get(resolveHref(file, href)) ?? (href.startsWith('#') ? page.get(file) : undefined)
      if (to && label.trim()) out.push({ title: label.replace(/\s+/g, ' ').trim(), page: to, level: Math.max(1, level) })
      href = null
    } else if (tag.kind === 'text' && href !== null) label += tag.text
  }
  return out
}
function fromNcx(source: string, file: string, page: Map<string, number>): Section[] {
  const out: Section[] = []
  let level = 0; let label = ''; let inLabel = false; let inMap = false
  for (const tag of tags(source)) {
    const name = local(tag.name)
    if (name === 'navmap') inMap = tag.kind === 'open'
    if (!inMap) continue
    if (name === 'navpoint') { level += tag.kind === 'open' ? 1 : -1; if (tag.kind === 'open') label = '' }
    else if (name === 'navlabel') inLabel = tag.kind === 'open'
    else if (tag.kind === 'text' && inLabel) label += tag.text
    else if (name === 'content' && tag.kind === 'open') {
      const to = page.get(resolveHref(file, tag.attrs.src ?? ''))
      if (to && label.trim()) out.push({ title: label.replace(/\s+/g, ' ').trim(), page: to, level: Math.max(1, level) })
    }
  }
  return out
}
