/**
 * Natural edges, part A (owner, 2026-12-07; sheet docs/plans/natural-edges.md).
 *
 * Wears away one area's rectangle so courses are not all squares: corners are
 * rounded off in whole tiles (pixel-art quarter circles) and each open side is
 * eaten in by a depth that varies smoothly along it, giving bays and points
 * like a coastline. A random depth per tile would look moth-eaten instead.
 *
 * Tiles are only ever removed, so no new slopes or cliffs appear inside the
 * area. The caller decides which tiles may go (never passages, pads, set
 * pieces...). Deterministic: every random number comes from the Rng given.
 */
import type { OutlineDef } from '../content/gen.ts';
import type { Rng } from '../sim/rng.ts';

export interface AreaRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const key = (x: number, y: number) => `${x},${y}`;

/** A depth for every position along a side: random every few tiles, blended in between. */
function depthProfile(rng: Rng, def: OutlineDef, length: number): number[] {
  const points: { at: number; depth: number }[] = [{ at: 0, depth: rng.int(def.edgeDepth[0], def.edgeDepth[1]) }];
  while (points[points.length - 1]!.at < length - 1) {
    points.push({ at: points[points.length - 1]!.at + rng.int(def.edgeWavelength[0], def.edgeWavelength[1]), depth: rng.int(def.edgeDepth[0], def.edgeDepth[1]) });
  }
  const out: number[] = [];
  let k = 0;
  for (let c = 0; c < length; c++) {
    while (points[k + 1]!.at < c) k++;
    const a = points[k]!;
    const b = points[k + 1]!;
    out.push(a.depth + ((b.depth - a.depth) * (c - a.at)) / (b.at - a.at));
  }
  return out;
}

/** True if tile (i, j), counted from a corner, lies outside that corner's quarter circle of radius r. */
function outsideCorner(i: number, j: number, r: number): boolean {
  return r > 0 && i < r && j < r && (r - i - 0.5) ** 2 + (r - j - 0.5) ** 2 > r * r;
}

/**
 * The tiles to remove from one area, as "x,y" keys (empty if it keeps its
 * rectangle). `mine` says which tiles of the rectangle belong to the area,
 * `hasTile` whether any tile is on the board there, and `canRemove` whether
 * a tile may go.
 */
export function wearArea(
  rng: Rng,
  def: OutlineDef,
  rect: AreaRect,
  mine: (x: number, y: number) => boolean,
  hasTile: (x: number, y: number) => boolean,
  canRemove: (x: number, y: number) => boolean,
): Set<string> {
  const { w, h } = rect;
  // Every random choice is made up front, so the result depends only on the seed.
  const plain = rng.chance(def.plainAreaChance);
  const sideDepth = (length: number) => {
    const straight = rng.chance(def.straightSideChance);
    const profile = depthProfile(rng, def, length);
    return straight ? profile.map(() => 0) : profile;
  };
  const ne = sideDepth(w); // the y = 0 side, along x
  const sw = sideDepth(w); // the y = h - 1 side
  const nw = sideDepth(h); // the x = 0 side, along y
  const se = sideDepth(h); // the x = w - 1 side
  const radius = [0, 1, 2, 3].map(() => {
    const square = rng.chance(def.squareCornerChance);
    const r = rng.int(def.cornerRadius[0], def.cornerRadius[1]);
    return square ? 0 : r;
  });
  if (plain) return new Set();

  let total = 0;
  for (let ly = 0; ly < h; ly++) for (let lx = 0; lx < w; lx++) if (mine(rect.x + lx, rect.y + ly)) total++;

  for (const scale of [1, 0.5]) {
    const d = (v: number) => Math.round(v * scale);
    const r = radius.map((v) => (Math.round(v * scale) < 2 ? 0 : Math.round(v * scale)));
    const cut = (lx: number, ly: number) =>
      ly < d(ne[lx]!) ||
      ly > h - 1 - d(sw[lx]!) ||
      lx < d(nw[ly]!) ||
      lx > w - 1 - d(se[ly]!) ||
      outsideCorner(lx, ly, r[0]!) ||
      outsideCorner(w - 1 - lx, ly, r[1]!) ||
      outsideCorner(lx, h - 1 - ly, r[2]!) ||
      outsideCorner(w - 1 - lx, h - 1 - ly, r[3]!);

    const removed = new Set<string>();
    for (let ly = 0; ly < h; ly++) {
      for (let lx = 0; lx < w; lx++) {
        const x = rect.x + lx;
        const y = rect.y + ly;
        if (mine(x, y) && cut(lx, ly) && canRemove(x, y)) removed.add(key(x, y));
      }
    }
    if (removed.size === 0) return removed;

    // Tidy up: fill one-tile slots, and drop lone spurs left between protected tiles.
    const present = (x: number, y: number) => hasTile(x, y) && !removed.has(key(x, y));
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (const k of [...removed].sort()) {
        const [x, y] = k.split(',').map(Number) as [number, number];
        if ((present(x - 1, y) && present(x + 1, y)) || (present(x, y - 1) && present(x, y + 1))) {
          removed.delete(k);
          changed = true;
        }
      }
      for (let ly = 0; ly < h; ly++) {
        for (let lx = 0; lx < w; lx++) {
          const x = rect.x + lx;
          const y = rect.y + ly;
          if (!mine(x, y) || removed.has(key(x, y)) || !canRemove(x, y)) continue;
          const n = [present(x - 1, y), present(x + 1, y), present(x, y - 1), present(x, y + 1)].filter(Boolean).length;
          if (n <= 1) {
            removed.add(key(x, y));
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    // The area must keep enough of its tiles, all in one piece.
    if (total - removed.size < def.minKeep * total) continue;
    let first: [number, number] | null = null;
    for (let ly = 0; ly < h && !first; ly++) for (let lx = 0; lx < w && !first; lx++) if (mine(rect.x + lx, rect.y + ly) && !removed.has(key(rect.x + lx, rect.y + ly))) first = [rect.x + lx, rect.y + ly];
    if (!first) continue;
    const seen = new Set([key(first[0], first[1])]);
    const queue: [number, number][] = [first];
    while (queue.length) {
      const [x, y] = queue.pop()!;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        const k = key(nx, ny);
        if (!seen.has(k) && mine(nx, ny) && !removed.has(k)) {
          seen.add(k);
          queue.push([nx, ny]);
        }
      }
    }
    if (seen.size === total - removed.size) return removed;
  }
  return new Set();
}
