import { expect, it } from 'vitest'
import type { ToolCall } from '@shared/api'
import { outcome, problem, summary } from '../src/renderer/chat/activity'

const tool = (name: string, more: Partial<ToolCall> = {}): ToolCall => ({ name, id: 'one', state: 'done', title: 'Read pages 1 to 42', ...more })

it('distinguishes search snippets from requests for pages and does not count failures as reads', () => {
  const text = summary([tool('search_web'), tool('search_books'), tool('read_pages'), tool('read_pages', { state: 'failed' })])
  expect(text).toBe('4 steps: 1 web search (snippets), 1 library search, 1 page request, 1 issue')
})

it('reports the recorded command outcome without treating an exit code as verification', () => {
  const command = (commandResult: ToolCall['commandResult']) => tool('run_command', { commandResult, detail: 'Exit code 0.' })
  const good = command({ code: 0, ended: 'exit' }), bad = command({ code: 4, ended: 'exit' })
  expect(outcome(good)).toBe('Exit code 0')
  expect(problem(good)).toBe(false)
  expect(outcome(bad)).toBe('Exit code 4')
  expect(summary([good, bad])).toContain('2 commands, 1 issue')
  expect(outcome(command({ code: null, ended: 'timeout' }))).toBe('Timed out')
  expect(outcome(command({ code: null, ended: 'stopped' }))).toBe('Stopped')
  expect(outcome(command(undefined))).toBe('No exit status recorded')
  expect(outcome(tool('run_command', { state: 'refused' }))).toBe('')
})
