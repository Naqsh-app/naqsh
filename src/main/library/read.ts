// One file in, everything the index keeps about it out. No database and no window, so it is easy to test.
import type { BookKind, Section } from '@shared/api'
import { readEpub } from './epub'
import { sensibleAuthor, sensibleTitle, titleFromFile } from './names'
import { readPdf } from './pdf'
import { pageOffset, structure, type PageText } from './structure'

export interface ReadBook {
  title: string; author: string; pages: number; offset: number | null; readable: number
  sections: Section[]; rows: PageText[]; acronyms: [string, string][]
}

export async function readBook(file: string, kind: BookKind, progress: (done: number, of: number) => void): Promise<ReadBook> {
  if (kind === 'epub') {
    const book = readEpub(file, progress)
    const letters = new Map<number, number>()
    for (const row of book.pages) letters.set(row.page, (letters.get(row.page) ?? 0) + row.text.trim().length)
    return { title: book.title.length > 1 ? book.title : titleFromFile(file), author: book.author, pages: book.count, offset: null,
      readable: [...letters.values()].filter((n) => n > 80).length, sections: book.sections, rows: book.pages, acronyms: book.acronyms }
  }
  const pdf = await readPdf(file, progress)
  const found = structure(pdf.pages, pdf.marks)
  const texts = found.pages.map((p) => p.text)
  const start = texts.slice(0, 8).join('\n')
  const readable = texts.filter((t) => t.trim().length > 80).length
  return { title: sensibleTitle(pdf.title, file, start) ?? titleFromFile(file), author: sensibleAuthor(pdf.author, file, start), pages: texts.length,
    offset: pageOffset(texts) ?? offsetOfLabels(pdf.labels), readable, sections: pdf.outline.length ? pdf.outline : found.sections, rows: found.pages, acronyms: found.acronyms }
}
/** Some PDFs carry the printed numbers themselves. The usual 1, 2, 3 says nothing: most programs write that by default. */
export function offsetOfLabels(labels: string[] | null): number | null {
  const votes = new Map<number, number>()
  labels?.forEach((label, i) => { if (/^\d{1,4}$/.test(label)) votes.set(i + 1 - Number(label), (votes.get(i + 1 - Number(label)) ?? 0) + 1) })
  const [best, count] = [...votes].sort((a, b) => b[1] - a[1])[0] ?? [0, 0]
  return best !== 0 && count > 0.5 * (labels?.length ?? 0) ? best : null
}
