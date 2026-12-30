import { createHash } from 'node:crypto'
import { mkdtemp, readFile, stat, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { install, installed, type Part } from '../src/main/voice/files'
import { audible, clean, languageOf, pieces, sentences, speakable } from '../src/main/voice/text'

describe('speech text', () => {
  it('stays quick for texts that nobody would write, because hands-free reads every answer', () => {
    for (const piece of ['[', '![', '[](', '[[a|', '[a](b', '$$', '`', '\n', '# ']) { const from = performance.now(); sentences(speakable(piece.repeat(20_000))); expect(performance.now() - from, piece).toBeLessThan(2500) }
  })
  it('reads words, not markup', () => {
    expect(speakable('# Title\n\nUse **damping**, see [p. 246](naqsh://book/x?page=246).\n\n```py\nx = 1\n```\n- one\n- [[Note|two]]')).toBe('Title\nUse damping, see p. 246.\none\ntwo')
  })
  it('cuts at sentences and never makes a piece too long', () => {
    expect(sentences('It works like a brake that takes the energy out of the motor. Do you see why this stops the shaking of the shaft?')).toHaveLength(2)
    const long = sentences('word '.repeat(300))
    expect(long.every((s) => s.length <= 260)).toBe(true); expect(long.join(' ').split(' ')).toHaveLength(300)
    expect(sentences('... !!')).toEqual([])
  })
  it('cuts text without spaces at the limit, and never inside one sign', () => {
    for (const text of ['学'.repeat(600), `https://example.org/${'a'.repeat(600)}`, `a${'😀'.repeat(400)}b`]) {
      const cut = sentences(text)
      expect(cut.join('')).toBe(text); expect(cut.every((s) => s.length <= 260 && !/\p{Surrogate}/u.test(s))).toBe(true); expect(cut.length).toBeLessThanOrEqual(4)
    }
    expect(sentences(`${'a'.repeat(260)}, and more`)[0]!.length).toBeLessThanOrEqual(260)
  })
  it('knows the language', () => {
    expect(['The motor is shaking and it stops.', 'Le moteur tremble et il ne faut pas le laisser.', 'المحرك يهتز ويجب أن يتوقف', 'Der Motor ist nicht ruhig und das ist ein Problem.', 'x = 1'].map(languageOf)).toEqual(['en', 'fr', 'ar', 'de', 'en'])
  })
  it('cuts long recordings in the quiet, and loses nothing', () => {
    const rate = 1000, audio = Float32Array.from({ length: 70 * rate }, (_, i) => (i > 20 * rate && i < 21 * rate ? 0 : Math.sin(i)))
    const cut = pieces(audio, rate)
    expect(cut.reduce((n, p) => n + p.length, 0)).toBe(audio.length)
    expect(cut.every((p) => p.length <= 27 * rate)).toBe(true); expect(cut[0]!.length / rate).toBeGreaterThan(20); expect(cut[0]!.length / rate).toBeLessThan(21)
  })
  it('hears the difference between a quiet voice and silence', () => {
    const noise = Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i * 7) * 0.001), voice = noise.map((v, i) => (i > 8000 && i < 13000 ? Math.sin(i / 9) * 0.02 : v))
    expect([audible(new Float32Array(16000), 16000), audible(noise, 16000), audible(voice, 16000)]).toEqual([false, false, true])
  })
  it('drops what Whisper invents for silence', () => expect(['Thanks for watching!', '[Music]', 'Damping is a brake.'].map(clean)).toEqual(['', '', 'Damping is a brake.']))
})

describe('model download', () => {
  const body = Buffer.from('a speech model, more or less')
  const part = (sha256 = createHash('sha256').update(body).digest('hex')): Part => ({ folder: 'm', base: 'https://x/', files: [{ name: 'a.onnx', bytes: body.length, sha256 }] })
  const serve = (log: string[]) => (async (_: string, init: RequestInit) => {
    const range = (init.headers as Record<string, string>).Range; log.push(range ?? 'all')
    const from = range ? Number(/\d+/.exec(range)![0]) : 0
    return new Response(body.subarray(from), { status: range ? 206 : 200 })
  }) as unknown as typeof fetch
  it('continues where it stopped and checks the result', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voice-')), log: string[] = []
    await mkdir(join(root, 'm')); await writeFile(join(root, 'm', 'a.onnx.part'), body.subarray(0, 10))
    await install(root, part(), () => {}, { fetcher: serve(log) })
    expect(log).toEqual(['bytes=10-']); expect(await readFile(join(root, 'm', 'a.onnx'))).toEqual(body); expect(await installed(root, part())).toBe(true)
  })
  it('does not trust a file only because it has the right size', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voice-')), log: string[] = []
    await mkdir(join(root, 'm')); await writeFile(join(root, 'm', 'a.onnx'), Buffer.alloc(body.length, 'x'))
    expect(await installed(root, part())).toBe(false)
    await install(root, part(), () => {}, { fetcher: serve(log) })
    expect(log).toEqual(['all']); expect(await readFile(join(root, 'm', 'a.onnx'))).toEqual(body); expect(await installed(root, part())).toBe(true)
  })
  it('refuses a file that is not the right one', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voice-'))
    await expect(install(root, part('0'.repeat(64)), () => {}, { fetcher: serve([]) })).rejects.toThrow(/damaged/)
    expect(await installed(root, part())).toBe(false)
  })
  const answers = (reply: (signal: AbortSignal) => ReadableStream) => (async (_: string, init: RequestInit) => new Response(reply(init.signal!))) as unknown as typeof fetch
  it('stops a server that sends more than the file has', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voice-'))
    let sent = 0
    const endless = answers(() => new ReadableStream({ pull(c) { sent += 1000; c.enqueue(new Uint8Array(1000)) } }, { highWaterMark: 0 }))
    await expect(install(root, part(), () => {}, { fetcher: endless })).rejects.toThrow(/larger than it should be/)
    expect(sent).toBeLessThan(200_000); await expect(stat(join(root, 'm', 'a.onnx.part'))).rejects.toThrow(/ENOENT/)
  })
  const silent = answers((signal) => new ReadableStream({ start(c) { c.enqueue(body.subarray(0, 5)); signal.addEventListener('abort', () => c.error(signal.reason)) } }))
  it('does not wait for a silent server', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voice-'))
    await expect(install(root, part(), () => {}, { fetcher: silent, silence: 20, wait: 1 })).rejects.toThrow(/went silent.*continues where it was/)
  })
  it('ends when the app quits, and keeps what it has', async () => {
    const root = await mkdtemp(join(tmpdir(), 'voice-')), quit = new AbortController()
    await expect(install(root, part(), () => setTimeout(() => quit.abort(), 20), { fetcher: silent, signal: quit.signal })).rejects.toThrow(/abort/)
    expect((await stat(join(root, 'm', 'a.onnx.part'))).size).toBe(5)
  })
})
