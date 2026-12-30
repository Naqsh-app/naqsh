// The wall behind the empty places of the app. It never lies under text you read for long.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Term } from '@shared/api'
import { useLook } from './look'
import { starPoints } from './Star'

/** The same number for the same place, every time, so the wall does not flicker. */
const chance = (a: number, b: number): number => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v) }

function useSize() {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    if (!box.current) return
    const watch = new ResizeObserver(([e]) => { if (e) setSize({ w: Math.ceil(e.contentRect.width), h: Math.ceil(e.contentRect.height) }) })
    watch.observe(box.current)
    return () => watch.disconnect()
  }, [])
  return [box, size] as const
}

/** Stars and crosses. With `terms`, each word is one star: faint when new, outlined when read, full of colour when you explained it. */
function Stars({ w, h, terms }: { w: number; h: number; terms?: Term[] }) {
  const T = 64, cols = Math.ceil(w / T) + 2, rows = Math.ceil(h / T) + 2, left = (w - cols * T) / 2, top = (h - rows * T) / 2 // the pattern is centred
  const cells = useMemo(() => {
    const all = Array.from({ length: cols * rows }, (_, i) => ({ c: i % cols, r: Math.floor(i / cols) }))
    // Words start at the edges and grow inwards: the middle stays calm for what is written there.
    const whole = all.filter(({ c, r }) => left + c * T >= 0 && left + (c + 1) * T <= w && top + r * T >= 0 && top + (r + 1) * T <= h)
    const place = whole.sort((a, b) => edge(b) - edge(a))
    function edge({ c, r }: { c: number; r: number }): number { return Math.max(Math.abs(c + 0.5 - cols / 2) / cols, Math.abs(r + 0.5 - rows / 2) / rows) + chance(c, r) * 0.16 }
    const word = new Map(terms ? place.slice(0, terms.length).map((cell, i) => [`${cell.c},${cell.r}`, terms[i]!]) : [])
    return all.map((cell) => ({ ...cell, term: word.get(`${cell.c},${cell.r}`) }))
  }, [cols, rows, left, top, w, h, terms])
  return (
    <svg width={cols * T} height={rows * T} style={{ marginLeft: left, marginTop: top }} aria-hidden>
      {cells.map(({ c, r, term }) => {
        const x = c * T + T / 2, y = r * T + T / 2, colour = `var(--c${Math.floor(chance(c + 3, r) * 4) + 1})`, luck = chance(r + 9, c)
        const state = term?.state ?? (terms ? undefined : luck > 0.9 ? 'explained' : luck > 0.74 ? 'read' : undefined)
        return (
          <g key={`${c},${r}`} className={`tile ${state ?? ''}`} style={{ animationDelay: `${Math.round((c + r) * 22)}ms` }}>
            <polygon points={starPoints(x, y, T / 2)} fill={state === 'explained' ? colour : 'none'} stroke={state && state !== 'new' ? colour : 'var(--line)'} strokeWidth="1.2" />
            <polygon points={starPoints(x, y, T / 4.4)} fill={state === 'explained' ? 'var(--bg)' : 'none'} stroke={state === 'new' ? 'var(--faint)' : state ? colour : 'var(--line)'} strokeWidth="1" opacity={state ? 1 : 0.7} />
          </g>
        )
      })}
    </svg>
  )
}

/** A field of letters and signs, denser in waves, like old terminal art. */
function Letters({ w, h }: { w: number; h: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { theme } = useLook()
  useEffect(() => {
    const el = canvas.current, pen = el?.getContext('2d')
    if (!el || !pen || !w) return
    const dpr = window.devicePixelRatio || 1, css = getComputedStyle(document.documentElement), colours = [1, 2, 3, 4].map((i) => css.getPropertyValue(`--c${i}`).trim())
    el.width = w * dpr; el.height = h * dpr; pen.scale(dpr, dpr); pen.clearRect(0, 0, w, h)
    pen.font = "13px 'JetBrains Mono', 'DejaVu Sans Mono', Consolas, monospace"; pen.textAlign = 'center'
    const signs = [...' .·:-=+*oxO#%█'], word = [...'NAQSH'], arabic = 'نقش'
    for (let r = 0; r * 17 < h + 17; r++) for (let c = 0; c * 11 < w + 11; c++) {
      const x = c * 11, y = r * 17
      const wave = (Math.sin(x / 90 + Math.cos(y / 130) * 1.7) + Math.sin(y / 70 - x / 210) + Math.cos((x + y) / 160)) / 6 + 0.5
      const luck = chance(c, r), sign = luck > 0.965 ? word[(c + r) % 5]! : signs[Math.min(signs.length - 1, Math.max(0, Math.floor(wave * signs.length)))]!
      if (sign === ' ') continue
      pen.globalAlpha = luck > 0.965 ? 0.75 : 0.1 + wave * 0.26
      pen.fillStyle = colours[Math.floor((x / Math.max(w, 1)) * 2 + (y / Math.max(h, 1)) * 2) % 4]!
      pen.fillText(sign, x, y)
    }
    pen.globalAlpha = 0.5; pen.font = "26px 'Noto Naskh Arabic', 'Amiri', serif"
    for (let i = 0; i < 5; i++) { pen.fillStyle = colours[i % 4]!; pen.fillText(arabic, chance(i, 2) * w, 40 + chance(i, 7) * (h - 60)) }
  }, [w, h, theme])
  return <canvas ref={canvas} style={{ width: w, height: h }} aria-hidden />
}

export function Wall({ terms }: { terms?: Term[] }) {
  const { wall, picture } = useLook()
  const [box, { w, h }] = useSize()
  if (wall === 'none') return null
  return (
    <div ref={box} className={`wall ${wall} ${terms ? 'mine' : ''}`} aria-hidden>
      {wall === 'picture' ? (picture ? <img src={picture} alt="" /> : w > 0 && <Stars w={w} h={h} terms={terms} />) : w > 0 && (wall === 'letters' ? <Letters w={w} h={h} /> : <Stars w={w} h={h} terms={terms} />)}
    </div>
  )
}
/** One star for each word of the project, in a row. */
export function WordStars({ terms }: { terms: Term[] }) {
  if (!terms.length) return null
  return <div className="word-stars" aria-hidden>{terms.slice(0, 60).map((t, i) => <svg key={t.term} viewBox="0 0 24 24" className={t.state}><polygon points={starPoints(12, 12, 10.6)} fill={t.state === 'explained' ? `var(--c${(i % 4) + 1})` : 'none'} stroke={t.state === 'new' ? 'var(--line)' : `var(--c${(i % 4) + 1})`} strokeWidth="1.7"><title>{t.term}</title></polygon></svg>)}</div>
}
