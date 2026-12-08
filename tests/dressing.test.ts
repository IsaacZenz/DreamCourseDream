/**
 * Edge dressing, step 1 (owner, 2026-12-08; sheet docs/plans/edge-dressing.md section 2):
 * moss, roots and vines on the island's outside cliffs, placed by rules.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DRESSING } from '../src/content/dressing';
import { pickWallDetail, type EdgeFacts } from '../src/render/dressing';
import { FACE_FRAMES, FACE_H, FACE_W, type FaceSide } from '../src/render/faceShapes';
import { buildDrawList } from '../src/render/iso';
import type { Manifest } from '../src/render/manifest';
import { shelfGround } from '../src/render/shelves';
import { bandKey, composeBand, edgeFootRows, edgeRandom, edgeTopRows, type Pixels, type WallLook } from '../src/render/walls';
import { generateAttempt } from '../src/gen/generate';

const W = DRESSING.walls;
const SIDES: readonly FaceSide[] = ['left', 'right'];
const facts = (over: Partial<EdgeFacts> = {}): EdgeFacts => ({ material: 'face-earth', outer: true, height: 4, nearTree: false, ...over });

/** Tally the details over many edges. */
function tally(e: EdgeFacts, n = 4000) {
  const out = { roots: 0, vines: 0, moss: 0, none: 0 };
  for (let i = 0; i < n; i++) {
    const d = pickWallDetail(W, 12345, i % 97, Math.floor(i / 97), i % 2 ? 'left' : 'right', e);
    out[d ? d.kind : 'none']++;
  }
  return out;
}

describe('which cliff edges get a detail', () => {
  it('only outside walls of the dressed materials', () => {
    expect(tally(facts({ outer: false, nearTree: true, height: 10 })).none).toBe(4000);
    expect(tally(facts({ material: 'face-sand', nearTree: true, height: 10 })).none).toBe(4000);
  });

  it('roots only near a tree, about 70% of those edges, hanging from the top', () => {
    expect(tally(facts({ height: 10 })).roots).toBe(0);
    const t = tally(facts({ nearTree: true }));
    expect(t.roots / 4000).toBeGreaterThan(W.roots.chance - 0.05);
    expect(t.roots / 4000).toBeLessThan(W.roots.chance + 0.05);
    const d = pickWallDetail(W, 1, 0, 0, 'left', facts({ nearTree: true }));
    if (d?.kind === 'roots') expect(d.anchor).toBe('top');
  });

  it('vines only on tall cliffs, about 15%', () => {
    expect(tally(facts({ height: W.vines.minHeight - 1 })).vines).toBe(0);
    const t = tally(facts({ height: W.vines.minHeight }));
    expect(t.vines / 4000).toBeGreaterThan(W.vines.chance - 0.04);
    expect(t.vines / 4000).toBeLessThan(W.vines.chance + 0.04);
  });

  it('moss on about 20% of the rest, standing on the foot; shelf sides get moss only', () => {
    const t = tally(facts());
    expect(t.moss / 4000).toBeGreaterThan(W.moss.chance - 0.04);
    expect(t.moss / 4000).toBeLessThan(W.moss.chance + 0.04);
    const shelf = tally(facts({ material: 'face-shelf', nearTree: true, height: 10 }));
    expect(shelf.roots + shelf.vines).toBe(0);
    expect(shelf.moss).toBeGreaterThan(0);
  });

  it('is fixed by the seed, the tile and the side', () => {
    const e = facts({ nearTree: true, height: 8 });
    for (let i = 0; i < 50; i++) expect(pickWallDetail(W, 7, i, 3, 'left', e)).toEqual(pickWallDetail(W, 7, i, 3, 'left', e));
  });
});

describe('the draw list knows which walls are outside, and how tall', () => {
  it('outer: nothing in front but the surface or a shelf; height: top to foot in rows', () => {
    const res = generateAttempt('DRESS1', 20, 0);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const g = shelfGround(res.course, 'S');
    let outer = 0;
    let inner = 0;
    for (const p of buildDrawList(g.course)) {
      if (p.kind !== 'face' || !p.wall) continue;
      const t = g.course.tiles[p.tile.y * g.course.width + p.tile.x]!;
      const [nx, ny] = p.wall.side === 'left' ? [p.tile.x, p.tile.y + 1] : [p.tile.x + 1, p.tile.y];
      const n = nx < g.course.width && ny < g.course.height ? g.course.tiles[ny * g.course.width + nx] : null;
      expect(p.wall.outer).toBe(!n || n.surface === 'shelf');
      if (p.wall.outer) outer++;
      else inner++;
      expect(p.wall.height % 4).toBe(0);
      expect(p.wall.height).toBeGreaterThanOrEqual(p.wall.depth + 4);
      expect(t).toBeTruthy();
    }
    expect(outer).toBeGreaterThan(0);
    expect(inner).toBeGreaterThan(0);
  });
});

