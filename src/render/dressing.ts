/**
 * Edge dressing (owner, 2026-12-08; sheet docs/plans/edge-dressing.md): where
 * the display-only decorations go. No Phaser here, so it runs in Node and has
 * tests. The numbers and sprite ids are in src/content/dressing.ts.
 */
import type { SeaRockDressing, ShelfDressing, ShelfThingDef, WallDressing, WaterfallDressing } from '../content/dressing.ts';
import { ISLAND_DEPTH, SHELVES } from '../content/surroundings.ts';
import { tileAt, type Course } from '../sim/course.ts';
import { heightAt } from '../sim/tileShape.ts';
import type { ShelfGround } from './shelves.ts';
import type { FaceSide } from './faceShapes.ts';
import { edgeRandom } from './walls.ts';

/** What a cliff edge shows on top of its soil and rocks. */
export interface WallDetail {
  readonly kind: 'roots' | 'vines' | 'moss';
  /** Texture id without its side, e.g. "wall-earth-roots-1". */
  readonly sprite: string;
  /** Where it hangs from: the top of the edge (roots, vines) or its foot (moss). */
  readonly anchor: 'top' | 'foot';
}

export interface EdgeFacts {
  readonly material: string;
  /** No ground in front of it but the surface, or a shelf: the island's outside wall. */
  readonly outer: boolean;
  /** From the top of the edge down to its foot, in height steps. */
  readonly height: number;
  /** A tree stands on the edge's tile or right next to it. */
  readonly nearTree: boolean;
}

/**
 * At most one detail per edge (sheet section 2): roots win over vines, vines over moss.
 * Fixed by the seed, the tile and the side.
 */
export function pickWallDetail(def: WallDressing, seed: number, x: number, y: number, side: FaceSide, e: EdgeFacts): WallDetail | null {
  if (!e.outer || !def.materials.includes(e.material)) return null;
  const r = (salt: number) => edgeRandom(seed, x, y, side, 100 + salt);
  const pick = (list: readonly string[], salt: number) => list[Math.floor(r(salt) * list.length)]!;
  const mossOnly = def.mossOnly.includes(e.material);
  if (!mossOnly && e.nearTree && r(1) < def.roots.chance) return { kind: 'roots', sprite: pick(def.roots.sprites, 2), anchor: 'top' };
  if (!mossOnly && e.height >= def.vines.minHeight && r(3) < def.vines.chance) return { kind: 'vines', sprite: pick(def.vines.sprites, 4), anchor: 'top' };
  if (r(5) < def.moss.chance) return { kind: 'moss', sprite: pick(def.moss.sprites, 6), anchor: 'foot' };
  return null;
}

/** A thing lying on a shelf: where (the real course's grid, so off its edge), its ground height in steps, and what. */
export interface ShelfThing {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly kind: string;
  readonly sprite: string;
}

