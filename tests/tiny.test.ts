import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { PARTS } from '../src/main/voice/files'
import { audible, level } from '../src/main/voice/text'
import { holes, RATE, Tiny } from '../src/main/voice/tiny'
import { canHear, isOwn, OWN, SPOKEN } from '../src/shared/speech'

const folder = new URL('../src/main/voice/tinyasr/', import.meta.url)
/** Seconds that are loud, in a recording that long. */
const sound = (seconds: number, ...loud: [number, number][]) => Float32Array.from({ length: seconds * RATE }, (_, i) => (loud.some(([a, b]) => i >= a * RATE && i < b * RATE) ? 0.1 : 0.0005) * Math.sin(i / 5))
const word = (start: number, end: number) => ({ text: 'x', start, end })

it('ships the library its note describes, and it can reach nothing but a clock', async () => {
  const library = readFileSync(new URL('tinyasr.wasm', folder))
  expect(readFileSync(new URL('README.md', folder), 'utf8')).toContain(createHash('sha256').update(library).digest('hex'))
  expect(WebAssembly.Module.imports(await WebAssembly.compile(library))).toEqual([{ module: 'env', name: 'now', kind: 'function' }])
})
it('says so when a model is not one', async () => {
  const { gzipSync } = await import('node:zlib'), library = await WebAssembly.compile(readFileSync(new URL('tinyasr.wasm', folder))), no = gzipSync('not a model')
  expect(() => new Tiny(library, no, no)).toThrow(/\w/)
})
it('finds speech without words, and leaves pauses alone', () => {
  const audio = sound(10, [0, 3], [4, 7], [9, 10])
  expect(holes([word(0, 1.5), word(1.5, 3), word(4, 7), word(9, 10)], audio)).toEqual([])
  const [hole, ...rest] = holes([word(0, 3), word(9, 10)], audio)
  expect(rest).toEqual([]); expect(hole!.before).toBe(1)
  expect(hole!.from / RATE).toBeCloseTo(3.7, 0); expect(hole!.to / RATE).toBeCloseTo(7.3, 0)
  expect(holes([], audio)).toHaveLength(1)
  expect(holes([], sound(10))).toEqual([])
})
it('hears a quiet voice, and does not make a voice of an empty room', () => {
  const quiet = sound(4, [1, 3]).map((v) => v / 40), room = sound(4)
  expect(audible(quiet, RATE)).toBe(false); expect(audible(level(quiet, RATE), RATE)).toBe(true)
  expect(level(quiet, RATE).every((v) => Math.abs(v) <= 1)).toBe(true)
  expect(level(room, RATE)).toBe(room); expect(level(new Float32Array(9), RATE)).toHaveLength(9)
  const normal = sound(4, [1, 3]); expect(level(normal, RATE)).toBe(normal)
})
it('uses the small model only for its languages', () => {
  const none = { hearing: 'missing', own: { ar: 'ready', en: 'missing', fr: 'missing' } }
  expect(['ar', 'fr', 'de', ''].map((code) => canHear(none, code))).toEqual([true, false, false, false])
  expect(canHear({ hearing: 'ready' }, 'fr')).toBe(true)
  for (const code of OWN) { expect(SPOKEN.some(([c]) => c === code)).toBe(true); expect(PARTS[code].files.every((f) => f.sha256?.length === 64)).toBe(true) }
  expect(isOwn('constructor')).toBe(false)
})
