// The list of models: exact versions, newest first, old ones marked.
import { describe, expect, it } from 'vitest'
import type { Model } from '../src/shared/api'
import { arrange, firstModel } from '../src/main/ai/choice'
import { claudeModels } from '../src/main/ai/claude'

const model = (name: string, provider = 'P'): Model => ({ ref: `${provider}/${name}`, name, provider, thinking: [], images: false })
const names = (list: Model[]) => list.map((m) => m.name + (m.older ? ' (older)' : ''))

describe('the list of models', () => {
  it('keeps each kind together, newest first', () => {
    expect(names(arrange(['Claude Haiku 5.5', 'Claude Opus 4.8', 'Claude Opus 5', 'Claude Opus 5.6', 'Claude Sonnet 5.6', 'Claude Opus 5.5', 'Claude Haiku 4.5'].map((n) => model(n)))))
      .toEqual(['Claude Opus 5.6', 'Claude Opus 5.5', 'Claude Opus 5', 'Claude Opus 4.8 (older)', 'Claude Sonnet 5.6', 'Claude Haiku 5.5', 'Claude Haiku 4.5'])
  })
  it('knows that Sol, Astra and mini are different kinds', () => {
    expect(names(arrange(['GPT-5.4 mini', 'GPT-6 Sol', 'GPT-6.3 Astra', 'GPT-6.2 Sol', 'GPT-5.4', 'GPT-4o mini'].map((n) => model(n))))).toEqual(['GPT-6.3 Astra', 'GPT-6.2 Sol', 'GPT-6 Sol', 'GPT-5.4', 'GPT-5.4 mini', 'GPT-4o mini'])
  })
  it('puts "latest" on top, and never mixes providers', () => {
    expect(names(arrange([model('Gemini 4 Neon', 'G'), model('Grok 4.5', 'X'), model('Gemini Flash Latest', 'G'), model('Grok 4.7', 'X')]))).toEqual(['Gemini Flash Latest', 'Gemini 4 Neon', 'Grok 4.7', 'Grok 4.5'])
  })
  it('does not take a size for a version', () => {
    expect(names(arrange(['Ministral 3 3B', 'Ministral 3 8B', 'Ministral 3 14B', 'Ministral 2 14B', 'Gemma 4 31B IT', 'Gemma 4 26B IT'].map((n) => model(n)), 1)).filter((n) => n.endsWith('(older)'))).toEqual(['Ministral 2 14B (older)'])
  })
  it('loses nothing', () => { const many = Array.from({ length: 40 }, (_, i) => model(`Kind ${i % 4 ? 'a' : 'b'} ${i}`)); expect(arrange(many)).toHaveLength(40) })
})
it('names exact Claude versions for Claude Code, with the levels its program has', () => {
  const [haiku, opus] = claudeModels([{ id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5 (latest)', levels: ['off', 'minimal', 'low', 'medium', 'high'] }, { id: 'claude-opus-5-6', name: 'Claude Opus 5.6', levels: ['low', 'medium', 'high', 'xhigh', 'max'] }])
  expect(haiku).toMatchObject({ ref: 'claude-code/claude-haiku-4-5', name: 'Claude Haiku 4.5', thinking: ['low', 'medium', 'high'] })
  expect(opus).toMatchObject({ ref: 'claude-code/claude-opus-5-6', thinking: ['low', 'medium', 'high', 'xhigh', 'max'] })
  expect(firstModel('anthropic', ['claude-opus-5-6', 'claude-sonnet-5', 'claude-sonnet-5-6'])).toBe('claude-sonnet-5-6')
})
