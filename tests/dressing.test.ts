/**
 * Edge dressing, step 1 (owner, 2026-12-08; sheet docs/plans/edge-dressing.md section 2):
 * moss, roots and vines on the island's outside cliffs, placed by rules.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DRESSING } from '../src/content/dressing';
import { pickWallDetail, seaRocks, shelfThings, waterfalls, type EdgeFacts } from '../src/render/dressing';
import { ISLAND_DEPTH } from '../src/content/surroundings';
import { tileAt } from '../src/sim/course';
import { FACE_FRAMES, FACE_H, FACE_W, type FaceSide } from '../src/render/faceShapes';
import { buildDrawList } from '../src/render/iso';
import type { Manifest } from '../src/render/manifest';
import { shelfGround } from '../src/render/shelves';
import { bandKey, composeBand, edgeFootRows, edgeRandom, edgeTopRows, type Pixels, type WallLook } from '../src/render/walls';
import { generateAttempt } from '../src/gen/generate';
import { THEMES } from '../src/content/biomes';
import { decodePng } from '../tools/png';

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

describe('things on the shelves (step 2)', () => {
  const S = DRESSING.shelves;
  const grounds = Array.from({ length: 24 }, (_, i) => generateAttempt(`SH${i}`, [12, 20, 30][i % 3]!, 0))
    .flatMap((r) => (r.ok ? [shelfGround(r.course, `SH${r.course.name}`)] : []));

  it('lie on shelves only, at most one per shelf, at the rock\'s surface, about a quarter of shelves', () => {
    let shelves = 0;
    let things = 0;
    for (const g of grounds) {
      shelves += g.count;
      const list = shelfThings(S, g, 'X');
      things += list.length;
      const tiles = new Set<string>();
      for (const t of list) {
        const tx = Math.floor(t.x);
        const ty = Math.floor(t.y);
        const tile = tileAt(g.course, tx + g.pad, ty + g.pad)!;
        expect(tile.surface).toBe('shelf');
        expect(tiles.has(`${tx},${ty}`)).toBe(false);
        tiles.add(`${tx},${ty}`);
        expect(t.z).toBeGreaterThanOrEqual(Math.min(...tile.corners));
        expect(t.z).toBeLessThanOrEqual(Math.max(...tile.corners));
        expect(Math.abs(t.x - tx - 0.5)).toBeLessThanOrEqual(S.jitter + 1e-9);
      }
    }
    expect(things / shelves).toBeGreaterThan(S.chance - 0.04);
    expect(things / shelves).toBeLessThan(S.chance + 0.04);
  });

  it('wet kinds only near the surface, pools only on shelves that lean straight out; every kind turns up', () => {
    const seen = new Set<string>();
    for (const g of grounds) {
      for (const t of shelfThings(S, g, 'Y')) {
        seen.add(t.kind);
        const tile = tileAt(g.course, Math.floor(t.x) + g.pad, Math.floor(t.y) + g.pad)!;
        const def = S.kinds.find((k) => k.id === t.kind)!;
        if ('wet' in def && def.wet) expect(tile.base).toBeLessThanOrEqual(-ISLAND_DEPTH + S.wetWithin);
        if ('straight' in def && def.straight) expect([...tile.shape].filter((c) => c !== '0')).toHaveLength(2);
        expect(t.sprite).toBe(def.sprite);
      }
    }
    expect([...seen].sort()).toEqual(S.kinds.map((k) => k.id).sort());
  });

  it('is fixed by the seed, and leaves skipped shelves bare', () => {
    const g = grounds[0]!;
    expect(shelfThings(S, g, 'Z')).toEqual(shelfThings(S, g, 'Z'));
    expect(shelfThings(S, g, 'Z', () => true)).toHaveLength(0);
  });

  it('has art for every kind', () => {
    const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as Manifest;
    for (const k of S.kinds) expect(manifest.sprites[k.sprite], k.sprite).toBeDefined();
  });
});

describe('rocks in the sea (step 3)', () => {
  const R = DRESSING.seaRocks;
  const cases = Array.from({ length: 30 }, (_, i) => generateAttempt(`SR${i}`, [12, 20, 30][i % 3]!, 0))
    .flatMap((r) => (r.ok ? [{ g: shelfGround(r.course, 'S'), seed: `SR${r.course.name}` }] : []));
  /** Tiles of open surface between a spot and the nearest ground (the drawn ground: island and shelves). */
  const gapTo = (g: ReturnType<typeof shelfGround>, x: number, y: number) => {
    for (let d = 0; d <= 10; d++) {
      for (let dy = -d; dy <= d; dy++) for (let dx = -d; dx <= d; dx++) if (tileAt(g.course, x + dx + g.pad, y + dy + g.pad)) return d - 1;
    }
    return 99;
  };
  const behind = (g: ReturnType<typeof shelfGround>, x: number, y: number) => {
    const land = (a: number, b: number) => !!tileAt(g.course, a + g.pad, b + g.pad);
    for (let k = 1; k <= R.behindReach; k++) if (land(x + k, y + k) || land(x + k, y + k - 1) || land(x + k - 1, y + k)) return true;
    return false;
  };

  it('stand in open surface, clear of the ground, spires only behind the island, in small groups kept apart', () => {
    let spires = 0;
    let rocks = 0;
    for (const { g, seed } of cases) {
      const list = seaRocks(R, g.course, g.pad, seed);
      rocks += list.length;
      const groups = new Map<number, typeof list>();
      for (const r of list) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
      expect(groups.size).toBeLessThanOrEqual(R.maxGroups);
      for (const members of groups.values()) {
        expect(members.length).toBeGreaterThanOrEqual(1);
        expect(members.length).toBeLessThanOrEqual(R.groupSize[1]);
      }
      for (const r of list) {
        const x = Math.floor(r.x);
        const y = Math.floor(r.y);
        expect(tileAt(g.course, x + g.pad, y + g.pad)).toBeNull();
        const gap = gapTo(g, x, y);
        const range = r.kind === 'spire' ? R.spireDistance : R.distance;
        expect(gap).toBeGreaterThanOrEqual(range[0]);
        expect(gap).toBeLessThanOrEqual(range[1]);
        if (behind(g, x, y)) expect(gap).toBeGreaterThanOrEqual(R.behindGap);
        if (r.kind === 'spire') {
          spires++;
          expect(behind(g, x, y), `spire at ${x},${y} in front of the island`).toBe(true);
        }
        // No two groups touch.
        for (const o of list) if (o.group !== r.group) expect(Math.max(Math.abs(o.x - r.x), Math.abs(o.y - r.y))).toBeGreaterThanOrEqual(2);
      }
    }
    expect(rocks).toBeGreaterThan(cases.length * 3);
    expect(spires).toBeGreaterThan(cases.length / 2);
  });

  it('never in a narrow channel between parts of the island', () => {
    for (const { g, seed } of cases) {
      const land = (a: number, b: number) => !!tileAt(g.course, a + g.pad, b + g.pad);
      for (const r of seaRocks(R, g.course, g.pad, seed)) {
        const x = Math.floor(r.x);
        const y = Math.floor(r.y);
        for (const [ax, ay] of [[1, 0], [0, 1]] as const) {
          let a = 0;
          let b = 0;
          for (let d = 1; d <= R.minChannel && !a; d++) if (land(x - ax * d, y - ay * d)) a = d;
          for (let d = 1; d <= R.minChannel && !b; d++) if (land(x + ax * d, y + ay * d)) b = d;
          if (a && b) expect(a + b - 1).toBeGreaterThanOrEqual(R.minChannel);
        }
      }
    }
  });

  it('is fixed by the seed, and has art for every look', () => {
    const { g, seed } = cases[0]!;
    expect(seaRocks(R, g.course, g.pad, seed)).toEqual(seaRocks(R, g.course, g.pad, seed));
    const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as Manifest;
    for (const id of [...R.spires, ...R.boulders]) expect(manifest.sprites[id]?.frames).toEqual(['idle', 'idle~1']);
  });
});

