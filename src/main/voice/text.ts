// Small, pure helpers for speech.

/** What an answer sounds like: no markup, no code, no addresses. The limits in the patterns keep it quick for texts nobody would write. */
export function speakable(markdown: string): string {
  return markdown.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\$\$[\s\S]*?\$\$/g, ' ').replace(/`([^`\n]*)`/g, '$1')
    .replace(/!\[[^\]]{0,300}\]\([^)]{0,1000}\)/g, ' ').replace(/\[\[([^\]|[]{1,300})(?:\|([^\][]{0,300}))?\]\]/g, (_, name: string, label?: string) => label || name).replace(/\[([^\]]{1,300})\]\([^)]{0,1000}\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ').replace(/^[ \t]*(#{1,6}|>|[-*+]|\d{1,9}\.)[ \t]+/gm, '').replace(/^\|?[\s:|-]+\|?$/gm, ' ').replace(/[*_~|$\\{}<>#]/g, ' ')
    .replace(/[ \t]+/g, ' ').replace(/ +([,.;:!?])/g, '$1').replace(/ *\n\s*/g, '\n').trim()
}
/** The last pause that fits, else the last space, else the limit itself: Chinese, Japanese and long addresses have no spaces. */
function cutAt(text: string, limit: number): number {
  const pause = Math.max(...[', ', '، ', '; '].map((sign) => text.lastIndexOf(sign, limit - 1)))
  if (pause > 60) return pause + 1
  const space = text.lastIndexOf(' ', limit)
  if (space > 0) return space
  return /[\uD800-\uDBFF]/.test(text[limit - 1]!) ? limit - 1 : limit // never between the two halves of one sign
}
/** Pieces short enough to be spoken soon, cut where a speaker would pause. */
export function sentences(text: string, limit = 260): string[] {
  const out: string[] = []
  for (const line of text.split('\n')) for (const part of line.match(/[^.!?؟。…]+[.!?؟。…]*["»)]*\s*|[.!?؟。…]+/g) ?? []) {
    let rest = part.trim()
    while (rest.length > limit) { const at = cutAt(rest, limit); out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim() }
    if (/[\p{L}\p{N}]/u.test(rest)) { const last = out.at(-1); if (last && last.length + rest.length < 60) out[out.length - 1] = `${last} ${rest}`; else out.push(rest) }
  }
  return out
}
const WORDS: Record<string, RegExp> = {
  fr: /\b(le|la|les|des|une|est|et|que|qui|dans|pour|avec|sur|pas|vous|nous|ce|cette|sont|du|au|il|elle)\b/gi, es: /\b(el|los|las|una|es|que|en|para|con|por|del|se|su|como|pero|este|está|son|y)\b/gi,
  de: /\b(der|die|das|und|ist|nicht|ein|eine|mit|für|auf|den|dem|von|zu|sich|wir|sie|auch)\b/gi, it: /\b(il|gli|che|di|una|è|per|con|sono|non|del|della|questo|nel|si|come)\b/gi,
  pt: /\b(o|os|uma|não|que|para|com|em|do|da|é|são|você|isso|mais|como)\b/gi, en: /\b(the|a|an|is|are|and|of|to|in|that|it|you|for|with|this|on|not|be)\b/gi,
}
/** The language of a piece of text, for the voice. Script first, then small words. */
export function languageOf(text: string): string {
  const share = (script: RegExp) => (text.match(script)?.length ?? 0) / Math.max(text.match(/\p{L}/gu)?.length ?? 1, 1)
  if (share(/\p{Script=Arabic}/gu) > 0.3) return 'ar'
  if (share(/\p{Script=Cyrillic}/gu) > 0.3) return 'ru'
  if (share(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) > 0.1) return 'ja'
  if (share(/\p{Script=Hangul}/gu) > 0.3) return 'ko'
  if (share(/\p{Script=Devanagari}/gu) > 0.3) return 'hi'
  if (share(/\p{Script=Greek}/gu) > 0.5) return 'el'
  const scores = Object.entries(WORDS).map(([lang, words]) => [text.match(words)?.length ?? 0, lang] as const).sort((a, b) => b[0] - a[0])
  return scores[0]![0] > 0 && scores[0]![0] > (scores.find(([, l]) => l === 'en')?.[0] ?? 0) ? scores[0]![1] : 'en'
}
/** Cuts a long recording at its quietest moments: Whisper hears at most 30 seconds at a time. */
export function pieces(audio: Float32Array, rate: number, longest = 27): Float32Array[] {
  const out: Float32Array[] = [], window = Math.round(rate * 0.1)
  let at = 0
  while (audio.length - at > longest * rate) {
    let best = at + longest * rate, quiet = Infinity
    for (let i = at + Math.round(longest * 0.55 * rate); i + window <= at + longest * rate; i += window) {
      let energy = 0
      for (let k = i; k < i + window; k++) energy += audio[k]! ** 2
      if (energy < quiet) { quiet = energy; best = i + (window >> 1) }
    }
    out.push(audio.subarray(at, best)); at = best
  }
  out.push(audio.subarray(at))
  return out
}
/** A quiet voice, brought to a normal level. Otherwise it is taken for silence and left out. An even sound is a room, not a voice, and stays as it is. */
export function level(audio: Float32Array, rate: number): Float32Array {
  const window = Math.max(Math.round(rate * 0.1), 1), loud: number[] = []
  for (let i = 0; i + window <= audio.length; i += window) { let e = 0; for (let k = i; k < i + window; k++) e += audio[k]! ** 2; loud.push(Math.sqrt(e / window)) }
  loud.sort((x, y) => x - y)
  const voice = loud[Math.floor(loud.length * 0.9)] ?? 0, room = loud[Math.floor(loud.length * 0.1)] ?? 0
  if (voice < 0.0008 || voice > 0.05 || voice < room * 4) return audio
  const gain = 0.07 / voice
  return audio.map((v) => Math.max(-1, Math.min(1, v * gain)))
}
/** Is there a voice in it at all? The loudest fifth of a second decides. */
export function audible(audio: Float32Array, rate: number): boolean {
  const window = Math.max(Math.round(rate * 0.2), 1)
  for (let i = 0; i + window <= audio.length; i += window >> 1) {
    let energy = 0
    for (let k = i; k < i + window; k++) energy += audio[k]! ** 2
    if (Math.sqrt(energy / window) > 0.004) return true
  }
  return false
}
/** Whisper writes invented phrases for silence. These are not something you said. */
export const clean = (heard: string): string => heard.replace(/\[[^\]]*\]|\([^)]*(music|applause|silence|inaudible)[^)]*\)|♪/gi, ' ').replace(/\s+/g, ' ').trim()
  .replace(/^(thanks for watching|thank you for watching|sous-titres réalisés.*|sous-titrage.*|ترجمة نانسي قنقر|اشتركوا في القناة)[.!]*$/i, '')
