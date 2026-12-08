/**
 * Edge dressing (owner, 2026-12-08; sheet docs/plans/edge-dressing.md): where
 * the display-only decorations go. No Phaser here, so it runs in Node and has
 * tests. The numbers and sprite ids are in src/content/dressing.ts.
 */
import type { ShelfDressing, ShelfThingDef, WallDressing } from '../content/dressing.ts';
import { ISLAND_DEPTH, SHELVES } from '../content/surroundings.ts';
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
