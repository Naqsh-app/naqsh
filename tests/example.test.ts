import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { examplePath, sensorReference } from '../src/main/example'
import { hashFile } from '../src/main/library/files'
import { readBook } from '../src/main/library/read'

it('links each example step to its text in the local sensor reference', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'naqsh-example-'))
  try {
    const file = join(folder, 'Temperature sensor.pdf')
    await writeFile(file, sensorReference())
    const book = await readBook(file, 'pdf', () => {})
    const bookId = await hashFile(file)
    const { path, terms } = examplePath(bookId)
    expect(book.readable).toBe(2)
    expect(path.steps).toHaveLength(2)
    for (const [i, step] of path.steps.entries()) {
      expect(step.place).toMatchObject({ bookId, page: i + 1 })
      expect(book.rows[i]!.text).toContain(step.title)
      expect(book.rows[i]!.text).toContain(step.place!.quote)
      expect(terms[i]).toMatchObject({ place: step.place, meaning: step.place!.quote })
    }
  } finally { await rm(folder, { recursive: true, force: true }) }
})
