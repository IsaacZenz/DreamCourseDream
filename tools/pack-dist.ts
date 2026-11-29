/**
 * Packs a built game (dist/) into a handful of files for the private test
 * build page, which can hold at most about 500 files: every sprite image is
 * put inside dist/manifest.json as a data URI (an image written as text,
 * which the game's loader reads like a file), and dist/sprites/ is removed.
 *
 * Run with: npm run build:packed
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Manifest } from '../src/render/manifest.ts';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const manifest = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')) as Manifest;
let bytes = 0;
const sprites = Object.fromEntries(
  Object.entries(manifest.sprites).map(([id, e]) => {
    const png = readFileSync(join(DIST, e.file));
    bytes += png.length;
    return [id, { ...e, file: `data:image/png;base64,${png.toString('base64')}` }];
  }),
);
writeFileSync(join(DIST, 'manifest.json'), JSON.stringify({ ...manifest, sprites }));
rmSync(join(DIST, 'sprites'), { recursive: true, force: true });
console.log(`Packed ${Object.keys(sprites).length} sprites (${Math.round(bytes / 1024)} KB) into dist/manifest.json`);
