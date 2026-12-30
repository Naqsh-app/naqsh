// A key in an environment variable was put there for another program. NAQSH asks before it uses it.
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { CallName, Calls } from '../src/shared/api'

const profile = mkdtempSync(join(tmpdir(), 'naqsh-found-'))
vi.mock('electron', () => ({ app: { getPath: () => profile, on: () => {}, isPackaged: false }, dialog: {}, shell: {} }))
process.env.OPENAI_API_KEY = 'sk-only-for-this-test'
const { handle } = await import('../src/main/bus')
const { startConnections } = await import('../src/main/ai/connect')
startConnections()
async function ask<N extends CallName>(name: N, input?: Calls[N][0]): Promise<Calls[N][1]> {
  const reply = await handle(name, input)
  if ('error' in reply) throw new Error(reply.error)
  return reply.value as Calls[N][1]
}
const openai = async () => (await ask('ai:providers')).find((p) => p.id === 'openai')!
const models = async () => (await ask('ai:models')).models.filter((m) => m.ref.startsWith('openai/')).length

it('waits for your yes, and lets go again', async () => {
  expect(await openai()).toMatchObject({ connected: false, found: 'OPENAI_API_KEY' })
  expect(await models()).toBe(0)
  expect((await ask('ai:models')).current).toBeNull()
  await ask('ai:found', { provider: 'openai' })
  expect(await openai()).toMatchObject({ connected: true, via: 'environment' })
  expect(await models()).toBeGreaterThan(3)
  await ask('ai:disconnect', { provider: 'openai' })
  expect(await openai()).toMatchObject({ connected: false, found: 'OPENAI_API_KEY' })
  expect(process.env.OPENAI_API_KEY).toBe('sk-only-for-this-test')
}, 30_000)
it('never shows the key itself', async () => { expect(JSON.stringify(await ask('ai:providers'))).not.toContain('only-for-this-test') })
