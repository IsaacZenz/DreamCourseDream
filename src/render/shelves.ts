/**
 * Natural edges, part B (owner, 2026-12-07; sheet docs/plans/natural-edges.md
 * section 3): bare rock shelves stepping down from the island's outer cliffs
 * towards the surface around it.
 *
 * Display only. This builds a copy of the course for drawing: the same tiles,
 * moved PAD tiles in from the corner so there is room round the edge, plus
 * flat "shelf" tiles just outside the island. The ordinary drawing code then
 * draws the shelves like any ground (tops, cliff faces, foam, light), and
 * nothing in the simulation ever sees them.
 *
 * Which edges get a shelf is fixed by the seed and the tile, never by the
 * clock, so a course looks the same every time it is drawn. No Phaser here,
 * so it can be tested in Node.
 */
import { ISLAND_DEPTH, SHELVES } from '../content/surroundings.ts';
import { tileAt, type Course, type Tile } from '../sim/course.ts';
import { shapeOf, type Corners } from '../sim/tileShape.ts';

/** Tiles of room added on every side of the course for shelves. */
export const PAD = 2;

export interface ShelfGround {
  /** The course to draw: real tiles moved by (PAD, PAD), plus the shelves. Never give it to the simulation. */
  readonly course: Course;
  readonly pad: number;
  /** Shelf top height (steps) at a real-course tile, or null where there is no shelf. */
  readonly topAt: (x: number, y: number) => number | null;
  readonly count: number;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A number from 0 to 1 for a tile, fixed by the seed. */
function cellHash(seed: number, x: number, y: number, salt: number): number {
  let h = (seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise: random values every `cell` tiles, blended in between, so neighbours mostly agree. */
function noise(seed: number, x: number, y: number, salt: number): number {
  const c = SHELVES.cell;
  const gx = x / c;
  const gy = y / c;
  const ix = Math.floor(gx);
  const iy = Math.floor(gy);
  const s = (t: number) => t * t * (3 - 2 * t);
  const fx = s(gx - ix);
  const fy = s(gy - iy);
  const v = (dx: number, dy: number) => cellHash(seed, ix + dx, iy + dy, salt);
  return (v(0, 0) * (1 - fx) + v(1, 0) * fx) * (1 - fy) + (v(0, 1) * (1 - fx) + v(1, 1) * fx) * fy;
}

/** The lowest `share` of the candidates by their noise value (a share that is exact, whatever the noise's spread). */
function lowestShare<T>(items: readonly T[], value: (t: T) => number, share: number): Set<T> {
  const sorted = [...items].sort((a, b) => value(a) - value(b));
  return new Set(sorted.slice(0, Math.round(items.length * share)));
}

const ORTHO = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
] as const;

/**
 * The corners of tile t on the edge it shares with the tile at (dx, dy) from it.
 * Corners are [nw, ne, se, sw]; +x is se on screen, +y is sw.
 */
function sharedEdge(t: Tile, dx: number, dy: number): [number, number] {
  const [nw, ne, se, sw] = t.corners;
  if (dy === 1) return [sw, se];
  if (dx === 1) return [se, ne];
  if (dy === -1) return [nw, ne];
  return [nw, sw];
}

export function shelfGround(course: Course, seed: string): ShelfGround {
  const W = course.width + 2 * PAD;
  const H = course.height + 2 * PAD;
  const tiles: (Tile | null)[] = Array<Tile | null>(W * H).fill(null);
  for (const t of course.tiles) if (t) tiles[(t.y + PAD) * W + t.x + PAD] = { ...t, x: t.x + PAD, y: t.y + PAD };
  const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const land = (x: number, y: number) => inGrid(x, y) && tiles[y * W + x] !== null;
  const s = hashString(`shelves/${seed}`);
  const floor = -ISLAND_DEPTH;

  // Open water: empty spots joined to the edge of the picture (not holes inside the island).
  const outside = new Uint8Array(W * H);
  const queue: number[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && !land(x, y)) {
        outside[y * W + x] = 1;
        queue.push(y * W + x);
      }
    }
  }
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of ORTHO) {
      const nx = x + dx;
      const ny = y + dy;
      if (inGrid(nx, ny) && !land(nx, ny) && !outside[ny * W + nx]) {
        outside[ny * W + nx] = 1;
        queue.push(ny * W + nx);
      }
    }
  }
  // A narrow channel (a gap between two areas): land on both sides, close together.
  const narrow = (x: number, y: number) => {
    for (const [ax, ay] of [
      [1, 0],
      [0, 1],
    ] as const) {
      let a = 0;
      let b = 0;
      for (let d = 1; d <= SHELVES.minChannel && !a; d++) if (land(x - ax * d, y - ay * d)) a = d;
      for (let d = 1; d <= SHELVES.minChannel && !b; d++) if (land(x + ax * d, y + ay * d)) b = d;
      if (a && b && a + b - 1 < SHELVES.minChannel) return true;
    }
    return false;
  };
  const open = (x: number, y: number) => inGrid(x, y) && !land(x, y) && outside[y * W + x] === 1 && !narrow(x, y);

  // The first ring: open spots next to the island, low enough under every cliff they touch.
  const top = new Map<number, number>();
  const ring: number[] = [];
  const heightFor = (x: number, y: number) => floor + (noise(s, x, y, 2) < 0.5 ? SHELVES.height[0] : SHELVES.height[1]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!open(x, y)) continue;
      const h = heightFor(x, y);
      let touches = false;
      let ok = true;
      for (const [dx, dy] of ORTHO) {
        const n = tiles[(y + dy) * W + x + dx];
        if (!inGrid(x + dx, y + dy) || !n) continue;
        touches = true;
        if (Math.min(...sharedEdge(n, -dx, -dy)) < h + SHELVES.minDrop) ok = false;
      }
      if (touches && ok) ring.push(y * W + x);
    }
  }
  for (const i of lowestShare(ring, (i) => noise(s, i % W, Math.floor(i / W), 1), SHELVES.coverage)) top.set(i, heightFor(i % W, Math.floor(i / W)));
  // Round the outside corners: a spot diagonal to the island joins when both spots beside it have shelves.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!open(x, y) || top.has(y * W + x) || ORTHO.some(([dx, dy]) => land(x + dx, y + dy))) continue;
      for (const [dx, dy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ] as const) {
        if (!land(x + dx, y + dy)) continue;
        const a = top.get(y * W + x + dx);
        const b = top.get((y + dy) * W + x);
        if (a !== undefined && b !== undefined) top.set(y * W + x, Math.min(a, b));
      }
    }
  }
  // A shelf on its own looks like a stray block: shelves come in runs.
  const lonely = (i: number) => !ORTHO.some(([dx, dy]) => top.has(i + dy * W + dx) && inGrid((i % W) + dx, Math.floor(i / W) + dy));
  for (const i of [...top.keys()]) if (lonely(i)) top.delete(i);

  // The second step: outside a high shelf, one step lower, away from the island.
  const second: number[] = [];
  for (const [i, h] of top) {
    if (h - 1 <= floor) continue;
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of ORTHO) {
      const nx = x + dx;
      const ny = y + dy;
      const j = ny * W + nx;
      if (!open(nx, ny) || top.has(j) || second.includes(j) || ORTHO.some(([ex, ey]) => land(nx + ex, ny + ey))) continue;
      second.push(j);
    }
  }
  const chosen = lowestShare(second, (i) => noise(s, i % W, Math.floor(i / W), 3), SHELVES.secondStep);
  const lower = new Map<number, number>();
  for (const j of chosen) {
    const x = j % W;
    const y = Math.floor(j / W);
    // One step below the highest shelf it stands in front of.
    const behind = ORTHO.map(([dx, dy]) => top.get((y + dy) * W + x + dx)).filter((v): v is number => v !== undefined && inGrid(x, y));
    if (behind.length) lower.set(j, Math.max(...behind) - 1);
  }
  for (const j of [...lower.keys()]) {
    const x = j % W;
    const y = Math.floor(j / W);
    if (!ORTHO.some(([dx, dy]) => lower.has((y + dy) * W + x + dx))) lower.delete(j);
  }
  for (const [j, h] of lower) top.set(j, h);

  for (const [i, h] of top) {
    const corners = [h, h, h, h] as unknown as Corners;
    tiles[i] = { x: i % W, y: Math.floor(i / W), surface: SHELVES.surface, corners, shape: shapeOf(corners)!, base: h };
  }
  const shift = (p: { x: number; y: number }) => ({ x: p.x + PAD, y: p.y + PAD });
  const display: Course = { ...course, width: W, height: H, tiles, start: shift(course.start), exit: shift(course.exit), objects: [], rails: [], spawns: [], scenery: [] };
  return {
    course: display,
    pad: PAD,
    count: top.size,
    topAt: (x, y) => {
      const t = tileAt(display, x + PAD, y + PAD);
      return t && t.surface === SHELVES.surface ? t.base : null;
    },
  };
}
