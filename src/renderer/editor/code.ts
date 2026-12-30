// What a code file needs and a note does not: the right indentation, mistakes marked while you write, words to complete.
import { acceptCompletion, completeAnyWord, completeFromList, ifNotIn, snippetCompletion, type Completion } from '@codemirror/autocomplete'
import { indentWithTab } from '@codemirror/commands'
import { jsonParseLinter } from '@codemirror/lang-json'
import { indentUnit } from '@codemirror/language'
import { type Diagnostic, linter } from '@codemirror/lint'
import { EditorState, type Extension, Prec, type Text } from '@codemirror/state'
import { EditorView, keymap, scrollPastEnd } from '@codemirror/view'
import { ask } from '../bridge'

const TWO = /\.(jsx?|tsx?|mjs|cjs|json|html?|css|scss|ya?ml|xml|vue|svelte)$/i, TABS = /(^|\/)(makefile|gnumakefile)$|\.(go|mk)$/i
/** How this file is indented already, or how it is usual for its language: 4 spaces in Python and C. */
export function indentOf(text: string, path: string): string {
  if (TABS.test(path)) return '\t'
  const steps = new Map<number, number>()
  let tabs = 0, spaces = 0, before = 0
  for (const line of text.split('\n', 3000)) {
    if (!line.trim() || /^\s*(\*|\/\/|#)/.test(line)) continue // comments are often moved to look nice
    const lead = /^[\t ]*/.exec(line)![0]
    if (lead.startsWith('\t')) { tabs++; continue }
    if (lead) spaces++
    const step = lead.length - before
    if (step > 1 && step <= 8) steps.set(step, (steps.get(step) ?? 0) + 1)
    before = lead.length
  }
  if (tabs > spaces) return '\t'
  const [usual] = [...steps].filter(([size]) => [2, 3, 4, 8].includes(size)).sort((a, b) => b[1] - a[1])
  return ' '.repeat(usual?.[0] ?? (TWO.test(path) ? 2 : 4))
}
export const indentName = (unit: string): string => (unit === '\t' ? 'Tabs' : `${unit.length} spaces`)

const position = (doc: Text, line: number, column: number): number => { const l = doc.line(Math.min(Math.max(1, line), doc.lines)); return Math.min(l.to, l.from + Math.max(0, column - 1)) }
/** Marks from the checker in main. A mark covers the word at that place, because a mark without width cannot be seen. */
const checker = (path: string): Extension => linter(async ({ state }) => {
  const { doc } = state
  const found = await ask('code:check', { path, text: doc.toString() }).catch(() => [])
  return found.map((p): Diagnostic => {
    let from = position(doc, p.line, p.column), to = p.end && p.end > p.column ? position(doc, p.line, p.end) : state.wordAt(from)?.to ?? from
    const line = doc.lineAt(from)
    if (to <= from) { to = Math.min(line.to, from + 1); if (to <= from) from = Math.max(line.from, to - 1) }
    return { from, to, severity: p.kind, message: p.message.charAt(0).toUpperCase() + p.message.slice(1) }
  })
}, { delay: 500 })

const words = (type: string, list: string): Completion[] => list.split(' ').map((label) => ({ label, type }))
const C = [...words('keyword', 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while bool true false NULL'),
  ...words('function', 'printf scanf fprintf sprintf snprintf sscanf puts putchar getchar fgets fputs fopen fclose fread fwrite malloc calloc realloc free exit abs atoi atof strtol rand srand qsort strlen strcpy strncpy strcat strcmp strncmp strchr strstr memcpy memset memcmp sin cos tan atan2 sqrt pow exp log fabs floor ceil round time'),
  snippetCompletion('#include <${stdio.h}>', { label: '#include', type: 'keyword' }), snippetCompletion('int main(void) {\n\t${}\n\treturn 0;\n}', { label: 'main', type: 'function', detail: 'the beginning of a program' }), snippetCompletion('for (int ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}', { label: 'for', type: 'keyword', detail: 'count from 0' })]
const CPP = [...C, ...words('keyword', 'class public private protected virtual override namespace using template typename new delete try catch throw constexpr nullptr this friend operator explicit noexcept'), ...words('type', 'string vector map set array pair unique_ptr shared_ptr optional'), ...words('variable', 'std cout cin cerr endl')]
const PYTHON = [snippetCompletion("if __name__ == '__main__':\n\t${}", { label: 'main', type: 'keyword', detail: 'only when this file is run' })]

export function codeSetup(path: string, text: string): Extension {
  const end = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? '', c = ['c', 'h', 'ino'].includes(end), cpp = ['cpp', 'cc', 'cxx', 'hpp', 'ino'].includes(end)
  const list = cpp ? CPP : c ? C : end === 'py' ? PYTHON : null
  const outside = (source: Parameters<typeof ifNotIn>[1]) => ifNotIn(['LineComment', 'BlockComment', 'Comment', 'String', 'RawString', 'CharLiteral', 'SystemLibString', 'FormatString'], source)
  // Made once: the editor knows a source by itself, and would throw away the answer of a new one.
  const sources = [...(list ? [{ autocomplete: outside(completeFromList(list)) }] : []), ...(end === 'py' ? [] : [{ autocomplete: outside(completeAnyWord) }])]
  return [
    indentUnit.of(indentOf(text, path)), EditorState.tabSize.of(4), scrollPastEnd(),
    Prec.high(keymap.of([{ key: 'Tab', run: acceptCompletion }])), keymap.of([indentWithTab]), // Tab takes the word that is offered, else it moves the line
    EditorState.languageData.of(() => sources),
    ...(end === 'json' ? [linter(jsonParseLinter())] : /^(py|c|cpp|cc|cxx)$/.test(end) ? [checker(path)] : []),
    EditorView.editorAttributes.of({ class: 'cm-code' }),
  ]
}
