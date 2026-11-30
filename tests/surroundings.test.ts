/**
 * Island surroundings (owner, 2026-11-29; sheet docs/plans/island-surroundings.md).
 * Looks only: these tests check where the cliff edges are drawn, that every
 * theme has all of its art, and that nothing in the simulation knows about it.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEMES } from '../src/content/biomes';
import { EDGE_VARIANTS, HORIZON, ISLAND_DEPTH, SURROUND_MOTION, SURROUND_SPRITES, surroundMotion } from '../src/content/surroundings';
import { parseCourse, type Course } from '../src/sim/course';
import { FLOOR_HEIGHT, courseBounds, horizonPeak, islandEdges, project } from '../src/render/iso';
import * as island from '../tools/surroundings-art';
import { themedSprite, type Manifest } from '../src/render/manifest';

const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as Manifest;

function course(tiles: string[]): Course {
  const r = parseCourse({ format: 1, name: 't', legend: { g: 'grass' }, tiles, start: [0, 0], exit: [1, 0], quota: 0 });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.course;
}

describe('islandEdges', () => {
  it('puts one edge under each front edge on the outside of the island, none at the back', () => {
    const edges = islandEdges(course(['g0 g0', 'g0 g0']), 'edge');
    // A 2 x 2 island: two lower-left edges along the bottom row, two lower-right edges along the right column.
    expect(edges.filter((e) => e.frame.startsWith('left')).map((e) => e.tile)).toEqual([{ x: 0, y: 1 }, { x: 1, y: 1 }]);
    expect(edges.filter((e) => e.frame.startsWith('right')).map((e) => e.tile)).toEqual([{ x: 1, y: 0 }, { x: 1, y: 1 }]);
    expect(edges.every((e) => e.kind === 'edge' && e.sprite === 'edge')).toBe(true);
  });

  it('sits on the bottom line of the cliff, at the floor height, whatever the tile height', () => {
    const edges = islandEdges(course(['g3 g3']), 'edge');
    expect(edges.find((e) => e.frame.startsWith('left') && e.tile.x === 0)).toMatchObject(project(0, 1, FLOOR_HEIGHT));
    expect(edges.find((e) => e.frame.startsWith('right'))).toMatchObject({ tile: { x: 1, y: 0 }, ...project(2, 1, FLOOR_HEIGHT) });
  });

  it('also edges the far side of a hole, where the cliff goes all the way down into it', () => {
    const c = course(['g0 g0 g0', 'g0 . g0', 'g0 g0 g0']);
    const tiles = islandEdges(c, 'edge').map((e) => `${e.frame.split('-')[0]} ${e.tile.x},${e.tile.y}`);
    expect(tiles).toContain('left 1,0'); // the tile behind the hole, its lower-left edge
    expect(tiles).toContain('right 0,1'); // the tile left of the hole, its lower-right edge
  });

  it('picks one of the looks per edge from the tile, the same every time, and uses them all', () => {
    const big = course(Array.from({ length: 12 }, () => Array.from({ length: 12 }, () => 'g0').join(' ')));
    const a = islandEdges(big, 'edge', EDGE_VARIANTS).map((e) => e.frame);
    expect(islandEdges(big, 'edge', EDGE_VARIANTS).map((e) => e.frame)).toEqual(a);
    for (let v = 0; v < EDGE_VARIANTS; v++) expect(a.some((f) => f.endsWith(`-${v}`))).toBe(true);
  });

  it('is drawn just after the tile\'s own cliff faces and before its top', () => {
    const [e] = islandEdges(course(['g0 g0']), 'edge');
    expect(e!.depth).toBeGreaterThan(0);
    expect(e!.depth).toBeLessThan(1);
  });
});

describe('surroundings art and numbers', () => {
  it('every theme has its own surface, sky, sky drift, haze and edge, with the frames the game uses', () => {
    for (const theme of THEMES) {
      for (const base of [SURROUND_SPRITES.surface, SURROUND_SPRITES.sky, SURROUND_SPRITES.skyDrift, SURROUND_SPRITES.haze, SURROUND_SPRITES.edge]) {
        const id = themedSprite(manifest, base, theme === 'day' ? null : theme);
        expect(id, `${base} in ${theme}`).toBe(theme === 'day' ? base : `${base}@${theme}`);
        expect(manifest.sprites[id]).toBeDefined();
      }
      const edge = manifest.sprites[themedSprite(manifest, SURROUND_SPRITES.edge, theme === 'day' ? null : theme)]!;
      for (const side of ['left', 'right']) for (let v = 0; v < EDGE_VARIANTS; v++) expect(edge.frames).toEqual(expect.arrayContaining([`${side}-${v}`, `${side}-${v}~1`]));
      expect(SURROUND_MOTION[theme], theme).toBeDefined();
    }
  });

  it('the sky and haze pictures repeat seamlessly along the diagonals (horizon locked to the island, owner 2026-11-29)', () => {
    // The game repeats each picture's outer HORIZON.strip columns, every copy S across and S/2 down,
    // so each outer strip must match the strip next to it moved the same way (no sun or moon in it).
    const S = HORIZON.strip;
    for (const theme of THEMES) {
      const plain = island.drawSky(theme, false);
      const full = island.drawSky(theme);
      for (const img of [plain, island.drawHaze(theme)]) {
        const px = (x: number, y: number) => img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4).join();
        for (let y = S / 2; y < img.height; y++) {
          for (let i = 0; i < S; i++) {
            expect(px(img.width - S + i, y), `${theme} right x=${img.width - S + i} y=${y}`).toBe(px(img.width - 2 * S + i, y - S / 2));
            expect(px(i, y), `${theme} left x=${i} y=${y}`).toBe(px(S + i, y - S / 2));
          }
        }
      }
      // The sun or moon stays out of the outer strips.
      for (let y = 0; y < full.height; y++) {
        for (const x of [...Array(S).keys()].flatMap((i) => [i, full.width - S + i])) {
          const at = (y * full.width + x) * 4;
          expect(full.data.subarray(at, at + 4).join(), `${theme} disc in strip x=${x} y=${y}`).toBe(plain.data.subarray(at, at + 4).join());
        }
      }
    }
    const sky = manifest.sprites[SURROUND_SPRITES.sky]!;
    expect(sky.frameWidth).toBeGreaterThanOrEqual(3 * S);
    expect(manifest.sprites[SURROUND_SPRITES.haze]!.anchor).toEqual(sky.anchor);
  });

  it('puts the horizon above every tile of the island, over its middle', () => {
    const c = course(['g0 g0 g0 g0', 'g0 g0 g0 g0']);
    const peak = horizonPeak(c, HORIZON.gap);
    const b = courseBounds(c);
    expect(peak.x).toBe(Math.round((b.left + b.right) / 2));
    for (const t of c.tiles) {
      if (!t) continue;
      for (const [gx, gy] of [[t.x, t.y], [t.x + 1, t.y], [t.x + 1, t.y + 1], [t.x, t.y + 1]] as const) {
        const p = project(gx, gy, 0);
        expect(p.y - (peak.y + Math.abs(p.x - peak.x) / 2)).toBeGreaterThanOrEqual(HORIZON.gap - 1);
      }
    }
  });

  it('the island sticks up 4 steps out of the surface (owner, 2026-11-29)', () => {
    expect(ISLAND_DEPTH).toBe(4);
    expect(FLOOR_HEIGHT).toBe(-4);
  });

  it('an unknown theme falls back to the day motion', () => {
    expect(surroundMotion('nowhere')).toBe(SURROUND_MOTION['day']);
  });

  it('is looks only: nothing in the simulation or the generator mentions it', () => {
    for (const dir of ['src/sim', 'src/gen']) {
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
        const text = readFileSync(join(dir, f), 'utf8');
        expect(text, `${dir}/${f}`).not.toMatch(/surroundings|SURROUND_|islandEdges/u);
      }
    }
  });
});
