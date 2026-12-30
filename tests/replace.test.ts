import { expect, it } from 'vitest'
import { replace } from '../src/main/replace'

const failing = (code: string, times: number) => { let tried = 0; return { move: async () => { if (tried++ < times) throw Object.assign(new Error(code), { code }) }, tried: () => tried } }
it('waits on Windows until nobody looks at the file any more', async () => {
  const busy = failing('EPERM', 3); await replace('a', 'b', true, busy.move); expect(busy.tried()).toBe(4)
})
it('says at once what will not change by waiting', async () => {
  const full = failing('ENOSPC', 9); await expect(replace('a', 'b', true, full.move)).rejects.toThrow('ENOSPC'); expect(full.tried()).toBe(1)
  const linux = failing('EPERM', 9); await expect(replace('a', 'b', false, linux.move)).rejects.toThrow('EPERM'); expect(linux.tried()).toBe(1)
})
it('gives up after two seconds', async () => {
  const began = Date.now(), closed = failing('EACCES', 9999); await expect(replace('a', 'b', true, closed.move)).rejects.toThrow('EACCES'); expect(Date.now() - began).toBeLessThan(3000)
})
