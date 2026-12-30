// Notes are .md files. This finds their titles, their links, and words in them. The text itself is never changed.
import { readdir, readFile, stat } from 'node:fs/promises'
import { basename, join } from 'node:path'
import type { NoteHit, Place } from '@shared/api'
import { own } from '../contained'
import { plain } from './words'

export interface Note { path: string; title: string; text: string } // path from the workspace: "notes/Feedback.md"
export interface NoteLinks {
  names: string[] // [[wiki links]], without label and heading
  places: Place[] // links to pages of books
  files: string[] // links to other files, as written
}

/** The text without code and front matter, with the same number of lines. Links in code are not links. */
export function prose(text: string): string {
  const empty = (part: string): string => part.replace(/[^\n]/g, ' ')
  let fence = ''
  const lines = text.replace(/^---\r?\n[\s\S]*?\r?\n---(?=\r?\n|$)/, empty).split('\n').map((line) => {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = ''; return '' }
    if (mark) { fence = mark; return '' }
    return line
  })
  return lines.join('\n').replace(/(?<!`)`[^`\n]+`(?!`)/g, empty)
}
export function noteTitle(text: string, file: string): string {
  const heading = /^ {0,3}#{1,6}[ \t]+(\S.*)$/m.exec(prose(text))?.[1]?.slice(0, 300).trimEnd().replace(/\s+#+$/, '')
  const clean = heading?.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|\*|__|`)(\S(?:.*?\S)?)\1/g, '$2').trim()
  return clean || basename(file).replace(/\.md$/i, '')
}
const decode = (text: string): string => { try { return decodeURIComponent(text) } catch { return text } }
/** naqsh://book/<id>?page=12&quote=... */
export function placeOfLink(link: string): Place | null {
  const match = /^naqsh:\/\/book\/([^/?#\s]+)\/?(?:\?(.*))?$/s.exec(link.trim())
  if (!match) return null
  const values = new URLSearchParams((match[2] ?? '').replace(/&amp;/g, '&'))
  const page = Number(values.get('page') ?? 1)
  const quote = values.get('quote')?.trim()
  return Number.isInteger(page) && page > 0 ? { bookId: decode(match[1]!), page, ...(quote ? { quote } : {}) } : null
}
const FAR = 1000 // characters. With a longer label or address it is not a link any more
/** [label](address), [label](<address>) and [label](address "title"), each on one line. Looks only a short way around each "](", so no text can make it slow. */
export function pageLinks(text: string): { from: number; to: number; label: string; target: string }[] {
  const links: ReturnType<typeof pageLinks> = []
  for (let at = text.indexOf(']('), tries = 0; at >= 0 && tries < 20_000; at = text.indexOf('](', at + 1), tries++) {
    let from = -1, to = -1
    const first = Math.max(links.at(-1)?.to ?? 0, at - FAR), last = Math.min(text.length, at + FAR)
    for (let i = at - 1, depth = 0; i >= first && text[i] !== '\n'; i--) {
      if (text[i] === ']') depth++
      else if (text[i] === '[' && depth-- === 0) { from = i; break }
    }
    const angle = from >= 0 && text[at + 2] === '<'
    for (let i = at + 2, depth = 0, inside = angle; from >= 0 && i < last && text[i] !== '\n'; i++) {
      if (inside) inside = text[i] !== '>'
      else if (text[i] === '(') depth++
      else if (text[i] === ')' && depth-- === 0) { to = i + 1; break }
    }
    if (to < 0) continue
    let target = text.slice(at + 2, to - 1).trim()
    const title = target.endsWith('"') ? target.lastIndexOf('"', target.length - 2) : -1
    if (title > 0 && /\s/.test(target[title - 1]!)) target = target.slice(0, title).trimEnd()
    if (angle) target = target.slice(1, target.indexOf('>')).trim()
    links.push({ from, to, label: text.slice(from + 1, at), target })
  }
  return links
}
function withoutLinks(text: string, instead: (label: string) => string): string {
  let out = '', at = 0
  for (const link of pageLinks(text)) { out += text.slice(at, link.from) + instead(link.label); at = link.to }
  return out + text.slice(at)
}
export function linksOf(text: string): NoteLinks {
  const links: NoteLinks = { names: [], places: [], files: [] }
  const clean = prose(text)
  for (const match of clean.matchAll(/\[\[([^[\]\n|#]*)(?:#[^[\]\n|]*)?(?:\|[^[\]\n]*)?\]\]/g)) if (match[1]!.trim()) links.names.push(match[1]!.trim())
  const take = (target: string): void => {
    const place = placeOfLink(target)
    if (place) links.places.push(place)
    else if (target.startsWith('naqsh://note/')) links.names.push(decode(target.slice('naqsh://note/'.length)))
    else if (target && !/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(target)) links.files.push(decode(target.split('#')[0]!.split('?')[0]!))
  }
  for (const link of pageLinks(clean)) take(link.target)
  for (const match of withoutLinks(clean, () => ' ').matchAll(/naqsh:\/\/book\/[^\s)>\]"]+/g)) take(match[0])
  return links
}
/** What a reader of the note sees: labels of links, not their addresses. */
export const visible = (text: string): string => withoutLinks(prose(text), (label) => ` ${label} `).replace(/naqsh:\/\/\S+/g, ' ')

const kept = new Map<string, { mtime: number; size: number; note: Note }>() // by absolute path
/** All notes of a project. Files that did not change are not read again. */
export async function readNotes(folder: string): Promise<Note[]> {
  const notes: Note[] = []
  const there = new Set<string>()
  let room = 100_000_000 // bytes. They are all kept in memory, and nobody writes that much
  /** Read by hand, so that a link to another place is never walked into. */
  const walk = async (dir: string, rel: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue // a link in notes/ is shown by no list, and reading one is refused
      const path = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) { await walk(join(dir, entry.name), path); continue }
      if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue
      const full = join(dir, entry.name)
      try { own(folder, full) } catch { continue }
      const info = await stat(full).catch(() => null)
      if (!info || info.size > 2_000_000 || (room -= info.size) < 0) continue
      there.add(full)
      let known = kept.get(full)
      if (!known || known.mtime !== info.mtimeMs || known.size !== info.size) {
        const text = await readFile(full, 'utf8').catch(() => null)
        if (text === null) continue
        known = { mtime: info.mtimeMs, size: info.size, note: { path, title: noteTitle(text, path), text } }
        kept.set(full, known)
      }
      notes.push(known.note)
    }
  }
  await walk(own(folder, 'notes'), 'notes')
  for (const path of kept.keys()) if (!there.has(path)) kept.delete(path)
  return notes.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
}

/** Lines with the words, the best first: the whole phrase, then all words on one line, then all words in one note. */
export function searchNotes(notes: Note[], query: string, limit = 60): NoteHit[] {
  const phrase = plain(query).trim().replace(/\s+/g, ' ')
  const words = phrase.split(' ').filter(Boolean)
  if (!words.length) return []
  type Ranked = NoteHit & { rank: number }
  const hits: Ranked[] = []
  for (const note of notes) {
    const all = plain(`${note.title}\n${note.text}`)
    if (!words.every((w) => all.includes(w))) continue
    const lines = note.text.split('\n')
    const found: Ranked[] = []
    let best = { line: 0, count: 0 }
    lines.forEach((line, i) => {
      const low = plain(line)
      const count = words.filter((w) => low.includes(w)).length
      if (count > best.count) best = { line: i, count }
      if (count === words.length) found.push({ path: note.path, line: i + 1, text: line.trim().slice(0, 300), rank: (low.includes(phrase) ? 0 : 1) + (/^\s*#/.test(line) ? -0.5 : 0) })
    })
    if (!found.length) found.push({ path: note.path, line: best.line + 1, text: (lines[best.line]?.trim() || note.title).slice(0, 300), rank: plain(note.title).includes(phrase) ? 0 : 2 })
    hits.push(...found.slice(0, 8))
  }
  return hits.sort((a, b) => a.rank - b.rank).slice(0, limit).map(({ rank: _, ...hit }) => hit)
}
