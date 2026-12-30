// A picture in the project, such as a plot that your program made. It changes here when the program makes it again.
import { useEffect, useState } from 'react'
import { pictureType } from '@shared/pictures'
import { why } from '../app/store'
import { ask, on } from '../bridge'
import './editor.css'

export function Picture({ path }: { path: string }) {
  const [shown, setShown] = useState<{ url?: string; size?: string; problem?: string }>({})
  const [whole, setWhole] = useState(false) // at its own size
  useEffect(() => {
    let url = '', gone = false, asked = 0
    const load = async () => {
      const mine = ++asked
      const next = await ask('files:picture', { path }).then((bytes) => ({ url: URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: pictureType(bytes) ?? '' })) }), (error: unknown) => ({ problem: why(error) }))
      if (gone || mine !== asked) { if ('url' in next) URL.revokeObjectURL(next.url); return }
      if (url) URL.revokeObjectURL(url)
      url = 'url' in next ? next.url : ''
      setShown(next)
    }
    void load()
    const stop = on('files:changed', ({ paths }) => { if (paths.includes(path)) void load() })
    return () => { gone = true; stop(); if (url) URL.revokeObjectURL(url) }
  }, [path])
  if (shown.problem) return <div className="page-empty"><p>{shown.problem}</p></div>
  if (!shown.url) return null
  return <div className={`picture ${whole ? 'whole' : ''}`}>
    <div className="picture-bar"><span className="soft grow">{shown.size}</span><button className="link" onClick={() => setWhole(!whole)}>{whole ? 'Fit to the window' : 'Show at full size'}</button></div>
    <div className="picture-in"><img src={shown.url} alt={path.replace(/^.*\//, '')} onLoad={(e) => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; setShown((s) => ({ ...s, size: `${w} × ${h}` })) }} onError={() => setShown({ problem: 'This file cannot be shown as a picture. It may be damaged.' })} /></div></div>
}
