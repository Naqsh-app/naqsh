export interface TocItem { label?: string; href?: string; subitems?: TocItem[] | null }
export interface SpineSection { id: string; load(): Promise<string>; unload(): void; createDocument(): Promise<Document>; size: number; linear?: string; resolveHref(href: string): string }
export class EPUB {
  constructor(loader: { loadText(name: string): Promise<string> | null; loadBlob(name: string, type?: string): Promise<Blob> | null; getSize(name: string): number })
  init(): Promise<this>
  sections: SpineSection[]
  resources: { spine: { idref: string }[]; getItemByID(id: string): { mediaType: string | null } | undefined }
  toc?: TocItem[] | null
  rendition?: { layout?: string }
  transformTarget: EventTarget
  resolveHref(href: string): { index: number; anchor(doc: Document): Element | number | null } | null
  isExternal(href: string): boolean
  destroy(): void
}
