import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

const alias = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: { resolve: { alias }, build: { rollupOptions: { input: { index: resolve('src/main/index.ts'), 'voice-worker': resolve('src/main/voice/worker.ts') } } } },
  preload: {
    resolve: { alias },
    // A sandboxed preload must be one CommonJS file.
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } } },
  },
  renderer: { root: 'src/renderer', resolve: { alias }, plugins: [react()], build: { assetsInlineLimit: 0, rollupOptions: { input: resolve('src/renderer/index.html') } } },
})
