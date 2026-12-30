// The commands in the tests are written for a Unix shell. On Windows the app uses cmd.exe, so there it starts the shell that comes with Git.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const windows = process.platform === 'win32'
export function sh(command: string): string {
  if (!windows) return command
  const script = join(mkdtempSync(join(tmpdir(), 'naqsh-sh-')), 'run.sh')
  writeFileSync(script, `${command}\n`)
  return `"C:\\Program Files\\Git\\bin\\bash.exe" "${script.replaceAll('\\', '/')}"`
}
