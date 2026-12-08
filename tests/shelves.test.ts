/**
 * Natural edges, part B (owner, 2026-12-07; sheet docs/plans/natural-edges.md section 3):
 * rock shelves below the island's cliffs, display only.
 */
import { describe, expect, it } from 'vitest';
import { ISLAND_DEPTH, SHELVES } from '../src/content/surroundings';
import { generateAttempt } from '../src/gen/generate';
import { buildDrawList, islandEdges } from '../src/render/iso';
import { shelfGround } from '../src/render/shelves';
import { tileAt, type Course } from '../src/sim/course';

const courses: Course[] = Array.from({ length: 40 }, (_, i) => generateAttempt(`SHELF${i}`, [8, 12, 20, 30][i % 4]!, 0))
  .flatMap((r) => (r.ok ? [r.course] : []));

describe('cliff shelves', () => {
  it('the same course and seed give the same shelves', () => {
    const a = shelfGround(courses[0]!, 'X');
    const b = shelfGround(courses[0]!, 'X');
    expect(a.course.tiles).toEqual(b.course.tiles);
    expect(a.count).toBeGreaterThan(0);
  });

  it('leaves the course itself alone: every real tile is in the drawing copy, unchanged, and nothing new is inside the island', () => {
    for (const c of courses) {
      const g = shelfGround(c, 'S');
      for (const t of c.tiles) {
        if (!t) continue;
        const d = tileAt(g.course, t.x + g.pad, t.y + g.pad)!;
        expect({ ...d, x: d.x - g.pad, y: d.y - g.pad }).toEqual(t);
        expect(g.topAt(t.x, t.y)).toBeNull();
      }
      // The course object the game plays is untouched.
      expect(c.tiles.every((t) => !t || t.surface !== SHELVES.surface)).toBe(true);
    }
  });

  it('shelves are flat bare rock, above the surface, at least 2 steps under any cliff they touch, and each outer step lower than a shelf behind it', () => {
    let shelves = 0;
    let second = 0;
    const heights = new Set<number>();
    let high = 0;
    for (const c of courses) {
      const g = shelfGround(c, 'S');
      for (const t of g.course.tiles) {
        if (!t || t.surface !== SHELVES.surface) continue;
        shelves++;
        expect(t.shape).toBe('0000');
        expect(t.base).toBeGreaterThanOrEqual(-ISLAND_DEPTH + 1);
        heights.add(t.base);
        if (t.base >= -ISLAND_DEPTH + 4) high++;
        let touchesIsland = false;
        let lowerThanOne = false;
        for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
          const n = tileAt(g.course, t.x + dx, t.y + dy);
          if (n && n.surface === SHELVES.surface && n.base > t.base) lowerThanOne = true;
          if (!n || n.surface === SHELVES.surface) continue;
          touchesIsland = true;
          // The edge of that tile facing the shelf (corners are nw, ne, se, sw; the shelf is at -dx, -dy from it).
          const [nw, ne, se, sw] = n.corners;
          const edge = dy === -1 ? [sw, se] : dx === -1 ? [se, ne] : dy === 1 ? [nw, ne] : [nw, sw];
          expect(Math.min(...edge)).toBeGreaterThanOrEqual(t.base + SHELVES.minDrop);
        }
        // A rounded outside corner touches the island diagonally and matches the shelves beside it.
        const land = (x: number, y: number) => {
          const n = tileAt(g.course, x, y);
          return !!n && n.surface !== SHELVES.surface;
        };
        const corner = [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => land(t.x + dx!, t.y + dy!));
        if (!touchesIsland && !corner) {
          second++;
          expect(lowerThanOne, `outer step at ${t.x},${t.y}`).toBe(true);
        }
      }
    }
    expect(shelves).toBeGreaterThan(courses.length * 5);
    expect(second).toBeGreaterThan(0);
    // Owner, 2026-12-08: higher on tall cliffs, and varied.
    expect(heights.size).toBeGreaterThanOrEqual(5);
    expect(high).toBeGreaterThan(shelves / 10);
  });

  it('no shelves in gaps between areas (they would look like somewhere to land)', () => {
    for (const c of courses) {
      const g = shelfGround(c, 'S');
      for (const t of g.course.tiles) {
        if (!t || t.surface !== SHELVES.surface) continue;
        for (const [ax, ay] of [[1, 0], [0, 1]] as const) {
          let a = 0;
          let b = 0;
          const land = (x: number, y: number) => {
            const n = tileAt(g.course, x, y);
            return !!n && n.surface !== SHELVES.surface;
          };
          for (let d = 1; d <= SHELVES.minChannel && !a; d++) if (land(t.x - ax * d, t.y - ay * d)) a = d;
          for (let d = 1; d <= SHELVES.minChannel && !b; d++) if (land(t.x + ax * d, t.y + ay * d)) b = d;
          if (a && b) expect(a + b - 1).toBeGreaterThanOrEqual(SHELVES.minChannel);
        }
      }
    }
  });

  it('draws: the cliffs above a shelf stop at its top, and the foam moves to the shelf foot', () => {
    const c = courses[1]!;
    const g = shelfGround(c, 'S');
    const list = buildDrawList(g.course);
    expect(list.some((p) => p.kind === 'top' && p.sprite === 'tile-shelf')).toBe(true);
    const edges = islandEdges(g.course, 'edge');
    const plain = islandEdges(c, 'edge');
    expect(edges.length).toBeGreaterThan(0);
    expect(edges.length).not.toBe(plain.length);
  });
});

describe('the shelf surface is display only', () => {
  it('a course file that uses it is refused', async () => {
    const { parseCourse } = await import('../src/sim/course');
    const c = courses[0]!;
    const raw = { format: 3, name: 'x', legend: { '#': { surface: 'grass' }, R: { surface: 'shelf' } }, tiles: ['##R'], start: [0, 0], exit: [1, 0], quota: 0 };
    const r = parseCourse(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/display only/);
    expect(c).toBeDefined();
  });
});