describe('waterfalls (step 4)', () => {
  const F = DRESSING.waterfalls;
  const cases = Array.from({ length: 30 }, (_, i) => generateAttempt(`WF${i}`, [12, 20, 30][i % 3]!, 0))
    .map((r, i) => (r.ok ? { g: shelfGround(r.course, `WF${i}`), seed: `WF${i}` } : null))
    .filter((c) => c !== null);

  it('shows up on a fair share of courses, at most two each, never on neighbouring edges', () => {
    let with1 = 0;
    for (const { g, seed } of cases) {
      const falls = waterfalls(F, g.course, g.pad, seed);
      expect(falls.length).toBeLessThanOrEqual(F.maxPerCourse);
      if (falls.length) with1++;
      for (const a of falls) for (const b of falls) if (a !== b) expect(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeGreaterThan(1);
    }
    // About 1 course in 4 across sizes (small courses have fewer ponds); 1 in 2 on big ones.
    expect(with1).toBeGreaterThan(cases.length / 6);
  });

  it('only on a flat-topped outside cliff, tall enough, below a pond close inland', () => {
    for (const { g, seed } of cases) {
      const at = (x: number, y: number) => tileAt(g.course, x + g.pad, y + g.pad);
      for (const f of waterfalls(F, g.course, g.pad, seed)) {
        const t = at(f.x, f.y)!;
        expect(t.surface).not.toBe('shelf');
        const [, ne, se, sw] = t.corners;
        const [a, b] = f.side === 'left' ? [sw, se] : [se, ne];
        expect(a).toBe(b);
        const front = f.side === 'left' ? at(f.x, f.y + 1) : at(f.x + 1, f.y);
        expect(!front || front.surface === 'shelf').toBe(true);
        expect(!!f.shelf).toBe(!!front);
        expect(a - f.foot.z).toBeGreaterThanOrEqual(F.minHeight);
        expect(f.start).toBeGreaterThanOrEqual(1);
        expect(f.start).toBeLessThanOrEqual(F.startBelowTop[1]);
        const inland = Array.from({ length: F.pondWithin }, (_, i) => (f.side === 'left' ? at(f.x, f.y - 1 - i) : at(f.x - 1 - i, f.y)));
        expect(inland.some((p) => !!p && (F.ponds as readonly string[]).includes(p.surface))).toBe(true);
        // Nothing but shelves straight in front of it on screen, so the stream is never hidden.
        for (let k = 1; k <= 3; k++) {
          for (const [dx, dy] of f.side === 'left' ? [[k, k], [k, k + 1]] : [[k, k], [k + 1, k]]) {
            const o = at(f.x + dx!, f.y + dy!);
            expect(!o || o.surface === 'shelf').toBe(true);
          }
        }
      }
    }
  });

  it('keeps the shelf it lands on bare', () => {
    for (const { g, seed } of cases) {
      const landing = new Set(waterfalls(F, g.course, g.pad, seed).flatMap((f) => (f.shelf ? [`${f.shelf.x},${f.shelf.y}`] : [])));
      for (const th of shelfThings(DRESSING.shelves, g, seed, (x, y) => landing.has(`${x},${y}`))) expect(landing.has(`${Math.floor(th.x)},${Math.floor(th.y)}`)).toBe(false);
    }
  });

  it('is fixed by the seed, and has art for the stream and the splash', () => {
    const { g, seed } = cases[0]!;
    expect(waterfalls(F, g.course, g.pad, seed)).toEqual(waterfalls(F, g.course, g.pad, seed));
    const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as Manifest;
    for (const side of ['left', 'right']) {
      const e = manifest.sprites[`${F.sprite}-${side}`]!;
      expect(e.frames).toEqual(['full', 'full~1', 'full~2', 'full~3', 'start', 'start~1', 'start~2', 'start~3']);
      expect([e.frameWidth, e.frameHeight]).toEqual([FACE_W, FACE_H]);
    }
    expect(manifest.sprites[F.foam]?.frames).toEqual(['idle', 'idle~1']);
  });
});

describe('theme versions (step 5)', () => {
  const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as Manifest;
  const D = DRESSING;
  const ids = [
    ...D.shelves.kinds.map((k) => k.sprite),
    ...D.seaRocks.spires,
    ...D.seaRocks.boulders,
    `${D.waterfalls.sprite}-left`,
    `${D.waterfalls.sprite}-right`,
    D.waterfalls.foam,
    'wall-sheet-left',
    'wall-sheet-right',
  ];
  // Night uses the day art, darkened by the light (B-Q2).
  const themes = THEMES.filter((t) => t !== 'day' && t !== 'night');

  it('every theme has every dressing sprite, the same size and frames as the day one', () => {
    for (const id of ids) {
      const day = manifest.sprites[id]!;
      for (const t of themes) {
        const e = manifest.sprites[`${id}@${t}`];
        expect(e, `${id}@${t}`).toBeDefined();
        expect([e!.frameWidth, e!.frameHeight, e!.frames, e!.anchor]).toEqual([day.frameWidth, day.frameHeight, day.frames, day.anchor]);
      }
    }
  });

  it('bog, thornwood and starfall draw their own shapes (not just a recolour of the day art)', () => {
    // A recolour keeps every see-through pixel where it was; an own shape changes the outline.
    const outline = (id: string) => {
      const png = decodePng(readFileSync(`assets/${manifest.sprites[id]!.file}`));
      return Array.from({ length: png.width * png.height }, (_, i) => (png.data[i * 4 + 3]! > 0 ? 1 : 0)).join('');
    };
    for (const t of ['bog', 'thornwood', 'starfall']) {
      for (const id of [D.seaRocks.spires[0]!, 'shelf-seaweed', 'wall-sheet-left']) expect(outline(`${id}@${t}`), `${id}@${t}`).not.toBe(outline(id));
    }
    for (const t of ['underground', 'spooky']) expect(outline(`${D.seaRocks.spires[0]}@${t}`)).toBe(outline(D.seaRocks.spires[0]!));
  });
});
