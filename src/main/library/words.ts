// Words as the index sees them: "Controllability" and "controllable" are one word, in any alphabet.

const STOP = new Set('a an and are as at be by for from in is it of on or that the to with how what why'.split(' '))
export const isStop = (word: string): boolean => STOP.has(word)

const ENDINGS: [RegExp, string][] = [
  [/ibilit(?:y|ies)$|ible$/, 'ibl'], [/abilit(?:y|ies)$|able$/, 'abl'], [/i[sz](?:ations?|e[sdr]?|ing)$/, 'iz'],
  [/(?<=...)at(?:ions?|ors?|e[sd]?|ing)$/, ''], [/ies$/, 'y'], [/(?<=[^sui])s$/, ''], [/(?<=....)ment$/, ''],
  [/(?<=...)(?:ing|ed|er)$/, ''], [/(?<=..)e$/, ''], [/([^aeiousl])\1$/, '$1'],
]
const known = new Map<string, string>()
/** controllable = controllability and observer = observation, but observer is not observability. */
export function stem(word: string): string {
  if (!/^[a-z]+$/.test(word)) return word // the endings are English; other words are kept whole
  let short = known.get(word)
  if (short === undefined) {
    short = word
    for (const [ending, end] of ENDINGS) short = short.replace(ending, end)
    if (known.size > 100_000) known.clear()
    known.set(word, short)
  }
  return short
}

// Scripts without spaces between words are indexed sign by sign; a phrase search puts them together again.
const TOKENS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]|\p{N}+|[\p{L}\p{M}]+/gu
const SIGNS = /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}])/gu
/** Lower case, without accents, ligatures and vowel marks. */
export const plain = (text: string): string =>
  text.normalize('NFKC').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f]/g, '').normalize('NFC').replace(/ß/g, 'ss')
export const stems = (text: string): string[] => (plain(text).replace(/(?<=\p{L})['’]s(?!\p{L})/gu, '').replace(SIGNS, ' $1 ').match(TOKENS) ?? []).map(stem)
export const squash = (text: string): string => plain(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()
/** The words that carry the meaning; all of them when there are only small words. */
export function phraseOf(text: string): string {
  return stems(text).filter((w) => !STOP.has(w)).join(' ')
}
/** Puts words back together that a line break cut in two. */
export const unbroken = (lines: string[]): string => lines.join('\n').replace(/(\p{Ll})[-\u00ad\u2010]\n(?=\p{Ll})/gu, '$1')

// Different names for one idea. Looking for one also looks for the others. The books add their own: see acronyms().
// One line for each idea, any field. A wrong pair hurts more than a missing one.
export const SAME: string[][] = [
  // control engineering
  ['pole placement', 'pole assignment', 'eigenvalue assignment', 'eigenvalue placement'],
  ['state observer', 'observer', 'state estimator', 'state estimation', 'state observation'],
  ['state space model', 'state space representation', 'state space system', 'state space linear system', 'state equation'],
  ['zero order hold', 'sampled data'],
  ['bibo', 'bounded input bounded output', 'input output stability'],
  ['lqr', 'linear quadratic regulator', 'linear quadratic regulation'],
  ['reference tracking', 'setpoint', 'set point', 'servomechanism'],
  ['kalman filter', 'kalman bucy filter', 'lqg estimation'],
  ['separation principle', 'separation theorem'],
  ['hurwitz', 'stability matrix', 'eigenvalue conditions'],
  // mathematics, statistics, computing
  ['normal distribution', 'gaussian distribution'],
  ['bayes theorem', 'bayes rule', 'bayes law'],
  ['backpropagation', 'back propagation'],
  ['neural network', 'neural net'],
  ['hash table', 'hash map'],
  ['big o', 'asymptotic notation', 'order of growth'],
  ['eigenvalue', 'characteristic value'],
]

/** Short names a text explains itself: "linear quadratic regulator (LQR)" gives [lqr, linear quadratic regulator]. */
export function acronyms(text: string): [string, string][] {
  const found: [string, string][] = []
  for (const match of text.matchAll(/(?<!\p{L})((?:[\p{L}]+[\s-]+){1,8})\((\p{Lu}[\p{Lu}\d]{1,6})s?\)/gu)) {
    const words = match[1]!.trim().split(/[\s-]+/)
    const letters = match[2]!.toLowerCase().replace(/\d/g, '')
    // Walk back through the words; small ones may be skipped ("quality of service (QoS)").
    let at = letters.length - 1
    let first = words.length
    for (let i = words.length - 1; i >= 0 && at >= 0; i--) {
      const word = words[i]!.toLowerCase()
      if (word[0] === letters[at]) { at--; first = i } else if (!STOP.has(word)) break
    }
    if (at < 0 && words.length - first >= 2) found.push([match[2]!.toLowerCase(), words.slice(first).join(' ').toLowerCase()])
  }
  return found
}
