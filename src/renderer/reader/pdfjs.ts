// PDF.js, with every file it needs taken from the app itself. Nothing is loaded from the internet.
import * as pdfjs from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import renderer from 'pdfjs-dist/build/pdf.renderer.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = worker
;(pdfjs.GlobalWorkerOptions as unknown as { rendererSrc: string }).rendererSrc = renderer // draws pages off the window's thread
Object.assign(globalThis, { pdfjsLib: pdfjs }) // the viewer looks for it there

const files = Object.fromEntries(Object.entries({
  ...import.meta.glob<string>('../../../node_modules/pdfjs-dist/cmaps/*.bcmap', { query: '?url&no-inline', import: 'default', eager: true }),
  ...import.meta.glob<string>('../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}', { query: '?url&no-inline', import: 'default', eager: true }),
  ...import.meta.glob<string>('../../../node_modules/pdfjs-dist/wasm/*.wasm', { query: '?url&no-inline', import: 'default', eager: true }),
}).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url]))

class OwnFiles {
  async fetch({ filename }: { filename: string }): Promise<Uint8Array> {
    const url = files[filename]
    if (!url) throw new Error(`${filename} is not part of the app`)
    return new Uint8Array(await (await fetch(url)).arrayBuffer())
  }
}
export const openPdf = (data: Uint8Array) => pdfjs.getDocument({
  data, BinaryDataFactory: OwnFiles, useWorkerFetch: false, cMapUrl: 'app/', standardFontDataUrl: 'app/', wasmUrl: 'app/', enableXfa: false, enableHWA: true,
})
export { pdfjs }
export const loadViewer = () => import('pdfjs-dist/web/pdf_viewer.mjs')
