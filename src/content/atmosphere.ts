/**
 * Light and atmosphere (round 9L sheet, `docs/plans/milestone-9-light.md`;
 * owner, 2026-11-26). Looks only: nothing here changes a rule, the physics,
 * the generator or the course check.
 *
 * The numbers live here; the colours live with the art in the asset manifest
 * (`themes.<theme>.ambient` and `lights.<light id>`), written by `npm run art`.
 * Every number here can be tried live in the U panel's light lab.
 */

/** How the light map is drawn. */
export const LIGHT_MAP = {
  /**
   * Owner, 2026-11-26: option A, the light map is drawn at the game's own
   * 384 x 216 (1). Option B, kept in reserve, would raise this (2, 3 ...) to
   * draw the light at the screen's size for smoother light. Nothing else changes.
   */
  resolution: 1,
  /** Steps of brightness from a light's edge to its centre (sheet section 2.2: 4, stepped like pixel art). */
  bands: 4,
  /** How far apart the steps are mixed with a checker pattern (0 = hard steps, 1 = a wide mix). */
  dither: 0.6,
  /** How light fades with distance: 1 = evenly; above 1, it gathers in the middle and fades softly at the edge. */
  falloff: 1.4,
  /**
   * How much of each light is also added on top of the art, 0 to 1. Dark
   * themes are drawn dark already, and the light map alone can only darken;
   * this lets a lamp warm and brighten the ground round it.
   */
  glow: 0.35,
} as const;

/** A kind of light. Its colour is `lights.<id>` in the asset manifest. */
export interface LightDef {
  readonly id: string;
  /** How far the light reaches, in tiles. */
  readonly radius: number;
  /** Brightness at the middle, 0 to 1 (added on top of the theme's ambient light). */
  readonly strength: number;
  /** How it changes over time: still, a slow even pulse, a gentle flicker, or a strong random flicker. */
  readonly motion: 'still' | 'pulse' | 'gentle' | 'strong';
  /** For tall lights: a small bright glow at the lamp itself, this many pixels above the ground. */
  readonly headPx?: number;
  /** The prop drawn on the ground for a placed light (a sprite id), if it has one. */
  readonly sprite?: string;
  /** Multiplies the light map's `glow` for this light (Default 1). Lower keeps it from washing out what it lights. */
  readonly glow?: number;
}

export const LIGHT_LIST: readonly LightDef[] = [
  { id: 'fireflies', radius: 1.5, strength: 0.55, motion: 'strong' },
  { id: 'glow-mushroom', radius: 1.5, strength: 0.6, motion: 'pulse', sprite: 'light-mushroom' },
  { id: 'ground-lantern', radius: 2.5, strength: 0.75, motion: 'gentle', sprite: 'light-lantern' },
  { id: 'lamp-post', radius: 4, strength: 0.8, motion: 'still', headPx: 22, sprite: 'place-lamp' },
  // Hangs from a dead tree already on the course (no prop of its own; the lantern is drawn on the tree).
  { id: 'tree-lantern', radius: 3, strength: 0.75, motion: 'gentle', headPx: 22, sprite: 'light-tree-lantern' },
  { id: 'exit', radius: 3, strength: 0.7, motion: 'pulse' },
  { id: 'hero', radius: 1.5, strength: 0.5, motion: 'still', glow: 0.3 },
  { id: 'glowmoth', radius: 2, strength: 0.6, motion: 'gentle' },
];

export const LIGHTS: ReadonlyMap<string, LightDef> = new Map(LIGHT_LIST.map((l) => [l.id, l]));

/** Enemies whose sprite glows, by sprite id: the light that follows them, in every theme. */
export const GLOWING_SPRITES: Readonly<Record<string, string>> = { glowmoth: 'glowmoth' };

/**
 * Owner, 2026-11-29: enemies glow faintly, so they never vanish in dark areas.
 * An enemy is never lit darker than this share of how it is drawn (1 = as
 * drawn). It lights only the enemy itself, not the ground, so lamps still
 * cast the enemy's shadow; in daylight it changes nothing.
 */
export const ENEMY_GLOW = 0.45;

/** A theme's look (sheet section 2.1). Its ambient colour is `themes.<theme>.ambient` in the manifest. */
export interface AtmospherePreset {
  /** Dark themes get placed lights, a light round the hero and a glowing exit. */
  readonly dark: boolean;
  /** Multiplies the manifest's ambient colour (1 = as drawn; lower is darker). For tuning. */
  readonly ambient: number;
  /** Multiplies every light's strength in this theme. */
  readonly lightStrength: number;
  /** Placed lights per 100 course tiles, by light id (dark themes only). */
  readonly lightsPer100: Readonly<Record<string, number>>;
  /** Share of dead trees that get a lantern hung on them (dark themes only). */
  readonly treeLanterns: number;
}

