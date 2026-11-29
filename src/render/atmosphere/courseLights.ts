/**
 * A course's light (round 9L step L1; owner, 2026-11-26): its placed lights
 * and their props, the light round the hero, the glowing exit, glowing
 * enemies and fireflies, drawn each frame onto the light map.
 *
 * Display only: it reads the course and the play state and changes neither.
 */
import Phaser from 'phaser';
import type { Course } from '../../sim/course';
import { DARKNESS_MOD, GLOWING_SPRITES, LIGHT_MAP, LIGHTS, presetFor } from '../../content/atmosphere';
import type { Manifest } from '../manifest';
import type { LightLabValues } from '../../ui/lightLab';
import { labTheme } from '../../ui/lightLab';
import { LightLayer, type LitSpot } from './LightLayer';
import type { PointLight } from './lightB';

/** Option B prototype: lights are brighter and reach further than the flat light map's pools. */
const B_LIGHT_GAIN = 3.2;
const B_RADIUS_GAIN = 1.6;
import { lightLevel, placeLights, scaleColour, type PlacedLight } from './lightPlan';

/** What the course screen lends the lights: how to place a point on screen, and how to make a sprite. */
export interface LightHost {
  readonly scene: Phaser.Scene;
  readonly manifest: Manifest;
  /** The world pixel of the ground under a grid point (with the ground bumps). */
  readonly groundPx: (x: number, y: number) => { x: number; y: number };
  readonly makeSprite: (id: string) => Phaser.GameObjects.Image;
  readonly standingDepth: (x: number, y: number) => number;
  /** The light map sits at this depth: above the course, below the aim guide and the HUD. */
  readonly depth: number;
}

/** Where a tree lantern hangs on a dead tree, from the tree's foot, in pixels. */
const TREE_LANTERN_AT = { x: 6, y: -22 } as const;

export class CourseLights {
  private readonly layer: LightLayer | null;
  private readonly placed: { light: PlacedLight; at: { x: number; y: number }; salt: number }[];
  private readonly fireflies: { at: { x: number; y: number }; x: number; y: number; salt: number }[];
  private readonly props: Phaser.GameObjects.Image[] = [];
  /** The light props with the grid spot they stand on (option B casts their shadows). */
  readonly standing: { img: Phaser.GameObjects.Image; x: number; y: number }[] = [];
  private readonly exitGrid: { x: number; y: number };
  private readonly preset: ReturnType<typeof presetFor>;
  private readonly exitAt: { x: number; y: number };
  private readonly host: LightHost;
  private readonly theme: string;
  private readonly darkness: boolean;
  private readonly lab: LightLabValues;

  /** `drawLayer` false (option B prototype): place the lights and props, but draw no light map; the shader lights instead. */
  constructor(host: LightHost, course: Course, theme: string, seed: string, darkness: boolean, lab: LightLabValues, drawLayer = true) {
    this.host = host;
    this.theme = theme;
    this.darkness = darkness;
    this.lab = lab;
    this.preset = presetFor(theme);
    this.layer = drawLayer ? new LightLayer(host.scene, host.depth, LIGHT_MAP.resolution) : null;
    this.placed = placeLights(course, theme, seed, labTheme(lab, theme).amount).map((light, i) => ({ light, at: host.groundPx(light.x, light.y), salt: i * 1.7 }));
    for (const { light, at } of this.placed) {
      const def = LIGHTS.get(light.id);
      if (!def?.sprite || !host.manifest.sprites[def.sprite]) continue;
      const img = host.makeSprite(def.sprite);
      if (light.id === 'tree-lantern') img.setPosition(at.x + TREE_LANTERN_AT.x, at.y + TREE_LANTERN_AT.y).setDepth(host.standingDepth(light.x, light.y) + 0.05);
      else img.setPosition(Math.round(at.x), Math.round(at.y)).setDepth(host.standingDepth(light.x, light.y));
      this.props.push(img);
      if (light.id !== 'tree-lantern') this.standing.push({ img, x: light.x, y: light.y });
    }
    this.fireflies = course.scenery.filter((s) => s.id === 'fireflies').map((s, i) => ({ at: host.groundPx(s.x, s.y), x: s.x, y: s.y, salt: 40 + i * 2.3 }));
    this.exitAt = host.groundPx(course.exit.x + 0.5, course.exit.y + 0.5);
    this.exitGrid = { x: course.exit.x + 0.5, y: course.exit.y + 0.5 };
  }

  /** The placed lights (for tests and the light lab). */
  get lights(): readonly PlacedLight[] {
    return this.placed.map((p) => p.light);
  }

  destroy(): void {
    this.layer?.destroy();
    for (const p of this.props) p.destroy();
  }

