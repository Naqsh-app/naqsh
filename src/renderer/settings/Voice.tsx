// Voice: a model that hears and one that speaks, both used only on this computer.
import { useEffect, useState } from 'react'
import type { VoiceState } from '@shared/api'
import { isOwn, OWN, type Own, SPOKEN } from '@shared/speech'
import { attempt } from '../app/store'
import { ask, on } from '../bridge'

export function useVoice(): VoiceState {
  const [voice, setVoice] = useState<VoiceState>({ hearing: 'none', speaking: 'none' })
  useEffect(() => { void ask('voice:state').then(setVoice).catch(() => {}); return on('voice:changed', (v) => setVoice((old) => ({ ...old, ...v }))) }, [])
  return voice
}
/** The language you dictate in, on this computer. Empty: Whisper finds out by itself. */
export const spoken = (): string => localStorage.getItem('spoken') ?? ''
/** In Settings: the language of this computer, until you choose. Whoever has Whisper already goes on with it. */
const first = (voice: VoiceState): string => localStorage.getItem('spoken') ?? (voice.hearing === 'ready' ? '' : OWN.find((code) => navigator.language.startsWith(code)) ?? '')
const NAMES = new Map(SPOKEN)

export function Voice() {
  const voice = useVoice(), [chosen, setChosen] = useState<string | null>(null)
  const language = chosen ?? first(voice), own = isOwn(language) ? language : null
  const choose = (code: string) => { localStorage.setItem('spoken', code); setChosen(code) }
  const get = (part: 'hearing' | 'speaking' | Own, state: string | undefined, size: string) => state === 'ready' ? <span className="good">Ready</span>
    : state === 'installing' ? <span role="status">{Math.round((voice.progress ?? 0) * 100)}%</span>
      : <button className="alt" onClick={() => { if (part !== 'speaking') choose(language); void attempt(ask('voice:install', { part })) }}>Download, {size}</button>
  const more = (url: string, name: string) => <button className="link" onClick={() => void ask('app:external', { url })}>{name}</button>
  return (
    <section className="settings-part"><h2>Voice</h2>
      <p className="soft">Your voice is turned into text on this computer, and the recording is not kept. The text goes to the AI when you send it. With Hands-free on, it is sent as soon as you stop.</p>
      <label className="settings-row"><span className="grow"><strong>I dictate in</strong><span className="soft" style={{ display: 'block' }}>Arabic, English and French have a small model of their own. It hears one language at a time.</span></span>
        <select value={language} onChange={(e) => choose(e.target.value)}>
          <optgroup label="A small model">{OWN.map((code) => <option key={code} value={code}>{NAMES.get(code)}</option>)}</optgroup>
          <optgroup label="A large model"><option value="">A mix, or another language</option>{SPOKEN.filter(([code]) => !isOwn(code)).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</optgroup></select></label>
      <div className="settings-row"><div className="grow"><strong>Dictate</strong><p className="soft">{own
        ? <>Speak instead of typing. Uses {more('https://github.com/dkaraush/tinyasr', 'TinyASR')} by Telegram (Apache licence). Check numbers and units before you send.{voice.hearing === 'ready' && voice.own?.[own] !== 'ready' && ' Until you download it, Whisper is used.'}</>
        : 'Speak instead of typing, in about 100 languages. Uses Whisper (MIT licence). Check numbers and units before you send.'}</p></div>
        {own ? get(own, voice.own?.[own], 'about 35 MB') : get('hearing', voice.hearing, 'about 375 MB')}</div>
      <div className="settings-row"><div className="grow"><strong>Read answers aloud</strong><p className="soft">A voice for 31 languages. Uses Supertonic 3. {more('https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE', 'Terms of use of the voice')}</p></div>{get('speaking', voice.speaking, 'about 150 MB')}</div>
      {voice.problem && <p className="bad" role="alert">{voice.problem}</p>}
    </section>
  )
}
