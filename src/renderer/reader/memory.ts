// What the reader remembers: where you were in each book, and how you like to read.
export interface BookMemory { spot?: unknown; zoom?: number } // no zoom: fits the width
export interface Taste { dark: boolean; paged: boolean; outline: boolean }

function read<T extends object>(key: string, fallback: T): T {
  try { return { ...fallback, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as T) } } catch { return fallback }
}
function write(key: string, value: object): void {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* full or switched off: reading goes on */ }
}
export const bookMemory = (id: string): BookMemory => read(`reader:${id}`, {})
export const remember = (id: string, change: BookMemory): void => write(`reader:${id}`, { ...bookMemory(id), ...change })
export const taste = (): Taste => read('reader', { dark: false, paged: false, outline: false })
export const setTaste = (value: Taste): void => write('reader', value)
