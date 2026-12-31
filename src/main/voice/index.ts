// Speech in and out, on this computer. Your voice never leaves it.
import { join } from 'node:path'
import { app, utilityProcess, type UtilityProcess } from 'electron'
import type { VoiceState } from '@shared/api'
import { answer, Problem, tell } from '../bus'
import { install, installed, megabytes, PARTS } from './files'
import { isOwn, OWN, SPOKEN } from '@shared/speech'
import { languageOf, speakable } from './text'

type PartName = keyof typeof PARTS
let state: VoiceState = { hearing: 'missing', speaking: 'missing', own: { ar: 'missing', en: 'missing', fr: 'missing' } }
const loading = new Map<PartName, number>() // how much of each download is here
const quitting = new AbortController()
/** Of everything that is being downloaded now, because the window shows one number. */
function progress(): number | undefined {
  const all = [...loading].map(([part, done]) => ({ size: megabytes(PARTS[part]), done }))
  return all.length ? all.reduce((n, p) => n + p.done * p.size, 0) / all.reduce((n, p) => n + p.size, 0) : undefined
}
const change = (next: Partial<VoiceState>): void => { state = { ...state, ...next }; tell('voice:changed', state) }
const now = (part: PartName) => (isOwn(part) ? state.own![part] : state[part])
const becomes = (part: PartName, next: 'missing' | 'installing' | 'ready'): Partial<VoiceState> => (isOwn(part) ? { own: { ...state.own!, [part]: next } } : { [part]: next })
const root = (): string => join(app.getPath('userData'), 'voice')

let worker: UtilityProcess | null = null
let jobs = 0
const waiting = new Map<number, { done: (value: unknown) => void; failed: (error: Error) => void }>()
function run<T>(job: object): Promise<T> {
  if (!worker) {
    worker = utilityProcess.fork(join(import.meta.dirname, 'voice-worker.js'), [], { serviceName: 'NAQSH speech' })
    worker.on('message', (reply: { id: number; value?: unknown; error?: string }) => {
      const one = waiting.get(reply.id)
      waiting.delete(reply.id)
      if (reply.error === undefined) one?.done(reply.value)
      else { console.error('speech:', reply.error); one?.failed(new Problem('The speech model could not do that. Try again.')) }
    })
    worker.on('exit', () => { worker = null; waiting.forEach((w) => w.failed(new Problem('Speech stopped. Try again.'))); waiting.clear() })
  }
  const id = ++jobs
  return new Promise<T>((done, failed) => { waiting.set(id, { done: done as (value: unknown) => void, failed }); worker!.postMessage({ id, ...job }) })
}

export function startVoice(): void {
  app.on('will-quit', () => quitting.abort())
  void Promise.all((['hearing', 'speaking', ...OWN] as const).map(async (part) => { const there = await installed(root(), PARTS[part]); change(becomes(part, there ? 'ready' : 'missing')) }))
  answer('voice:state', () => ({ ...state, downloadMB: megabytes(PARTS.hearing) + megabytes(PARTS.speaking) }))
  answer('voice:install', async ({ part }: { part: PartName }) => {
    if (!Object.hasOwn(PARTS, part) || now(part) === 'installing' || now(part) === 'ready') return
    loading.set(part, 0)
    change({ ...becomes(part, 'installing'), progress: progress(), problem: undefined })
    try {
      await install(root(), PARTS[part], (done) => { if (done - loading.get(part)! > 0.01) { loading.set(part, done); change({ progress: progress() }) } }, { signal: quitting.signal })
      loading.delete(part)
      change({ ...becomes(part, 'ready'), progress: progress() })
    } catch (error) {
      if (quitting.signal.aborted) return
      loading.delete(part)
      change({ ...becomes(part, 'missing'), progress: progress(), problem: error instanceof Error ? error.message : String(error) })
      throw error
    }
  })
  answer('voice:hear', ({ audio, rate, language }) => {
    const own = isOwn(language) && state.own![language] === 'ready' ? language : null
    if (!own && state.hearing !== 'ready') throw new Problem('Voice needs a speech model first. You find it in Settings.')
    if (!audio || !Number.isFinite(rate) || rate <= 0) throw new Problem('There is nothing to hear.')
    if (audio.length > rate * 600) throw new Problem('That was more than ten minutes. Dictate in shorter parts.')
    if (own) return run<string>({ do: 'hear', own: PARTS[own].files[0]!.name, folder: join(root(), PARTS[own].folder), audio, rate, language: own })
    return run<string>({ do: 'hear', folder: join(root(), PARTS.hearing.folder), audio, rate, language: SPOKEN.some(([code]) => code === language) ? language! : '' })
  })
  answer('voice:say', ({ text }) => {
    if (state.speaking !== 'ready') throw new Problem('Reading aloud needs a voice first. You find it in Settings.')
    const words = speakable(String(text ?? '')).slice(0, 600)
    return run({ do: 'say', folder: join(root(), PARTS.speaking.folder), text: words, lang: languageOf(words) })
  })
}
