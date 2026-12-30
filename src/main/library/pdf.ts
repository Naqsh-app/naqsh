// Text, outline and names of a PDF, with pdf.js. Runs in the worker thread (and in tests).
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
// Without its own worker pdf.js reads in this thread, which is already not the main one.
import 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import type { Section } from '@shared/api'
import { MOST_PAGES, TOO_MANY } from './both'
import { Unreadable } from './names'
import type { Line, Marks } from './structure'

export interface PdfText { pages: Line[][]; outline: Section[]; marks: Marks; labels: string[] | null; title: string; author: string }

const MOST_LETTERS = 300_000 // on one page. Nobody can read more there, and each search looks through all of it
interface Item { str: string; transform: number[]; width: number; height: number; hasEOL: boolean }

/** Puts the pieces of text of a page together to lines: a new line, a new column or a wide gap ends one. */
export function linesOf(items: Item[]): Line[] {
  const lines: (Line & { x: number; y: number; end: number; flat: boolean })[] = []
  let gap = false; let broken = true
  for (const item of items) {
    const [a = 0, b = 0, , , x = 0, y = 0] = item.transform
    const flat = Math.abs(b) < 0.01 * Math.abs(a) || (!a && !b)
    const text = item.str
    if (!text.trim()) { if (text) gap = true; if (item.hasEOL) broken = true; continue }
    const last = lines.at(-1)
    const size = item.height || last?.size || 1
    const tall = Math.max(size, last?.size ?? 0)
    const near = last && last.flat === flat && (flat ? Math.abs(y - last.y) < 0.55 * tall && x > last.end - 1.2 * tall && x - last.end < 2.2 * tall : !broken)
    if (last && near) {
      const space = gap || x - last.end > 0.18 * tall
      last.text += (space && !last.text.endsWith(' ') ? ' ' : '') + text
      last.end = Math.max(last.end, x + item.width)
      if (size > last.size) { last.size = size; last.y = y }
    } else lines.push({ text, size, x, y, end: x + item.width, flat })
    gap = false; broken = item.hasEOL
  }
  // Some programs write the running head and the page number after the text. Put them where they are on the page.
  const level = lines.filter((line) => line.flat)
  if (level.length > 3) {
    const top = Math.max(...level.map((l) => l.y)); const bottom = Math.min(...level.map((l) => l.y))
    const rank = (l: (typeof lines)[number]): number => (!l.flat ? 3 : l.y > top - 3 ? 0 : l.y < bottom + 3 ? 2 : 1)
    return lines.map((l, i) => ({ l, i, r: rank(l) })).sort((p, q) => p.r - q.r || (p.r === 0 || p.r === 2 ? p.l.x - q.l.x : p.i - q.i)).map(({ l }) => clean(l))
  }
  return lines.map(clean)
}
// eslint-disable-next-line no-control-regex
const clean = (line: Line): Line => ({ text: line.text.replace(/[\u0000-\u001f\u007f-\u009f\ue000-\uf8ff]/g, ' ').replace(/\s+/g, ' ').trim(), size: line.size })

/** The tables pdf.js needs for Chinese, Japanese and Korean fonts: name and file. The worker sets them, they are part of the app. */
export const tables = new Map<string, string>()
class OwnFiles {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const file = tables.get(filename)
    if (!file) throw new Error(`${filename} is not part of the app`)
    return new Uint8Array(readFileSync(file))
  }
}

export async function readPdf(path: string, progress: (done: number, of: number) => void = () => {}): Promise<PdfText> {
  const bytes = readFileSync(path)
  if (!bytes.subarray(0, 1024).includes('%PDF-')) throw new Unreadable('This file is not a PDF, or it is still being downloaded.')
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, BinaryDataFactory: OwnFiles, useWorkerFetch: false, cMapUrl: 'app/', standardFontDataUrl: 'app/' })
  try {
    const doc = await task.promise.catch((error: Error) => {
      throw new Unreadable(error.name === 'PasswordException' ? 'This PDF is locked with a password.' : 'This PDF is damaged or not complete.')
    })
    if (doc.numPages > MOST_PAGES) throw new Unreadable(TOO_MANY)
    const info = (await doc.getMetadata().catch(() => null))?.info as { Title?: unknown; Author?: unknown } | undefined
    const { outline, marks } = await outlineOf(doc)
    const labels = await doc.getPageLabels().catch(() => null)
    const pages: Line[][] = []
    let broken = 0
    for (let number = 1; number <= doc.numPages; number++) {
      try {
        const page = await doc.getPage(number)
        let letters = 0
        pages.push(linesOf((await page.getTextContent()).items as Item[]).filter((line) => (letters += line.text.length) < MOST_LETTERS))
        page.cleanup()
      } catch { pages.push([]); broken++ } // one bad page does not cost the book
      progress(number, doc.numPages)
    }
    if (broken === doc.numPages) throw new Unreadable('This PDF is damaged or not complete.')
    return { pages, outline, marks, labels, title: String(info?.Title ?? ''), author: String(info?.Author ?? '') }
  } finally { await task.destroy().catch(() => {}) }
}

interface Entry { title: string; dest: string | unknown[] | null; items: Entry[] }
type Doc = Awaited<ReturnType<typeof getDocument>['promise']>
async function outlineOf(doc: Doc): Promise<{ outline: Section[]; marks: Marks }> {
  const outline: Section[] = []; const marks: Marks = new Map()
  const walk = async (entries: Entry[], level: number): Promise<void> => {
    for (const entry of entries) {
      if (outline.length >= 5000) return
      const title = entry.title.replace(/\s+/g, ' ').trim()
      const page = await pageOf(entry.dest)
      if (page && title) {
        outline.push({ title, page, level })
        const empty = /^(?:lectures?|chapters?|sections?|pages?|slides?)?[\d ,.]*$/i.test(title) // says nothing about the topic
        marks.set(page, [...(marks.get(page) ?? []), empty ? '' : title])
      }
      if (entry.items?.length && level < 8) await walk(entry.items, level + 1)
    }
  }
  const pageOf = async (dest: string | unknown[] | null): Promise<number | null> => {
    try {
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      const ref = target?.[0] as number | { num: number; gen: number } | undefined
      if (typeof ref === 'number') return ref + 1
      return ref ? (await doc.getPageIndex(ref)) + 1 : null
    } catch { return null }
  }
  try { await walk((await doc.getOutline() ?? []) as Entry[], 1) } catch { /* a broken outline is no outline */ }
  return { outline, marks }
}
