import type { ToolCall } from '@shared/api'

// The outcome of a command, not a verdict on the code or on any hardware.
export function outcome(tool: ToolCall): string {
  if (tool.name !== 'run_command' || tool.state !== 'done') return ''
  const result = tool.commandResult
  if (!result) return 'No exit status recorded'
  if (result.ended === 'timeout') return 'Timed out'
  if (result.ended === 'stopped') return 'Stopped'
  return result.code === null ? 'Exit code unknown' : `Exit code ${result.code}`
}

export const problem = (tool: ToolCall): boolean => tool.state === 'failed' || tool.state === 'refused'
  || (tool.name === 'run_command' && tool.state === 'done' && !!tool.commandResult && tool.commandResult.code !== 0)

/** Keep searches separate from requests for actual pages. Never infer either from the title of a tool. */
export function summary(tools: ToolCall[]): string {
  const count = (...names: string[]) => tools.filter((t) => t.state === 'done' && names.includes(t.name)).length
  const web = count('search_web'), library = count('search_books'), reads = count('read_pages'), commands = count('run_command')
  const issues = tools.filter(problem).length
  const parts = [web && `${web} web ${web === 1 ? 'search' : 'searches'} (snippets)`,
    library && `${library} library ${library === 1 ? 'search' : 'searches'}`,
    reads && `${reads} page ${reads === 1 ? 'request' : 'requests'}`,
    commands && `${commands} ${commands === 1 ? 'command' : 'commands'}`,
    issues && `${issues} ${issues === 1 ? 'issue' : 'issues'}`].filter(Boolean)
  return `${tools.length} steps${parts.length ? `: ${parts.join(', ')}` : ''}`
}
