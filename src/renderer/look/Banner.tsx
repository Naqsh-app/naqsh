// NAQSH in terminal block letters. Drawn as shapes, not as text, so it is sharp and the same with every font.
import { useMemo } from 'react'

export const ART = [
  '███╗   ██╗ █████╗  ██████╗ ███████╗██╗  ██╗',
  '████╗  ██║██╔══██╗██╔═══██╗██╔════╝██║  ██║',
  '██╔██╗ ██║███████║██║   ██║███████╗███████║',
  '██║╚██╗██║██╔══██║██║▄▄ ██║╚════██║██╔══██║',
  '██║ ╚████║██║  ██║╚██████╔╝███████║██║  ██║',
  '╚═╝  ╚═══╝╚═╝  ╚═╝ ╚══▀▀═╝ ╚══════╝╚═╝  ╚═╝',
]
const W = 10, H = 20, D = 2 // one character, and half the gap of a double line
const ARMS: Record<string, [number, number]> = { '╗': [-1, 1], '╔': [1, 1], '╝': [-1, -1], '╚': [1, -1] } // left or right, up or down
function line(char: string, x: number, y: number): string {
  const cx = x + W / 2, cy = y + H / 2
  if (char === '═') return `M${x} ${cy - D}h${W}M${x} ${cy + D}h${W}`
  if (char === '║') return `M${cx - D} ${y}v${H}M${cx + D} ${y}v${H}`
  const [h, v] = ARMS[char] ?? [0, 0]
  if (!h) return ''
  const edge = cx + (h * W) / 2, end = cy + (v * H) / 2
  return [-1, 1].map((side) => `M${edge} ${cy + side * v * D}H${cx + side * h * D}V${end}`).join('')
}
export function Banner({ width = 560 }: { width?: number }) {
  const { blocks, lines } = useMemo(() => {
    const blocks: { x: number; y: number; h: number; column: number }[] = [], lines: { d: string; column: number }[] = []
    ART.forEach((row, r) => [...row].forEach((char, c) => {
      const x = c * W, y = r * H
      if (char === '█') blocks.push({ x, y, h: H, column: c })
      else if (char === '▄') blocks.push({ x, y: y + H / 2, h: H / 2, column: c })
      else if (char === '▀') blocks.push({ x, y, h: H / 2, column: c })
      else { const d = line(char, x, y); if (d) lines.push({ d, column: c }) }
    }))
    return { blocks, lines }
  }, [])
  const wide = ART[0]!.length * W, high = ART.length * H
  return (
    <svg className="banner" role="img" aria-label="NAQSH" viewBox={`-2 0 ${wide + 4} ${high}`} width={width} style={{ maxWidth: '100%' }}>
      <defs><linearGradient id="banner-ink" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={wide} y2={high}>
        {['var(--c1)', 'var(--c3)', 'var(--c4)', 'var(--c2)'].map((colour, i) => <stop key={i} offset={i / 3} stopColor={colour} />)}
      </linearGradient></defs>
      <g fill="url(#banner-ink)">{blocks.map((b, i) => <rect key={i} x={b.x - 0.5} y={b.y - 0.5} width={W + 1} height={b.h + 1} style={{ animationDelay: `${b.column * 16}ms` }} />)}</g>
      <g fill="none" stroke="url(#banner-ink)" strokeWidth="1.3" opacity=".55">{lines.map((l, i) => <path key={i} d={l.d} style={{ animationDelay: `${l.column * 16 + 120}ms` }} />)}</g>
    </svg>
  )
}
