// Terminals below the editor. Your own programs run here with your own rights, like in any terminal: only what the AI starts is
// confined. So the first time in a project that was not made here, NAQSH asks if you trust it.
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { IPty } from '@lydell/node-pty'
import { app, dialog } from 'electron'
import { answer, Problem, tell } from '../bus'
import { own } from '../contained'
import { findProgram } from '../ai/programs'
import { made, onOpen, readJson, saveJson, workspace } from '../workspace'
import { howToRun, type Start, yourEnv } from './programs'

interface Session { pty: IPty; folder: string; rest: string; away: number; timer: NodeJS.Timeout | null; held: boolean } // rest: not sent yet. away: sent, and not drawn yet
const sessions = new Map<string, Session>()
const MOST = 8
const ROOM = 400_000 // letters on their way to the window. A program that prints without end has to wait

const trustedFile = (): string => join(app.getPath('userData'), 'trusted.json')
const trusted = async (): Promise<string[]> => { const saved = await readJson<unknown>(trustedFile(), []).catch(() => []); return Array.isArray(saved) ? saved.filter((f) => typeof f === 'string') : [] }
async function trust(folder: string): Promise<void> { const all = await trusted(); if (!all.includes(folder)) await saveJson(trustedFile(), [...all, folder].slice(-200)) }
async function needTrust(): Promise<void> {
  const { folder, name } = workspace()
  if ((await trusted()).includes(folder)) return
  const { response } = await dialog.showMessageBox({ type: 'question', message: `Run programs in "${name}"?`, buttons: ['Cancel', 'Run programs in this project'], defaultId: 0, cancelId: 0,
    detail: 'What you start yourself is not locked in. It can do what you can do on this computer: read and change your files, and use the internet. Say yes only if you know where this project comes from.' })
  if (response !== 1) throw new Problem('Nothing was started.')
  await trust(folder)
}

function send(id: string): void {
  const s = sessions.get(id)
  if (!s) return
  if (s.timer) clearTimeout(s.timer)
  s.timer = null
  if (!s.rest) return
  tell('term:data', { id, data: s.rest })
  s.away += s.rest.length; s.rest = ''
  if (s.away > ROOM && !s.held) { s.held = true; s.pty.pause() }
}
async function begin({ run, cols, rows }: { run?: string; cols: number; rows: number }): Promise<{ id: string; title: string }> {
  if (sessions.size >= MOST) throw new Problem('Close a terminal first.')
  const { folder } = workspace(), root = own(folder, 'project')
  let start: Start, title = 'Terminal'
  if (run !== undefined) {
    const path = String(run).replace(/^project\//, '').replace(/^-/, './-') // else a program would take the name for an option
    own(root, path) // it lies in the project
    start = await howToRun(path, root); title = path.replace(/^.*\//, '')
  } else start = process.platform === 'win32' ? { file: await findProgram('pwsh') ?? 'powershell.exe', args: [], shown: '' } : { file: process.env.SHELL || '/bin/sh', args: process.platform === 'darwin' ? ['-l'] : [], shown: '' }
  await needTrust()
  if (workspace().folder !== folder) throw new Problem('Another project was opened meanwhile.')
  const { spawn } = await import('@lydell/node-pty'), id = randomUUID(), size = (n: number, least: number): number => Math.min(500, Math.max(least, Math.floor(Number(n)) || 80))
  const pty = spawn(start.file, start.args, { name: 'xterm-256color', cols: size(cols, 20), rows: size(rows, 4), cwd: own(folder, 'project'), env: { ...yourEnv(), ...start.env } })
  const s: Session = { pty, folder, rest: start.shown ? `\u001b[2m$ ${start.shown}\u001b[0m\r\n` : '', away: 0, timer: null, held: false }
  sessions.set(id, s)
  s.timer = setTimeout(() => send(id), 30) // the window knows the id by then
  pty.onData((data) => { s.rest += data; if (s.rest.length > 60_000) send(id); else s.timer ??= setTimeout(() => send(id), 12) })
  pty.onExit(({ exitCode, signal }) => setTimeout(() => { send(id); sessions.delete(id); tell('term:end', { id, code: signal ? 128 + signal : exitCode }) }, 40)) // after its last words
  return { id, title }
}
const end = (s: Session): void => { try { if (s.held) s.pty.resume(); s.pty.kill() } catch { /* already gone */ } }

export function startTerminals(): void {
  onOpen(({ folder }) => {
    for (const s of sessions.values()) if (s.folder !== folder) end(s)
    if (made.has(folder)) void trust(folder).catch((error) => console.error('[terminal]', error)) // you made it here
  })
  app.on('will-quit', () => { for (const s of sessions.values()) end(s) })
  answer('term:start', begin)
  answer('term:write', ({ id, data }) => { sessions.get(id)?.pty.write(String(data)) })
  answer('term:size', ({ id, cols, rows }) => { if (cols >= 2 && rows >= 1 && cols <= 500 && rows <= 500) try { sessions.get(id)?.pty.resize(Math.floor(cols), Math.floor(rows)) } catch { /* it just ended */ } })
  answer('term:took', ({ id, count }) => { const s = sessions.get(id); if (!s) return; s.away = Math.max(0, s.away - (Number(count) || 0)); if (s.held && s.away < ROOM / 2) { s.held = false; s.pty.resume() } })
  answer('term:stop', ({ id }) => { const s = sessions.get(id); if (s) end(s) })
}
