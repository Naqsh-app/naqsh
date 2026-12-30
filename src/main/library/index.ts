// What the library offers to the window and to the AI: books, search, notes, the reading path, terms and the graph.
import { isAbsolute } from 'node:path'
import { app, dialog, net } from 'electron'
import type { Hit } from '@shared/api'
import { answer, Problem } from '../bus'
import { onLinks, onOpen, workspace } from '../workspace'
import { catalog } from './catalog'
import { buildGraph } from './graph'
import { Library } from './library'
import { readNotes, searchNotes } from './notes'
import { markStep, readPath, readTerms, saveTerm } from './path'
import type { SearchOptions } from './search'
import { termKey } from './terms'

export { savePath, saveTerm } from './path'

let library: Library | null = null
const open = (): Library => {
  workspace() // says "Open a project first." when there is none
  if (!library) throw new Problem('The library of this project could not be opened.')
  return library
}
/** Absolute path of a book's file, only for books in the library. */
export const bookFile = (id: string): string | null => library?.fileOf(id) ?? null
/** Search with several ways to say the same thing. The first is the term itself. */
export const searchLibrary = (queries: string[], options?: SearchOptions): Hit[] => open().search(queries, options)

export function startLibrary(): void {
  onOpen(async ({ folder }, before) => {
    library?.close()
    library = null
    try {
      library = new Library(folder)
      await library.start(before)
    } catch (error) { // a folder we may not write to: the project still opens, without books
      console.error('[library]', error)
      library?.close()
      library = null
    }
  })
  onLinks(() => library?.lookAgain())
  app.on('will-quit', () => { library?.close(); library = null })

  answer('books:list', () => open().list())
  answer('books:add', async ({ files, link }) => {
    const here = open()
    if (files && !(Array.isArray(files) && files.every((f) => typeof f === 'string' && isAbsolute(f)))) throw new Problem('These files cannot be added.')
    const paths = files ?? (await dialog.showOpenDialog({ title: 'Add books', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Books', extensions: ['pdf', 'epub'] }] })).filePaths
    if (paths.length) await here.add(paths, link ?? false)
    return here.list()
  })
  answer('books:addFolder', async () => {
    const here = open()
    const { filePaths } = await dialog.showOpenDialog({ title: 'Link a folder of books', buttonLabel: 'Link books', properties: ['openDirectory'] })
    if (filePaths[0]) await here.add([filePaths[0]], true)
    return here.list()
  })
  answer('books:remove', ({ id }) => open().remove(id))
  answer('books:sections', ({ id }) => open().sections(id))
  answer('books:text', ({ id, page }) => open().text(id, page))
  answer('books:search', ({ query, bookId, limit }) => open().search([query], { ...(bookId ? { bookId } : {}), ...(limit ? { limit } : {}) }))

  answer('notes:list', async () => (await readNotes(workspace().folder)).map(({ path, title }) => ({ path, title })))
  answer('notes:search', async ({ query }) => searchNotes(await readNotes(workspace().folder), query))

  const find = catalog((url, init) => net.fetch(url, init), app.getVersion())
  answer('catalog:find', ({ query }) => find(query))

  answer('path:get', readPath)
  answer('path:done', ({ stepId, done }) => markStep(stepId, done))
  answer('terms:list', readTerms)
  answer('terms:save', saveTerm)

  answer('graph:get', async () => {
    const here = open()
    const [path, terms, notes] = await Promise.all([readPath(), readTerms(), readNotes(workspace().folder)])
    const books = here.list()
    const there = new Set(books.map((b) => b.id))
    const placed = new Set(terms.filter((t) => t.place && there.has(t.place.bookId)).map((t) => termKey(t.term)))
    const without = [...terms.map((t) => t.term), ...(path?.steps ?? []).flatMap((s) => s.terms)].filter((t) => !placed.has(termKey(t)))
    return buildGraph({ books, path, terms, notes, places: await here.teaching(without) })
  })
}
