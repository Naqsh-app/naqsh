// Reads files out of a zip archive that is fully in memory. Never writes anything, never unpacks more than it is told to.
import { inflateRawSync } from 'node:zlib'

export class Zip {
  private entries = new Map<string, { method: number; packed: number; size: number; at: number; locked: boolean }>()
  private lower = new Map<string, string>() // some programs write "Text/A.xhtml" and pack "text/a.xhtml"
  private unpacked = 0
  constructor(private bytes: Buffer, private limit = 150_000_000) { // only text is read, and no book has that much
    // The table of contents is at the end, before a comment of at most 65535 bytes.
    let end = -1
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65_535); i--) if (bytes.readUInt32LE(i) === 0x06054b50) { end = i; break }
    if (end < 0) throw new Error('not a complete zip file')
    const count = bytes.readUInt16LE(end + 10)
    let at = bytes.readUInt32LE(end + 16)
    for (let n = 0; n < count; n++) {
      if (at + 46 > bytes.length || bytes.readUInt32LE(at) !== 0x02014b50) throw new Error('damaged zip file')
      const name = bytes.readUInt16LE(at + 28)
      const text = bytes.toString('utf8', at + 46, at + 46 + name)
      this.entries.set(text, { method: bytes.readUInt16LE(at + 10), packed: bytes.readUInt32LE(at + 20), size: bytes.readUInt32LE(at + 24),
        at: bytes.readUInt32LE(at + 42), locked: Boolean(bytes.readUInt16LE(at + 8) & 1) })
      this.lower.set(text.toLowerCase(), text)
      at += 46 + name + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32)
    }
  }
  get names(): string[] { return [...this.entries.keys()] }
  /** The file's bytes, or null when it is not there or cannot be read. Throws when an archive grows far too large. */
  read(name: string, most = 50_000_000): Buffer | null {
    const entry = this.entries.get(name) ?? this.entries.get(this.lower.get(name.toLowerCase()) ?? '')
    if (!entry || entry.locked || entry.size > most) return null
    if (entry.at + 30 > this.bytes.length || this.bytes.readUInt32LE(entry.at) !== 0x04034b50) return null
    const start = entry.at + 30 + this.bytes.readUInt16LE(entry.at + 26) + this.bytes.readUInt16LE(entry.at + 28)
    const packed = this.bytes.subarray(start, start + entry.packed)
    let out: Buffer
    if (entry.method === 0) out = packed
    else if (entry.method === 8) try { out = inflateRawSync(packed, { maxOutputLength: most }) } catch { return null }
    else return null
    this.unpacked += out.length
    if (this.unpacked > this.limit) throw new Error('this archive unpacks to far too much')
    return out
  }
}
