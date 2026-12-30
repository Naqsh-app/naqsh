// Which file and line an error names.
export const PLACE = /File "([^"]+)", line (\d+)|((?:[\w.-]+\/)*[\w.-]+\.(?:c|cc|cpp|cxx|h|hpp|py|js|mjs|cjs|ts|rs|go|java)):(\d+)(?::(\d+))?/g

/** The last place in your own files. folder: the project. */
export function placeIn(output: string, folder: string): { file: string; line: number } | null {
  // Windows breaks a line that is wider than the terminal for real. What Python writes can be read without the breaks.
  // In what a compiler writes they stay, or the end of one line would join the name at the start of the next.
  const flat = output.replace(/\r?\n/g, ''), python = /Traceback|File "/.test(flat), root = `${folder}/`.replaceAll('\\', '/')
  const all = [...(python ? flat : output).matchAll(PLACE)].map((m) => ({ file: (m[1] ?? m[3]!).replaceAll('\\', '/'), line: Number(m[2] ?? m[4]) })).filter((p) => !/^(\/|[A-Za-z]:)/.test(p.file) || p.file.startsWith(root))
  return (python ? all.at(-1) : all[0]) ?? null // Python names the deepest place last, a compiler its first mistake first
}
