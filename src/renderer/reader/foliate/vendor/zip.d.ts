export interface Entry { filename: string; uncompressedSize: number; encrypted: boolean; getData<T>(writer: { getData?(): Promise<T> }): Promise<T> }
export function configure(options: { useWebWorkers: boolean }): void
export class BlobReader { constructor(blob: Blob) }
export class TextWriter { getData(): Promise<string> }
export class BlobWriter { constructor(type?: string); getData(): Promise<Blob> }
export class ZipReader { constructor(reader: BlobReader); getEntries(): Promise<Entry[]> }
