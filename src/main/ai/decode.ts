// What programs print, as text. On Windows many of them, such as dir and ipconfig, do not write UTF-8 but the old signs of the country.
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import iconv from 'iconv-lite'

const LONGEST = 1_000_000 // a line that never ends
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
/** One line is all UTF-8, or all in the signs of the country. So each is read on its own, and only when it is complete. */
export class Lines {
  private rest: Buffer[] = []
  private size = 0
  constructor(private readonly page: string) {}
  private read(bytes: Buffer): string { try { return strict.decode(bytes) } catch { return iconv.decode(bytes, this.page) } }
  push(piece: Buffer): string {
    const end = piece.lastIndexOf(10) + 1
    if (!end && this.size + piece.length < LONGEST) { this.rest.push(piece); this.size += piece.length; return '' }
    const whole = Buffer.concat([...this.rest, end ? piece.subarray(0, end) : piece])
    this.rest = end && end < piece.length ? [piece.subarray(end)] : []; this.size = end ? piece.length - end : 0
    let text = ''
    for (let from = 0; from < whole.length;) { const next = whole.indexOf(10, from), to = next < 0 ? whole.length : next + 1; text += this.read(whole.subarray(from, to)); from = to }
    return text
  }
  end(): string { const last = Buffer.concat(this.rest); this.rest = []; this.size = 0; return last.length ? this.read(last) : '' }
}
let page: Promise<string> | null = null
/** The number of the old signs of this Windows: 850 in France, 437 in the USA, 720 for Arabic. */
export const oldSigns = (): Promise<string> => (page ??= new Promise((done) => {
  if (process.platform !== 'win32') { done('cp437'); return }
  execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe'), ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Nls\\CodePage', '/v', 'OEMCP'], { timeout: 5000, windowsHide: true }, (_, out) => {
    const name = `cp${/OEMCP\s+REG_SZ\s+(\d+)/.exec(String(out))?.[1]}`
    done(iconv.encodingExists(name) ? name : 'cp437')
  })
}))