export const ATMOSPHERE: Readonly<Record<string, AtmospherePreset>> = {
  day: { dark: false, ambient: 1, lightStrength: 1, lightsPer100: {}, treeLanterns: 0 },
  bog: { dark: false, ambient: 1, lightStrength: 1, lightsPer100: {}, treeLanterns: 0 },
  thornwood: { dark: false, ambient: 1, lightStrength: 1, lightsPer100: {}, treeLanterns: 0 },
  starfall: { dark: true, ambient: 1, lightStrength: 1, lightsPer100: { 'ground-lantern': 0.8, 'glow-mushroom': 0.8 }, treeLanterns: 0.3 },
  night: { dark: true, ambient: 1, lightStrength: 1, lightsPer100: { 'lamp-post': 0.6, 'ground-lantern': 0.8 }, treeLanterns: 0.5 },
  underground: { dark: true, ambient: 1, lightStrength: 1, lightsPer100: { 'glow-mushroom': 2 }, treeLanterns: 0 },
  spooky: { dark: true, ambient: 1, lightStrength: 1, lightsPer100: { 'lamp-post': 0.4, 'glow-mushroom': 1.2 }, treeLanterns: 0.5 },
};

/** A theme without a preset of its own looks like day. */
export function presetFor(theme: string): AtmospherePreset {
  return ATMOSPHERE[theme] ?? ATMOSPHERE.day!;
}

/** Placed lights keep at least this many tiles from each other, and from the start and the exit. */
export const LIGHT_SPACING = 3.5;

/**
 * The "Darkness" course modifier (round 2b), rebuilt on the light map: in any
 * theme the whole course is lit only by the manifest's `lights.darkness`
 * colour (times `ambient`), and the hero's light reaches this far. The rule
 * part (the shorter aim guide) is unchanged.
 */
export const DARKNESS_MOD = { ambient: 1, heroRadius: 5.5, heroStrength: 0.85 } as const;

/**
 * Option B prototype (owner, 2026-11-28): each theme's sky light for the
 * shader. `ambient` lights everything (red, green, blue; 1 = as drawn),
 * `sun` points towards the sun or moon in grid terms (x, y, up), and
 * `sunColour` is its strength. A flat tile in full sun adds up to about 1;
 * shadow leaves only the ambient. No sun: all zeros.
 */
export interface SkyB {
  readonly ambient: readonly [number, number, number];
  readonly sun: readonly [number, number, number];
  readonly sunColour: readonly [number, number, number];
}

export const SKY_B: Readonly<Record<string, SkyB>> = {
  // Sun from the upper left on screen, like the light drawn on the sprites.
  day: { ambient: [0.52, 0.55, 0.62], sun: [-0.62, -0.18, 0.76], sunColour: [0.62, 0.58, 0.5] },
  bog: { ambient: [0.6, 0.66, 0.6], sun: [-0.5, -0.3, 0.8], sunColour: [0.4, 0.42, 0.34] },
  thornwood: { ambient: [0.48, 0.46, 0.5], sun: [-0.75, -0.45, 0.48], sunColour: [0.78, 0.62, 0.42] },
  // Owner, 2026-11-28 (B-Q2): night is the day art made dark by this light (the old "night-on-day" trial).
  night: { ambient: [0.16, 0.2, 0.4], sun: [0.35, -0.75, 0.56], sunColour: [0.14, 0.18, 0.34] },
  starfall: { ambient: [0.44, 0.36, 0.6], sun: [0.3, -0.7, 0.65], sunColour: [0.26, 0.2, 0.4] },
  underground: { ambient: [0.34, 0.34, 0.38], sun: [0, 0, 1], sunColour: [0, 0, 0] },
  spooky: { ambient: [0.34, 0.4, 0.38], sun: [0.2, -0.8, 0.55], sunColour: [0.12, 0.18, 0.16] },
};

/**
 * Step B3 (round 9L sheet section 2.4, option B): the air over each theme.
 * Display only. All amounts 0 to 1 (0 = none); colours are 0 to 1 per channel.
 * - fog: mist lying in the course's LOWEST ground (thickest in hollows, a thin
 *   film on high ground), drifting slowly; `fogColour` its colour.
 * - haze: the far part of the view (the top of the screen) pushed towards `hazeColour`.
 * - clouds: soft cloud shadows drifting over the ground, taking this much of the sun away.
 * - shafts: angled, see-through strips of light that sway and fade (`shaftColour`).
 * - glow: a small halo round every light (lamps, the exit, fireflies, the hero's light).
 * - sparkle: twinkling points on water and ice.
 * Starting values from the sheet's table 2.1; tune them in the light lab.
 */
