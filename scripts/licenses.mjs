// Collects the licence texts of everything that ships inside the app.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages, bundled = new Set(['react', 'react-dom', 'scheduler', 'pdfjs-dist', 'lucide-react', 'codemirror', 'react-markdown', 'katex', 'remark-gfm', 'remark-math', 'rehype-katex', '@xterm/xterm', '@xterm/addon-fit'])
const out = []
for (const [path, info] of Object.entries(lock)) {
  const name = path.replace(/^.*node_modules\//, '')
  if (!path || (info.dev && !bundled.has(name) && !/^(@codemirror|@lezer|d3-|micromark|mdast|hast|unist|unified|vfile|remark|rehype|katex)/.test(name)) || !existsSync(path)) continue
  const file = readdirSync(path).find((f) => /^(licen[cs]e|copying)/i.test(f))
  out.push(`${'='.repeat(80)}\n${name} ${info.version} (${info.license ?? 'see text'})\n\n${file ? readFileSync(join(path, file), 'utf8').trim() : 'No licence file in the package.'}\n`)
}
out.push(`${'='.repeat(80)}\nfoliate-js (MIT)\n\n${readFileSync('src/renderer/reader/foliate/LICENSE', 'utf8')}`)
out.push(`${'='.repeat(80)}\nTinyASR (Apache-2.0)\n\n${readFileSync('src/main/voice/tinyasr/LICENSE', 'utf8')}`)
mkdirSync('out', { recursive: true }); writeFileSync('out/THIRD-PARTY-LICENSES.txt', out.join('\n')); console.log(out.length, 'licences')