function hashNum(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

function tileRandom(seed: number, x: number, y: number, salt: number): number {
  let h = (seed ^ Math.imul(x + 4099, 374761393) ^ Math.imul(y + 7177, 668265263) ^ Math.imul(salt + 1, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Step 2 (sheet section 4): at most one small thing on about a quarter of the shelves.
 * Wet kinds only near the surface, pools only on shelves that lean straight out.
 * `skip` leaves a shelf bare (a waterfall landing on it, step 4). Fixed by the seed and the tile.
 */
export function shelfThings(def: ShelfDressing, g: ShelfGround, seed: string, skip: (x: number, y: number) => boolean = () => false): ShelfThing[] {
  const s = hashNum(`dressing/shelves/${seed}`);
  const floor = -ISLAND_DEPTH;
  const out: ShelfThing[] = [];
  for (const t of g.course.tiles) {
    if (!t || t.surface !== SHELVES.surface) continue;
    const x = t.x - g.pad;
    const y = t.y - g.pad;
    if (skip(x, y) || tileRandom(s, x, y, 1) >= def.chance) continue;
    const wet = t.base <= floor + def.wetWithin;
    const straight = [...t.shape].filter((c) => c !== '0').length === 2;
    const allowed = def.kinds.filter((k: ShelfThingDef) => (!k.wet || wet) && (!k.straight || straight));
    if (!allowed.length) continue;
    const total = allowed.reduce((a, k) => a + k.weight, 0);
    let left = tileRandom(s, x, y, 2) * total;
    const kind = allowed.find((k) => (left -= k.weight) < 0) ?? allowed[allowed.length - 1]!;
    const u = 0.5 + (tileRandom(s, x, y, 3) * 2 - 1) * def.jitter;
    const v = 0.5 + (tileRandom(s, x, y, 4) * 2 - 1) * def.jitter;
    out.push({ x: x + u, y: y + v, z: heightAt(t.corners, t.shape, u, v), kind: kind.id, sprite: kind.sprite });
  }
  return out;
}

/** A rock standing in the surface: where (the real course's grid), what. */
export interface SeaRock {
  readonly x: number;
  readonly y: number;
  readonly kind: 'spire' | 'boulder';
  readonly sprite: string;
  /** Which group it belongs to. */
  readonly group: number;
}

/**
 * Step 3 (sheet section 3): small groups of rocks in the open surface off the coast.
 * `ground` is the ground as drawn (with its shelves, moved `pad` tiles in); the rocks keep clear of
 * all of it. Tall spires only where the island is in front of them on screen; boulders anywhere.
 * Never in a narrow channel, never next to the ground or another group. Fixed by the seed.
 */
export function seaRocks(def: SeaRockDressing, ground: Course, pad: number, seed: string): SeaRock[] {
  const s = hashNum(`dressing/sea/${seed}`);
  // Room round the drawn ground for the furthest rock.
  const M = def.distance[1] + 2;
  const W = ground.width + 2 * M;
  const H = ground.height + 2 * M;
  const land = (x: number, y: number) => !!tileAt(ground, x - M, y - M);
  const inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  // Open surface: joined to the picture's edge (not a hole inside the island).
  const open = new Uint8Array(W * H);
  const queue: number[] = [0];
  open[0] = 1;
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (inGrid(nx, ny) && !open[ny * W + nx] && !land(nx, ny)) {
        open[ny * W + nx] = 1;
        queue.push(ny * W + nx);
      }
    }
  }
  // Tiles of open surface between a spot and the nearest ground (Chebyshev distance - 1).
  const gap = new Int16Array(W * H).fill(-1);
  const ring: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (land(x, y)) ring.push(y * W + x);
  for (const i of ring) gap[i] = -2;
  let frontier = ring;
  for (let d = 0; frontier.length && d <= def.distance[1]; d++) {
    const next: number[] = [];
    for (const i of frontier) {
      const x = i % W;
      const y = Math.floor(i / W);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (!inGrid(nx, ny) || gap[ny * W + nx] !== -1) continue;
          gap[ny * W + nx] = d;
          next.push(ny * W + nx);
        }
      }
    }
    frontier = next;
  }
  const narrow = (x: number, y: number) => {
    for (const [ax, ay] of [
      [1, 0],
      [0, 1],
    ] as const) {
      let a = 0;
      let b = 0;
      for (let d = 1; d <= def.minChannel && !a; d++) if (land(x - ax * d, y - ay * d)) a = d;
      for (let d = 1; d <= def.minChannel && !b; d++) if (land(x + ax * d, y + ay * d)) b = d;
      if (a && b && a + b - 1 < def.minChannel) return true;
    }
    return false;
  };
  // The island straight down the screen from here (larger x + y, about the same x - y).
  const behind = (x: number, y: number) => {
    for (let k = 1; k <= def.behindReach; k++) if (land(x + k, y + k) || land(x + k, y + k - 1) || land(x + k - 1, y + k)) return true;
    return false;
  };
  const fits = (i: number, [lo, hi]: readonly [number, number]) => open[i] === 1 && gap[i]! >= lo && gap[i]! <= hi && !narrow(i % W, Math.floor(i / W));
  // Changed while building: right behind the island a boulder peeks over its top edge and looks like it
  // sits on the grass, so behind the island boulders keep a wider gap.
  const boulderOk = (i: number) => fits(i, def.distance) && (gap[i]! >= def.behindGap || !behind(i % W, Math.floor(i / W)));
  const spireOk = (i: number) => fits(i, def.spireDistance) && behind(i % W, Math.floor(i / W));

  // Coastline: open spots right against the ground.
  let coast = 0;
  for (let i = 0; i < W * H; i++) if (open[i] && gap[i] === 0) coast++;
  const groups = Math.min(def.maxGroups, Math.round((coast * def.groupsPer100) / 100));

  const rand = (i: number, salt: number) => tileRandom(s, i % W, Math.floor(i / W), salt);
  const candidates = [];
  for (let i = 0; i < W * H; i++) if (boulderOk(i)) candidates.push(i);
  candidates.sort((a, b) => rand(a, 1) - rand(b, 1));
  const taken = new Map<number, number>();
  // Never within a tile of another group's rock.
  const clear = (i: number, group: number) => {
    const x = i % W;
    const y = Math.floor(i / W);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const g = taken.get((y + dy) * W + x + dx);
      if (g !== undefined && (g !== group || (dx === 0 && dy === 0))) return false;
    }
    return true;
  };
  const out: SeaRock[] = [];
  const pick = (list: readonly string[], i: number, salt: number) => list[Math.floor(rand(i, salt) * list.length)]!;
  const add = (i: number, kind: 'spire' | 'boulder', group: number) => {
    taken.set(i, group);
    const sprite = kind === 'spire' ? pick(def.spires, i, 5) : pick(def.boulders, i, 6);
    out.push({ x: (i % W) - M - pad + 0.5, y: Math.floor(i / W) - M - pad + 0.5, kind, sprite, group });
  };
  // Each group first decides whether a spire leads it (spireShare), then takes the next free spot
  // where that rock may stand; spires need a spot behind the island, which is rarer.
  const spireSpots = candidates.filter(spireOk);
  let group = 0;
  for (let tries = 0; group < groups && tries < groups * 4; tries++) {
    const wantSpire = spireSpots.length > 0 && tileRandom(s, group, tries, 2) < def.spireShare;
    const i = (wantSpire ? spireSpots : candidates).find((c) => clear(c, group));
    if (i === undefined) {
      if (wantSpire) continue;
      break;
    }
    add(i, wantSpire ? 'spire' : 'boulder', group);
    // The rest of the group: boulders beside the first rock.
    const size = def.groupSize[0] + Math.floor(rand(i, 3) * (def.groupSize[1] - def.groupSize[0] + 1));
    const x = i % W;
    const y = Math.floor(i / W);
    const around = [-1 - W, -W, 1 - W, -1, 1, W - 1, W, W + 1].map((d) => i + d).sort((a, b) => rand(a, 4) - rand(b, 4));
    for (const j of around) {
      if (out.filter((r) => r.group === group).length >= size) break;
      const jx = j % W;
      if (Math.abs(jx - x) > 1 || Math.abs(Math.floor(j / W) - y) > 1) continue;
      if (boulderOk(j) && clear(j, group)) add(j, 'boulder', group);
    }
    group++;
  }
  return out;
}

