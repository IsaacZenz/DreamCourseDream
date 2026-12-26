/**
 * Region 1 ruins, step 1 (owner, 2026-12-09; sheet docs/plans/region1-ruins.md
 * sections 2 and 3): where the old road's flagstones and the hatch plazas'
 * paving go. No Phaser here, so it runs in Node and has tests. The numbers and
 * sprite ids are in src/content/dressing.ts (`RUINS`).
 *
 * Display only. Every stone is flat, lies on a flat tile and is drawn under the
 * ball. The simulation, generator and course checker never see any of it.
 * Every choice comes from the course seed and the tile, never the clock.
 */
import type { RoadDressing } from '../content/dressing.ts';
import { tileAt, type Course, type GridPoint, type Tile } from '../sim/course.ts';
import { heightAt } from '../sim/tileShape.ts';

/** One flat thing on the ground. */
export interface RuinStone {
  /** Where, in grid coordinates (any point inside a tile). */
  readonly x: number;
  readonly y: number;
  /** The ground's height there (a flat tile's base). */
  readonly z: number;
  /** The tile it lies on (its depth comes from this). */
  readonly tx: number;
  readonly ty: number;
  readonly kind: 'road' | 'plaza' | 'bit';
  readonly sprite: string;
  /**
   * Pixels up from its own tile's surface as drawn (after that tile's ground bump):
   * -1 sunk, 0 level, +1 raised (sheet section 2, owner 2026-12-09).
   */
  readonly lift: -1 | 0 | 1;
}

function hashNum(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A number in [0, 1) fixed by the seed, two whole numbers and a salt. */
function rand(seed: number, a: number, b: number, salt: number): number {
  let h = (seed ^ Math.imul(a + 3301, 374761393) ^ Math.imul(b + 6151, 668265263) ^ Math.imul(salt + 1, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const key = (x: number, y: number) => `${x},${y}`;
const flat = (t: Tile) => t.shape === '0000';

/** The ground's height in the middle of a tile's edge facing (dx, dy). */
function edgeHeight(t: Tile, dx: number, dy: number): number {
  return heightAt(t.corners, t.shape, 0.5 + dx * 0.5, 0.5 + dy * 0.5);
}

/**
 * Sheet section 2, "Where it goes": the cheapest route over the tiles from the
 * start to the exit. Plain flat ground costs least, slopes more, other surfaces
 * and tiles with things on them more again, stepping up or down a cliff more,
 * and gaps with no ground the most (the road just breaks there). Never through
 * `never` surfaces. Empty when there is no way at all.
 */
export function roadRoute(def: RoadDressing, course: Course, blocked: ReadonlySet<string>): GridPoint[] {
  const W = course.width;
  const H = course.height;
  const n = W * H;
  const best = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const startI = course.start.y * W + course.start.x;
  const endI = course.exit.y * W + course.exit.x;
  const usable = (t: Tile | null): t is Tile => !!t && !def.never.includes(t.surface);
  if (!usable(tileAt(course, course.start.x, course.start.y)) || !usable(tileAt(course, course.exit.x, course.exit.y))) return [];
  const enter = (t: Tile) => {
    const plain = def.surfaces.includes(t.surface);
    const base = !plain ? def.otherCost : flat(t) ? 1 : def.slopeCost;
    return base + (blocked.has(key(t.x, t.y)) ? def.otherCost : 0);
  };
  // A small binary heap of [cost, index]; ties go to the lower index so the route is always the same.
  const heap: [number, number][] = [];
  const less = (a: [number, number], b: [number, number]) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const push = (e: [number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(heap[i]!, heap[p]!)) break;
      [heap[i], heap[p]] = [heap[p]!, heap[i]!];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l]!, heap[m]!)) m = l;
        if (r < heap.length && less(heap[r]!, heap[m]!)) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m]!, heap[i]!];
        i = m;
      }
    }
    return top;
  };
  best[startI] = 0;
  push([0, startI]);
  while (heap.length) {
    const [cost, i] = pop();
    if (cost > best[i]!) continue;
    if (i === endI) break;
    const x = i % W;
    const y = Math.floor(i / W);
    const here = tileAt(course, x, y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const t = tileAt(course, nx, ny);
      // Gaps with no ground can be crossed (the ball flies them; the road fell away), at a high cost.
      if (t && !usable(t)) continue;
      const ledge = here && t && Math.abs(edgeHeight(here, dx, dy) - edgeHeight(t, -dx, -dy)) > 0.01 ? def.ledgeCost : 0;
      const c = cost + (t ? enter(t) : def.voidCost) + ledge;
      const j = ny * W + nx;
      if (c < best[j]!) {
        best[j] = c;
        from[j] = i;
        push([c, j]);
      }
    }
  }
  if (best[endI] === Infinity) return [];
  const route: GridPoint[] = [];
  for (let i = endI; i >= 0; i = from[i]!) {
    route.push({ x: i % W, y: Math.floor(i / W) });
    if (i === startI) break;
  }
  return route.reverse();
}

