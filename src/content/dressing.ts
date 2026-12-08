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

/** Step 3 (sheet section 3): loose rocks in the surface a little way off the coast. */
export interface SeaRockDressing {
  /** How far out a boulder may stand: tiles of open surface between it and the island or its shelves. */
  readonly distance: readonly [number, number];
  /** The same for a spire (never right against the coast). */
  readonly spireDistance: readonly [number, number];
  /** Rock groups per 100 tiles of coastline, and at most this many per course. */
  readonly groupsPer100: number;
  readonly maxGroups: number;
  readonly groupSize: readonly [number, number];
  /** Share of groups led by a spire (where a spire may stand). */
  readonly spireShare: number;
  /** No rocks in a channel narrower than this (tiles) between parts of the island: they would look like stepping stones. */
  readonly minChannel: number;
  /**
   * Owner, 2026-12-08 (Q1): tall spires only where the island is in front of them on screen,
   * so they never stand between the camera and the course. "In front" means island within this
   * many tiles straight down the screen.
   */
  readonly behindReach: number;
  /** Behind the island, rocks keep at least this much open surface between them and it (so none peeks over its top edge). */
  readonly behindGap: number;
  readonly spires: readonly string[];
  readonly boulders: readonly string[];
}

/** Step 4 (sheet section 5): water springing out of the cliff below a pond. */
export interface WaterfallDressing {
  /** A pond tile at most this many tiles inland of the edge's tile, in a straight line. */
  readonly pondWithin: number;
  /** The stream comes out this many steps below the top of the cliff (picked per waterfall). */
  readonly startBelowTop: readonly [number, number];
  readonly maxPerCourse: number;
  /** Only cliffs at least this many steps tall (so the stream has room to fall). */
  readonly minHeight: number;
  /** Surfaces that count as a pond. */
  readonly ponds: readonly string[];
  /** The stream's band sprite (with "-left" / "-right"), and the foam at its foot. */
  readonly sprite: string;
  readonly foam: string;
  /**
   * The light never darkens the water below this share of how it is drawn (0.5 = as drawn): the foot
   * of a cliff is usually in shade, and shaded like the rock the stream turned grey.
   */
  readonly glow: number;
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
  seaRocks: {
    distance: [1, 4],
    spireDistance: [2, 4],
    // Owner, 2026-12-08: "could probably be more rocks" (was 3 per 100 and at most 8).
    groupsPer100: 6,
    maxGroups: 16,
    groupSize: [1, 3],
    spireShare: 0.4,
    minChannel: 4,
    behindReach: 8,
    behindGap: 2,
    spires: ['sea-spire-1', 'sea-spire-2'],
    boulders: ['sea-boulder-1', 'sea-boulder-2', 'sea-boulder-3'],
  } satisfies SeaRockDressing,
  waterfalls: {
    pondWithin: 2,
    startBelowTop: [1, 2],
    maxPerCourse: 2,
    minHeight: 4,
    ponds: ['water'],
    sprite: 'falls',
    foam: 'falls-foam',
    glow: 0.42,
  } satisfies WaterfallDressing,
} as const;
