/**
 * Trees sheet (docs/plans/milestone-9-trees.md, signed off by the owner
 * 2026-11-28): the weathered willow, one blocker with three looks, in
 * regions 1 and 2; region 2 keeps dead trees as well.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OBJECTS } from '../src/content/objects';
import { DETAIL, botShotsFor } from '../src/content/run';
import { TEST_COURSES } from '../src/content/courses';
import type { JourneySize } from '../src/content/gen';
import { parseCourse } from '../src/sim/course';
import { mixFor, regionDefFor } from '../src/sim/run';
import { generateAttempt } from '../src/gen/generate';
import { objectLooks, tileVariant } from '../src/render/iso';
import { PLAIN_ART_THEMES, THEMES } from '../src/content/biomes';

const LOOKS = ['willow-t01-a', 'willow-t01-b', 'willow-t01-c'];

/** SHA-256 of the T01 V3 delivery (owner, 2026-11-28). The art must stay exactly as supplied. */
const DELIVERY: Record<string, string> = {
  'willow-t01-a': '4b1de98915a029b9c252e5aabfab6712895d7b6089948c9c42b5457626543cb9',
  'willow-t01-b': '5e911c608f0d32b55d83f737af49db35fa83a2ca1cfe158e960abc70fdfcf081',
  'willow-t01-c': '5e1bcb35dd3351937f275205634c3231c9b6a7aedb09cbbdbc067fb4eeccd6da',
};

const sha = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as {
  sprites: Record<string, { file: string; frameWidth: number; frameHeight: number; anchor: number[] }>;
};

/** A late course's size in region n, with its detail dial (as in round2a.test.ts). */
function lateSize(n: number): JourneySize {
  const r = regionDefFor(n);
  const areas = Math.min(r.areas.max, r.areas.start + Math.floor(6 / r.areas.every));
  return { areas: [areas, areas], areaSize: r.areaSize, maxEnemies: r.maxEnemies, botShots: botShotsFor(areas), mix: mixFor(n), detail: r.detail };
}

describe('the willow (sheet section 1)', () => {
  it('is a thin blocker with dead-tree numbers, a little taller, and three looks', () => {
    const w = OBJECTS.get('willow');
    expect(w?.kind).toBe('blocker');
    if (w?.kind !== 'blocker') return;
    expect(w.shape).toEqual({ kind: 'round', r: 0.12 });
    expect(w.height).toBe(2.5);
    expect(w.bounce).toBe(0.7);
    expect(w.cost).toBe(1);
    expect(w.variants).toEqual(LOOKS);
    expect(w.sprite).toBe(LOOKS[0]);
  });

  it('uses the supplied art byte for byte, at 24 x 48 with the anchor on the root base', () => {
    for (const id of LOOKS) {
      expect(sha(`art/drawn/${id}.png`)).toBe(DELIVERY[id]);
      const entry = manifest.sprites[id]!;
      expect(sha(`assets/${entry.file}`)).toBe(DELIVERY[id]);
      expect([entry.frameWidth, entry.frameHeight]).toEqual([24, 48]);
      expect(entry.anchor).toEqual([12, 45]);
      // Owner, 2026-11-28: themes recolour it as a stand-in until the owner's theme art arrives; the day look is exact.
      // Night is drawn with the day art and made dark by the light (round 9L B2b).
      for (const theme of THEMES.filter((t) => !PLAIN_ART_THEMES.includes(t))) expect(manifest.sprites[`${id}@${theme}`]).toBeDefined();
    }
  });
});

describe('three looks, picked from the tile (sheet section 2)', () => {
  it('the same tile always shows the same look', () => {
    for (let x = 0; x < 20; x++) for (let y = 0; y < 20; y++) expect(tileVariant(x + 0.5, y + 0.5, 3)).toBe(tileVariant(x + 0.1, y + 0.9, 3));
  });

  it('each look is about a third of all tiles', () => {
    const counts = [0, 0, 0];
    for (let x = 0; x < 60; x++) for (let y = 0; y < 60; y++) counts[tileVariant(x, y, 3)]!++;
    for (const c of counts) expect(c / 3600).toBeGreaterThan(0.29);
    for (const c of counts) expect(c / 3600).toBeLessThan(0.38);
  });

  it('an object without looks keeps its one sprite', () => {
    const dead = { x: 3.5, y: 4.5, def: OBJECTS.get('dead-tree')! as { id: string; sprite: string } };
    expect(objectLooks([dead]).get(dead)).toBe('dead-tree');
  });
});

