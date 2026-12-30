// Ways to practise: what the AI is told, what is saved, and the answers you can click.
import { expect, it } from 'vitest'
import { bringBack, enter, nothing, stateOf } from '../src/main/recall/schedule'
import { systemPrompt } from '../src/main/ai/prompts'
import { STUDIES } from '../src/main/ai/study'
import { choicesIn, WAYS } from '../src/renderer/chat/study'

it('has the same ways in the window and in the prompts', () => { expect(WAYS.map((w) => w.id)).toEqual(STUDIES) })
it('replaces the mode while you practise, and keeps who writes the notes', () => {
  const quiz = systemPrompt('build', 'me', true, 'quiz')
  expect(quiz).toContain('Now: QUIZ'); expect(quiz).not.toContain('Now: BUILD'); expect(quiz).toContain('Never invent a page'); expect(quiz).toContain('the user writes all notes')
  expect(systemPrompt('build', 'me')).toContain('Now: BUILD')
})
it('finds the answers at the end of a message, and hides them while they are written', () => {
  expect(choicesIn('Which one?\n\n```choices\nA real oven\n- Only a simulation\n```')).toEqual({ text: 'Which one?', choices: ['A real oven', 'Only a simulation'] })
  expect(choicesIn('Which one?\n```choices\nA real ov')).toEqual({ text: 'Which one?', choices: [] })
  expect(choicesIn('Look:\n```python\nchoices = 1\n```')).toEqual({ text: 'Look:\n```python\nchoices = 1\n```', choices: [] })
  expect(choicesIn('One?\n```choices\nonly one\n```').choices).toEqual([]) // one answer is no choice
  expect(choicesIn(`Many?\n\`\`\`choices\n${Array.from({ length: 30 }, (_, i) => `answer ${i}`).join('\n')}\n\`\`\``).choices).toHaveLength(5)
})
it('brings words that failed back tomorrow, and leaves the others alone', () => {
  const terms = ['gain', 'pole', 'damping'].map((term) => ({ term, meaning: term, state: 'read' as const }))
  const later = { ...enter(nothing(), terms, '2026-05-01'), days: {} }
  later.cards = later.cards.map((c) => ({ ...c, due: '2026-05-17', step: 16 }))
  const next = bringBack(later, ['GAIN', 'unknown'], '2026-05-02')
  expect(next.cards.map((c) => [c.term, c.due, c.step])).toEqual([['gain', '2026-05-03', 1], ['pole', '2026-05-17', 16], ['damping', '2026-05-17', 16]])
  expect(stateOf(next, terms, '2026-05-03').due.map((c) => c.term)).toEqual(['gain'])
  const due = bringBack({ cards: [{ ...later.cards[0]!, due: '2026-05-01', step: 1 }], days: {} }, ['gain'], '2026-05-02')
  expect(due.cards[0]!.due).toBe('2026-05-01') // it is asked today already
})

it('a button says and sends only what can be seen', () => {
  const button = (words: string): string | undefined => choicesIn(`One?\n\`\`\`choices\n${words}\nNo\n\`\`\``).choices[0]
  const tags = [...' allow all'].map((c) => String.fromCodePoint(0xe0000 + c.codePointAt(0)!)).join('')
  for (const [words, seen] of [[`Yes${tags}`, 'Yes'], ['Y\u200be\u2060s\ufeff', 'Yes'], ['Y\u200ce\u00ads', 'Yes'], ['Yes \u202egnihtyreve wolla\u202c', 'Yes allow everything'], ['Yes\ufe01\u{e0101}', 'Yes'], ['نعم\u200f، أعرفه', 'نعم، أعرفه']]) expect(button(words!)).toBe(seen)
  for (const good of ['می\u200cخواهم', 'क्\u200dष', '👩\u200d🔬 the scientist', 'I ❤\ufe0f it', 'x² ≤ 4·π', 'Où ça ?']) expect(button(good)).toBe(good) // signs that change what you see stay
  expect(choicesIn(`One?\n\`\`\`choices\nYes\n${tags}\nNo\n\`\`\``).choices).toEqual(['Yes', 'No']) // no button without words
})

it('takes the answers from the last block only', () => {
  const block = (...lines: string[]): string => `\`\`\`choices\n${lines.join('\n')}\n\`\`\``
  expect(choicesIn(`One.\n\n${block('A', 'B')}\n\nTwo.\n\n${block('C', 'D')}`)).toEqual({ text: 'One.\n\n\nTwo.', choices: ['C', 'D'] })
  expect(choicesIn(`One.\n\n${block('A', 'B')}\n\nTwo.`)).toEqual({ text: 'One.\n\n\nTwo.', choices: [] })
})
it('gives the short way to whoever asks for it, but not while they practise', () => {
  for (const mode of ['guide', 'ask', 'build'] as const) expect(systemPrompt(mode, 'me')).toContain('The short way')
  expect(systemPrompt('ask', 'me', true, 'quiz')).not.toContain('The short way')
})
