/**
 * Edge dressing (owner, 2026-12-08; sheet docs/plans/edge-dressing.md):
 * display-only decoration round the island's edges, each kind placed by a rule
 * tied to its surroundings. Data only; the placing is in src/render/dressing.ts.
 *
 * Nothing here is part of the course: the simulation, generator and checker
 * never see it. Every choice comes from the course seed and the tile, so the
 * same course always looks the same.
 */

/** Step 1 (sheet section 2): cliff-face details, painted on the organic wall textures. */
export interface WallDressing {
  /** Hanging roots: an outer cliff edge with a tree on its top tile or right next to it. */
  readonly roots: { readonly chance: number; readonly sprites: readonly string[]; readonly under: readonly string[] };
  /** Vines hanging from the top of tall outer cliffs only. */
  readonly vines: { readonly chance: number; readonly minHeight: number; readonly sprites: readonly string[] };
  /** Moss streaks in the bottom `band` steps of an outer cliff, where the spray reaches; also shelf sides. */
  readonly moss: { readonly chance: number; readonly band: number; readonly sprites: readonly string[] };
  /** Face materials that get details. */
  readonly materials: readonly string[];
  /** Of those, the ones that only ever get moss (nothing grows on the shelves above them). */
  readonly mossOnly: readonly string[];
}

export const DRESSING = {
  walls: {
    roots: { chance: 0.7, sprites: ['wall-earth-roots-1', 'wall-earth-roots-2'], under: ['willow', 'dead-tree', 'stump'] },
    vines: { chance: 0.15, minHeight: 6, sprites: ['wall-earth-vines-1', 'wall-earth-vines-2'] },
    moss: { chance: 0.2, band: 3, sprites: ['wall-earth-moss-1', 'wall-earth-moss-2'] },
    materials: ['face-earth', 'face-shelf'],
    mossOnly: ['face-shelf'],
  } satisfies WallDressing,
} as const;
