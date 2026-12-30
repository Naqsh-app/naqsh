// How the AI part asks the rest of the app for data: the same answers the window gets, through bus.ts.
import type { Book, CallName, Calls } from '@shared/api'
import { handle, Problem } from '../bus'

export async function call<N extends CallName>(name: N, ...input: Calls[N][0] extends void ? [] : [Calls[N][0]]): Promise<Calls[N][1]> {
  const reply = await handle(name, input[0])
  if ('error' in reply) throw new Problem(reply.error)
  return reply.value as Calls[N][1]
}

/** Book ids are long hashes. The AI sees a short form, and may send back either. */
export const shortId = (id: string): string => (id.length > 16 ? id.slice(0, 10) : id)
export const bookBy = (books: Book[], id: string): Book | undefined => {
  const exact = books.find((b) => b.id === id)
  if (exact || id.length < 6) return exact
  const close = books.filter((b) => b.id.startsWith(id))
  return close.length === 1 ? close[0] : undefined
}
export async function needBook(id: string): Promise<Book> {
  const books = await call('books:list')
  const book = bookBy(books, id.trim())
  if (!book) throw new Problem(`There is no book with the id "${id}" in this library. Use list_books to see the ids.`)
  return book
}
/** The number printed on the page, when it is known. That is what a reader sees and cites. */
export const printed = (book: Book, page: number): number => {
  const number = book.offset === null ? page : page - book.offset
  return number > 0 ? number : page
}
