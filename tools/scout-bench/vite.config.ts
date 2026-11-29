/**
 * The Ember Scout bench page. `npm run bench:scout` serves it; `npm run
 * bench:scout:build` writes one self-contained HTML file (every image inlined)
 * to tools/out/ember-scout-bench.html.
 */
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  base: './',
  publicDir: false,
  server: { port: 5175 },
  build: {
    target: 'es2022',
    outDir: fileURLToPath(new URL('../out/scout-bench', import.meta.url)),
    emptyOutDir: true,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    modulePreload: false,
  },
});