  /**
   * Option B prototype: this frame's lights as points in the world (grid
   * position, height in tiles); `groundZ` gives the ground height in tiles.
   * Brightness is the light's strength times B_LIGHT_GAIN: the shader's light
   * can go above 1 (brighter than the art as drawn).
   */
  pointLights(nowMs: number, ball: { x: number; y: number; z: number }, glowing: readonly { x: number; y: number; z: number; sprite: string }[], groundZ: (x: number, y: number) => number): PointLight[] {
    const t = nowMs / 1000;
    const tune = labTheme(this.lab, this.theme);
    const out: PointLight[] = [];
    const add = (id: string, x: number, y: number, z: number, salt: number, over?: { radius?: number; strength?: number }, fixed = false) => {
      const l = pointLightOf(this.host.manifest, id, x, y, z, t, salt, tune.lightStrength, over);
      if (l) out.push(fixed ? { ...l, fixed } : l);
    };
    for (const p of this.placed) {
      const def = LIGHTS.get(p.light.id);
      add(p.light.id, p.light.x, p.light.y, groundZ(p.light.x, p.light.y) + (def?.headPx ? def.headPx / 16 : 0.3), p.salt, undefined, true);
    }
    for (const f of this.fireflies) add('fireflies', f.x, f.y, groundZ(f.x, f.y) + 0.6, f.salt, undefined, true);
    for (const g of glowing) {
      const id = GLOWING_SPRITES[g.sprite];
      if (id) add(id, g.x, g.y, g.z + 0.4, g.x * 3.1);
    }
    if (this.preset.dark || this.darkness) {
      add('exit', this.exitGrid.x, this.exitGrid.y, groundZ(this.exitGrid.x, this.exitGrid.y) + 0.3, 0, undefined, true);
      add('hero', ball.x, ball.y, ball.z + 0.7, 0, this.darkness ? { radius: DARKNESS_MOD.heroRadius, strength: DARKNESS_MOD.heroStrength } : undefined);
    }
    return out;
  }

  /** Step B2: the lights that never move, for the bake (their shadows from the ground are worked out once). */
  fixedLights(groundZ: (x: number, y: number) => number): PointLight[] {
    return this.pointLights(0, { x: -100, y: -100, z: 0 }, [], groundZ).filter((l) => l.fixed);
  }

  /** Option B prototype: the Darkness modifier's ambient light, or null when it is off. */
  darknessAmbient(): [number, number, number] | null {
    return this.darkness ? rgb(this.colour('darkness')) : null;
  }

  private colour(id: string): string {
    return this.host.manifest.lights?.[id] ?? '#ffffff';
  }

  /** Draw this frame's light. `ball` is the hero's spot in grid coordinates; `glowing` the enemies on the course. */
  update(nowMs: number, ball: { x: number; y: number }, glowing: readonly { x: number; y: number; sprite: string }[]): void {
    if (!this.layer) return;
    const t = nowMs / 1000;
    // The light lab's numbers start as the theme's preset (src/content/atmosphere.ts).
    const tune = labTheme(this.lab, this.theme);
    const strength = tune.lightStrength;
    const spots: LitSpot[] = [];
    const add = (id: string, at: { x: number; y: number }, salt: number, over?: { radius?: number; strength?: number }) => {
      const def = LIGHTS.get(id);
      if (!def) return;
      const k = (over?.strength ?? def.strength) * strength * lightLevel(def, t, salt);
      spots.push({ x: at.x, y: at.y, radiusTiles: over?.radius ?? def.radius, colour: scaleColour(this.colour(id), k), ...(def.headPx && { headPx: def.headPx }), ...(def.glow !== undefined && { glow: def.glow }) });
    };
    const lit = this.preset.dark || this.darkness;
    for (const p of this.placed) add(p.light.id, p.at, p.salt);
    for (const f of this.fireflies) add('fireflies', f.at, f.salt);
    for (const g of glowing) {
      const id = GLOWING_SPRITES[g.sprite];
      if (id) add(id, this.host.groundPx(g.x, g.y), g.x * 3.1);
    }
    if (lit) {
      add('exit', this.exitAt, 0);
      add('hero', this.host.groundPx(ball.x, ball.y), 0, this.darkness ? { radius: DARKNESS_MOD.heroRadius, strength: DARKNESS_MOD.heroStrength } : undefined);
    }
    const ambient = this.darkness
      ? scaleColour(this.colour('darkness'), DARKNESS_MOD.ambient * tune.ambient)
      : scaleColour(this.host.manifest.themes?.[this.theme]?.ambient ?? '#ffffff', tune.ambient);
    this.layer.draw(ambient, spots, { bands: this.lab.bands, dither: this.lab.dither, falloff: this.lab.falloff, glow: this.lab.glow });
  }
}

/**
 * Option B: one light of kind `id` (src/content/atmosphere.ts) at a world spot
 * (grid x, y; height in tiles), at time `tSec`, for the shader. Also used by
 * the walking places.
 */
export function pointLightOf(
  manifest: Manifest,
  id: string,
  x: number,
  y: number,
  z: number,
  tSec: number,
  salt: number,
  strength = 1,
  over?: { radius?: number; strength?: number },
): PointLight | null {
  const def = LIGHTS.get(id);
  if (!def) return null;
  const k = (over?.strength ?? def.strength) * strength * lightLevel(def, tSec, salt) * B_LIGHT_GAIN;
  const [r, g, b] = rgb(manifest.lights?.[id] ?? '#ffffff');
  return { x, y, z, radius: (over?.radius ?? def.radius) * B_RADIUS_GAIN, r: r * k, g: g * k, b: b * k };
}

/** A "#rrggbb" colour as three 0 to 1 numbers. */
function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

