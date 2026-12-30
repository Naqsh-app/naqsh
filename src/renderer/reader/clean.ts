// A book is somebody else's HTML. It is shown in a frame that may not run scripts, under a policy that allows nothing from
// outside the book, and here everything that would only bounce off those two is taken out before the browser sees it.
const POLICY = "default-src 'none'; img-src blob: data:; media-src blob: data:; font-src blob: data:; style-src 'unsafe-inline'"
const HTML = 'http://www.w3.org/1999/xhtml'
const CLOBBER = new Set(['body', 'head', 'documentElement', 'title', 'forms', 'images', 'links', 'scripts', 'anchors', 'applets', 'embeds', 'plugins', 'styleSheets', 'implementation', 'URL', 'cookie', 'domain', 'referrer', 'readyState', 'characterSet', 'contentType', 'lastModified', 'compatMode', 'designMode', 'dir', 'hidden', 'visibilityState', 'elements', 'all', 'children', 'firstChild', 'lastChild', 'childNodes'])
const GONE = 'script, iframe, frame, frameset, object, embed, applet, base, meta[http-equiv], link:not([rel~="stylesheet"]), portal, template'
const LOADS = ['src', 'poster', 'data', 'background', 'href', 'xlink:href', 'action', 'formaction']
const own = (url: string): boolean => /^\s*(blob:|data:(image|font|audio|video)\/|#)/i.test(url)

// Written so that every sign is looked at once: a pattern that tries again and again can stop the window on a long row of spaces.
const URLS = /url\((?=(\s*))\1(?:"([^"\n]*)"\s*|'([^'\n]*)'\s*|([^"'()]*))\)/gi
const cleanStyle = (css: string): string => css
  .replace(/@import[^;]*(;|$)/gi, '')
  .replace(URLS, (whole, _, a?: string, b?: string, c?: string) => (own(a ?? b ?? c ?? '') ? whole : 'none'))
  .replace(/<\/style/gi, '')

/** Style sheets of the book are blobs, which the app's policy does not load. Their text is put into the page, with what they import. */
async function sheet(url: string, depth = 0): Promise<string> {
  if (!url.startsWith('blob:') || depth > 4) return ''
  const css = await fetch(url).then((r) => r.text()).catch(() => '')
  return (await imports(css, depth)) + cleanStyle(css)
}
async function imports(css: string, depth: number): Promise<string> {
  const urls = [...css.matchAll(/@import\s+(?:url\(\s*)?["']?(blob:[^"')\s;]+)/gi)].map((m) => m[1]!)
  return (await Promise.all(urls.map((url) => sheet(url, depth + 1)))).join('\n')
}

const DEEP = 400 // levels. HTML stops at 512, XML does not, and a page thousands of levels deep crashes the window
function flatten(root: Element): void {
  let depth = 0
  for (let el: Element | null = root; el;) {
    if (depth === DEEP) el.textContent = el.textContent
    if (el.firstElementChild) { el = el.firstElementChild; depth++; continue }
    while (el && !el.nextElementSibling) { el = el === root ? null : el.parentElement; depth-- }
    el = el?.nextElementSibling ?? null
  }
}
/** How large a lone picture is. The view of fixed pages asks for it. */
function sizeOf(root: Element): string {
  const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).slice(2) ?? []
  const [width, height] = [box[0] ?? root.getAttribute('width'), box[1] ?? root.getAttribute('height')].map((n) => parseFloat(n ?? ''))
  return width! > 0 && height! > 0 ? `<meta name="viewport" content="width=${width},height=${height}"/>` : ''
}
// A page can be made to cost the window minutes: hundreds of thousands of tags, or an SVG <use> that copies ten things into ten
// things twelve times over. Before the browser sees it, a page like that is made small.
const MANY_TAGS = 40_000, HUGE = 2_000_000, MOST_USES = 20_000, ONE_USE = 500
function tagCount(markup: string): number {
  let n = 0
  for (let i = markup.indexOf('<'); i >= 0; i = markup.indexOf('<', i + 1)) {
    const c = markup.charCodeAt(i + 1)
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 33 || c === 47 || c === 63) n++
  }
  return n
}
// Shown as plain text, a page may be much longer. Only one that nobody could read in a week is cut, and then it says so.
const MOST_LETTERS = 3_000_000, MOST_LINES = 60_000
const SILENT = new Set(['script', 'style', 'template', 'head', 'annotation', 'annotation-xml'])
const INLINE = new Set(['a', 'abbr', 'acronym', 'b', 'bdi', 'bdo', 'big', 'cite', 'code', 'del', 'dfn', 'em', 'font', 'i', 'img', 'ins', 'kbd', 'label', 'mark', 'q', 'rp', 'rt', 'ruby', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'tspan', 'tt', 'u', 'var', 'wbr'])
// Side by side, with a space between: cells of a table, and the parts of a formula.
const BESIDE = new Set(['td', 'th', 'math', 'semantics', 'annotation', 'annotation-xml', 'mrow', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mspace', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mover', 'munder', 'munderover', 'mfenced', 'mstyle', 'mpadded', 'mphantom', 'menclose', 'mtable', 'mtr', 'mtd', 'mmultiscripts'])
const ENDS = /["'>]/g
const SIGNS = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '' }))
/** The words of a page: a line for each paragraph, and \v for a line that only goes on below. In one pass: what is searched for and
 *  not there is not searched for again. "known" gives the sign for a name such as &eacute;. */
export function wordsOf(markup: string, known: (name: string) => string = (name) => name): string {
  const parts: string[] = [], missing = new Set<string>()
  let lost = false
  let kept = 0 // inside <pre>, where spaces and line ends count
  const find = (what: string, at: number): number => {
    if (missing.has(what)) return -1
    const search = new RegExp(what, 'gi'); search.lastIndex = at
    const hit = search.exec(markup)
    if (!hit) { missing.add(what); return -1 }
    return hit.index
  }
  /** Where a tag ends. A > between quotes does not end it. */
  const endOf = (open: number): number => {
    for (let at = open; !lost;) {
      ENDS.lastIndex = at
      const hit = ENDS.exec(markup)
      if (hit?.[0] === '>') return hit.index
      const close = hit ? markup.indexOf(hit[0], hit.index + 1) : -1
      if (close < 0) lost = true // quotes that do not match, up to the end of the page: from here on they mean nothing
      at = close + 1
    }
    return markup.indexOf('>', open)
  }
  const add = (words: string): void => { parts.push(kept ? words.replace(/\r\n?|\n/g, '\v') : words.replace(/\s+/g, ' ')) }
  for (let i = 0; i < markup.length;) {
    const open = markup.indexOf('<', i)
    if (open < 0) { add(markup.slice(i)); break }
    add(markup.slice(i, open))
    if (markup.startsWith('<!--', open)) { const end = find('-->', open + 4); i = end < 0 ? open + 4 : end + 3; continue }
    if (markup.startsWith('<![CDATA[', open)) {
      const end = find('\\]\\]>', open + 9)
      if (end < 0) { i = open + 9; continue }
      add(markup.slice(open + 9, end).replaceAll('&', '&amp;')); i = end + 3; continue
    }
    const tag = /^<(\/?)([a-z][\w:.-]{0,60})/i.exec(markup.slice(open, open + 64))
    if (!tag && !/[!?/]/.test(markup[open + 1] ?? '')) { parts.push('<'); i = open + 1; continue } // a sign, as in 1 < 2
    const end = tag ? endOf(open) : markup.indexOf('>', open)
    if (end < 0) break
    i = end + 1
    const name = (tag?.[2] ?? '').toLowerCase().replace(/^(m|mml|svg):/, ''), alone = markup[end - 1] === '/'
    if (!tag?.[1] && SILENT.has(name) && !alone) { const close = find('</' + tag![2] + '[\\s>]', i); if (close >= 0) i = close }
    if (name === 'br') parts.push('\v')
    else if (name === 'pre' && !alone) { if (tag![1]) { kept = Math.max(0, kept - 1); parts.push('\n') } else { parts.push('\n\v'); kept++ } }
    else parts.push(INLINE.has(name) || !tag ? '' : BESIDE.has(name) ? ' ' : '\n')
  }
  return parts.join('').replace(/ {0,9}\n[ \n]*/g, '\n').replace(/^[ \n]+/, '').replace(/(^|\n)\v/g, '$1').trimEnd()
    .replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,30});/gi, (all, name: string) => {
      if (name[0] !== '#') return SIGNS.get(name) ?? known(all)
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return code >= 32 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' '
    })
}
/** A page that is too heavy to lay out, as text. It can still be read, searched and cited. */
function textPage(markup: string): Document {
  // The browser knows the names of all other signs, such as &eacute;.
  const names = new Map<string, string>()
  const all = wordsOf(markup, (name) => {
    let sign = names.get(name)
    if (sign === undefined && names.size < 3000) names.set(name, sign = new DOMParser().parseFromString(name, 'text/html').body.textContent ?? name)
    return sign ?? name
  })
  let text = all.slice(0, MOST_LETTERS)
  let lines = 0
  text = text.replace(/[\n\v]/g, (end) => (++lines > MOST_LINES ? ' ' : end))
  const doc = new DOMParser().parseFromString('<html xmlns="' + HTML + '"><head><style>body { margin: 0; padding: 1em } pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; unicode-bidi: plaintext; text-align: start; margin: 0 }</style></head><body/></html>', 'application/xhtml+xml')
  const add = (name: string, words: string): void => { const el = doc.createElementNS(HTML, name); el.textContent = words.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''); doc.documentElement.lastElementChild!.append(el) }
  const cut = all.length > text.length
  add('p', 'This part of the book is very heavy, so NAQSH shows its text without pictures and layout. Formulas and tables may look wrong.' + (cut ? ' It is too long to show all of it: the end is missing here.' : ''))
  // In pieces, so that the browser never has to break millions of letters into lines at once.
  for (let from = 0; from < text.length;) {
    let to = Math.min(text.length, from + 20_000)
    if (to < text.length) { const line = text.lastIndexOf('\n', to), space = text.lastIndexOf(' ', to); to = line > from ? line + 1 : space > from ? space + 1 : to }
    add('pre', text.slice(from, to).replace(/\n$/, '').replaceAll('\n', '\n\n').replaceAll('\v', '\n'))
    from = to
  }
  if (cut) add('p', 'The rest of this part is not shown. The file itself is complete: another reader can open it.')
  return doc
}
/** An SVG <use> can copy what it names, and that again, without end. One that would draw more than its share is dropped. */
function tameUses(doc: Document): void {
  const uses = [...doc.querySelectorAll('use')]
  if (!uses.length) return
  const byId = new Map<string, Element>()
  for (const el of doc.querySelectorAll('[id]')) if (el.id && !byId.has(el.id)) byId.set(el.id, el)
  const target = (use: Element): Element | null => {
    const href = use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? ''
    if (!href.startsWith('#')) return null
    const raw = href.slice(1)
    let id = raw; try { id = decodeURIComponent(raw) } catch { /* not encoded as a URI: use it as it is */ }
    return byId.get(id) ?? byId.get(raw) ?? null
  }
  const sizes = new Map<Element, number>()
  const size = (el: Element, path: Set<Element>): number => {
    const had = sizes.get(el); if (had !== undefined) return had
    if (path.has(el)) return 1
    path.add(el)
    let n = 1
    const to = el.localName === 'use' ? target(el) : null
    if (to) n += size(to, path)
    else if (el.localName !== 'use') { for (const child of el.children) { n += size(child, path); if (n > 1e9) break } }
    path.delete(el); sizes.set(el, n)
    return n
  }
  let total = 0
  for (const use of uses) {
    const n = size(use, new Set())
    if (n > ONE_USE || total + n > MOST_USES) use.remove(); else total += n
  }
}

