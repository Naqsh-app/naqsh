// Reading aloud: sentence by sentence, so it starts soon and can stop at once.
import { useSyncExternalStore } from 'react'
import { toast } from '../app/store'
import { ask } from '../bridge'
import { sentences, speakable } from '../../main/voice/text'

let context: AudioContext | null = null
let playing: string | null = null // id of the message being read
let turn = 0
const sources = new Set<AudioBufferSourceNode>()
const listeners = new Set<() => void>()
const now = (id: string | null) => { playing = id; listeners.forEach((run) => run()) }

export function hush(): void {
  turn++
  sources.forEach((s) => { s.onended = null; s.stop() })
  sources.clear(); now(null)
}
export async function speak(id: string, markdown: string): Promise<void> {
  hush()
  const mine = turn, parts = sentences(speakable(markdown))
  if (!parts.length) return
  now(id)
  context ??= new AudioContext()
  await context.resume()
  let at = context.currentTime + 0.05
  try {
    for (const text of parts) {
      const { audio, rate } = await ask('voice:say', { text })
      if (mine !== turn) return
      const buffer = context.createBuffer(1, audio.length, rate)
      buffer.copyToChannel(new Float32Array(audio), 0)
      const source = context.createBufferSource()
      source.buffer = buffer; source.connect(context.destination)
      at = Math.max(at, context.currentTime + 0.02)
      source.start(at); at += buffer.duration + 0.12
      sources.add(source); source.onended = () => sources.delete(source)
      while (mine === turn && at - context.currentTime > 6) await new Promise((r) => setTimeout(r, 300)) // stay a little ahead, not a whole answer
    }
    while (mine === turn && context.currentTime < at) await new Promise((r) => setTimeout(r, 100))
    if (mine === turn) now(null)
  } catch (error) { if (mine === turn) { hush(); toast(error instanceof Error ? error.message : String(error), true) } }
}
export const useSpeaking = (): string | null => useSyncExternalStore((run) => { listeners.add(run); return () => listeners.delete(run) }, () => playing)
