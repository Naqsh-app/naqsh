import { isIP } from 'node:net'

/** True for this computer, the network around it and the automatic addresses that are not out on the internet. */
export function localHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  const private4 = (a: number, b: number): boolean => a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
  if (isIP(h) === 4) { const [a, b] = h.split('.').map(Number); return private4(a!, b!) }
  if (isIP(h) === 6) {
    if (h === '::1' || h === '::') return true
    if (/^f[cd][0-9a-f]{0,2}:/.test(h) || /^fe[89ab][0-9a-f]?:/.test(h)) return true // private and link local
    const mapped = /^::ffff:(.+)$/.exec(h)?.[1]
    if (mapped) { // the IPv4 address inside, written as 7f00:1 or as 127.0.0.1
      const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped)
      if (hex) { const hi = parseInt(hex[1]!, 16); return private4(hi >> 8, hi & 255) || hi === 0 }
      if (isIP(mapped) === 4) { const [a, b] = mapped.split('.').map(Number); return private4(a!, b!) }
      return false
    }
    return false
  }
  return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')
}
