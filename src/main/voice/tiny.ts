// TinyASR: speech to text for one language at a time. It runs as WebAssembly, so it has its own memory and reaches no files and no network.
import { gunzipSync } from 'node:zlib'
import { MISSED } from '@shared/speech'

interface Library {
  memory: WebAssembly.Memory
  tinyasr_alloc(bytes: number): number
  tinyasr_dealloc(at: number, bytes: number): void
  tinyasr_load(model: number, size: number, vad: number, vadSize: number, error: number, room: number): number
  tinyasr_file_new(models: number, language: number, beam: number, error: number, room: number): number
  tinyasr_file_push(file: number, samples: number, count: number): void
  tinyasr_file_finish(file: number): void
  tinyasr_file_next(file: number): number
  tinyasr_file_free(file: number): void
}
export interface Word { text: string; start: number; end: number; join?: boolean }

export const RATE = 16000
const LEAD = 0.5 // seconds of silence around what is heard: without it the first words can get lost
const WINDOW = RATE / 10
/** Loud stretches without any words, in samples. The model can skip a whole sentence of fast speech, and you would not notice. */
export function holes(words: Word[], samples: Float32Array): { from: number; to: number; before: number }[] {
  const loud: number[] = []
  for (let i = 0; i + WINDOW <= samples.length; i += WINDOW) { let e = 0; for (let k = i; k < i + WINDOW; k++) e += samples[k]! ** 2; loud.push(Math.sqrt(e / WINDOW)) }
  const spoken = loud.filter((_, i) => words.some((w) => w.start <= i / 10 && w.end >= (i + 1) / 10)).sort((a, b) => a - b)
  const least = Math.max(0.004, (spoken[spoken.length >> 1] ?? 0) * 0.25) // below that it is the room, not a voice
  const out: { from: number; to: number; before: number }[] = []
  for (let i = 0; i <= words.length; i++) {
    const from = words[i - 1]?.end ?? 0, to = words[i]?.start ?? samples.length / RATE
    if (to - from < 1.5) continue
    const voiced = loud.flatMap((v, k) => (k / 10 >= from && (k + 1) / 10 <= to && v > least ? [k] : []))
    if (voiced.length >= 12) out.push({ from: Math.max(0, (voiced[0]! - 3) * WINDOW), to: Math.min(samples.length, (voiced.at(-1)! + 4) * WINDOW), before: i })
  }
  return out
}
const written = (words: Word[]): string => words.map((w, i) => (i && !w.join ? ' ' : '') + w.text).join('').replace(/\s+/g, ' ').trim()

const ROOM = 512, MAX_MODEL = 200_000_000
export class Tiny {
  readonly #lib: Library
  readonly #models: number
  /** Both files are as they are downloaded, packed with gzip. */
  constructor(wasm: WebAssembly.Module, model: Uint8Array, vad: Uint8Array) {
    this.#lib = new WebAssembly.Instance(wasm, { env: { now: () => performance.now() / 1000 } }).exports as unknown as Library
    this.#models = this.#put(gunzipSync(model, { maxOutputLength: MAX_MODEL }), (m, size) => this.#put(gunzipSync(vad, { maxOutputLength: MAX_MODEL }), (v, vadSize) => this.#checked((error) => this.#lib.tinyasr_load(m, size, v, vadSize, error, ROOM))))
  }
  #put<T>(bytes: Uint8Array, use: (at: number, size: number) => T): T {
    const at = this.#lib.tinyasr_alloc(bytes.length)
    if (!at) throw new Error('not enough memory for speech')
    try { new Uint8Array(this.#lib.memory.buffer).set(bytes, at); return use(at, bytes.length) } finally { this.#lib.tinyasr_dealloc(at, bytes.length) }
  }
  #text(at: number): string {
    const all = new Uint8Array(this.#lib.memory.buffer)
    return new TextDecoder().decode(all.subarray(at, all.indexOf(0, at)))
  }
  #checked(make: (error: number) => number): number {
    return this.#put(new Uint8Array(ROOM), (error) => {
      const made = make(error)
      if (!made) throw new Error(this.#text(error) || 'the speech model did not start')
      return made
    })
  }
  /** Samples at 16 kHz. beam: 4 weighs four readings at each moment, 1 takes the likeliest at once. */
  words(samples: Float32Array, language: string, beam: number): Word[] {
    const lib = this.#lib
    const file = this.#put(new TextEncoder().encode(`${language}\0`), (code) => this.#checked((error) => lib.tinyasr_file_new(this.#models, code, beam, error, ROOM)))
    try {
      const out: Word[] = []
      this.#put(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), (at) => lib.tinyasr_file_push(file, at, samples.length))
      lib.tinyasr_file_finish(file)
      for (let at; (at = lib.tinyasr_file_next(file)); ) out.push(...JSON.parse(this.#text(at)) as Word[])
      return out
    } finally { lib.tinyasr_file_free(file) }
  }
  #padded(samples: Float32Array, language: string, beam: number): Word[] {
    const lead = LEAD * RATE, padded = new Float32Array(samples.length + 2 * lead)
    padded.set(samples, lead)
    return this.words(padded, language, beam).map((w) => ({ ...w, start: w.start - LEAD, end: w.end - LEAD }))
  }
  /** What was said. Where words went missing it listens again in the simple way, and marks what stays unclear. */
  hear(samples: Float32Array, language: string): string {
    const words = this.#padded(samples, language, 4)
    for (const { from, to, before } of holes(words, samples).reverse()) {
      const again = this.#padded(samples.subarray(from, to), language, 1)
      words.splice(before, 0, ...(again.length ? again : [{ text: MISSED, start: from / RATE, end: to / RATE }]))
    }
    return words.some((w) => w.text !== MISSED) ? written(words) : '' // only noise: nothing was understood
  }
}
