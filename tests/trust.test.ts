// What you do not send is not sent, and what you say changes nothing.
import { expect, it } from 'vitest'
import { level, sentences, speakable } from '../src/main/voice/text'
import './ai/setup'

const { toolsFor } = await import('../src/main/ai/tools')

const RATE = 16000
/** A voice from second a to second b, that loud, in a quiet room. */
const voices = (seconds: number, ...all: [number, number, number][]) => Float32Array.from({ length: seconds * RATE }, (_, i) => (all.find(([a, b]) => i >= a * RATE && i < b * RATE)?.[2] ?? 0.00005) * Math.sin(i / 5))
const loud = (audio: Float32Array, a: number, b: number) => Math.sqrt(audio.subarray(a * RATE, b * RATE).reduce((n, v) => n + v * v, 0) / ((b - a) * RATE))

it('hands-free has no tool that changes something, whatever you chose for notes', () => {
  for (const mode of ['guide', 'ask', 'build'] as const) for (const notes of ['me', 'together', 'ai'] as const) {
    const names = toolsFor(mode, notes, true).map((t) => t.name)
    expect(names.filter((n) => !/^(list|search|read|find|open)_|^book_sections$/.test(n))).toEqual([])
    expect(names).toContain('read_pages')
  }
  expect(toolsFor('ask', 'ai').map((t) => t.name)).toContain('write_note')
})
it('raises a quiet sentence between loud ones, and leaves the loud ones and the room alone', () => {
  const audio = voices(12, [1, 4, 0.2], [5, 8, 0.0015], [9, 11, 0.2]), even = level(audio, RATE)
  expect(loud(audio, 5.5, 7.5)).toBeLessThan(0.002); expect(loud(even, 5.5, 7.5)).toBeGreaterThan(0.05)
  for (const [a, b] of [[1, 4], [9, 11], [4.3, 4.7], [11.3, 12]] as const) expect(loud(even, a, b)).toBeCloseTo(loud(audio, a, b), 6)
  expect(even.every((v) => Math.abs(v) <= 1)).toBe(true)
  expect(audio).toEqual(voices(12, [1, 4, 0.2], [5, 8, 0.0015], [9, 11, 0.2])) // the recording itself is not touched
})
it('does not make a voice of a click', () => { const click = voices(4, [1, 1.1, 0.01]); expect(level(click, RATE)).toBe(click) })
it('reads numbers and file names in one piece', () => {
  const said = (text: string) => sentences(speakable(text)).join(' ')
  for (const text of ['Set it to 0.025 and test at 3.5 volts.', 'Start with .5 volts.', 'Open convert.py now.', 'اضبط الكسب على 0.025 الآن.']) expect(said(text)).toBe(text)
  const long = sentences('The controller needs a proportional gain of 0.025 and a derivative gain of 3.5. Then it runs for twelve whole seconds without a stop.')
  expect(long).toEqual(['The controller needs a proportional gain of 0.025 and a derivative gain of 3.5.', 'Then it runs for twelve whole seconds without a stop.'])
})