function pickLift(w: readonly [number, number, number], r: number): -1 | 0 | 1 {
  if (r < w[0]) return -1;
  if (r < w[0] + w[1]) return 0;
  return 1;
}

function between(range: readonly [number, number], r: number): number {
  return range[0] + Math.floor(r * (range[1] - range[0] + 1));
}

/**
 * Every stone of the road and the two hatch plazas on one course (sheet sections 2 and 3).
 * `blocked`: tiles with something on them ("x,y"), which never get a stone.
 */
export function ruinStones(def: RoadDressing, course: Course, seed: string, blocked: ReadonlySet<string>): RuinStone[] {
  const s = hashNum(`ruins/road/${seed}`);
  const hatches = new Set([key(course.start.x, course.start.y), key(course.exit.x, course.exit.y)]);
  /** A tile a stone may lie on: flat, a plain surface, nothing on it, not a hatch. */
  const ok = (tx: number, ty: number): Tile | null => {
    const t = tileAt(course, tx, ty);
    return t && flat(t) && def.surfaces.includes(t.surface) && !blocked.has(key(tx, ty)) && !hatches.has(key(tx, ty)) ? t : null;
  };
  const out: RuinStone[] = [];
  let n = 0;
  const add = (x: number, y: number, kind: RuinStone['kind'], list: readonly string[]) => {
    const tx = Math.floor(x);
    const ty = Math.floor(y);
    const t = ok(tx, ty);
    if (!t) return;
    // Never two stones on top of each other.
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 0.2)) return;
    const k = n++;
    out.push({ x, y, z: t.base, tx, ty, kind, sprite: list[Math.floor(rand(s, k, 1, 7) * list.length)]!, lift: pickLift(def.liftWeights, rand(s, k, 2, 8)) });
  };

  // Hatch plazas (section 3): broken rings of paving round the start and the exit.
  const R = def.plaza.radius;
  for (const [h, hatch] of [course.start, course.exit].entries()) {
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        if (!dx && !dy) continue;
        const tx = hatch.x + dx;
        const ty = hatch.y + dy;
        if (rand(s, tx, ty, 20 + h) >= def.plaza.tileChance) continue;
        const count = between(def.plaza.stonesPerTile, rand(s, tx, ty, 22 + h));
        for (let k = 0; k < count; k++) add(tx + 0.2 + rand(s, tx, ty, 30 + k) * 0.6, ty + 0.2 + rand(s, tx, ty, 40 + k) * 0.6, 'plaza', def.stones);
      }
    }
  }

  // The road (section 2): along a smoothed route, with gaps where the grass has grown over.
  const route = roadRoute(def, course, blocked);
  if (route.length < 2) return out;
  const centre = (i: number) => {
    const a = route[Math.max(0, i - 1)]!;
    const b = route[i]!;
    const c = route[Math.min(route.length - 1, i + 1)]!;
    return { x: (a.x + b.x + c.x) / 3 + 0.5, y: (a.y + b.y + c.y) / 3 + 0.5 };
  };
  let gapLeft = 0;
  for (let i = 0; i < route.length - 1; i++) {
    const t = route[i]!;
    const fromEnd = Math.min(i, route.length - 1 - i);
    if (gapLeft > 0) {
      gapLeft--;
      continue;
    }
    if (fromEnd > def.gapClear && rand(s, t.x, t.y, 50) < def.gapChance) {
      gapLeft = between(def.gapLength, rand(s, t.x, t.y, 51)) - 1;
      continue;
    }
    const a = centre(i);
    const b = centre(i + 1);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const px = -(b.y - a.y) / len;
    const py = (b.x - a.x) / len;
    const count = between(def.stonesPerTile, rand(s, t.x, t.y, 52));
    for (let k = 0; k < count; k++) {
      // Spread along the line, each a little off it and never evenly spaced.
      const f = Math.min(1, Math.max(0, (k + 0.5) / count + (rand(s, t.x, t.y, 60 + k) - 0.5) * (0.3 / count)));
      const off = (rand(s, t.x, t.y, 70 + k) * 2 - 1) * def.offset;
      add(a.x + (b.x - a.x) * f + px * off, a.y + (b.y - a.y) * f + py * off, 'road', def.stones);
    }
    // Now and then a loose brick, pebbles or clover just beside the road.
    if (rand(s, t.x, t.y, 80) < def.bitsChance) {
      const side = rand(s, t.x, t.y, 81) < 0.5 ? -1 : 1;
      const off = side * (0.3 + rand(s, t.x, t.y, 82) * 0.15);
      add(a.x + px * off, a.y + py * off, 'bit', def.bits);
    }
  }
  return out;
}