export interface AirB {
  readonly fog: number;
  readonly fogColour: readonly [number, number, number];
  readonly haze: number;
  readonly hazeColour: readonly [number, number, number];
  readonly clouds: number;
  readonly shafts: number;
  readonly shaftColour: readonly [number, number, number];
  readonly glow: number;
  readonly sparkle: number;
}

export const AIR_B: Readonly<Record<string, AirB>> = {
  day: { fog: 0, fogColour: [0.9, 0.93, 0.96], haze: 0.16, hazeColour: [0.78, 0.88, 0.98], clouds: 0.3, shafts: 0.1, shaftColour: [1, 0.95, 0.8], glow: 0.35, sparkle: 0.8 },
  bog: { fog: 0.55, fogColour: [0.62, 0.7, 0.6], haze: 0.24, hazeColour: [0.6, 0.68, 0.58], clouds: 0, shafts: 0, shaftColour: [1, 1, 0.9], glow: 0.45, sparkle: 0.4 },
  thornwood: { fog: 0.18, fogColour: [0.66, 0.66, 0.56], haze: 0.14, hazeColour: [0.7, 0.66, 0.5], clouds: 0.4, shafts: 0.18, shaftColour: [1, 0.88, 0.6], glow: 0.45, sparkle: 0.5 },
  night: { fog: 0.16, fogColour: [0.16, 0.2, 0.36], haze: 0.2, hazeColour: [0.1, 0.13, 0.28], clouds: 0, shafts: 0.06, shaftColour: [0.6, 0.7, 1], glow: 0.7, sparkle: 0.5 },
  starfall: { fog: 0.15, fogColour: [0.38, 0.3, 0.56], haze: 0.2, hazeColour: [0.3, 0.22, 0.48], clouds: 0, shafts: 0, shaftColour: [0.8, 0.7, 1], glow: 0.7, sparkle: 0.6 },
  underground: { fog: 0.15, fogColour: [0.3, 0.29, 0.28], haze: 0.22, hazeColour: [0.16, 0.14, 0.12], clouds: 0, shafts: 0, shaftColour: [1, 0.9, 0.7], glow: 0.7, sparkle: 0.4 },
  spooky: { fog: 0.5, fogColour: [0.42, 0.5, 0.46], haze: 0.2, hazeColour: [0.28, 0.32, 0.34], clouds: 0, shafts: 0, shaftColour: [0.8, 1, 0.9], glow: 0.6, sparkle: 0.3 },
};

/** A theme's air (a theme the list doesn't name gets day's). */
export function airFor(theme: string): AirB {
  return AIR_B[theme] ?? AIR_B.day!;
}

/** Surfaces that sparkle (step B3). */
export const SPARKLE_SURFACES: readonly string[] = ['water', 'ice'];

/**
 * Step B4 (round 9L sheet section 2.6, option B): the camera's finish for each
 * theme, over the whole picture except the HUD. Display only.
 * - saturation: 1 = colours as drawn, less = greyer, more = richer.
 * - contrast: 1 = as drawn.
 * - gain: multiplies each colour channel (warms or cools the bright parts).
 * - lift: added to each channel (tints the dark parts; e.g. blue shadows at night).
 * - vignette: how much the corners darken, 0 to 1.
 * - tiltShift: the Octopath-style blur at the top and bottom of the screen; off by
 *   default (sheet: it can make the course's edges hard to read), U panel to try.
 * Starting values from the sheet's table 2.1; tune them in the light lab.
 */
export interface GradeB {
  readonly saturation: number;
  readonly contrast: number;
  readonly gain: readonly [number, number, number];
  readonly lift: readonly [number, number, number];
  readonly vignette: number;
  readonly tiltShift: boolean;
}

export const GRADE_B: Readonly<Record<string, GradeB>> = {
  day: { saturation: 1.1, contrast: 1.04, gain: [1.03, 1, 0.96], lift: [0, 0, 0.01], vignette: 0.15, tiltShift: false },
  bog: { saturation: 0.8, contrast: 1, gain: [0.98, 1.02, 0.95], lift: [0, 0.02, 0.01], vignette: 0.2, tiltShift: false },
  thornwood: { saturation: 1, contrast: 1.04, gain: [1.05, 1, 0.92], lift: [0, 0.02, 0.03], vignette: 0.2, tiltShift: false },
  night: { saturation: 0.9, contrast: 1.02, gain: [1.02, 1, 0.98], lift: [0, 0.005, 0.03], vignette: 0.25, tiltShift: false },
  starfall: { saturation: 0.95, contrast: 1.02, gain: [0.98, 0.95, 1.05], lift: [0.02, 0, 0.04], vignette: 0.25, tiltShift: false },
  underground: { saturation: 0.75, contrast: 1.04, gain: [1.03, 1, 0.95], lift: [0.01, 0.01, 0.01], vignette: 0.3, tiltShift: false },
  spooky: { saturation: 0.7, contrast: 1.02, gain: [0.97, 1.03, 0.98], lift: [0, 0.03, 0.02], vignette: 0.25, tiltShift: false },
};

