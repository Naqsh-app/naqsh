// Reads one book at a time, away from the window's thread, and writes it into the index.
import { basename } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import type { BookKind } from '@shared/api'
import { titleFromFile, Unreadable } from './names'
import { tables } from './pdf'
import { readBook } from './read'
import { openStore, saveBook, saveFailure, type BookRow } from './store'

export interface Job { id: string; file: string; kind: BookKind }
export type Report = { id: string; progress: number } | { id: string; row: BookRow }

for (const [path, file] of Object.entries(import.meta.glob<string>('../../../node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?asset', import: 'default', eager: true }))) tables.set(basename(path), file)

const FULL = 13 // SQLite: the disk is full
const port = parentPort!
const say = (report: Report): void => port.postMessage(report)
const db = openStore((workerData as { index: string }).index)
port.on('message', async ({ id, file, kind }: Job) => {
  let last = 0
  try {
    const book = await readBook(file, kind, (done, of) => {
      if (Date.now() - last > 250) { last = Date.now(); say({ id, progress: done / of }) }
    })
    say({ id, row: saveBook(db, id, book) })
  } catch (error) {
    if (!(error instanceof Unreadable)) console.error(`[library] ${file}:`, error)
    const problem = error instanceof Unreadable ? error.message : (error as { errcode?: number }).errcode === FULL ? 'There is no space left on this disk to read this book.' : (error as NodeJS.ErrnoException).code ? 'This file cannot be opened.' : 'This file is damaged, or of a kind we cannot read.'
    say({ id, row: saveFailure(db, id, titleFromFile(file), problem) })
  }
})
