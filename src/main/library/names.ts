// What a book is called, and what can be said about a file that cannot be read. No pdf.js here: the main thread uses this too.
import { basename } from 'node:path'
import type { BookKind } from '@shared/api'
import { plain, squash } from './words'

/** What we can tell the user about a file that cannot be read. */
export class Unreadable extends Error {}
export const kindOf = (file: string): BookKind | null => (/\.pdf$/i.test(file) ? 'pdf' : /\.epub$/i.test(file) ? 'epub' : null)

/** "12_Linear-Systems (2).pdf" is called "12 Linear-Systems". */
export function titleFromFile(file: string): string {
  const name = basename(file).replace(/\.(?:pdf|epub)$/i, '').replace(/(?:\s*\(\d+\))+$/, '').replace(/_/g, ' ')
  const spaced = /\s/.test(name) ? name : name.replace(/[-.]+/g, ' ') // "deep-work" but "Self-Control - a study"
  return spaced.replace(/\s+/g, ' ').trim() || basename(file)
}
/** A title inside a file is often left over from the program that made it. Trust it only when the book or its file name says the same. */
export function sensibleTitle(title: string, file: string, start: string): string | null {
  const clean = title.replace(/\s+/g, ' ').trim()
  if (clean.length < 4 || clean.length > 200 || /\.(?:docx?|tex|dvi|indd|qxd|pdf|pptx?|ps|rtf|fm|pages)\b|^(?:microsoft|untitled|slide \d|document\d?|title|print|scan)/i.test(clean) || !/\p{L}{2}/u.test(clean)) return null
  const letters = (text: string): string => squash(text).replace(/ /g, '')
  const wanted = letters(clean)
  if (letters(start).includes(wanted) || letters(basename(file)).includes(wanted)) return clean
  const words = squash(clean).split(' ').filter((w) => w.length > 3)
  const name = ` ${squash(basename(file).replace(/_/g, ' '))} `
  return words.length >= 2 && words.filter((w) => name.includes(` ${w} `)).length / words.length >= 0.6 ? clean : null
}
export function sensibleAuthor(author: string, file: string, start: string): string {
  const clean = author.replace(/\s+/g, ' ').replace(/\s*;\s*/g, ', ').trim()
  if (clean.length < 4 || clean.length > 200 || /unknown|administrator|^(?:user|admin|owner|author|student)\b|@|\\/i.test(clean)) return ''
  const where = plain(`${start} ${basename(file)}`)
  return plain(clean).split(/[^\p{L}]+/u).some((w) => w.length > 3 && where.includes(w)) ? clean : ''
}
