import type { EPUB } from './epub.js'
import type { Target } from './paginator.js'
export class FixedLayout extends HTMLElement {
  readonly index: number
  open(book: EPUB): void
  goTo(target: Target): Promise<void>
  next(): Promise<void>
  prev(): Promise<void>
  getContents(): { doc: Document }[]
  destroy(): void
}