/** A theme's grade (a theme the list doesn't name gets day's). */
export function gradeFor(theme: string): GradeB {
  return GRADE_B[theme] ?? GRADE_B.day!;
}

/**
 * Step B4 (sheet section 2.5): small moving pixels for each theme. Display only;
 * they may use ordinary randomness (they never touch the game).
 * - sprite: a white particle sprite, tinted with one of `colours` (0 to 1 per channel).
 * - count: at most this many on screen at once (the sheet's cap is 40 per type).
 * - motion: drift (wander slowly), fall, rise, tumble (fall turning, a leaf), swarm (buzz round a spot).
 * - speed: art pixels per second; life: seconds before it fades and starts again elsewhere.
 * - twinkle: the brightness pulses. glow: drawn over the light, so the dark never hides it.
 */
export interface ParticleKind {
  readonly name: string;
  readonly sprite: 'particle-dot' | 'particle-mote' | 'particle-leaf';
  readonly colours: readonly (readonly [number, number, number])[];
  readonly count: number;
  readonly motion: 'drift' | 'fall' | 'rise' | 'tumble' | 'swarm';
  readonly speed: number;
  readonly life: number;
  readonly alpha: number;
  readonly twinkle?: boolean;
  readonly glow?: boolean;
}

export const PARTICLES_B: Readonly<Record<string, readonly ParticleKind[]>> = {
  day: [
    { name: 'dust motes', sprite: 'particle-mote', colours: [[1, 0.97, 0.85]], count: 16, motion: 'drift', speed: 4, life: 7, alpha: 0.55 },
    { name: 'pollen', sprite: 'particle-dot', colours: [[1, 0.92, 0.45], [1, 1, 0.75]], count: 14, motion: 'drift', speed: 7, life: 6, alpha: 0.8 },
  ],
  bog: [
    { name: 'spores', sprite: 'particle-mote', colours: [[0.78, 0.9, 0.6], [0.9, 0.95, 0.75]], count: 18, motion: 'rise', speed: 3, life: 8, alpha: 0.6 },
    { name: 'midges', sprite: 'particle-dot', colours: [[0.15, 0.17, 0.12]], count: 16, motion: 'swarm', speed: 22, life: 5, alpha: 0.9 },
  ],
  thornwood: [
    { name: 'falling leaves', sprite: 'particle-leaf', colours: [[0.86, 0.55, 0.22], [0.72, 0.42, 0.18], [0.9, 0.75, 0.3]], count: 14, motion: 'tumble', speed: 9, life: 9, alpha: 0.95 },
  ],
  night: [
    { name: 'night glimmers', sprite: 'particle-dot', colours: [[0.85, 0.95, 0.45]], count: 12, motion: 'drift', speed: 5, life: 6, alpha: 0.9, twinkle: true, glow: true },
  ],
  starfall: [
    { name: 'star sparkles', sprite: 'particle-mote', colours: [[1, 1, 1], [0.85, 0.75, 1]], count: 18, motion: 'fall', speed: 6, life: 6, alpha: 0.9, twinkle: true, glow: true },
  ],
  underground: [
    { name: 'dripping dust', sprite: 'particle-dot', colours: [[0.75, 0.72, 0.66]], count: 16, motion: 'fall', speed: 10, life: 4, alpha: 0.6 },
  ],
  spooky: [
    { name: 'embers', sprite: 'particle-dot', colours: [[1, 0.55, 0.2], [1, 0.75, 0.3]], count: 12, motion: 'rise', speed: 8, life: 5, alpha: 0.95, twinkle: true, glow: true },
    { name: 'wisps', sprite: 'particle-mote', colours: [[0.7, 1, 0.85]], count: 6, motion: 'drift', speed: 3, life: 9, alpha: 0.5, glow: true },
  ],
};

/** A theme's particles (a theme the list doesn't name gets day's). */
export function particlesFor(theme: string): readonly ParticleKind[] {
  return PARTICLES_B[theme] ?? PARTICLES_B.day!;
}

/**
 * Owner, 2026-11-29 (option B): the small dark patch straight under the ball
 * and the walking hero, drawn by the light shader. Radius in tiles; `dark` is
 * how much light it takes away at its middle (0 to 1).
 */
export const BLOB = { ball: 0.24, walker: 0.32, dark: 0.45 } as const;
