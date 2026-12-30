// Compiles confine.c to out/confine, for the computer it runs on. Linux only; other systems do not need it.
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const here = import.meta.dirname
const target = resolve(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? join(here, '../../../../out/confine'))
if (process.platform === 'linux') {
  mkdirSync(dirname(target), { recursive: true })
  const { status, error } = spawnSync(process.env.CC ?? 'cc', ['-static', '-Os', '-s', '-Wall', '-Wextra', '-Werror', '-o', target, join(here, 'confine.c')], { stdio: 'inherit' })
  // Without it the app still works, and says before each command that it is not confined. A release must have it.
  if (status !== 0) {
    console.error(`confine was not built${error ? ` (${error.message})` : ''}. Install a C compiler (Ubuntu: build-essential). Without it, commands of the AI are not confined.`)
    if (process.env.CI || process.argv.includes('--needed')) process.exit(1)
  }
}
