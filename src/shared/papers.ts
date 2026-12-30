// How a paper on arXiv is named. Both halves of the app need it.

const START = /^(?:(?:https?:\/\/)?(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html|format)\/|(?:https?:\/\/doi\.org\/|doi:\s*)?10\.48550\/arxiv\.|arxiv:\s*)/i
const NAME = /^(?:(\d{4}\.\d{4,5})|([a-z]{1,8}(?:-[a-z]{2,4})?)(?:\.[a-z]{2})?\/(\d{7}))(?:v\d{1,3})?(?:\.pdf)?(?:\s*\[[a-z.-]{2,20}\])?\/?(?:[?#]\S*)?$/i

/** The id without its version, "2102.13544" or "hep-ex/0307015", from an id or an address on arxiv.org. Null for anything else. */
export function paperId(text: string): string | null {
  const name = NAME.exec(text.trim().slice(0, 300).replace(START, ''))
  return name ? name[1] ?? `${name[2]!.toLowerCase()}/${name[3]}` : null
}
/** The ids that a text names, wherever they stand in it. */
export const paperIds = (text: string): string[] => [...new Set([...text.matchAll(/(?<![\d.])\d{4}\.\d{4,5}(?!\d)|(?<![a-z.-])[a-z]{1,8}(?:-[a-z]{2,4})?(?:\.[a-z]{2})?\/\d{7}(?!\d)/gi)].flatMap((found) => paperId(found[0]) ?? []))]
/** The paper that a link leads to, in our own way of writing or as an address of arXiv. Null: it looks like one, but no paper has such a number. Undefined: it leads somewhere else. */
export function paperBehind(link: string): string | null | undefined {
  const plain = (text: string): string => { try { return decodeURIComponent(text) } catch { return text } }
  if (link.startsWith(PAPER_LINK)) return paperId(plain(link.slice(PAPER_LINK.length)))
  let url: URL
  try { url = new URL(link) } catch { return undefined }
  const host = url.hostname.replace(/\.$/, ''), path = plain(url.pathname).replace(/\/{2,}/g, '/')
  if (/(?:^|\.)arxiv\.org$/.test(host) && /^\/(?:abs|pdf|html|format|src|e-print)\//i.test(path)) return paperId(path.replace(/^\/[^/]+\//, ''))
  if (/(?:^|\.)doi\.org$/.test(host) && /^\/10\.48550\/arxiv/i.test(path)) return paperId(path.slice(1))
  return undefined
}
/** The paper's page. It always shows the newest version. */
export const paperPage = (id: string): string => `https://arxiv.org/abs/${id}`
/** How an answer of the AI links a paper: naqsh://paper/2102.13544 */
export const PAPER_LINK = 'naqsh://paper/'
