/**
 * Edge dressing (owner, 2026-12-08; sheet docs/plans/edge-dressing.md): where
 * the display-only decorations go. No Phaser here, so it runs in Node and has
 * tests. The numbers and sprite ids are in src/content/dressing.ts.
 */
import type { WallDressing } from '../content/dressing.ts';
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
