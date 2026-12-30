// Remember with real files: recall.json beside terms.json, damage, two projects, and what the window is told.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { CallName, Calls, RecallState, Term } from '@shared/api'

const profile = mkdtempSync(join(tmpdir(), 'naqsh-recall-profile-'))
vi.mock('electron', () => ({ app: { getPath: () => profile, on: () => {} }, dialog: {}, shell: {} }))
const { handle, setPage } = await import('../src/main/bus')
const { startWorkspace } = await import('../src/main/workspace')
const { startRecall } = await import('../src/main/recall')
const { saveTerm } = await import('../src/main/library/path')

const told: RecallState[] = []
let folder = ''
async function ask<N extends CallName>(name: N, input?: Calls[N][0]): Promise<Calls[N][1]> {
  const reply = await handle(name, input)
  if ('error' in reply) throw new Error(reply.error)
  return reply.value as Calls[N][1]
}
const at = (name: string): string => join(folder, '.naqsh', name)
const read = (name: string) => JSON.parse(readFileSync(at(name), 'utf8'))
const project = (terms: unknown): string => {
  const made = mkdtempSync(join(tmpdir(), 'naqsh-recall-'))
  mkdirSync(join(made, '.naqsh'))
  writeFileSync(join(made, '.naqsh', 'terms.json'), JSON.stringify(terms))
  writeFileSync(join(profile, 'recent.json'), JSON.stringify([made])) // only a project of the list is opened by its name
  return made
}
const noon = (day: number): void => { vi.setSystemTime(new Date(2026, 4, day, 12)) }
const TERMS: Term[] = [
  { term: 'damping', meaning: 'takes energy out', state: 'read', place: { bookId: 'b', page: 3 } },
  { term: 'gain', meaning: 'how strong', state: 'explained', yourWords: 'the volume knob' },
  { term: 'pole', meaning: '', state: 'read' },
  { term: 'zero', meaning: 'z', state: 'new' }]

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval'] })
  setPage({ isDestroyed: () => false, send: (name: string, event: RecallState) => { if (name === 'event:recall:changed') told.push(event) } } as never)
  startWorkspace(); startRecall()
})
afterAll(() => { vi.useRealTimers() })
beforeEach(async () => { noon(1); folder = project(TERMS); await ask('workspace:open', { folder }); told.length = 0 })

it('lets learned words in when a project opens, and asks them the next day', async () => {
  expect(read('recall.json').cards.map((c: { term: string }) => c.term)).toEqual(['damping', 'gain', 'pole'])
  expect(await ask('recall:get')).toMatchObject({ due: [], later: 3, next: '2026-05-02' })
  noon(2)
  expect((await ask('recall:get')).due.map((c) => c.term)).toEqual(['damping', 'gain', 'pole'])
})
it('tells the window when a day begins', async () => {
  noon(2)
  vi.advanceTimersByTime(20_000)
  await vi.waitFor(() => expect(told.at(-1)?.due).toHaveLength(3))
})
it('tells the window when words change, also from outside', async () => {
  await saveTerm({ term: 'zero', meaning: '', state: 'read' })
  await vi.waitFor(() => expect(told.at(-1)?.later).toBe(4))
  writeFileSync(at('terms.json'), JSON.stringify(TERMS.slice(0, 1)))
  await vi.waitFor(() => expect(told.at(-1)?.later).toBe(1))
  expect(read('recall.json').cards).toHaveLength(4)
})
it('keeps first words, never replaces earlier ones, but does not call a word explained by itself', async () => {
  noon(2)
  await ask('recall:answer', { term: 'damping', grade: 'good', words: ' it eats the shaking ' })
  await ask('recall:answer', { term: 'gain', grade: 'good', words: 'something shorter' })
  const state = await ask('recall:answer', { term: 'pole', grade: 'hard', words: 'where it blows up' })
  expect(read('terms.json')).toEqual([
    { ...TERMS[0], yourWords: 'it eats the shaking' }, TERMS[1], { ...TERMS[2], yourWords: 'where it blows up' }, TERMS[3]])
  expect(state).toMatchObject({ due: [], later: 3, next: '2026-05-03', week: [0, 0, 0, 0, 0, 0, 3] })
})
it('does not save words you got wrong', async () => {
  noon(2)
  const state = await ask('recall:answer', { term: 'damping', grade: 'again', words: 'a kind of motor' })
  expect(read('terms.json')).toEqual(TERMS)
  expect(state.due.at(-1)!.term).toBe('damping')
})
it('takes two answers at once', async () => {
  noon(2)
  await Promise.all([ask('recall:answer', { term: 'damping', grade: 'good' }), ask('recall:answer', { term: 'damping', grade: 'good' }), ask('recall:answer', { term: 'gain', grade: 'good' })])
  expect(read('recall.json').days).toEqual({ '2026-05-02': 2 })
  expect(read('recall.json').cards[0]).toMatchObject({ step: 3, seen: 1 })
})
it('survives damage, keeps the damaged file, and never touches the terms', async () => {
  for (const bad of ['{"cards": [', '[]', '']) {
    writeFileSync(at('recall.json'), bad)
    expect((await ask('recall:get')).later).toBe(3)
    expect(read('terms.json')).toEqual(TERMS)
  }
  expect(readdirSync(join(folder, '.naqsh')).filter((f) => f.startsWith('recall.json.damaged')).length).toBeGreaterThan(0)
})
it('keeps every memory when terms.json is broken for a while', async () => {
  noon(2)
  await ask('recall:answer', { term: 'gain', grade: 'good' })
  writeFileSync(at('terms.json'), 'oops')
  expect(await ask('recall:get')).toMatchObject({ due: [], later: 0, next: null })
  writeFileSync(at('terms.json'), JSON.stringify(TERMS))
  expect((await ask('recall:get')).due).toHaveLength(2)
  expect(read('recall.json').cards[1]).toMatchObject({ term: 'gain', step: 3 })
})
it('an answer for a word that was removed brings nothing back', async () => {
  noon(2)
  writeFileSync(at('terms.json'), JSON.stringify(TERMS.slice(1)))
  await ask('recall:answer', { term: 'damping', grade: 'good', words: 'eats it' })
  expect(read('terms.json')).toEqual(TERMS.slice(1))
})
it('never mixes two projects', async () => {
  const first = folder, second = project([{ term: 'verb', meaning: 'a doing word', state: 'read' }])
  await Promise.all([ask('recall:get'), ask('workspace:open', { folder: second }), ask('recall:get')])
  expect((await ask('recall:get')).later).toBe(1)
  const names = (where: string) => JSON.parse(readFileSync(join(where, '.naqsh', 'recall.json'), 'utf8')).cards.map((c: { term: string }) => c.term)
  expect(names(first)).toEqual(['damping', 'gain', 'pole'])
  expect(names(second)).toEqual(['verb'])
  expect(existsSync(join(first, '.naqsh', 'terms.json'))).toBe(true)
})
