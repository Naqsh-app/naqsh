import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { moveProject, moveSettings } from '../src/main/move-in'

const temp = () => mkdtempSync(join(tmpdir(), 'move-'))
describe('coming from VSPrompt', () => {
  it('brings connections, recent projects and voices, and leaves the rest', () => {
    const old = temp(), now = join(temp(), 'NAQSH')
    writeFileSync(join(old, 'auth.json'), 'secret', { mode: 0o600 }); writeFileSync(join(old, 'recent.json'), '["/p"]'); mkdirSync(join(old, 'GPUCache')); mkdirSync(join(old, 'voice')); writeFileSync(join(old, 'voice', 'a'), 'x')
    expect(moveSettings(old, now)).toBe(true)
    expect(readFileSync(join(now, 'auth.json'), 'utf8')).toBe('secret'); expect(existsSync(join(now, 'voice', 'a'))).toBe(true); expect(existsSync(join(now, 'GPUCache'))).toBe(false)
    expect(existsSync(join(old, 'auth.json'))).toBe(true) // the old app still works
    writeFileSync(join(now, 'auth.json'), 'newer'); expect(moveSettings(old, now)).toBe(false); expect(readFileSync(join(now, 'auth.json'), 'utf8')).toBe('newer')
  })
  it('brings a project with its notes and page links', () => {
    const p = temp()
    mkdirSync(join(p, '.vsprompt', 'chats'), { recursive: true }); mkdirSync(join(p, 'notes')); mkdirSync(join(p, 'project'))
    writeFileSync(join(p, '.vsprompt', 'path.json'), '{"goal":"g"}'); writeFileSync(join(p, '.vsprompt', 'chats', 'a.json'), '[p. 1](vsp://book/x?page=1)')
    writeFileSync(join(p, 'notes', 'n.md'), 'see [p. 2](vsp://book/x?page=2)'); writeFileSync(join(p, 'project', 'mine.md'), 'vsp://book/x')
    expect(moveProject(p)).toBe(true)
    expect(readFileSync(join(p, 'notes', 'n.md'), 'utf8')).toBe('see [p. 2](naqsh://book/x?page=2)'); expect(readFileSync(join(p, '.naqsh', 'chats', 'a.json'), 'utf8')).toContain('naqsh://book/')
    expect(readFileSync(join(p, 'project', 'mine.md'), 'utf8')).toBe('vsp://book/x') // your own files are yours
    expect(moveProject(p)).toBe(false)
  })
  it('does not change a note in another encoding, and goes on where it was interrupted', () => {
    const p = temp(); mkdirSync(join(p, '.vsprompt')); mkdirSync(join(p, 'notes', 'sub'), { recursive: true })
    const old = Buffer.from('caf\xe9 \xff\x00 vsp://note/x\r\n', 'latin1'); writeFileSync(join(p, 'notes', 'sub', 'windows.md'), old, { mode: 0o600 })
    writeFileSync(join(p, 'notes', 'done.md'), 'naqsh://book/x') // from the first try
    expect(moveProject(p)).toBe(true)
    expect(readFileSync(join(p, 'notes', 'sub', 'windows.md'), 'latin1')).toBe('caf\xe9 \xff\x00 naqsh://note/x\r\n')
    expect(readdirSync(join(p, 'notes', 'sub'))).toEqual(['windows.md'])
    expect(readFileSync(join(p, 'notes', 'done.md'), 'utf8')).toBe('naqsh://book/x')
  })
})
