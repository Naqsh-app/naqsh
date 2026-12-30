// Settings: colours and the wall.
import { useRef } from 'react'
import { attempt } from '../app/store'
import { pictureFrom, setLook, useLook } from './look'
import { THEMES, WALLS } from './themes'

export function Appearance() {
  const look = useLook(), file = useRef<HTMLInputElement>(null)
  const choosePicture = async (picked?: File) => {
    if (!picked) return
    const picture = await attempt(pictureFrom(picked).catch(() => { throw new Error('This file is not a picture the app can read.') }))
    if (picture) setLook({ wall: 'picture', picture })
  }
  return (
    <section className="settings-part"><h2>Look</h2>
      <div className="swatches" role="radiogroup" aria-label="Colours">{THEMES.map((t) => (
        <button key={t.id} role="radio" aria-checked={look.theme === t.id} onClick={() => setLook({ theme: t.id })}>
          <span className="swatch" style={{ background: t.colours.bg, borderColor: t.colours.line }}>{(['c1', 'c2', 'c3', 'c4'] as const).map((c) => <i key={c} style={{ background: t.colours[c] }} />)}</span>{t.name}</button>))}</div>
      <p className="soft" style={{ margin: '16px 0 8px' }}>The wall behind empty places. In a project, every star is one of your words. It fills with colour when you explained the word yourself.</p>
      <div className="modes wide" role="radiogroup" aria-label="Wall">{WALLS.map((w) => <button key={w.id} role="radio" aria-checked={look.wall === w.id} onClick={() => (w.id === 'picture' && !look.picture ? file.current?.click() : setLook({ wall: w.id }))}>{w.name}</button>)}</div>
      {look.wall === 'picture' && <button className="link" style={{ marginTop: 8 }} onClick={() => file.current?.click()}>Choose another picture</button>}
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { void choosePicture(e.target.files?.[0]); e.target.value = '' }} />
    </section>
  )
}
