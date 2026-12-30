// Shared reading paths: how one builder hands what they learned to the next.
import { basename } from 'node:path'
import { readFile, stat, unlink } from 'node:fs/promises'
import { dialog } from 'electron'
import type { Book, CatalogBook, Guide, Paper, PathStep, ReadingPath, Term, Workspace } from '@shared/api'
import { answer, handle, Problem } from './bus'
import { examplePath, sensorReference, simulation } from './example'
import { makeGuide, readGuide, restore } from './guide-format'
import { asCatalog } from './papers/arxiv'
import { webSource } from './web/services'
import { inside, saveFile, saveJson, workspace } from './workspace'

async function get<T>(name: string, input?: unknown): Promise<T> {
  const reply = await handle(name, input)
  if ('error' in reply) throw new Problem(reply.error)
  return reply.value as T
}

async function createExample(): Promise<Workspace> {
  const made = await get<Workspace>('workspace:create', { name: 'Temperature logger' })
  const file = (path: string): string => inside(path, made.folder)
  const checkOpen = (): void => {
    if (workspace() !== made) throw new Problem('The open project changed while making the example.')
  }
  await saveFile(file('project/convert.py'), simulation)
  // Import a private copy so the book and its id are available before the folder watcher runs.
  const reference = 'Temperature sensor.pdf'
  const source = (): string => file(`.naqsh/${reference}`)
  await saveFile(source(), sensorReference())
  try {
    checkOpen()
    const books = await get<Book[]>('books:add', { files: [source()] })
    const book = books.find((b) => b.file === file(`books/${reference}`) && !b.linked)
    if (!book) throw new Problem('The temperature sensor reference could not be added.')
    const { path, terms } = examplePath(book.id)
    await saveJson(file('.naqsh/path.json'), path)
    await saveJson(file('.naqsh/terms.json'), terms)
  } finally { await unlink(source()) }
  checkOpen()
  return made
}

export function startGuides(): void {
  // Two clicks must not choose the same folder or import into one another's library.
  let examples = Promise.resolve()
  answer('guide:example', () => {
    const next = examples.then(createExample)
    examples = next.then(() => {}, () => {})
    return next
  })
  answer('guide:export', async ({ author }) => {
    const path = await get<ReadingPath | null>('path:get')
    if (!path) throw new Problem('There is no project path to share yet.')
    const guide = makeGuide(path, await get<Term[]>('terms:list'), await get<Book[]>('books:list'), author)
    const picked = await dialog.showSaveDialog({ title: 'Share this project path', defaultPath: `${workspace().name}.naqsh`, filters: [{ name: 'NAQSH project path', extensions: ['naqsh'] }] })
    if (!picked.filePath) return null
    await saveFile(picked.filePath, JSON.stringify(guide, null, 1))
    return { file: picked.filePath }
  })
  answer('guide:open', async ({ file }) => {
    const chosen = file ?? (await dialog.showOpenDialog({ title: 'Open a shared project path', filters: [{ name: 'NAQSH project path', extensions: ['naqsh', 'json'] }], properties: ['openFile'] })).filePaths[0]
    if (!chosen) return null
    const info = await stat(chosen).catch(() => null)
    if (!/\.(naqsh|json)$/i.test(chosen) || !info?.isFile() || !info.size) throw new Problem('This file is not a NAQSH project path.') // a device, or a file the system makes up while it is read, may never end
    if (info.size > 1_000_000) throw new Problem(`${basename(chosen)} is too large to be a project path.`)
    const guide = readGuide(await readFile(chosen, 'utf8'))
    // Look every book up again: a file from someone else may name a book that does not exist, or link anywhere.
    const found = new Map<string, CatalogBook>()
    for (const book of guide.books) {
      const web = book.web ? webSource(book.link) : null // its site is shown beside it, and nothing is loaded before you click
      if (web) { found.set(book.id, { title: book.title, authors: [], ...web }); continue }
      const matches = await (book.link ? get<Paper[]>('papers:find', { query: book.link }).then((papers) => papers.map(asCatalog)) // only a paper keeps its link, see readGuide
        : get<CatalogBook[]>('catalog:find', { query: `${book.title} ${book.author ?? ''}`.trim() })).catch(() => null)
      if (!matches) break // no connection: do not wait for the same with every other book. Each of them still gets a link to search for it
      if (matches[0]) found.set(book.id, matches[0])
    }
    const made = await get<Workspace>('workspace:create', { name: guide.title })
    const { path, terms } = restore(guide, found)
    await saveJson(`${made.folder}/.naqsh/path.json`, path)
    await saveJson(`${made.folder}/.naqsh/terms.json`, terms)
    return get<Workspace>('workspace:open', { folder: made.folder })
  })
}
export type { Guide, PathStep }
