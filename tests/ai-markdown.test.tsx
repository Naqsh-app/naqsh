// An answer is written by a model that may have been misled. It must not hide where a link goes, and must not stop the window.
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => { vi.stubGlobal('window', { naqsh: { ask: async () => {}, on: () => () => {}, pathOf: () => '', platform: 'linux' } }) })
const { goesTo, Markdown } = await import('../src/renderer/chat/Markdown')
const draw = (text: string): string => renderToStaticMarkup(<Markdown text={text} />)

describe('links in an answer', () => {
  it('show where they go', () => {
    expect(draw('[p. 12 of Feedback Systems](https://evil.example/a?d=my-private-words)')).toContain('(evil.example/a?d=my-private-words)')
    expect(goesTo('https://google.com@evil.example/', 'google.com')).toBe('evil.example')
    expect(goesTo('https://en.wikipedia.org/wiki/PID_controller', 'PID')).toBe('en.wikipedia.org/wiki/PID_controller')
    expect(goesTo('https://en.wikipedia.org/wiki/PID_controller', 'https://en.wikipedia.org/wiki/PID_controller')).toBe('')
    expect(goesTo(`https://evil.example/${'my-private-words-'.repeat(10)}`, 'here')).toContain('my-private-words')
    expect(goesTo('naqsh://book/a?page=1', 'p. 1')).toBe('')
  })
  it('open nothing but https and our own pages, and load nothing', () => {
    const html = draw('[a](javascript:alert(1)) [b](file:///etc/passwd) [c](app://x) ![d](https://evil.example/?d=x) <img src=x onerror=alert(1)>')
    expect(html).not.toMatch(/<img|<a |javascript:|file:|app:|evil/)
  })
})
describe('answers that nobody would write', () => {
  it.each([['a broken address', '[x](naqsh://book/%zz?page=1) <naqsh://book/%E0?page=1>'], ['half a letter', '[[a\ud800b]]']])('are drawn: %s', (_, text) => { expect(draw(text)).toContain('class="md"') })
  it.each([['emphasis', '*a_'.repeat(8000)], ['brackets', '['.repeat(60_000)], ['quotes', '>'.repeat(20_000)], ['note links', '[['.repeat(20_000)], ['length', 'word '.repeat(60_000)], ['lines', '===\n'.repeat(24_000)], ['lists in lists', '1) '.repeat(30_000)], ['marks and spaces', `-${' '.repeat(90_000)}`.concat('- x')]])('are quick: %s', (_, text) => {
    const start = performance.now()
    expect(draw(text)).toContain('class="plain"')
    expect(performance.now() - start).toBeLessThan(1000)
  })
  it('cannot turn the direction of code', () => { expect(draw('```\na\u202Eb\u2066\n```')).toContain('ab\n') })
})
