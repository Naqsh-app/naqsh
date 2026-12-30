// Voice: two downloads, both used only on this computer.
import { useEffect, useState } from 'react'
import type { VoiceState } from '@shared/api'
import { SPOKEN } from '@shared/speech'
import { attempt } from '../app/store'
import { ask, on } from '../bridge'

export function useVoice(): VoiceState {
  const [voice, setVoice] = useState<VoiceState>({ hearing: 'none', speaking: 'none' })
  useEffect(() => { void ask('voice:state').then(setVoice).catch(() => {}); return on('voice:changed', (v) => setVoice((old) => ({ ...old, ...v }))) }, [])
  return voice
}
/** The language you dictate in, on this computer. Empty: the model finds out by itself. */
export const spoken = (): string => localStorage.getItem('spoken') ?? ''
const PARTS = [
  { id: 'hearing', name: 'Dictate', text: 'Speak instead of typing, in Arabic, French, English and many other languages. Uses Whisper (MIT licence).', size: 'about 375 MB' },
  { id: 'speaking', name: 'Read answers aloud', text: 'A voice for 31 languages. Uses Supertonic 3.', size: 'about 150 MB', terms: 'https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE' },
] as const
export function Voice() {
  const voice = useVoice(), [language, setLanguage] = useState(spoken)
  return (
    <section className="settings-part"><h2>Voice</h2>
      <p className="soft">Your voice is turned into text on this computer. Nothing you say is sent anywhere. The text goes to the AI only when you send it.</p>
      {PARTS.map((p) => (
        <div key={p.id} className="settings-row"><div className="grow"><strong>{p.name}</strong><p className="soft">{p.text} {'terms' in p && <button className="link" onClick={() => void ask('app:external', { url: p.terms })}>Terms of use of the voice</button>}</p></div>
          {voice[p.id] === 'ready' ? <span className="good">Ready</span>
            : voice[p.id] === 'installing' ? <span role="status">{Math.round((voice.progress ?? 0) * 100)}%</span>
              : <button className="alt" onClick={() => void attempt(ask('voice:install', { part: p.id }))}>Download, {p.size}</button>}</div>))}
      {voice.hearing === 'ready' && <label className="settings-row"><span className="grow"><strong>I dictate in</strong><span className="soft" style={{ display: 'block' }}>Choose your language if short sentences come out in another one.</span></span>
        <select value={language} onChange={(e) => { localStorage.setItem('spoken', e.target.value); setLanguage(e.target.value) }}><option value="">Find out by itself</option>{SPOKEN.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>}
      {voice.problem && <p className="bad" role="alert">{voice.problem}</p>}
    </section>
  )
}
