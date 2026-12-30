// Keys do not belong in chats, in messages or in a project. This is the one place that finds them in a text and takes them out.
// Two ways: a key that this app has used is known exactly, whatever it looks like. Others are known by their shape.

const used = new Set<string>() // only in memory
/** Shorter ones are words like "none" or "ollama", which stand in normal texts too. */
export const remember = (key: unknown): void => { if (typeof key === 'string' && key.trim().length >= 8) used.add(key.trim()) }

// Only beginnings that providers really use. Numbers alone would not do: names of books, saved copies and answers are long numbers too.
const SURE = ['sk-ant-', 'sk-proj-', 'sk-svcacct-', 'sk-admin-', 'sk-or-v1-', 'github_pat_', 'nvapi-']
const SHORT = ['AIza', 'gsk_', 'xai-', 'gho_', 'ghp_', 'ghu_', 'ghs_', 'ghr_', 'csk-', 'vck_', 'pplx-', 'glpat-', 'GOCSPX-']
// These can stand by chance in a longer word or in the signature of an answer, so nothing of a word may come before them.
// In JSON the n of "\n" is not a part of a word.
const EDGE = String.raw`(?:(?<![\w-])|(?<=\\[nrtbf])|(?<=\\u[\da-fA-F]{4}))`
const SHAPES = new RegExp([
  String.raw`(?:${SURE.join('|')})[\w-]{8,}`,
  String.raw`${EDGE}(?:sk-(?=[\w-]*\d)[\w-]{20,}|(?:${SHORT.join('|')})[\w-]{20,}|AKIA[A-Z\d]{16}|(?:hf|fw)_[A-Za-z\d]{20,}|npm_[A-Za-z\d]{36}|[sr]k_live_[A-Za-z\d]{16,}|xox[abeprs]-[\w-]{16,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,})`,
  String.raw`(?<=\bBearer\s)(?=\S*\d)[\w.~+/=-]{16,}`,
].join('|'), 'g')
const STARTS = [...SURE, ...SHORT, 'sk-', 'AKIA', 'eyJ', 'npm_', 'hf_', 'fw_', 'sk_live_', 'rk_live_', 'xox']

/** The text with every key in it replaced by [key]. It stays valid JSON when it was. */
export function redact(text: string, mark = '[key]'): string {
  let clean = text
  for (const key of used) clean = clean.replaceAll(key, mark)
  return clean.replace(SHAPES, mark)
}

/** The same for a text that comes in pieces. The end is held back while it may be the beginning of a key. */
export function redactor(): { push(piece: string): string; end(): string } {
  let rest = '', before = '' // before: the last letters that went out, because what stands before a key counts
  const begins = (end: string): boolean => STARTS.some((s) => (end.length < s.length ? s.startsWith(end) : end.startsWith(s) && /^[\w.-]*$/.test(end)))
    || [...used].some((key) => key.startsWith(end))
  const out = (text: string): string => {
    const clean = redact(before + text).slice(before.length)
    before = (before + text).slice(-8)
    return clean
  }
  return {
    push(piece) {
      rest += piece
      let from = rest.length
      while (from > 0 && rest.length - from < 4000 && /[\x21-\x7e]/.test(rest[from - 1]!)) from-- // where the last word begins
      while (from < rest.length && !begins(rest.slice(from))) from++
      const ready = rest.slice(0, from)
      rest = rest.slice(from)
      return ready ? out(ready) : ''
    },
    end() { const last = rest; rest = ''; return last ? out(last) : '' },
  }
}
