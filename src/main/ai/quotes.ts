// Quotes are only worth something when they are really on the page. Everything the AI cites is checked here.
import type { Book } from '@shared/api'
import { PAPER_LINK, paperId, paperIds } from '@shared/papers'
import { bookBy, call, printed } from './library'

/** Letters and digits only: text taken from a PDF has odd spaces, hyphens at line ends and joined letters. */
export const letters = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
export function quoteIn(text: string, quote: string): boolean {
  const wanted = letters(quote)
  return wanted.length >= 8 && letters(text).includes(wanted)
}

export type PageText = (id: string, page: number) => Promise<string>
export const pageText: PageText = (id, page) => call('books:text', { id, page })

/** The page that has the quote: the one named, or one close to it, or the one with that printed number. */
export async function findQuote(book: Book, page: number, quote: string, read: PageText = pageText): Promise<number | null> {
  const near = [page, page + 1, page - 1, page + 2, page - 2]
  if (book.offset) near.push(page + book.offset, page + book.offset + 1, page + book.offset - 1)
  let before = ''
  for (const n of [...new Set(near)]) {
    if (n < 1 || n > book.pages) continue
    const text = await read(book.id, n).catch(() => '')
    if (quoteIn(text, quote)) return n
    if (n === page) before = text
    // A sentence can run over the end of the page. It then belongs to the page where it starts.
    if (n === page + 1 && quoteIn(before + text, quote)) return page
  }
  return null
}

const LINK = /\[((?:[^\][\n]|\[[^\][\n]*\])*)\]\(<?naqsh:\/\/book\/([^?)>\s]+)(?:\?((?:[^()\n]|\([^()\n]*\))*))?>?\)/g
const decode = (text: string): string => { try { return decodeURIComponent(text.replace(/\+/g, ' ')) } catch { return text } }

/** Repairs the page links in an answer: right id, right page, safe address. A quote that is not in the book is dropped. */
export async function checkCitations(answer: string, books: Book[], read: PageText = pageText): Promise<string> {
  const parts: string[] = []
  let end = 0
  for (const match of answer.matchAll(LINK)) {
    parts.push(answer.slice(end, match.index))
    end = match.index + match[0].length
    const label = match[1] ?? ''
    const book = bookBy(books, decode(match[2] ?? ''))
    const query = match[3] ?? ''
    const page = Number(/(?:^|&)page=(\d+)/.exec(query)?.[1])
    const quote = decode(/(?:^|&)quote=([\s\S]*)$/.exec(query)?.[1] ?? '').replace(/^["“”']+|["“”']+$/g, '').trim()
    if (!book || !page || page > book.pages) { parts.push(label); continue }
    const found = quote ? await findQuote(book, page, quote, read) : null
    const target = found ?? page
    const text = target === page ? label : label.replace(/\d+/, String(printed(book, target)))
    parts.push(`[${text || `p. ${printed(book, target)}`}](naqsh://book/${book.id}?page=${target}${found ? `&quote=${encodeURIComponent(quote).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}` : ''})`)
  }
  return parts.join('') + answer.slice(end)
}

/** Papers that the AI did not find, but made up, lose their link: only the words stay. known: texts that name the real ones. */
export const checkPapers = (answer: string, known: string[]): string => answer.replace(/\[((?:[^\][\n]|\[[^\][\n]*\])*)\]\(<?naqsh:\/\/paper\/([^)>\s]*)>?\)/g, (_, label: string, link: string) => {
  const id = paperId(decode(link))
  return id && known.some((text) => paperIds(text).includes(id)) ? `[${label || `arXiv ${id}`}](${PAPER_LINK}${id})` : `${label} (not found)`
})
