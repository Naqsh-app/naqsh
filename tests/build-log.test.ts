import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, expect, it } from 'vitest'
import { finished, type BuildChange, type CheckDraft } from '../src/shared/build-log'
import { ask, project } from './ai/setup'

const { startBuildLog } = await import('../src/main/build-log')
beforeAll(startBuildLog)
const build = { goal: 'Convert a reading', firstBuild: 'Check the offset' }
const check: CheckDraft = {
  test: '255 mV', method: 'Simulation', source: 'Sensor scale', page: { bookId: 'sensor', page: 1 },
  expected: '25.5 C', observed: '25 C', next: 'Check for integer division', run: { file: 'project/convert.py', code: 0 }
}
const update = (folder: string, revision: string, change: BuildChange) => ask('build:update', { folder, revision, change })
const load = (folder: string) => ask('build:get', { folder })
const plan = (folder: string, firstBuild = build.firstBuild) => writeFileSync(join(folder, '.naqsh/path.json'), JSON.stringify({ ...build, firstBuild, steps: [] }))

it('keeps observations separate from the plan, even when a successful run gave a wrong answer', async () => {
  const folder = await project()
  plan(folder)
  const saved = await update(folder, '', { action: 'record', check })
  expect(await load(folder)).toEqual(saved)
  expect(saved.checks[0]).toMatchObject(check)
  expect(finished(saved, build)).toBe(false)
  const done = await update(folder, saved.revision, { action: 'finish', build })
  expect(finished(done, build)).toBe(true)
  expect(JSON.stringify(await ask('path:get'))).not.toContain(check.observed)
  plan(folder, 'Try a new sensor')
  expect(finished(await load(folder), { ...build, firstBuild: 'Try a new sensor' })).toBe(false)
  await expect(update(folder, done.revision, { action: 'finish', build })).rejects.toThrow(/first build changed/)
  const opened = await update(folder, done.revision, { action: 'finish', build: null })
  expect(opened.finished).toBeNull()
  expect(opened.checks).toEqual(saved.checks)
})

it('edits and removes a check by id without reordering the log', async () => {
  const folder = await project()
  const one = await update(folder, '', { action: 'record', check })
  const two = await update(folder, one.revision, { action: 'record', check: { ...check, test: '0 mV' } })
  const { id, at } = one.checks[0]!
  const edited = await update(folder, two.revision, { action: 'record', id, check: { ...check, source: 'مقياس' } })
  expect(edited.checks[1]).toEqual({ ...check, source: 'مقياس', id, at })
  expect((await update(folder, edited.revision, { action: 'remove', id })).checks).toEqual([two.checks[0]])
})

it('rejects stale saves and late requests from a different project', async () => {
  const folder = await project()
  const submit = () => update(folder, '', { action: 'record', check })
  const results = await Promise.allSettled([submit(), submit()])
  expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
  const other = await project()
  await expect(submit()).rejects.toThrow(/open project changed/)
  expect((await load(other)).checks).toEqual([])
  expect(existsSync(join(other, '.naqsh/build-log.json'))).toBe(false)
})

it('rejects incomplete or invalid data and never overwrites an unreadable log', async () => {
  const folder = await project()
  for (const bad of [{ observed: ' ' }, { test: 'x'.repeat(241) }, { page: { bookId: 'a', page: -1 } }]) {
    await expect(update(folder, '', { action: 'record', check: { ...check, ...bad } })).rejects.toThrow()
  }
  const file = join(folder, '.naqsh/build-log.json')
  for (const data of ['{', '{"checks":[null]}']) {
    writeFileSync(file, data)
    await expect(load(folder)).rejects.toThrow(/build log/)
    await expect(update(folder, '', { action: 'record', check })).rejects.toThrow()
    expect(readFileSync(file, 'utf8')).toBe(data)
  }
})
