// Draws the app icon: node scripts/icon.mjs (needs Chrome). Four eight-pointed stars, one inside the other, down to the light.
// Each layer is shaded with its own sign, as in ASCII art: : + * # from thin to dense. Small sizes have no signs, they would
// only be dust there. The same stars, without signs, are the Logo in src/renderer/look/Star.tsx.
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const C = 256, SIZES = [212, 164, 116, 68], COLOURS = ['#2747d8', '#2f8bff', '#3fd9d0', '#fff3b0'], INK = ['#6f8dff', '#a9d5ff', '#12909a', '#e3b440']
const points = (r) => Array.from({ length: 16 }, (_, i) => { const a = (i * Math.PI) / 8 - Math.PI / 2, d = i % 2 ? r * 0.76537 : r; return [C + d * Math.cos(a), C + d * Math.sin(a)] })
const inside = (r, x, y) => { const p = points(r); let is = false; for (let i = 0, j = 15; i < 16; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) is = !is; return is }
const star = (r, colour) => { const round = Math.max(8, r * 0.14); return `<polygon points="${points(r - round / 2).map((p) => p.map((v) => v.toFixed(1)).join()).join(' ')}" fill="${colour}" stroke="${colour}" stroke-width="${round.toFixed(1)}" stroke-linejoin="round"/>` }
const SIGN = [
  (x, y) => `M${x} ${y - 3.4}h.01M${x} ${y + 3.4}h.01`, // :
  (x, y) => `M${x - 4.6} ${y}h9.2M${x} ${y - 4.6}v9.2`, // +
  (x, y) => `M${x} ${y - 5}v10M${x - 4.4} ${y - 2.5}l8.8 5M${x - 4.4} ${y + 2.5}l8.8 -5`, // *
  (x, y) => `M${x - 5} ${y - 2.2}h10M${x - 5} ${y + 2.2}h10M${x - 1.4} ${y - 5}l-1.6 10M${x + 3} ${y - 5}l-1.6 10`, // #
]
const STEP = 17, WIDTH = [3.6, 2.2, 2, 1.7]
function signs() {
  const paths = ['', '', '', '']
  for (let row = -13; row <= 13; row++) for (let column = -13; column <= 13; column++) {
    const x = C + column * STEP, y = C + row * STEP
    const layer = SIZES.findLastIndex((r) => inside(r - 10, x, y))
    if (layer < 0 || (layer < 3 && inside(SIZES[layer + 1] + 9, x, y))) continue // keep the edges clean
    paths[layer] += SIGN[layer](x, y)
  }
  return paths.map((d, i) => `<path d="${d}" fill="none" stroke="${INK[i]}" stroke-width="${WIDTH[i]}" stroke-linecap="round"/>`).join('')
}
const draw = (withSigns) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g" x1="0" y1="0" x2=".7" y2="1"><stop offset="0" stop-color="#16204f"/><stop offset="1" stop-color="#0a0f2b"/></linearGradient></defs><rect x="16" y="16" width="480" height="480" rx="112" fill="url(#g)"/>${SIZES.map((r, i) => star(r, COLOURS[i])).join('')}${withSigns ? signs() : ''}</svg>`

mkdirSync('build/icons', { recursive: true })
writeFileSync('build/icon.svg', draw(true))
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' }), page = await browser.newPage()
for (const size of [16, 24, 32, 48, 64, 128, 256, 512, 1024]) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<style>body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${draw(size >= 128)}`)
  await page.screenshot({ path: size === 1024 ? 'build/icon.png' : `build/icons/${size}x${size}.png`, omitBackground: true })
}
await browser.close()
