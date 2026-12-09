/**
 * Region 1 ruins, step 1 (owner, 2026-12-09; sheet docs/plans/region1-ruins.md sections 2 and 3):
 * the old road from the start to the exit hatch and the paving round both hatches. Display only.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RUINS } from '../src/content/dressing';
import { roadRoute, ruinStones } from '../src/render/ruins';
import { tileAt, type Course } from '../src/sim/course';
import { generateAttempt } from '../src/gen/generate';
import type { Manifest } from '../src/render/manifest';

const R = RUINS.road;
const courses: Course[] = Array.from({ length: 18 }, (_, i) => generateAttempt(`RUIN${i}`, [12, 20, 30][i % 3]!, 0)).flatMap((r) => (r.ok ? [r.course] : []));
const blockedOf = (c: Course) => new Set(c.objects.map((o) => `${Math.floor(o.x)},${Math.floor(o.y)}`));

describe('the old road (sheet section 2)', () => {
  it('has courses to test on', () => {
    expect(courses.length).toBeGreaterThan(10);
  });

  it('runs tile by tile from the start to the exit', () => {
    for (const c of courses) {
      const route = roadRoute(R, c, blockedOf(c));
      expect(route.length).toBeGreaterThan(1);
      expect(route[0]).toEqual(c.start);
      expect(route[route.length - 1]).toEqual(c.exit);
      for (let i = 1; i < route.length; i++) {
        expect(Math.abs(route[i]!.x - route[i - 1]!.x) + Math.abs(route[i]!.y - route[i - 1]!.y)).toBe(1);
      }
    }
  });

  it('every stone lies flat on a plain tile with nothing on it, never on a hatch, at the ground\'s height', () => {
    for (const c of courses) {
      const blocked = blockedOf(c);
      for (const s of ruinStones(R, c, c.name, blocked)) {
        const t = tileAt(c, s.tx, s.ty)!;
        expect(t).not.toBeNull();
        expect(s.tx).toBe(Math.floor(s.x));
        expect(s.ty).toBe(Math.floor(s.y));
        expect(t.shape).toBe('0000');
        expect((R.surfaces as readonly string[]).includes(t.surface)).toBe(true);
        expect(blocked.has(`${s.tx},${s.ty}`)).toBe(false);
        expect(s.tx === c.start.x && s.ty === c.start.y).toBe(false);
        expect(s.tx === c.exit.x && s.ty === c.exit.y).toBe(false);
        expect(s.z).toBe(t.base);
      }
    }
  });

  it('each stone sits -1, 0 or +1 px from its tile, roughly in the set shares', () => {
    const tally = { '-1': 0, '0': 0, '1': 0 };
    for (const c of courses) for (const s of ruinStones(R, c, c.name, blockedOf(c))) tally[String(s.lift) as keyof typeof tally]++;
    const total = tally['-1'] + tally['0'] + tally['1'];
    expect(total).toBeGreaterThan(300);
    expect(Math.abs(tally['-1'] / total - R.liftWeights[0])).toBeLessThan(0.08);
    expect(Math.abs(tally['0'] / total - R.liftWeights[1])).toBeLessThan(0.08);
    expect(Math.abs(tally['1'] / total - R.liftWeights[2])).toBeLessThan(0.08);
  });

  it('has gaps: not every road tile gets stones', () => {
    let routeTiles = 0;
    let stoneTiles = 0;
    for (const c of courses) {
      routeTiles += roadRoute(R, c, blockedOf(c)).length;
      stoneTiles += new Set(ruinStones(R, c, c.name, blockedOf(c)).filter((s) => s.kind === 'road').map((s) => `${s.tx},${s.ty}`)).size;
    }
    expect(stoneTiles).toBeGreaterThan(routeTiles * 0.3);
    expect(stoneTiles).toBeLessThan(routeTiles * 0.95);
  });

  it('is the same every time for the same course and seed, and differs with the seed', () => {
    const c = courses[0]!;
    expect(ruinStones(R, c, 'A', blockedOf(c))).toEqual(ruinStones(R, c, 'A', blockedOf(c)));
    expect(ruinStones(R, c, 'A', blockedOf(c))).not.toEqual(ruinStones(R, c, 'B', blockedOf(c)));
  });

  it('never puts two stones on top of each other', () => {
    for (const c of courses) {
      const st = ruinStones(R, c, c.name, blockedOf(c));
      for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) expect(Math.hypot(st[i]!.x - st[j]!.x, st[i]!.y - st[j]!.y)).toBeGreaterThanOrEqual(0.2);
    }
  });
});

describe('hatch plazas (sheet section 3)', () => {
  it('paving lies within the radius of the start or the exit', () => {
    let plaza = 0;
    for (const c of courses) {
      for (const s of ruinStones(R, c, c.name, blockedOf(c))) {
        if (s.kind !== 'plaza') continue;
        plaza++;
        const near = (h: { x: number; y: number }) => Math.max(Math.abs(s.tx - h.x), Math.abs(s.ty - h.y)) <= R.plaza.radius;
        expect(near(c.start) || near(c.exit)).toBe(true);
      }
    }
    expect(plaza).toBeGreaterThan(courses.length * 2);
  });
});

describe('display only', () => {
  it('leaves the course untouched', () => {
    const c = courses[1]!;
    const before = JSON.stringify(c);
    ruinStones(R, c, 'X', blockedOf(c));
    expect(JSON.stringify(c)).toBe(before);
  });

  it('uses no clock and no unseeded randomness', () => {
    const src = readFileSync(new URL('../src/render/ruins.ts', import.meta.url), 'utf8');
    expect(src.includes('Math.random')).toBe(false);
    expect(src.includes('Date.now')).toBe(false);
    expect(src.includes('phaser')).toBe(false);
  });

  it('every stone and bit has art in the manifest', () => {
    const m = JSON.parse(readFileSync(new URL('../assets/manifest.json', import.meta.url), 'utf8')) as Manifest;
    for (const id of [...R.stones, ...R.bits]) expect(m.sprites[id]).toBeDefined();
  });
});
