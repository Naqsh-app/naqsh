// The speech models: which files, exactly which versions, and how to fetch them safely.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Own } from '@shared/speech'
import { Problem } from '../problem'
import { replace } from '../replace'

export interface Part { folder: string; base: string; files: { name: string; bytes: number; sha256?: string }[] }
// Both come from Hugging Face at a fixed revision. Whisper (MIT) hears about 100 languages; Supertonic 3 (OpenRAIL-M)
// speaks 31. Arabic, French and English are in both.
// TinyASR (Apache 2.0) hears one language, with fewer mistakes than Whisper Small in Arabic and French, and is ten times smaller.
const own = (name: string, bytes: number, sha256: string): Part => ({ folder: `tiny-${name}`, base: 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239/models/',
  files: [{ name, bytes, sha256 }, { name: 'silero_vad.onnx.gz', bytes: 1936861, sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13' }] })
export const PARTS: Record<'hearing' | 'speaking' | Own, Part> = {
  ar: own('ar.tzf.gz', 31288180, 'ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3'),
  en: own('en-ru-uk.tzf.gz', 33400935, '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'),
  fr: own('fr-de.tzf.gz', 32274593, 'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226'),
  hearing: { folder: 'whisper-small', base: 'https://huggingface.co/csukuangfj/sherpa-onnx-whisper-small/resolve/8f3c18b358db4d1f2fc1eae49d75cd20989e4309/',
    files: [
      { name: 'small-encoder.int8.onnx', bytes: 112442483, sha256: '4cbe7b22fa9026b843b60a68640c747de05bafb1a11b57edc0e66c232d9f33a9' },
      { name: 'small-decoder.int8.onnx', bytes: 262226114, sha256: 'acad50b5c782696e91b55914cc5ab4f756f1532f76e22aa6fc615f39fb69a8ee' },
      { name: 'small-tokens.txt', bytes: 816730, sha256: 'b34b360dbb493e781e479794586d661700670d65564001f23024971d1f2fa126' },
    ],
  },
  speaking: {
    folder: 'supertonic-3', base: 'https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4/',
    files: [
      { name: 'duration_predictor.int8.onnx', bytes: 3700147, sha256: 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db' },
      { name: 'text_encoder.int8.onnx', bytes: 36416150, sha256: 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff' },
      { name: 'vector_estimator.int8.onnx', bytes: 78400833, sha256: '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd' },
      { name: 'vocoder.int8.onnx', bytes: 25991073, sha256: 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152' },
      { name: 'voice.bin', bytes: 517168, sha256: '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8' },
      { name: 'unicode_indexer.bin', bytes: 262144, sha256: '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30' },
      { name: 'tts.json', bytes: 8253, sha256: '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09' },
    ],
  },
}
export const megabytes = (part: Part): number => Math.round(part.files.reduce((n, f) => n + f.bytes, 0) / 1e6)

const size = (file: string): Promise<number> => stat(file).then((s) => s.size, () => 0)
async function hash(file: string): Promise<string> {
  const sum = createHash('sha256')
  await pipeline(createReadStream(file), sum)
  return sum.digest('hex')
}
const checked = new Map<string, { mtimeMs: number; size: number; good: boolean }>()
/** Right size and, when a checksum is known, the same content. The answer stays while the file does not change. */
async function good(file: string, bytes: number, sha: string | undefined): Promise<boolean> {
  const info = await stat(file).catch(() => null)
  if (!info || info.size !== bytes) return false
  if (!sha) return true
  const had = checked.get(file); if (had && had.mtimeMs === info.mtimeMs && had.size === info.size) return had.good
  const same = (await hash(file)) === sha
  checked.set(file, { mtimeMs: info.mtimeMs, size: info.size, good: same })
  return same
}
export const installed = async (root: string, part: Part): Promise<boolean> =>
  (await Promise.all(part.files.map((f) => good(join(root, part.folder, f.name), f.bytes, f.sha256)))).every(Boolean)

export interface Options { signal?: AbortSignal; fetcher?: typeof fetch; silence?: number; wait?: number }

/** Adds the missing rest to the half file. Ends when the app quits, when the server goes silent, and when it sends more than the file has. */
async function fetchRest(url: string, half: string, have: number, bytes: number, got: (now: number) => void, { signal, fetcher = fetch, silence = 45_000 }: Options): Promise<void> {
  const quiet = new AbortController()
  const stop = signal ? AbortSignal.any([signal, quiet.signal]) : quiet.signal
  let alarm = setTimeout(() => quiet.abort(), silence)
  try {
    const reply = await fetcher(url, { signal: stop, headers: have ? { Range: `bytes=${have}-` } : {} })
    if (!reply.ok || !reply.body) throw new Error(`the server answered ${reply.status}`)
    const goesOn = reply.status === 206
    let now = goesOn ? have : 0
    const guard = new Transform({ transform(chunk: Buffer, _, next) {
      clearTimeout(alarm)
      alarm = setTimeout(() => quiet.abort(), silence)
      now += chunk.length
      if (now > bytes) { next(new Problem('The file on the server is larger than it should be. It was not installed.')); return }
      got(now)
      next(null, chunk)
    } })
    await pipeline(Readable.fromWeb(reply.body as Parameters<typeof Readable.fromWeb>[0]), guard, createWriteStream(half, { flags: goesOn ? 'a' : 'w' }), { signal: stop })
  } catch (error) {
    throw quiet.signal.aborted ? new Error('the server went silent') : error
  } finally { clearTimeout(alarm) }
}
const offline = (error: unknown): boolean => /ENOTFOUND|EAI_AGAIN|ENETUNREACH/.test((error as { cause?: { code?: string } }).cause?.code ?? '')

/** Downloads what is missing. An interrupted download continues; a file that does not match its checksum is refused. */
export async function install(root: string, part: Part, progress: (done: number) => void, options: Options = {}): Promise<void> {
  const { signal, wait = 1500 } = options
  const folder = join(root, part.folder)
  await mkdir(folder, { recursive: true })
  const total = part.files.reduce((n, f) => n + f.bytes, 0)
  let before = 0
  for (const file of part.files) {
    const target = join(folder, file.name), half = `${target}.part`
    if (!(await good(target, file.bytes, file.sha256))) {
      if ((await size(target)) === file.bytes) await rm(target, { force: true })
      for (let attempt = 1; ; attempt++) {
        signal?.throwIfAborted()
        let have = await size(half)
        if (have > file.bytes) { await rm(half); have = 0 }
        if (have < file.bytes) {
          try {
            await fetchRest(part.base + file.name, half, have, file.bytes, (now) => progress((before + now) / total), options)
          } catch (error) {
            signal?.throwIfAborted() // the half file stays, to continue the next time
            if (error instanceof Problem) { await rm(half, { force: true }); throw error }
            if ((error as NodeJS.ErrnoException).code === 'ENOSPC') { await rm(half, { force: true }); throw new Problem('There is not enough space on this disk for the speech model.') }
            if (offline(error)) throw new Problem('The server of the speech model cannot be reached. Are you online? A download that began continues where it was.')
            if (attempt >= 4) throw new Problem(`The download stopped (${error instanceof Error ? error.message : error}). Try again: it continues where it was.`)
            await new Promise((r) => setTimeout(r, attempt * wait))
            continue
          }
        }
        if ((await size(half)) === file.bytes && (!file.sha256 || (await hash(half)) === file.sha256)) break
        await rm(half, { force: true })
        if (attempt >= 3) throw new Problem('The downloaded speech model is damaged. Try again later.')
      }
      await replace(half, target)
      checked.delete(target)
    }
    progress((before += file.bytes) / total)
  }
}
