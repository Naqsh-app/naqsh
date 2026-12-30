// @vitest-environment node
import { expect, it } from 'vitest'
import { wordsOf } from '../src/renderer/reader/clean'

it('keeps every word of a heavy page, a line for each paragraph', () => {
  const pages = Array.from({ length: 30_000 }, (_, i) => `<p class="x">Paragraph <b>num</b>ber ${i} &amp; more&#8212;caf&eacute; &lt;p&gt;.</p>`).join('\n')
  const lines = wordsOf(`<html><head><title>no</title><style>p { color: red }</style></head><body><!-- <p>no</p> --><script>if (1 < 2) no()</script>${pages}<p>The last words, 1 < 2.</p></body></html>`).split('\n')
  expect(lines).toHaveLength(30_001)
  expect(lines[0]).toBe('Paragraph number 0 & more\u2014caf&eacute; <p>.')
  expect(lines.at(-1)).toBe('The last words, 1 < 2.')
})
it('needs one pass, whatever the page is made of', () => {
  for (const piece of ['<script>', '<!--', '<style ', '<', '<![CDATA[', '</', '&', '&#', '<a', '<p>', '\n ', '<script/>', '&amp', '<template><']) {
    const page = piece.repeat(Math.floor(3_000_000 / piece.length)), from = performance.now()
    wordsOf(page)
    expect(performance.now() - from, piece).toBeLessThan(3000)
  }
})
it('keeps words, code and formulas as they are meant', () => {
  const eacute = (name: string) => (name === '&eacute;' ? '\u00e9' : name)
  for (const [page, words] of [
    ['<p>it was the\n   worst of\ntimes</p>\n\n<p>two</p>', 'it was the worst of times\ntwo'],
    ['<p>a</p><pre>def f():\n    return 1\n\nf()</pre><p>b</p>', 'a\ndef f():\v    return 1\v\vf()\nb'],
    ['<pre>    first</pre>', '    first'],
    ['<p>one<br/>two</p>', 'one\vtwo'],
    ['<math><mi>x</mi><mo>=</mo><mn>1</mn></math>', 'x = 1'],
    ['<p>&amp;eacute; caf&eacute; &constructor; &#65;</p>', '&eacute; caf\u00e9 &constructor; A'],
    ['<p>a<img alt="a > b" src="x.png"/>c</p>', 'ac'],
    ["<p title='it\"s > x'>d</p><p>e</p>", 'd\ne'],
    ['<p><![CDATA[a < b &amp; c]]></p>', 'a < b &amp; c'],
  ] as const) expect(wordsOf(page, eacute).replace(/ {2}(?=[=\d])/g, ' '), page).toBe(words)
})
it('ends also with quotes that never close', () => {
  for (const piece of ['<a "', "<a '", '<a ">', `<a '"`, '<a b=">" c>', `<p title="'>`, '<a><b "']) {
    const page = `<a "${piece.repeat(Math.floor(3_000_000 / piece.length))}>x`, from = performance.now()
    wordsOf(page)
    expect(performance.now() - from, piece).toBeLessThan(3000)
  }
})
it('shows a formula once, inside its sentence', () => {
  expect(wordsOf('<p>where <math><semantics><mrow><mi>x</mi><mo>=</mo><mn>1</mn></mrow><annotation encoding="application/x-tex">x=1</annotation></semantics></math> holds</p>').replace(/ +/g, ' ')).toBe('where x = 1 holds')
})
