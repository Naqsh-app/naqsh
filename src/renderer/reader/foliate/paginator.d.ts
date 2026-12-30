import type { EPUB } from './epub.js'
export interface Target { index: number; anchor?: number | ((doc: Document) => Range | Element | number | null) }
export class Paginator extends HTMLElement {
  readonly scroller: HTMLElement
  open(book: EPUB): void
  goTo(target: Target): Promise<void>
  next(distance?: number): Promise<void>
  prev(distance?: number): Promise<void>
  getContents(): { doc: Document; index?: number }[]
  setStyles(styles: string | [string, string]): void
  destroy(): void
}
