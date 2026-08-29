import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['src/index.ts'],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2022',
  dts: true,
  clean: true,
  // Emit .mjs/.d.mts so the output matches package.json `main`/`types`.
  outExtensions: () => ({ js: '.mjs', dts: '.d.mts' }),
})
