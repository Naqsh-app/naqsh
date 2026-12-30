// Small PDF and EPUB files for the tests, made from text.
import { deflateRawSync } from 'node:zlib'

/** A PDF with one line of text for each string. outline: titles and their pages. */
export function pdfOf(pages: string[][], o: { title?: string; outline?: [string, number][]; chinese?: boolean } = {}): Buffer {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', '', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  if (o.chinese) objects[2] = '<</Type/Font/Subtype/Type0/BaseFont/STSong-Light/Encoding/UniGB-UCS2-H/DescendantFonts[<</Type/Font/Subtype/CIDFontType0/BaseFont/STSong-Light/CIDSystemInfo<</Registry(Adobe)/Ordering(GB1)/Supplement 4>>/DW 1000/FontDescriptor<</Type/FontDescriptor/FontName/STSong-Light/Flags 4/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80/FontBBox[0 -200 1000 900]>>>>]>>'
  const kids: string[] = []
  const shown = (text: string): string => o.chinese ? `<${Buffer.from(text, 'utf16le').swap16().toString('hex')}>` : `(${text.replace(/[\\()]/g, '\\$&')})`
  for (const lines of pages) {
    // A line that begins with "# " is printed larger.
    const stream = `BT 72 720 Td 16 TL ${lines.map((x) => (x.startsWith('# ') ? `/F1 18 Tf ${shown(x.slice(2))}` : `/F1 12 Tf ${shown(x)}`) + ' Tj T*').join(' ')} ET`
    objects.push(`<</Length ${stream.length}>>stream\n${stream}\nendstream`)
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents ${objects.length} 0 R/Resources<</Font<</F1 3 0 R>>>>>>`)
    kids.push(`${objects.length} 0 R`)
  }
  objects[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`
  if (o.outline) {
    const first = objects.length + 2
    objects.push(`<</Type/Outlines/First ${first} 0 R/Last ${first + o.outline.length - 1} 0 R/Count ${o.outline.length}>>`)
    objects[0] = `<</Type/Catalog/Pages 2 0 R/Outlines ${objects.length} 0 R>>`
    o.outline.forEach(([title, page], i) => objects.push(`<</Title(${title})/Parent ${first - 1} 0 R/Dest[${kids[page - 1]}/Fit]${i ? `/Prev ${first + i - 1} 0 R` : ''}${i < o.outline!.length - 1 ? `/Next ${first + i + 1} 0 R` : ''}>>`))
  }
  objects.push(`<</Title(${o.title ?? ''})/Author(Ada Example)>>`)
  return pdfFrom(objects, `/Info ${objects.length} 0 R`)
}
/** Puts the objects of a PDF into a file. The first one is the catalogue. */
export function pdfFrom(objects: string[], more = ''): Buffer {
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => { const at = out.length; out += `${i + 1} 0 obj${body}endobj\n`; return at })
  const at = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((x) => `${String(x).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size ${objects.length + 1}/Root 1 0 R${more}>>\nstartxref\n${at}\n%%EOF`
  return Buffer.from(out, 'latin1')
}

export function zipOf(files: Record<string, string | Buffer>): Buffer {
  const parts: Buffer[] = []; const list: Buffer[] = []
  let at = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content as string); const packed = deflateRawSync(data); const title = Buffer.from(name)
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(title.length, 26)
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(at, 42)
    parts.push(head, title, packed); list.push(entry, title)
    at += 30 + title.length + packed.length
  }
  const table = Buffer.concat(list)
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(table.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, table, end])
}
const page = (body: string): string => `<?xml version="1.0"?><!DOCTYPE html [<!ENTITY x "y">]><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Not text</title><style>p { }</style></head><body>${body}</body></html>`
/** An EPUB with these pages in the spine. extra: more files, or other content for the usual ones. */
export function epubOf(bodies: string[], extra: Record<string, string> = {}): Buffer {
  return zipOf({
    mimetype: 'application/epub+zip',
    'META-INF/container.xml': '<container><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/book.opf': `<package xmlns:dc="x"><metadata><dc:title>Bread &amp; Science</dc:title><dc:creator>Ada Example</dc:creator></metadata><manifest><item id="nav" href="nav.xhtml" properties="nav"/>${
      bodies.map((_, i) => `<item id="p${i + 1}" href="text/page%20${i + 1}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${bodies.map((_, i) => `<itemref idref="p${i + 1}"/>`).join('')}</spine></package>`,
    'OEBPS/nav.xhtml': page(`<nav epub:type="toc"><ol>${bodies.map((_, i) => `<li><a href="text/page%20${i + 1}.xhtml#start">Part <b>${i + 1}</b></a></li>`).join('')}</ol></nav>`),
    ...Object.fromEntries(bodies.map((body, i) => [`OEBPS/text/page ${i + 1}.xhtml`, page(body)])),
    ...extra,
  })
}
