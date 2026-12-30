// What the index and the reader in the window must do in the same way. No Node here.

/** A small file can claim millions of pages. No book has this many. */
export const MOST_PAGES = 50_000
export const TOO_MANY = 'This file has too many pages to be a book.'

/** The text of a page in an EPUB. Most are UTF-8, but an old one says something else in its first line. */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  const named = /^[^>]{0,200}encoding=["']([\w-]+)["']/.exec(String.fromCharCode(...bytes.subarray(0, 250)))?.[1]
  try { return new TextDecoder(named ?? 'utf-8').decode(bytes) } catch { return new TextDecoder().decode(bytes) }
}
