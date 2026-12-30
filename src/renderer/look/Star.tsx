// The eight-pointed star (khatam): two squares, turned against each other. The sign of the app and of every tile in it.
const POINTS = (cx: number, cy: number, r: number): string => Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8, d = i % 2 ? r * 0.76537 : r // the inner corners of two crossed squares
  return `${(cx + d * Math.cos(a)).toFixed(2)},${(cy + d * Math.sin(a)).toFixed(2)}`
}).join(' ')
export { POINTS as starPoints }

/** Four stars, one inside the other, down to the light. The app icon has the same shape and colours: scripts/icon.mjs */
export const Logo = ({ size = 22 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
    {([[11.6, '#2747d8'], [8.9, '#2f8bff'], [6.3, '#3fd9d0'], [3.7, '#fff3b0']] as const).map(([r, colour]) => <polygon key={r} points={POINTS(12, 12, r)} fill={colour} stroke={colour} strokeWidth={r * 0.06} strokeLinejoin="round" />)}
  </svg>
)
/** A small star that holds a number or a tick. */
export const StarBadge = ({ colour, filled }: { colour: number; filled: boolean }) => (
  <svg className="star-badge" viewBox="0 0 40 40" aria-hidden><polygon points={POINTS(20, 20, 18.5)} fill={filled ? `var(--c${(colour % 4) + 1})` : 'none'} stroke={`var(--c${(colour % 4) + 1})`} strokeWidth="1.8" strokeLinejoin="round" /></svg>
)