describe('neighbouring willows look different (owner, 2026-11-28)', () => {
  const willow = OBJECTS.get('willow')! as { id: string; sprite: string; variants?: readonly string[] };
  const at = (x: number, y: number) => ({ x: x + 0.5, y: y + 0.5, def: willow });

  it('trees next to each other never share a look, whatever the tiles would pick', () => {
    for (let ox = 0; ox < 30; ox += 3) {
      for (let oy = 0; oy < 30; oy += 3) {
        // A tight grove: every other tile on a diagonal lattice (diagonal neighbours 1.41 apart).
        const grove = [at(ox, oy), at(ox + 2, oy), at(ox + 1, oy + 1), at(ox + 3, oy + 1), at(ox, oy + 2), at(ox + 2, oy + 2)];
        const looks = objectLooks(grove);
        for (const a of grove) for (const b of grove) if (a !== b && Math.hypot(a.x - b.x, a.y - b.y) < 1.5) expect(looks.get(a)).not.toBe(looks.get(b));
      }
    }
  });

  it('a lone tree keeps its own tile look, and the same course always looks the same', () => {
    const lone = at(7, 9);
    expect(objectLooks([lone]).get(lone)).toBe(LOOKS[tileVariant(lone.x, lone.y, 3)]);
    const grove = [at(1, 1), at(2, 2), at(3, 1), at(1, 3)];
    const a = objectLooks(grove);
    const b = objectLooks([...grove].reverse());
    for (const t of grove) expect(b.get(t)).toBe(a.get(t));
  });

  it('only trees of the same kind count as neighbours', () => {
    const dead = { x: 1.5, y: 1.5, def: OBJECTS.get('dead-tree')! as { id: string; sprite: string } };
    const w = at(2, 2);
    expect(objectLooks([dead, w]).get(w)).toBe(LOOKS[tileVariant(w.x, w.y, 3)]);
  });

  it('in generated region 2 courses, no two willows within 1.5 tiles share a look', () => {
    const size = lateSize(2);
    let pairs = 0;
    for (let i = 0; i < 10; i++) {
      const g = generateAttempt(`LOOK${i}`, 24, 0, size);
      if (!g.ok) continue;
      const trees = (g.raw as { objects: { id: string; at: [number, number] }[] }).objects.filter((o) => o.id === 'willow').map((o) => at(o.at[0], o.at[1]));
      const looks = objectLooks(trees);
      for (const a of trees) {
        for (const b of trees) {
          if (a === b || Math.hypot(a.x - b.x, a.y - b.y) >= 1.5) continue;
          pairs++;
          expect(looks.get(a)).not.toBe(looks.get(b));
        }
      }
    }
    expect(pairs).toBeGreaterThan(0);
  });
});

describe('where willows grow (sheet section 3)', () => {
  it('region 1: willows join the extra obstacles at the same count', () => {
    expect(DETAIL[0]!.extraObstacles).toEqual({ per100: 1.3, weights: { rock: 2, stump: 2, 'low-wall': 1, willow: 2 } });
    expect(DETAIL[0]!.setPieces).toBeNull();
  });

  it('region 2: groves and extra obstacles use willows and dead trees; the tree weight stays 3', () => {
    const d = DETAIL[1]!;
    expect(d.setPieces?.groveTrees).toEqual({ willow: 1, 'dead-tree': 1 });
    expect(d.extraObstacles.weights['willow']! + d.extraObstacles.weights['dead-tree']!).toBe(3);
  });

  it('region 3 and later: dead trees only', () => {
    expect(DETAIL[2]!.setPieces?.groveTrees).toEqual({ 'dead-tree': 1 });
    expect(DETAIL[2]!.extraObstacles.weights['willow']).toBeUndefined();
  });

  it('region 2 courses: each grove is one kind, both kinds turn up, and the same seed gives the same trees', () => {
    const size = lateSize(2);
    const kinds = new Set<string>();
    let courses = 0;
    for (let i = 0; i < 12 && courses < 6; i++) {
      const a = generateAttempt(`TREES${i}`, 24, 0, size);
      if (!a.ok) continue;
      courses++;
      const objs = (a.raw as { objects: { id: string; at: [number, number] }[] }).objects;
      const trees = objs.filter((o) => o.id === 'willow' || o.id === 'dead-tree');
      for (const t of trees) kinds.add(t.id);
      // Each grove (from the terrain's own list) is all one kind.
      for (const grove of a.meta.terrain.trees) {
        const ids = new Set(grove.map((p) => objs.find((o) => o.at[0] === p[0] && o.at[1] === p[1])?.id));
        expect(ids.size).toBe(1);
        expect(['willow', 'dead-tree']).toContain([...ids][0]);
      }
      const b = generateAttempt(`TREES${i}`, 24, 0, size);
      expect(b.ok).toBe(true);
      if (b.ok) expect((b.raw as { objects: unknown[] }).objects).toEqual(objs);
    }
    expect(courses).toBeGreaterThan(2);
    expect(kinds).toEqual(new Set(['willow', 'dead-tree']));
  });
});

describe('the willow test course', () => {
  it('parses, with 35 willows', () => {
    const c = TEST_COURSES.find((t) => t.id === 'willows');
    const r = parseCourse(c?.data);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.course.objects.filter((o) => o.id === 'willow')).toHaveLength(35);
  });
});
