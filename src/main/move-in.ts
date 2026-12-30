// NAQSH was called VSPrompt until version 0.3. This brings along what people already had: once, and only by copying or
// renaming, never by deleting. It can go when nobody uses 0.3 any more.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const KEEP = ['auth.json', 'models.json', 'choice.json', 'settings.json', 'recent.json', 'ai', 'Local Storage']
/** Settings and connections of the old app. The speech models are large, so they move instead of being copied. */
export function moveSettings(old: string, now: string): boolean {
  if (!existsSync(old) || existsSync(join(now, 'moved-in'))) return false
  mkdirSync(now, { recursive: true })
  for (const name of readdirSync(old)) {
    if (existsSync(join(now, name))) continue
    if (name === 'voice') { try { renameSync(join(old, name), join(now, name)) } catch { /* another disk: it can be downloaded again */ } }
    else if (KEEP.includes(name) || /^(ai|auth|model|chat|choice)[\w-]*\.json$/.test(name)) cpSync(join(old, name), join(now, name), { recursive: true, preserveTimestamps: true })
  }
  writeFileSync(join(now, 'moved-in'), 'from VSPrompt\n')
  return true
}
/** A project made with the old app: its state folder gets the new name, and links to book pages the new address. */
export function moveProject(folder: string): boolean {
  const old = join(folder, '.vsprompt'), now = join(folder, '.naqsh')
  const isFolder = (path: string): boolean => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false // links are not followed: they can lead out of the project
  if (!isFolder(old) || existsSync(now)) return false
  const relink = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const file = join(at, entry.name)
      try { // one file or folder we cannot read does not stop the others
        if (entry.isDirectory()) relink(file)
        else if (entry.isFile() && /\.(md|json|jsonl)$/.test(entry.name)) {
          const text = readFileSync(file, 'latin1') // each byte as one letter: a note in any encoding stays as it is
          if (!text.includes('vsp://')) continue
          const part = join(at, `.${process.pid}.tmp`)
          writeFileSync(part, text.replaceAll('vsp://book/', 'naqsh://book/').replaceAll('vsp://note/', 'naqsh://note/'), { encoding: 'latin1', flag: 'wx', mode: lstatSync(file).mode })
          renameSync(part, file)
        }
      } catch (error) { console.error('links in here keep their old address:', file, error) }
    }
  }
  for (const part of [old, join(folder, 'notes')]) if (isFolder(part)) relink(part)
  renameSync(old, now) // last: if this is interrupted, it begins again the next time
  return true
}
