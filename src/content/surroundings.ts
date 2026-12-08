/**
 * Island surroundings (owner, 2026-11-29; sheet docs/plans/island-surroundings.md).
 *
 * Every course, boss arena and walkable place is an island sticking up out of
 * a surface (sea, swamp, brambles, clouds...) that fills the view up to a
 * horizon, with a sky above it. Looks only: nothing here changes play.
 *
 * The art is in the asset manifest, themed like everything else
 * ("<id>@<theme>", falling back to the day version):
 * - SURROUND_SPRITES.surface: a seamless repeating picture of the surface (frames f0, f1, ...).
 * - SURROUND_SPRITES.sky: the sky picture, see-through below the diamond's two edges; its anchor is the peak.
 * - SURROUND_SPRITES.skyDrift: a see-through layer over the sky that drifts (frames f0, f1, ...).
 * - SURROUND_SPRITES.haze: a band under the diamond's edges that fades the surface into the sky (anchor: the peak).
 * - SURROUND_SPRITES.edge: the surface climbing into the bottom of the cliffs (foam, mud, brambles,
 *   wisps): frames "left-<n>" and "right-<n>" for each of EDGE_VARIANTS looks, each with an
 *   animation frame "~1"; the anchor is the start of the cliff's bottom line.
 */

export const SURROUND_SPRITES = {
  surface: 'surround-surface',
  sky: 'surround-sky',
  skyDrift: 'surround-sky-drift',
  haze: 'surround-haze',
  edge: 'surround-edge',
  /** Optional, per theme only ("surround-sky-extra@starfall"): something that glides across the sky now and then. */
  skyExtra: 'surround-sky-extra',
} as const;

/** How many different looks each side of the cliff-base edge has (picked per tile, display only). */
export const EDGE_VARIANTS = 4;

/**
 * How far the island sticks up out of the surface, in height steps below
 * ground level (height 0). Every outer cliff goes down to -ISLAND_DEPTH.
 * Owner, 2026-11-29: doubled from 2 to 4.
 */
export const ISLAND_DEPTH = 4;

/**
 * Natural edges, part B (owner, 2026-12-07; sheet docs/plans/natural-edges.md
 * section 3): bare rock shelves stepping down from the island's outer cliffs
 * towards the surface, so the island looks like rough rock, not a cut-out
 * block. Display only: the simulation never sees them, and going off the
 * edge plays exactly as before.
 */
export const SHELVES = {
  /** The display-only surface the shelves are drawn with (src/content/surfaces.ts). */
  surface: 'shelf',
  /** About this share of the outer edge has a shelf. */
  coverage: 0.4,
  /**
   * Owner, 2026-12-08: higher on tall cliffs, more varied. Outside a shelf, about this share
   * of the open spots get a lower step, and so on outwards, up to `rings` steps in all.
   */
  nextStep: 0.5,
  rings: 3,
  /** Each step outwards has its high edge this many height steps under the low edge of the one behind it. */
  drop: [1, 2] as const,
  /**
   * A shelf's lowest corner is at least this many steps above the surface (which is at
   * -ISLAND_DEPTH): 0 lets a shelf's low edge run into the water. Its top is anywhere from
   * there up to `minDrop` below the cliff top it touches (owner, 2026-12-08).
   */
  lowest: 0,
  /**
   * Owner, 2026-12-08 (sloped shelves): every shelf leans this many steps (2 = steep, the
   * steepest a tile can be) away from what it stands against, so it reads as rock the ball
   * would roll off, not a place to land.
   */
  slope: 2,
  /** About this share of shelves lean towards one corner instead of straight out. */
  tipChance: 0.35,
  /** Shelf tops are always at least this many steps below the ground above them. */
  minDrop: 2,
  /** Shelves come in runs: the pattern changes about every this many tiles along the edge. */
  cell: 4,
  /** No shelves in a channel narrower than this (tiles), such as a gap between two areas: they would look like somewhere to land. */
  minChannel: 4,
} as const;

/**
 * The horizon (owner, 2026-11-29: an isometric horizon, "a giant diamond
 * corner"). The whole surface is one huge isometric diamond and you see its
 * far corner: two lines along the isometric diagonals (2 pixels across for 1
 * down) meeting in a peak, with sky on both sides.
 *
 * Owner, 2026-11-29 (later): the horizon is locked to the island. It is part
 * of the world, just beyond the island's far edges, and scrolls with the
 * island as the camera moves; deep into a long course it is off the top of the
 * screen. The peak sits over the island's middle, far enough up that both
 * lines stay clear of every tile.
 */
export const HORIZON = {
  /** How far above the island's far edges the horizon runs, in art pixels (straight up). */
  gap: 40,
  /**
   * The sky and haze pictures are made longer along the diagonals by repeating
   * this many columns from each side, shifted down half as many rows each time
   * (so the art's outer columns must repeat that way: plain bands, no sun).
   */
  strip: 64,
} as const;

/** How each theme's surroundings move (display only; the clock is the display's, never the simulation's). */
export interface SurroundMotion {
  /** Milliseconds per frame of the surface and the sky drift layer. */
  readonly frameMs: number;
  /** The surface drifts this many pixels a second (x, y). */
  readonly surfaceDrift: readonly [number, number];
  /** The sky drift layer moves this many pixels a second sideways. */
  readonly skyDrift: number;
}

export const SURROUND_MOTION: Readonly<Record<string, SurroundMotion>> = {
  day: { frameMs: 300, surfaceDrift: [3, 1.5], skyDrift: 2 },
  bog: { frameMs: 260, surfaceDrift: [0, 0], skyDrift: 0.8 },
  thornwood: { frameMs: 420, surfaceDrift: [0, 0], skyDrift: 4 },
  starfall: { frameMs: 450, surfaceDrift: [-4, 0], skyDrift: 0.4 },
  night: { frameMs: 380, surfaceDrift: [2, 1], skyDrift: 0.3 },
  underground: { frameMs: 500, surfaceDrift: [0, 0], skyDrift: 0 },
  spooky: { frameMs: 400, surfaceDrift: [-2.5, 0.5], skyDrift: 3 },
};

export function surroundMotion(theme: string): SurroundMotion {
  return SURROUND_MOTION[theme] ?? SURROUND_MOTION['day']!;
}
