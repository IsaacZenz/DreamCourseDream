/**
 * Natural edges, part B (owner, 2026-12-07; sheet docs/plans/natural-edges.md section 3):
 * rock shelves below the island's cliffs, display only.
 */
import { describe, expect, it } from 'vitest';
import { ISLAND_DEPTH, SHELVES } from '../src/content/surroundings';
import { generateAttempt } from '../src/gen/generate';
import { buildDrawList, islandEdges } from '../src/render/iso';
import { shelfGround } from '../src/render/shelves';
import { tileAt, type Course, type Tile } from '../src/sim/course';
import { SHAPES } from '../src/sim/tileShape';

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

  it('shelves lean steeply away from the island, stay above the surface and at least 2 steps under any cliff they touch, and each outer step sits under the shelf behind it', () => {
    let shelves = 0;
    let second = 0;
    let tipped = 0;
    const tops = new Set<number>();
    let high = 0;
    // Owner, 2026-12-08 (sloped shelves): every shelf is a steep slope, never flat.
    const steep = new Set(SHAPES.filter((id) => id.includes(String(SHELVES.slope))));
    for (const c of courses) {
      const g = shelfGround(c, 'S');
      const land = (x: number, y: number) => {
        const n = tileAt(g.course, x, y);
        return !!n && n.surface !== SHELVES.surface;
      };
      for (const t of g.course.tiles) {
        if (!t || t.surface !== SHELVES.surface) continue;
        shelves++;
        expect(steep.has(t.shape), t.shape).toBe(true);
        expect(t.base).toBeGreaterThanOrEqual(-ISLAND_DEPTH + SHELVES.lowest);
        const top = Math.max(...t.corners);
        tops.add(top);
        if (top >= -ISLAND_DEPTH + 4) high++;
        if ([...t.shape].filter((ch) => ch !== '0').length !== 2) tipped++;
        // Every point the shelf shares with the island is at least minDrop under the island there.
        const pts = [[t.x, t.y], [t.x + 1, t.y], [t.x + 1, t.y + 1], [t.x, t.y + 1]] as const;
        const at = (n: Tile, px: number, py: number) => n.corners[px === n.x ? (py === n.y ? 0 : 3) : py === n.y ? 1 : 2]!;
        let touchesIsland = false;
        let lowerThanOne = false;
        for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
          const n = tileAt(g.course, t.x + dx, t.y + dy);
          if (!n) continue;
          const shared = pts.map((p, k) => [p, k] as const).filter(([[px, py]]) => px >= n.x && px <= n.x + 1 && py >= n.y && py <= n.y + 1);
          if (n.surface === SHELVES.surface) {
            if (dx !== 0 && dy !== 0) continue;
            if (shared.every(([[px, py], k]) => t.corners[k]! < at(n, px, py))) lowerThanOne = true;
            continue;
          }
          if (dx === 0 || dy === 0) touchesIsland = true;
          for (const [[px, py], k] of shared) expect(at(n, px, py) - t.corners[k]!).toBeGreaterThanOrEqual(SHELVES.minDrop);
          // The high side faces the island: a corner it shares with the island is never one of the shelf's low corners... unless it tips to one corner.
          if ((dx === 0 || dy === 0) && shared.every(([, k]) => t.corners[k]! === t.base)) expect.fail(`shelf at ${t.x},${t.y} leans towards the island`);
        }
        const corner = [[1, 1], [1, -1], [-1, 1], [-1, -1]].some(([dx, dy]) => land(t.x + dx!, t.y + dy!));
        if (!touchesIsland && !corner) {
          second++;
          expect(lowerThanOne, `outer step at ${t.x},${t.y}`).toBe(true);
        }
      }
    }
    expect(shelves).toBeGreaterThan(courses.length * 5);
    expect(second).toBeGreaterThan(0);
    // Variety: some lean towards one corner, and the heights vary (owner, 2026-12-08: higher on tall cliffs).
    expect(tipped).toBeGreaterThan(shelves / 10);
    expect(tops.size).toBeGreaterThanOrEqual(5);
    expect(high).toBeGreaterThan(shelves / 10);
  });

  it('the ball is hidden by the slope it falls behind: topAt follows the tilted surface', () => {
    const g = shelfGround(courses[0]!, 'S');
    const t = g.course.tiles.find((x) => x && x.surface === SHELVES.surface)!;
    const rx = t.x - g.pad;
    const ry = t.y - g.pad;
    expect(g.topAt(rx + 0.001, ry + 0.001)).toBeCloseTo(t.corners[0], 1);
    expect(g.topAt(rx + 0.999, ry + 0.999)).toBeCloseTo(t.corners[2], 1);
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