async function addPolicy(doc: Document): Promise<void> {
  const html = doc.documentElement
  if (html.localName === 'html' && html.namespaceURI === HTML) {
    let head = [...html.children].find((el) => el.localName === 'head' && el.namespaceURI === HTML) // the browser takes the policy only from here
    if (!head) html.prepend(head = doc.createElementNS(HTML, 'head'))
    const meta = doc.createElementNS(HTML, 'meta')
    meta.setAttribute('http-equiv', 'Content-Security-Policy')
    meta.setAttribute('content', POLICY)
    head.prepend(meta)
  }
}
/** `shown`: this is a page and not a picture on one. Only an HTML page can carry the policy, so a lone picture (SVG) and anything odd is put into one.
 *  Without it the policy of the window would count, which allows a little more. */
export async function cleanPage(markup: string, type: string, shown: boolean): Promise<{ markup: string; type: string }> {
  if (tagCount(markup) > MANY_TAGS || markup.length > HUGE) {
    const small = textPage(markup)
    await addPolicy(small)
    return { markup: new XMLSerializer().serializeToString(small), type: 'application/xhtml+xml' }
  }
  let doc = new DOMParser().parseFromString(markup, type as DOMParserSupportedType)
  const root = doc.documentElement
  flatten(root)
  if (shown && !(root.localName === 'html' && root.namespaceURI === HTML && [...root.children].some((el) => el.localName === 'body' || el.localName === 'frameset'))) {
    const page = new DOMParser().parseFromString(`<html xmlns="${HTML}"><head>${sizeOf(root)}<style>body { margin: 0 } body > svg { display: block }</style></head><body/></html>`, type = 'application/xhtml+xml')
    page.documentElement.lastElementChild!.append(page.importNode(root, true))
    doc = page
  }
  for (const node of [...doc.childNodes]) if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE) node.remove()
  for (const link of doc.querySelectorAll('link[rel~="stylesheet"]')) {
    const style = doc.createElementNS(HTML, 'style')
    const media = link.getAttribute('media')
    if (media) style.setAttribute('media', media)
    style.textContent = /\balternate\b/i.test(link.getAttribute('rel') ?? '') ? '' : await sheet(link.getAttribute('href') ?? '')
    link.replaceWith(style)
  }
  doc.querySelectorAll(GONE).forEach((el) => el.remove())
  for (const el of doc.querySelectorAll('*')) {
    const anchor = el.localName === 'a'
    for (const { name, value } of [...el.attributes]) {
      const key = name.toLowerCase()
      const link = anchor && (key === 'href' || key === 'xlink:href') // links are followed by the reader, not by the frame
      // A name can hide a part of the page from the reader: after <img name="body"> the browser says that this picture is document.body.
      // <meta name="viewport"> stays: it is the size of a fixed page.
      if (key.startsWith('on') || key === 'ping' || key === 'srcdoc' || key === 'srcset' || (key === 'name' && !anchor && el.localName !== 'meta') || (LOADS.includes(key) && !link && !own(value))
        || (link && /^\s*(javascript|data|vbscript):/i.test(value))) el.removeAttribute(name)
      else if (key === 'style') el.setAttribute(name, cleanStyle(value))
    }
    if (el.localName === 'style') { const css = el.textContent ?? ''; el.textContent = (await imports(css, 0)) + cleanStyle(css) }
    // An id or a name that is the name of a part of every page would hide the page's own parts from the reader.
    if (el.id && CLOBBER.has(el.id)) el.removeAttribute('id')
    if (el.localName === 'a' && el.getAttribute('name') && CLOBBER.has(el.getAttribute('name')!)) el.removeAttribute('name')
  }
  tameUses(doc)
  await addPolicy(doc)
  return { markup: new XMLSerializer().serializeToString(doc), type }
}
