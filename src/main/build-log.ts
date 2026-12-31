// Separate from path.json: a new AI proposal must never rewrite someone's observations.
import { randomUUID } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { METHODS, type BuildCheck, type BuildLog, type CheckDraft } from '@shared/build-log'
import { answer, Problem } from './bus'
import { redact } from './keys'
import { readPath } from './library/path'
import { seen } from './library/terms'
import { inside, saveJson, workspace } from './workspace'

const MAX_BYTES = 4_000_000
const invalid = () => new Problem('Cannot read this build log. Check .naqsh/build-log.json. Nothing was overwritten.')
const idOf = (id: unknown): id is string => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)
function text(value: unknown, max = 2000, optional = false): string {
  if (typeof value !== 'string' || value.length > max) throw invalid()
  const clean = redact(seen(value)).trim()
  if (!optional && !clean) throw new Problem('Fill in the check, source, expected result and observation.')
  return clean
}
function fields(c: CheckDraft): CheckDraft {
  if (!c || !METHODS.includes(c.method)) throw invalid()
  const item: CheckDraft = { test: text(c.test, 240), method: c.method, source: text(c.source), expected: text(c.expected), observed: text(c.observed), next: text(c.next, 500, true) }
  const decision = c.decision === undefined ? '' : text(c.decision, 1000, true)
  if (decision) item.decision = decision
  if (c.page) {
    if (!Number.isSafeInteger(c.page.page) || c.page.page < 1) throw invalid()
    item.page = { bookId: text(c.page.bookId, 128), page: c.page.page }
  }
  if (c.run) {
    if (!Number.isSafeInteger(c.run.code)) throw invalid()
    item.run = { file: text(c.run.file, 1000), code: c.run.code }
  }
  return item
}
function decode(log: BuildLog): BuildLog {
  if (!log || !idOf(log.revision) || !Array.isArray(log.checks) || log.checks.length > 1000) throw invalid()
  const ids = new Set<string>()
  const checks = log.checks.map((c): BuildCheck => {
    if (!c || !idOf(c.id) || ids.has(c.id) || !Number.isSafeInteger(c.at) || c.at < 0 || c.at > 8.64e15) throw invalid()
    ids.add(c.id)
    return { ...fields(c), id: c.id, at: c.at }
  })
  const f = log.finished
  if (f !== null && (!f || typeof f.goal !== 'string' || typeof f.firstBuild !== 'string')) throw invalid()
  return { revision: log.revision, finished: f && { goal: f.goal, firstBuild: f.firstBuild }, checks }
}
function file(folder: string): string {
  if (workspace().folder !== folder) throw new Problem('The open project changed. Nothing was saved.')
  return inside('.naqsh/build-log.json')
}
async function read(folder: string): Promise<BuildLog> {
  const info = await stat(file(folder)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw invalid()
  })
  if (!info) return { revision: '', finished: null, checks: [] }
  if (!info.isFile() || info.size > MAX_BYTES) throw invalid()
  const path = file(folder)
  try { return decode(JSON.parse(await readFile(path, 'utf8'))) } catch { throw invalid() }
}

export function startBuildLog(): void {
  let pending = Promise.resolve()
  answer('build:get', ({ folder }) => pending.then(() => read(folder)))
  answer('build:update', ({ folder, revision, change }) => {
    const job = pending.then(async () => {
      const log = await read(folder)
      if (log.revision !== revision) throw new Problem('The build log changed. Reopen the project before saving.')
      if (change.action === 'finish') {
        const path = await readPath()
        const build = change.build
        if (build && (!path || path.goal !== build.goal || path.firstBuild !== build.firstBuild)) throw new Problem('The first build changed. Review the new plan first.')
        log.finished = build ? { goal: build.goal, firstBuild: build.firstBuild } : null
      } else {
        const i = log.checks.findIndex((c) => c.id === change.id)
        if (change.id !== undefined && i < 0) throw new Problem('This check is no longer in the log.')
        if (change.action === 'remove' && i >= 0) log.checks.splice(i, 1)
        else if (change.action === 'record') {
          const check = fields(change.check)
          if (i >= 0) {
            const { id, at } = log.checks[i]!
            log.checks[i] = { ...check, id, at }
          } else log.checks.unshift({ ...check, id: randomUUID(), at: Date.now() })
        } else throw invalid()
      }
      log.revision = randomUUID()
      if (log.checks.length > 1000 || Buffer.byteLength(JSON.stringify(log, null, 1)) > MAX_BYTES) throw new Problem('The build log is full. Remove an old check first.')
      await saveJson(file(folder), log)
      return log
    })
    pending = job.then(() => {}, () => {})
    return job
  })
}
