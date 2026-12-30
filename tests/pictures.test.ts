import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { isPicture, pictureType } from '../src/shared/pictures'
import { ask, project } from './ai/setup'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
it('knows pictures by their name and by their first bytes', () => {
  expect(['project/a.png', 'a.JPG', 'a.jpeg', 'a.webp', 'a.gif'].every(isPicture)).toBe(true); expect(['a.svg', 'a.html', 'png', 'a.png.py'].some(isPicture)).toBe(false)
  expect(pictureType(PNG)).toBe('image/png'); expect(pictureType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg'); expect(pictureType(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp')
  for (const no of ['', '<svg xmlns="http://www.w3.org/2000/svg"/>', '<html>', 'SECRET=1']) expect(pictureType(Buffer.from(no))).toBeNull()
})
describe('a picture in the project', () => {
  let home = ''
  const folder = () => home
  beforeAll(async () => { home = await project(); mkdirSync(join(folder(), 'project'), { recursive: true }) })
  it('is given to the window, and nothing else is', async () => {
    const put = (name: string, what: string | Buffer) => writeFileSync(join(folder(), 'project', name), what)
    put('plot.png', PNG); put('secret.png', 'SECRET=1'); put('half.png', PNG.subarray(0, 0)); put('.env', 'KEY=1'); put('page.svg', '<svg/>')
    expect(Buffer.from(await ask('files:picture', { path: 'project/plot.png' })).equals(PNG)).toBe(true)
    for (const path of ['project/secret.png', 'project/half.png', 'project/.env', 'project/page.svg', 'project/none.png', 'project', '../outside.png', '/etc/hostname']) await expect(ask('files:picture', { path }), path).rejects.toThrow()
  })
  it.skipIf(process.platform === 'win32')('is not followed out of the project by a link', async () => {
    const outside = join(folder(), '..', 'outside.png'); writeFileSync(outside, PNG); symlinkSync(outside, join(folder(), 'project', 'link.png'))
    await expect(ask('files:picture', { path: 'project/link.png' })).rejects.toThrow()
  })
})
