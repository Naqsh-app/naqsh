// Talk instead of typing. The sound is turned into text on this computer.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { VoiceState } from '@shared/api'
import { attempt, openView, toast } from '../app/store'
import { ask, on } from '../bridge'
import { canHear, MISSED } from '@shared/speech'
import { spoken } from '../settings/Voice'

const RATE = 16000
export function useDictation(heard: (text: string) => void) {
  const [voice, setVoice] = useState<VoiceState>({ hearing: 'none', speaking: 'none' })
  const [state, setState] = useState<'idle' | 'listening' | 'writing'>('idle')
  const stopper = useRef<(() => Promise<void>) | null>(null)
  const gone = useRef(false)
  const sink = useRef(heard)
  sink.current = heard
  useEffect(() => { void ask('voice:state').then(setVoice).catch(() => {}); return on('voice:changed', setVoice) }, [])

  const start = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
    if (gone.current) return stream.getTracks().forEach((t) => t.stop()) // you left while the microphone was starting
    const context = new AudioContext({ sampleRate: RATE })
    const source = context.createMediaStreamSource(stream)
    await context.audioWorklet.addModule(new URL('./recorder.js', import.meta.url))
    const recorder = new AudioWorkletNode(context, 'recorder')
    const parts: Float32Array[] = []
    recorder.port.onmessage = (e: MessageEvent<Float32Array>) => { parts.push(e.data) }
    source.connect(recorder)
    setState('listening')
    void ask('voice:hear', { audio: new Float32Array(0), rate: RATE, done: false, language: spoken() }).catch(() => {}) // loads the model while you speak
    stopper.current = async () => {
      stopper.current = null
      stream.getTracks().forEach((t) => t.stop())
      await context.close()
      const audio = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
      let at = 0
      for (const p of parts) { audio.set(p, at); at += p.length }
      if (audio.length < RATE / 3) return setState('idle')
      setState('writing')
      const text = await attempt(ask('voice:hear', { audio, rate: RATE, done: true, language: spoken() }))
      setState('idle')
      if (text?.includes(MISSED)) toast('Some of what you said could not be written down. Look for [...].', true)
      if (text?.trim()) sink.current(text.trim())
      else if (text !== undefined) toast('Nothing was understood. Try again, closer to the microphone.')
    }
  }, [])
  const toggle = useCallback(() => {
    if (stopper.current) return void stopper.current()
    if (!canHear(voice, spoken())) { openView('settings'); return toast(voice.hearing === 'installing' || Object.values(voice.own ?? {}).includes('installing') ? 'The speech model is still downloading.' : 'Voice needs a speech model first. You find it in Settings.') }
    void start().catch((error: Error) => { setState('idle'); toast(error.name === 'NotAllowedError' || error.name === 'NotFoundError' ? 'No microphone was found or allowed.' : error.message, true) })
  }, [start, voice])
  useEffect(() => { gone.current = false; return () => { gone.current = true; void stopper.current?.() } }, [])
  return { state, toggle, hint: state === 'listening' ? 'Click again when you are done' : state === 'writing' ? 'Writing down what you said' : 'Dictate (Ctrl+D)' }
}
