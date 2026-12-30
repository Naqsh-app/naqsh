// The shelf as main knows it. It changes while a book is loading, and when a book comes to the library or leaves it.
import { useEffect, useState } from 'react'
import type { ShelfBook } from '@shared/api'
import { ask, on } from '../bridge'

export function useShelf(): ShelfBook[] | null {
  const [books, setBooks] = useState<ShelfBook[] | null>(null)
  useEffect(() => {
    const load = () => void ask('shelf:list').then(setBooks).catch(() => setBooks((old) => old ?? []))
    load()
    const stops = [on('shelf:changed', setBooks), on('books:changed', load)]
    return () => stops.forEach((stop) => stop())
  }, [])
  return books
}
export const percent = (part = 0): string => `${Math.floor(part * 100)}%`
export const size = (mb: number): string => `${mb < 10 ? mb : Math.round(mb)} MB`

/** The text of a licence. Permissions that have no public text are explained on the book's own page. */
export function licenceLink({ licence, home }: Pick<ShelfBook, 'licence' | 'home'>): string {
  const cc = /^CC (BY[A-Z-]*) (\d\.\d)(?: (FR|US|CA))?$/.exec(licence)
  if (cc) return `https://creativecommons.org/licenses/${cc[1]!.toLowerCase()}/${cc[2]}/${cc[3] ? `${cc[3].toLowerCase()}/` : ''}`
  if (licence.startsWith('GNU FDL')) return 'https://www.gnu.org/licenses/fdl-1.3.html'
  return licence === 'PostgreSQL Licence' ? 'https://www.postgresql.org/about/licence/' : home
}
