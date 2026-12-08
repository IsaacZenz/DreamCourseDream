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

/** One kind of thing lying on the rock shelves (step 2, sheet section 4). */
export interface ShelfThingDef {
  readonly id: string;
  readonly sprite: string;
  readonly weight: number;
  /** Only on wet shelves: the shelf's low edge within `wetWithin` steps of the surface. */
  readonly wet?: boolean;
  /** Only on shelves that lean straight out (two high corners), so a pool looks level. */
  readonly straight?: boolean;
}

/** Step 2 (sheet section 4): small things on the sloped rock shelves. */
export interface ShelfDressing {
  /** Share of shelf tiles that get one thing. */
  readonly chance: number;
  readonly wetWithin: number;
  /** How far from the tile's centre a thing may sit, in tiles. */
  readonly jitter: number;
  readonly kinds: readonly ShelfThingDef[];
}

export const DRESSING = {
  walls: {
    roots: { chance: 0.7, sprites: ['wall-earth-roots-1', 'wall-earth-roots-2'], under: ['willow', 'dead-tree', 'stump'] },
    vines: { chance: 0.15, minHeight: 6, sprites: ['wall-earth-vines-1', 'wall-earth-vines-2'] },
    moss: { chance: 0.2, band: 3, sprites: ['wall-earth-moss-1', 'wall-earth-moss-2'] },
    materials: ['face-earth', 'face-shelf'],
    mossOnly: ['face-shelf'],
  } satisfies WallDressing,
  shelves: {
    chance: 0.25,
    wetWithin: 1,
    jitter: 0.15,
    kinds: [
      { id: 'seaweed', sprite: 'shelf-seaweed', weight: 4, wet: true },
      { id: 'pool', sprite: 'shelf-pool', weight: 2, wet: true, straight: true },
      { id: 'pebbles', sprite: 'shelf-pebbles', weight: 3 },
      { id: 'driftwood', sprite: 'shelf-driftwood', weight: 1 },
    ],
  } satisfies ShelfDressing,
} as const;
