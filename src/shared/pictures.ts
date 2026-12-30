/** Pictures that a program of yours makes, such as a plot. No SVG: that is a document with parts of its own, not a picture. */
export const isPicture = (path: string): boolean => /\.(png|jpe?g|gif|webp)$/i.test(path)
/** What the first bytes say it is. The name alone can say anything. */
export function pictureType(b: Uint8Array): string | null {
  const text = (from: number, to: number): string => String.fromCharCode(...b.subarray(from, to))
  return text(1, 4) === 'PNG' && b[0] === 0x89 ? 'image/png' : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : /^GIF8[79]a$/.test(text(0, 6)) ? 'image/gif' : text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP' ? 'image/webp' : null
}
