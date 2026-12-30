// A paper as a link in an answer, and in a step of the reading path.
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'

vi.hoisted(() => { vi.stubGlobal('window', { naqsh: { ask: async () => [], on: () => () => {}, pathOf: () => '', platform: 'linux' } }) })
const { PaperButton, PaperLink, paperOf } = await import('../src/renderer/shelf/PaperButton')

it('knows its own links and no others', () => {
  expect(paperOf('naqsh://paper/2102.13544v3')).toBe('2102.13544')
  expect(paperOf('naqsh://paper/hep-ex/0307015')).toBe('hep-ex/0307015')
  for (const link of ['naqsh://paper/', 'naqsh://paper/%zz', 'naqsh://paper/../x', 'naqsh://book/2102.13544', 'https://arxiv.org/abs/2102.13544', '']) expect(paperOf(link), link).toBeNull()
})
it('says what a click does', () => {
  expect(renderToStaticMarkup(<PaperLink id="2102.13544">OptNet</PaperLink>)).toMatch(/role="button" tabindex="0" title="Add this paper from arXiv to your library">OptNet.*paper, click to add/)
  expect(renderToStaticMarkup(<PaperButton id="2102.13544" title="OptNet" />)).toContain('aria-label="Add: OptNet"')
})
it('links only real papers in an answer, also when the link is written in another way', async () => {
  const { Markdown } = await import('../src/renderer/chat/Markdown')
  const shown = (text: string, papers?: string[]): string => renderToStaticMarkup(<Markdown text={text} papers={papers} />)
  const ways = (id: string): string[] => [`[Name](naqsh://paper/${id})`, `[Name](https://arxiv.org/abs/${id})`, `[Name][1]\n\n[1]: https://arxiv.org/pdf/${id} "x"`, `<https://arxiv.org/abs/${id}>`, `https://arxiv.org/abs/${id}`, `[Name](https://doi.org/10.48550/arXiv.${id})`]
  for (const text of ways('2102.13544')) { expect(shown(text, ['2102.13544']), text).toMatch(/<button|role="button"/); expect(shown(text, []), text).not.toMatch(/<button|<a |role="button"/); expect(shown(text, []), text).toMatch(/Name|2102\.13544/) }
  expect(shown('[Name](naqsh://paper/2102.13544)')).toContain('role="button"') // in a note of yours
  expect(shown('[Name](https://arxiv.org/list/cs.RO/recent)', [])).toContain('<button')
})
