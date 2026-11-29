/**
 * Island surroundings (owner, 2026-11-29; sheet docs/plans/island-surroundings.md).
 *
 * Every course, boss arena and walkable place is an island sticking up out of
 * a surface (sea, swamp, brambles, clouds...) that fills the view up to a
 * horizon line, with a sky above it. Looks only: nothing here changes play.
 *
 * The art is in the asset manifest, themed like everything else
 * ("<id>@<theme>", falling back to the day version):
 * - SURROUND_SPRITES.surface: a seamless repeating picture of the surface (frames f0, f1, ...).
 * - SURROUND_SPRITES.sky: the sky picture, its bottom row on the horizon (one frame).
 * - SURROUND_SPRITES.skyDrift: a see-through layer over the sky that drifts (frames f0, f1, ...).
 * - SURROUND_SPRITES.haze: a strip that fades the surface into the sky at the horizon.
 * - SURROUND_SPRITES.edge: foam (mud, vines, wisps) where the cliffs meet the surface
 *   (frames left, left~1, right, right~1; the anchor is the start of the cliff's bottom line).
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

/** The horizon (owner, 2026-11-29: fixed near the top of the screen, a little parallax). */
export const HORIZON = {
  /** Where the horizon line sits, as a share of the screen height from the top. */
  y: 0.2,
  /** The sky moves this share of the camera's movement, so it feels far away. */
  parallax: 0.1,
  /** The far strip of surface just under the horizon moves this share. */
  farParallax: 0.35,
  /** Height of that far strip and of the haze over it, as a share of the screen height. */
  haze: 0.08,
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
