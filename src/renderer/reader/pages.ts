// The number printed on a page is rarely the number of the page in the file. People say the first, files need the second.
import type { Book } from '@shared/api'

type Numbered = Pick<Book, 'kind' | 'offset' | 'pages'>

/** "p. 248 (PDF 267)", "p. 12" when both are the same, "PDF 5" when the printed number is not known. */
export function pageLabel(book: Numbered, page: number): string {
  if (book.kind === 'epub') return `Section ${page}`
  const printed = book.offset === null ? 0 : page - book.offset
  if (printed < 1) return `PDF ${page}`
  return book.offset ? `p. ${printed} (PDF ${page})` : `p. ${page}`
}
/** What somebody typed in the page box: "248" is the printed number, "pdf 267" the one in the file. Null: no such page. */
export function typedPage(book: Numbered, typed: string): number | null {
  const [, file, digits] = /^\s*(?:(pdf)|p\.?|page|section)?\s*(\d+)/i.exec(typed) ?? []
  if (!digits) return null
  const page = Number(digits) + (file || book.kind === 'epub' ? 0 : book.offset ?? 0)
  return page >= 1 && page <= book.pages ? page : null
}
