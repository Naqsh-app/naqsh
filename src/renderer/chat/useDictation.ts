// Talk instead of typing. The sound is turned into text on this computer.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { VoiceState } from '@shared/api'
import { attempt, openView, toast } from '../app/store'
import { ask, on } from '../bridge'
import { canHear, MISSED } from '@shared/speech'
import { spoken } from '../settings/Voice'

const RATE = 16000
/** One recording, from the click until the microphone is off. There is never more than one. */
interface Recording { over: boolean; finish?: () => Promise<void> }
/** begin: what you want to know again when the words come, such as the chat you were in when you began to speak. */
export function useDictation<T = undefined>(heard: (text: string, began: T) => void, begin: () => T = () => undefined as T) {
  const [voice, setVoice] = useState<VoiceState>({ hearing: 'none', speaking: 'none' })
  const [state, setState] = useState<'idle' | 'starting' | 'listening' | 'writing'>('idle')
  const now = useRef<Recording | null>(null)
  const sink = useRef(heard), from = useRef(begin)
  sink.current = heard; from.current = begin
  useEffect(() => { void ask('voice:state').then(setVoice).catch(() => {}); return on('voice:changed', setVoice) }, [])

  const start = useCallback(async (mine: Recording) => {
    const began = from.current(), language = spoken()
    let stream: MediaStream | null = null, context: AudioContext | null = null
    /** Everything off, however far it came. Only then may the button say that it is off. */
    const release = async () => {
      mine.over = true
      stream?.getTracks().forEach((t) => t.stop())
      await context?.close().catch(() => {})
      if (now.current === mine) now.current = null
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      if (mine.over) return await release() // you left while the microphone was starting
      context = new AudioContext({ sampleRate: RATE })
      const source = context.createMediaStreamSource(stream)
      await context.audioWorklet.addModule(new URL('./recorder.js', import.meta.url))
      if (mine.over) return await release()
      const recorder = new AudioWorkletNode(context, 'recorder')
      const parts: Float32Array[] = []
      recorder.port.onmessage = (e: MessageEvent<Float32Array>) => { parts.push(e.data) }
      source.connect(recorder)
      void ask('voice:hear', { audio: new Float32Array(0), rate: RATE, done: false, language }).catch(() => {}) // loads the model while you speak
      mine.finish = async () => {
        if (mine.over) return
        await release()
        /** Another recording may run already. Then the button shows that one. */
        const show = (next: 'idle' | 'writing') => { if (!now.current) setState(next) }
        const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
        let at = 0
        for (const p of parts) { audio.set(p, at); at += p.length }
        if (audio.length < RATE / 3) return show('idle')
        show('writing')
        const text = await attempt(ask('voice:hear', { audio, rate: RATE, done: true, language }))
        show('idle')
        if (text?.includes(MISSED)) toast('Some of what you said could not be written down. Look for [...].', true)
        if (text?.trim()) sink.current(text.trim(), began)
        else if (text !== undefined) toast('Nothing was understood. Try again, closer to the microphone.')
      }
      for (const track of stream.getTracks()) track.onended = () => void mine.finish?.() // it was unplugged
      setState('listening')
    } catch (error) { await release(); throw error }
  }, [])
  const toggle = useCallback(() => {
    if (now.current) return void now.current.finish?.() // while it is starting, a second click does nothing
    if (!canHear(voice, spoken())) { openView('settings'); return toast(voice.hearing === 'installing' || Object.values(voice.own ?? {}).includes('installing') ? 'The speech model is still downloading.' : 'Voice needs a speech model first. You find it in Settings.') }
    setState('starting')
    void start(now.current = { over: false }).catch((error: Error) => { if (!now.current) setState('idle'); toast(error.name === 'NotAllowedError' || error.name === 'NotFoundError' ? 'No microphone was found or allowed.' : error.message, true) })
  }, [start, voice])
  useEffect(() => () => { const last = now.current; if (last?.finish) void last.finish(); else if (last) last.over = true }, [])
  return { state, toggle, hint: state === 'listening' ? 'Click again when you are done' : state === 'starting' ? 'The microphone is starting' : state === 'writing' ? 'Writing down what you said' : 'Dictate (Ctrl+D)' }
}