/** A test texture: every pixel tells its own column and row (red = x, green = row), fully opaque. */
function coordTexture(h: number): Pixels {
  const data = new Uint8Array(16 * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < 16; x++) data.set([x, y, 7, 255], (y * 16 + x) * 4);
  return { width: 16, height: h, data };
}
const clear = (h: number): Pixels => ({ width: 16, height: h, data: new Uint8Array(16 * h * 4) });
const look = (over: Partial<WallLook> = {}): WallLook => ({ soil: 's', rocks: null, detail: null, overhang: null, soilShift: 0, rockShift: 0, detailShift: 0, ...over });
const layers = (over: object) => ({ soil: clear(64), rocks: null, detail: null, overhang: null, ...over });

describe('painting a detail', () => {
  it('hangs a top detail from each column\'s top line, painted once, never repeated down the wall', () => {
    const hang = coordTexture(10);
    for (const side of SIDES) {
      for (const topFrame of FACE_FRAMES) {
        const top = edgeTopRows(side, topFrame);
        let painted = 0;
        for (let d = 0; d <= 40; d += 4) {
          const out = composeBand({ side, frame: d === 0 ? topFrame : 'full', depth: d, topFrame, height: 44 }, look({ hang: 'h' }), layers({ hang }));
          for (let y = 0; y < FACE_H; y++) {
            for (let x = 0; x < FACE_W; x++) {
              const i = (y * FACE_W + x) * 4;
              if (!out[i + 3]) continue;
              painted++;
              const row = y + d - top[x]!;
              expect(row).toBeGreaterThanOrEqual(0);
              expect(row).toBeLessThan(10);
              expect(out[i + 1]).toBe(row);
            }
          }
        }
        expect(painted).toBeGreaterThan(0);
      }
    }
  });

  it('stands a foot detail on the foot of the edge: its last row is the wall\'s last row in every column', () => {
    const foot = coordTexture(12);
    for (const side of SIDES) {
      const height = 32;
      const bottom = edgeFootRows(side, height);
      const last = new Map<number, number>();
      for (let d = 0; d < height; d += 4) {
        const out = composeBand({ side, frame: 'full', depth: d, topFrame: 'full', height }, look({ foot: 'f' }), layers({ foot }));
        for (let y = 0; y < FACE_H; y++) {
          for (let x = 0; x < FACE_W; x++) {
            const i = (y * FACE_W + x) * 4;
            if (!out[i + 3]) continue;
            const row = y + d;
            expect(row).toBeLessThan(bottom[x]!);
            expect(row).toBeGreaterThanOrEqual(bottom[x]! - 12);
            expect(out[i + 1]).toBe(row - (bottom[x]! - 12));
            last.set(x, Math.max(last.get(x) ?? -1, out[i + 1]!));
          }
        }
      }
      for (let x = 0; x < FACE_W; x++) expect(last.get(x), `${side} column ${x}`).toBe(11);
    }
  });

  it('gives two bands the same key only when they paint the same pixels, with details', () => {
    const tex = { soil: coordTexture(64), rocks: null, detail: null, overhang: null, hang: coordTexture(20), foot: coordTexture(12) };
    const heights = { soil: 64, rocks: 1, detail: 1, overhang: 0, hang: 20, foot: 12 };
    const seen = new Map<string, string>();
    for (let k = 0; k < 600; k++) {
      const r = (s: number) => edgeRandom(42, k, 0, 'left', s);
      const height = (2 + Math.floor(r(8) * 8)) * 4;
      const band = { side: SIDES[Math.floor(r(1) * 2)]!, frame: 'full' as const, depth: Math.floor((r(3) * height) / 4) * 4, topFrame: FACE_FRAMES[Math.floor(r(4) * 5)]!, height };
      const kind = r(7);
      const lk = look({ soilShift: Math.floor(r(5) * 3) * 64, hang: kind < 0.4 ? 'h' : null, foot: kind > 0.6 ? 'f' : null });
      const key = bandKey(band, lk, heights);
      const pixels = Buffer.from(composeBand(band, lk, { ...tex, hang: lk.hang ? tex.hang : null, foot: lk.foot ? tex.foot : null })).toString('base64');
      if (seen.has(key)) expect(seen.get(key)).toBe(pixels);
      seen.set(key, pixels);
    }
  });
});

describe('detail art', () => {
  const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as Manifest;
  it('every detail texture is in both wall sheets', () => {
    for (const side of SIDES) {
      const sheet = manifest.sprites[`wall-sheet-${side}`]!;
      for (const id of [...W.roots.sprites, ...W.vines.sprites, ...W.moss.sprites]) expect(sheet.frames, `${id} ${side}`).toContain(id);
    }
  });
});
