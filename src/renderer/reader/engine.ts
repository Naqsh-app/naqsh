// What a PDF and an EPUB have in common, so the reader around them does not care which one is open.
import { bookUrl, type Book, type Section } from '@shared/api'
import type { Found } from './finder'

export interface View { page: number; pages: number; zoom: string; back: boolean; forward: boolean }
export interface Selected { text: string; quote: string; page: number; top: number; bottom: number; left: number; right: number } // place in the window
export interface Chapter { title: string; level: number; page: number; go(): void; begun?(): boolean } // begun: for chapters that share a page, whether you have reached this one
export interface Hooks {
  view(view: View): void
  selected(selected: Selected | null): void
  found(found: Found): void
  key(event: KeyboardEvent): void
  say(text: string): void // a quiet line, once
  password(again: boolean, answer: (password: string) => void): void
  link(url: string): void // out of the book
}
export type Zoom = 'in' | 'out' | 'fit'
export interface Engine {
  /** Loads the book, and shows it at `page`, or where you were when there is none. */
  open(start: { page: number; quote?: string } | null): Promise<void>
  close(): void
  go(page: number, quote?: string): Promise<void>
  chapters(sections: Section[]): Promise<Chapter[]>
  zoom(how: Zoom): void
  dark(on: boolean): void
  paged?(on: boolean): void
  find(query: string): void
  step(by: 1 | -1): void
  /** Leaves the current match selected, so the keyboard can work with it. */
  endFind(): void
  back(): void
  forward(): void
  /** True when the key moved the page. */
  move(event: KeyboardEvent): boolean
  clear(): void // selection and highlighted quote
  focus(): void
}
export class ReaderError extends Error {}

/** Where you came from, for back and forward. */
export class Trail<Spot> {
  private readonly past: Spot[] = []
  private future: Spot[] = []
  leave(here: Spot | null): void { if (here) { this.past.push(here); this.future = []; if (this.past.length > 100) this.past.shift() } }
  back(here: Spot | null): Spot | undefined { const to = this.past.pop(); if (to && here) this.future.push(here); return to }
  forward(here: Spot | null): Spot | undefined { const to = this.future.pop(); if (to && here) this.past.push(here); return to }
  get ways(): { back: boolean; forward: boolean } { return { back: this.past.length > 0, forward: this.future.length > 0 } }
}
export async function bytesOf(book: Book): Promise<Blob> {
  const reply = await fetch(bookUrl(book.id)).catch(() => null)
  if (!reply?.ok) throw new ReaderError(book.problem ?? 'The file of this book could not be read. It may have been moved or deleted.')
  return reply.blob()
}
export const calm = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth')

/** The part of a selection you can see, in window coordinates. Null when it is scrolled away. */
export function boxOf(rects: DOMRect[], frame: DOMRect): Pick<Selected, 'top' | 'bottom' | 'left' | 'right'> | null {
  const seen = rects.filter((r) => r.width > 0 && r.height > 0 && r.bottom > frame.top && r.top < frame.bottom)
  if (!seen.length) return null
  return { top: Math.min(...seen.map((r) => r.top)), bottom: Math.max(...seen.map((r) => r.bottom)), left: Math.min(...seen.map((r) => r.left)), right: Math.max(...seen.map((r) => r.right)) }
}
