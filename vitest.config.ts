import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared') } },
  test: { include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], testTimeout: process.platform === 'win32' ? 20_000 : 5000, hookTimeout: process.platform === 'win32' ? 30_000 : 10_000 }, // programs start slowly on Windows
})
