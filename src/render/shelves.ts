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
import { heightAt, shapeOf, type Corners } from '../sim/tileShape.ts';

/** Tiles of room added on every side of the course for shelves. */
export const PAD = 3;

export interface ShelfGround {
  /** The course to draw: real tiles moved by (PAD, PAD), plus the shelves. Never give it to the simulation. */
  readonly course: Course;
  readonly pad: number;
  /** Shelf surface height (steps) at a point of the real course's grid, or null where there is no shelf. */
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
const DIAG = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
const AROUND = [...ORTHO, ...DIAG] as const;

/**
 * The grid points of tile (x, y)'s corners, in corner order [nw, ne, se, sw].
 * +x is se on screen, +y is sw: nw is the point (x, y), se is (x + 1, y + 1).
 */
const cornerPoints = (x: number, y: number): readonly (readonly [number, number])[] => [
  [x, y],
  [x + 1, y],
  [x + 1, y + 1],
  [x, y + 1],
];

/** The height of tile t at grid point (px, py), one of its four corners. */
function heightAtPoint(t: Tile, px: number, py: number): number {
  const i = px === t.x ? (py === t.y ? 0 : 3) : py === t.y ? 1 : 2;
  return t.corners[i]!;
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

  // Placed shelves: index → corners.
  const top = new Map<number, Corners>();
  const lowest = floor + SHELVES.lowest;
  const rise = SHELVES.slope;

  /**
   * Owner, 2026-12-08 (sloped shelves): every shelf leans steeply away from what it stands
   * against (the island, or the shelf behind it), so it reads as rock the ball would roll off.
   * Its high corners are the ones touching that ground; a few lean towards one corner instead.
   * Returns the corners with the top at height 0, or null where no shape fits (ground on
   * opposite sides).
   */
  const shapeFor = (x: number, y: number, against: (nx: number, ny: number) => boolean): number[] | null => {
    const pts = cornerPoints(x, y);
    const high = pts.map(([px, py]) => AROUND.some(([dx, dy]) => against(x + dx, y + dy) && cornerPoints(x + dx, y + dy).some(([qx, qy]) => qx === px && qy === py)));
    const count = high.filter(Boolean).length;
    if (count === 0 || count === 4) return null;
    let rel = high.map((h) => (h ? 0 : -rise));
    // Variety: a straight lean sometimes tips towards one corner (one high, or three high).
    if (count === 2 && SHELVES.tipChance > 0) {
      const r = cellHash(s, x, y, 21);
      const first = high.indexOf(true);
      const second = high.lastIndexOf(true);
      if (r < SHELVES.tipChance / 2) {
        const keep = cellHash(s, x, y, 22) < 0.5 ? first : second;
        rel = rel.map((_, i) => (i === keep ? 0 : -rise));
      } else if (r < SHELVES.tipChance) {
        // Raise the low corner next to one of the high ones.
        const next = cellHash(s, x, y, 22) < 0.5 ? (second + 1) % 4 : (first + 3) % 4;
        if (!high[next]) rel[next] = 0;
      }
    }
    const min = Math.min(...rel);
    return shapeOf(rel.map((v) => v - min) as unknown as Corners) ? rel : null;
  };

  /**
   * The highest the top of a shelf of shape `rel` at (x, y) may be: each corner at least
   * `gap(tile)` steps under every placed tile it touches (null: that tile sets no limit), and its low corners not under
   * `lowest`. Null if it cannot fit.
   */
  const capFor = (x: number, y: number, rel: readonly number[], gap: (t: Tile) => number | null): number | null => {
    let cap = Infinity;
    const pts = cornerPoints(x, y);
    for (const [dx, dy] of AROUND) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inGrid(nx, ny)) continue;
      const n = tiles[ny * W + nx] ?? shelfTile(ny * W + nx);
      const g = n && gap(n);
      if (!n || g === null || g === undefined) continue;
      for (const [k, [px, py]] of pts.entries()) {
        if (cornerPoints(nx, ny).some(([qx, qy]) => qx === px && qy === py)) cap = Math.min(cap, heightAtPoint(n, px, py) - g - rel[k]!);
      }
    }
    if (cap === Infinity) return null;
    return cap + Math.min(...rel) >= lowest ? cap : null;
  };
  function shelfTile(i: number): Tile | null {
    const c = top.get(i);
    return c ? { x: i % W, y: Math.floor(i / W), surface: SHELVES.surface, corners: c, shape: shapeOf(c)!, base: Math.min(...c) } : null;
  }
  const place = (i: number, rel: readonly number[], h: number) => top.set(i, rel.map((v) => h + v) as unknown as Corners);
  // Under the island by minDrop; shelves beside one (not behind it) set no limit.
  const landGap = (t: Tile) => (t.surface === SHELVES.surface ? null : SHELVES.minDrop);

  // The first ring: open spots next to the island.
  const ring: { i: number; rel: number[]; cap: number }[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!open(x, y) || !ORTHO.some(([dx, dy]) => land(x + dx, y + dy))) continue;
      const rel = shapeFor(x, y, land);
      if (!rel) continue;
      const cap = capFor(x, y, rel, landGap);
      if (cap !== null) ring.push({ i: y * W + x, rel, cap });
    }
  }
  // Owner, 2026-12-08: anywhere from as low as fits up to minDrop under the cliff, so tall cliffs
  // get high shelves. Smooth noise keeps heights similar along a run, varied between runs.
  const heightFor = (i: number, rel: readonly number[], cap: number) => {
    const low = lowest - Math.min(...rel);
    return low + Math.min(cap - low, Math.floor(noise(s, i % W, Math.floor(i / W), 2) * (cap - low + 1)));
  };
  for (const r of lowestShare(ring, (r) => noise(s, r.i % W, Math.floor(r.i / W), 1), SHELVES.coverage)) place(r.i, r.rel, heightFor(r.i, r.rel, r.cap));
  // Round the outside corners: a spot diagonal to the island joins when both spots beside it have shelves.
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!open(x, y) || top.has(y * W + x) || ORTHO.some(([dx, dy]) => land(x + dx, y + dy))) continue;
      for (const [dx, dy] of DIAG) {
        if (!land(x + dx, y + dy) || !top.has(y * W + x + dx) || !top.has((y + dy) * W + x) || top.has(y * W + x)) continue;
        const rel = shapeFor(x, y, land);
        const cap = rel && capFor(x, y, rel, landGap);
        if (!rel || cap === null || cap === undefined) continue;
        // No higher than the shelves beside it.
        const beside = Math.min(Math.max(...top.get(y * W + x + dx)!), Math.max(...top.get((y + dy) * W + x)!));
        const h = Math.min(heightFor(y * W + x, rel, cap), beside);
        if (h + Math.min(...rel) >= lowest) place(y * W + x, rel, h);
      }
    }
  }
  // A shelf on its own looks like a stray block: shelves come in runs.
  const lonely = (i: number) => !ORTHO.some(([dx, dy]) => top.has(i + dy * W + dx) && inGrid((i % W) + dx, Math.floor(i / W) + dy));
  for (const i of [...top.keys()]) if (lonely(i)) top.delete(i);

  // Further steps outwards (owner, 2026-12-08: up to SHELVES.rings in all), each leaning away
  // from the shelf behind it and 1 or 2 steps under its low edge; lone ones are dropped.
  let behind = new Set(top.keys());
  for (let r = 2; r <= SHELVES.rings; r++) {
    const spots: number[] = [];
    for (const i of behind) {
      const x = i % W;
      const y = Math.floor(i / W);
      for (const [dx, dy] of ORTHO) {
        const nx = x + dx;
        const ny = y + dy;
        const j = ny * W + nx;
        if (!open(nx, ny) || top.has(j) || spots.includes(j) || ORTHO.some(([ex, ey]) => land(nx + ex, ny + ey))) continue;
        spots.push(j);
      }
    }
    const next = new Map<number, Corners>();
    for (const j of lowestShare(spots, (i) => noise(s, i % W, Math.floor(i / W), 3 + r), SHELVES.nextStep)) {
      const x = j % W;
      const y = Math.floor(j / W);
      const rel = shapeFor(x, y, (nx, ny) => land(nx, ny) || top.has(ny * W + nx));
      if (!rel) continue;
      const drop = SHELVES.drop[0] + Math.floor(cellHash(s, x, y, 7 + r) * (SHELVES.drop[1] - SHELVES.drop[0] + 1));
      const cap = capFor(x, y, rel, (t) => (t.surface === SHELVES.surface ? drop : SHELVES.minDrop));
      if (cap !== null) next.set(j, rel.map((v) => cap + v) as unknown as Corners);
    }
    for (const j of [...next.keys()]) {
      const x = j % W;
      const y = Math.floor(j / W);
      if (!ORTHO.some(([dx, dy]) => next.has((y + dy) * W + x + dx))) next.delete(j);
    }
    for (const [j, c] of next) top.set(j, c);
    behind = new Set(next.keys());
  }

  for (const i of top.keys()) tiles[i] = shelfTile(i);
  const shift = (p: { x: number; y: number }) => ({ x: p.x + PAD, y: p.y + PAD });
  const display: Course = { ...course, width: W, height: H, tiles, start: shift(course.start), exit: shift(course.exit), objects: [], rails: [], spawns: [], scenery: [] };
  return {
    course: display,
    pad: PAD,
    count: top.size,
    topAt: (x, y) => {
      const t = tileAt(display, Math.floor(x) + PAD, Math.floor(y) + PAD);
      return t && t.surface === SHELVES.surface ? heightAt(t.corners, t.shape, x - Math.floor(x), y - Math.floor(y)) : null;
    },
  };
}
