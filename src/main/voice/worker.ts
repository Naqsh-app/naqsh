// Speech runs in its own process: heavy work, and a crash there cannot take the window with it.
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { audible, clean, pieces } from './text'

interface Handle { decodeAsync(stream: Stream): Promise<{ text: string }>; createStream(): Stream }
interface Stream { acceptWaveform(input: { sampleRate: number; samples: Float32Array }): void }
interface Voice { sampleRate: number; generateAsync(input: object): Promise<{ samples: Float32Array; sampleRate: number }> }
interface Sherpa { OfflineRecognizer: { createAsync(config: object): Promise<Handle> }; OfflineTts: { createAsync(config: object): Promise<Voice> } }
type Job = { id: number } & ({ do: 'hear'; folder: string; audio: Float32Array; rate: number; language: string } | { do: 'say'; folder: string; text: string; lang: string })

const sherpa = createRequire(import.meta.url)('sherpa-onnx-node') as Sherpa
let ear: Promise<Handle> | null = null, earFor = '' // the language it was made for
let voice: Promise<Voice> | null = null

async function hear(job: Extract<Job, { do: 'hear' }>): Promise<string> {
  const name = 'small'
  if (earFor !== job.language) { ear = null; earFor = job.language }
  ear ??= sherpa.OfflineRecognizer.createAsync({ featConfig: { sampleRate: 16000, featureDim: 80 }, modelConfig: {
    whisper: { encoder: join(job.folder, `${name}-encoder.int8.onnx`), decoder: join(job.folder, `${name}-decoder.int8.onnx`), language: job.language, task: 'transcribe', tailPaddings: 800 },
    tokens: join(job.folder, `${name}-tokens.txt`), numThreads: 6, provider: 'cpu', debug: 0 } })
  const handle = await ear, heard: string[] = []
  for (const samples of pieces(job.audio, job.rate)) {
    if (!audible(samples, job.rate)) continue // it would invent words for silence
    const stream = handle.createStream()
    stream.acceptWaveform({ sampleRate: job.rate, samples })
    heard.push(clean((await handle.decodeAsync(stream)).text))
  }
  return heard.filter(Boolean).join(' ')
}
async function say(job: Extract<Job, { do: 'say' }>): Promise<{ audio: Float32Array; rate: number }> {
  const at = (file: string) => join(job.folder, file)
  voice ??= sherpa.OfflineTts.createAsync({ maxNumSentences: 1, model: { numThreads: 4, provider: 'cpu', debug: false, supertonic: {
    durationPredictor: at('duration_predictor.int8.onnx'), textEncoder: at('text_encoder.int8.onnx'), vectorEstimator: at('vector_estimator.int8.onnx'), vocoder: at('vocoder.int8.onnx'),
    ttsJson: at('tts.json'), unicodeIndexer: at('unicode_indexer.bin'), voiceStyle: at('voice.bin') } } })
  // Electron does not allow buffers that point into the library's own memory, so ask for copies.
  const made = await (await voice).generateAsync({ text: job.text, enableExternalBuffer: false, generationConfig: { sid: 6, speed: 1.1, numSteps: 6, extra: { lang: job.lang } } })
  return { audio: Float32Array.from(made.samples), rate: made.sampleRate }
}
let queue: Promise<unknown> = Promise.resolve()
process.parentPort.on('message', ({ data }: { data: Job }) => {
  queue = queue.then(async () => {
    try { process.parentPort.postMessage({ id: data.id, value: data.do === 'hear' ? await hear(data) : await say(data) }) }
    catch (error) { if (data.do === 'hear') ear = null; else voice = null; process.parentPort.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) }) }
  })
})
