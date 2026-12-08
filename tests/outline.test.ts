/**
 * Natural edges, part A (owner, 2026-12-07; sheet docs/plans/natural-edges.md).
 */
import { describe, expect, it } from 'vitest';
import { GEN } from '../src/content/gen';
import { generateAttempt } from '../src/gen/generate';
import { buildTerrain, type Terrain } from '../src/gen/journey';
import { parseCourse, railTiles } from '../src/sim/course';
import { Rng } from '../src/sim/rng';

const BUDGETS = [8, 12, 20, 30];
const terrains = (on: boolean) =>
  Array.from({ length: 120 }, (_, i) => buildTerrain(Rng.fromSeed(`OUT${i}`), BUDGETS[i % 4]!, undefined, { ...GEN.outline, enabled: on }))
    .flatMap((r) => (r.ok ? [r.terrain] : []));
const ON = terrains(true);
const OFF = terrains(false);

const at = (t: Terrain, x: number, y: number) => (x >= 0 && y >= 0 && x < t.width && y < t.height ? t.tiles[y * t.width + x] : null);
const count = (t: Terrain, ri: number) => t.region.reduce((n, v) => n + (v === ri ? 1 : 0), 0);

describe('natural edges', () => {
  it('the same seed gives the same outline', () => {
    const a = buildTerrain(Rng.fromSeed('SAME'), 20);
    const b = buildTerrain(Rng.fromSeed('SAME'), 20);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect([...a.terrain.region]).toEqual([...b.terrain.region]);
  });

  it('switched off, every area is a full rectangle', () => {
    for (const t of OFF) {
      for (const [ri, r] of t.regions.entries()) if (r.kind === 'area') expect(count(t, ri)).toBe(r.rect.w * r.rect.h);
    }
  });

  it('wears many areas, but leaves some sharp (owner: not all of them)', () => {
    let worn = 0;
    let whole = 0;
    let squareCorners = 0;
    for (const t of ON) {
      for (const [ri, r] of t.regions.entries()) {
        if (r.kind !== 'area') continue;
        if (count(t, ri) < r.rect.w * r.rect.h) worn++;
        else whole++;
        for (const [x, y] of [[r.rect.x, r.rect.y], [r.rect.x + r.rect.w - 1, r.rect.y], [r.rect.x, r.rect.y + r.rect.h - 1], [r.rect.x + r.rect.w - 1, r.rect.y + r.rect.h - 1]] as const) {
          if (t.region[y * t.width + x] === ri) squareCorners++;
        }
      }
    }
    expect(worn).toBeGreaterThan(whole * 3);
    expect(whole).toBeGreaterThan(0);
    expect(squareCorners).toBeGreaterThan(0);
  });

  it('every area keeps enough of its tiles, in one piece', () => {
    for (const t of ON) {
      for (const [ri, r] of t.regions.entries()) {
        if (r.kind !== 'area') continue;
        const n = count(t, ri);
        expect(n).toBeGreaterThanOrEqual(GEN.outline.minKeep * r.rect.w * r.rect.h);
        const first = t.region.indexOf(ri);
        const seen = new Set([first]);
        const queue = [first];
        while (queue.length) {
          const i = queue.pop()!;
          const x = i % t.width;
          const y = Math.floor(i / t.width);
          for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
            const j = ny * t.width + nx;
            if (nx >= 0 && ny >= 0 && nx < t.width && ny < t.height && t.region[j] === ri && !seen.has(j)) {
              seen.add(j);
              queue.push(j);
            }
          }
        }
        expect(seen.size).toBe(n);
      }
    }
  });

  it('never wears away passages, pockets, the start, the exit or set pieces', () => {
    for (const t of ON) {
      for (const [ri, r] of t.regions.entries()) {
        if (r.kind === 'pocket' || (r.kind === 'passage' && r.name !== 'gap')) expect(count(t, ri)).toBe(r.rect.w * r.rect.h);
      }
      for (const p of [t.start, t.exit]) {
        for (let dy = -GEN.padRadius; dy <= GEN.padRadius; dy++) {
          for (let dx = -GEN.padRadius; dx <= GEN.padRadius; dx++) {
            const x = p[0] + dx;
            const y = p[1] + dy;
            // Inside the start's or exit's own area, every tile near the pad is still there.
            const r = t.regions[t.region[p[1] * t.width + p[0]]!]!;
            if (x >= r.rect.x && x < r.rect.x + r.rect.w && y >= r.rect.y && y < r.rect.y + r.rect.h) expect(at(t, x, y), `near pad ${x},${y}`).not.toBeNull();
          }
        }
      }
      // (A waypoint over a gap is in mid-air on purpose, worn or not.)
      const overGap = (p: readonly [number, number]) => t.regions.some((g) => g.name === 'gap' && p[0] >= g.rect.x && p[0] < g.rect.x + g.rect.w && p[1] >= g.rect.y && p[1] < g.rect.y + g.rect.h);
      for (const p of [...t.trees.flat(), ...t.islands, ...t.waypoints.filter((w) => !overGap(w))]) expect(at(t, p[0], p[1])).not.toBeNull();
    }
  });

  it('edge rails follow the worn outline: legal legs, on tiles, on the edge', () => {
    const rate = { railed: 0, diagonal: 0 };
    for (let i = 0; i < 60; i++) {
      const res = generateAttempt(`RAIL${i}`, BUDGETS[i % 4]!, 0);
      if (!res.ok) continue;
      const parsed = parseCourse(res.raw);
      expect(parsed.ok, parsed.ok ? '' : parsed.errors.join('\n')).toBe(true);
      const c = res.course;
      for (const line of c.rails) {
        for (let k = 1; k < line.length; k++) {
          const dx = line[k]!.x - line[k - 1]!.x;
          const dy = line[k]!.y - line[k - 1]!.y;
          if (dx !== 0 && dy !== 0) rate.diagonal++;
        }
      }
      rate.railed += railTiles(c.rails).size;
    }
    expect(rate.railed).toBeGreaterThan(0);
    // Rounded corners give diagonal rail legs.
    expect(rate.diagonal).toBeGreaterThan(0);
  });
});
