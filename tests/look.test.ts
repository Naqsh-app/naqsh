import { describe, expect, it } from 'vitest'
import { ART } from '../src/renderer/look/Banner'
import { THEMES } from '../src/renderer/look/themes'

const light = (hex: string): number => { const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! }
const contrast = (a: string, b: string): number => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05) }

describe('look', () => {
  it.each(THEMES)('$name can be read', ({ colours: c }) => {
    for (const ground of [c.bg, c.panel, c.bar, c.raised]) {
      expect(contrast(c.ink, ground), 'text').toBeGreaterThan(7); expect(contrast(c.soft, ground), 'soft text').toBeGreaterThan(4.5); expect(contrast(c.faint, ground), 'faint text').toBeGreaterThan(4.5)
    }
    for (const colour of [c.accent, c.good, c.bad]) expect(contrast(colour, c.bg)).toBeGreaterThan(4.5)
    expect(contrast(c['on-accent'], c.accent)).toBeGreaterThan(4.5)
    for (const tile of [c.c1, c.c2, c.c3, c.c4]) expect(contrast(tile, c.bg)).toBeGreaterThan(2.8)
    for (const value of Object.values(c)) expect(value).toMatch(/^#[0-9a-f]{6}$/)
  })
  it('has straight letters', () => expect(new Set(ART.map((row) => [...row].length)).size).toBe(1))
})