/** A waterfall springing out of one cliff edge. */
export interface Waterfall {
  /** The edge's tile, in the real course's grid. */
  readonly x: number;
  readonly y: number;
  readonly side: FaceSide;
  /** Steps below the top of the cliff where the water comes out. */
  readonly start: number;
  /** The foot of the stream: the middle of the edge's bottom, in the real grid, and its height in steps. */
  readonly foot: { readonly x: number; readonly y: number; readonly z: number };
  /** The shelf it lands on (real grid), or null when it falls straight into the surface. */
  readonly shelf: { readonly x: number; readonly y: number } | null;
}

/**
 * Step 4 (sheet section 5): at most `maxPerCourse` waterfalls, each on an outside cliff edge with a
 * flat top, tall enough, below a pond at most `pondWithin` tiles inland. Never on neighbouring edges.
 * `ground` is the ground as drawn (with its shelves, moved `pad` tiles in). Fixed by the seed.
 */
export function waterfalls(def: WaterfallDressing, ground: Course, pad: number, seed: string): Waterfall[] {
  const s = hashNum(`dressing/falls/${seed}`);
  const floor = -ISLAND_DEPTH;
  const pond = (x: number, y: number) => {
    const t = tileAt(ground, x, y);
    return !!t && def.ponds.includes(t.surface);
  };
  const found: { x: number; y: number; side: FaceSide; foot: Waterfall['foot']; shelf: Waterfall['shelf']; top: number; r: number }[] = [];
  for (const t of ground.tiles) {
    if (!t || t.surface === SHELVES.surface || def.ponds.includes(t.surface)) continue;
    const [, ne, se, sw] = t.corners;
    for (const side of ['left', 'right'] as const) {
      // Left face: the sw → se edge, in front (x, y + 1), inland -y. Right face: se → ne, in front (x + 1, y), inland -x.
      const [a, b] = side === 'left' ? [sw, se] : [se, ne];
      if (a !== b) continue;
      const [fx, fy] = side === 'left' ? [t.x, t.y + 1] : [t.x + 1, t.y];
      const front = tileAt(ground, fx, fy);
      if (front && front.surface !== SHELVES.surface) continue;
      const [na, nb] = !front ? [floor, floor] : side === 'left' ? [front.corners[0], front.corners[1]] : [front.corners[3], front.corners[0]];
      if (a - Math.max(na, nb) < def.minHeight) continue;
      // Changed while building: nothing may stand straight in front of the stream on screen (a notch in the
      // cliff with ground beside the mouth hid it). Those are the tiles one, two, three diagonals down the screen.
      let hidden = false;
      for (let k = 1; k <= 3 && !hidden; k++) {
        for (const [dx, dy] of side === 'left' ? [[k, k], [k, k + 1]] : [[k, k], [k + 1, k]]) {
          const o = tileAt(ground, t.x + dx!, t.y + dy!);
          if (o && o.surface !== SHELVES.surface) hidden = true;
        }
      }
      if (hidden) continue;
      let near = false;
      for (let d = 1; d <= def.pondWithin && !near; d++) near = side === 'left' ? pond(t.x, t.y - d) : pond(t.x - d, t.y);
      if (!near) continue;
      const foot = side === 'left' ? { x: t.x + 0.5 - pad, y: t.y + 1 - pad, z: (na + nb) / 2 } : { x: t.x + 1 - pad, y: t.y + 0.5 - pad, z: (na + nb) / 2 };
      found.push({ x: t.x - pad, y: t.y - pad, side, foot, shelf: front ? { x: fx - pad, y: fy - pad } : null, top: a, r: tileRandom(s, t.x, t.y, side === 'left' ? 1 : 2) });
    }
  }
  found.sort((p, q) => p.r - q.r);
  const out: Waterfall[] = [];
  for (const f of found) {
    if (out.length >= def.maxPerCourse) break;
    if (out.some((o) => Math.abs(o.x - f.x) <= 1 && Math.abs(o.y - f.y) <= 1)) continue;
    const [lo, hi] = def.startBelowTop;
    const start = Math.min(lo + Math.floor(tileRandom(s, f.x, f.y, 3) * (hi - lo + 1)), f.top - f.foot.z - 2);
    out.push({ x: f.x, y: f.y, side: f.side, start, foot: f.foot, shelf: f.shelf });
  }
  return out;
}
