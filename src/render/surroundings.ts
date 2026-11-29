/**
 * Island surroundings (owner, 2026-11-29; sheet docs/plans/island-surroundings.md).
 *
 * Draws what lies around the island, behind everything else: the surface (sea,
 * swamp, brambles, clouds...) from a horizon line near the top of the screen
 * down to the bottom, the sky above that line, and a haze that softens the
 * line. The edge where the cliffs meet the surface is drawn with the ground
 * (iso.ts `islandEdges`), because it has to sort with the tiles.
 *
 * Looks only. Everything moves on the display clock; nothing reads or changes
 * the simulation.
 *
 * Layers, back to front:
 * - sky: fixed to the screen, moves a tenth of the camera's movement;
 * - sky drift: clouds, birds or stars over the sky, drifting slowly;
 * - near surface: fixed to the world, so it moves with the island;
 * - far surface: a strip just under the horizon that moves slower (feels far);
 * - haze: fades the far strip into the sky's colour at the horizon.
 *
 * The positions are worked out just before the camera draws (the scene's
 * pre-render event), so nothing lags a frame behind during the opening zoom.
 */
import Phaser from 'phaser';
import { HORIZON, SURROUND_SPRITES, surroundMotion, type SurroundMotion } from '../content/surroundings';
import { VIEW_HEIGHT, VIEW_WIDTH } from './config';
import { themedSprite, type Manifest } from './manifest';

/** Everything here is drawn below this depth (all game objects use depths of 0 and up). */
const BASE_DEPTH = -1_000_000;

export interface SurroundOptions {
  theme: string;
  /** Off: a still picture (U panel; for slow machines). */
  animated: boolean;
}

export class Surroundings {
  private readonly sky: Phaser.GameObjects.TileSprite;
  private readonly drift: Phaser.GameObjects.TileSprite;
  private readonly near: Phaser.GameObjects.TileSprite;
  private readonly far: Phaser.GameObjects.TileSprite;
  private readonly haze: Phaser.GameObjects.Image;
  private readonly extra: Phaser.GameObjects.Image | null;
  private readonly motion: SurroundMotion;
  private readonly surfaceFrames: number;
  private readonly driftFrames: number;
  private readonly skyRows: number;
  /** Where the world's (0, 0) is drawn, and at what scale (a walkable place draws its picture at 1.25). */
  private origin = { x: 0, y: 0 };
  private scale = 1;
  private readonly onPreRender = () => this.layout();

  private readonly scene: Phaser.Scene;
  private readonly opts: SurroundOptions;

  constructor(scene: Phaser.Scene, manifest: Manifest, opts: SurroundOptions) {
    this.scene = scene;
    this.opts = opts;
    const theme = opts.theme === 'day' ? null : opts.theme;
    const id = (base: string) => {
      const s = themedSprite(manifest, base, theme);
      if (!manifest.sprites[s]) throw new Error(`Sprite "${s}" is not in the asset manifest.`);
      return s;
    };
    const surface = id(SURROUND_SPRITES.surface);
    const skyDrift = id(SURROUND_SPRITES.skyDrift);
    this.surfaceFrames = manifest.sprites[surface]!.frames.length;
    this.driftFrames = manifest.sprites[skyDrift]!.frames.length;
    this.skyRows = manifest.sprites[id(SURROUND_SPRITES.sky)]!.frameHeight;
    this.motion = surroundMotion(opts.theme);
    const add = (key: string, depth: number) => scene.add.tileSprite(0, 0, 8, 8, key, 0).setOrigin(0, 0).setDepth(BASE_DEPTH + depth);
    this.sky = add(id(SURROUND_SPRITES.sky), 0);
    this.drift = add(skyDrift, 1);
    this.near = add(surface, 3);
    this.far = add(surface, 4);
    this.haze = scene.add.image(0, 0, id(SURROUND_SPRITES.haze), 0).setOrigin(0, 0).setDepth(BASE_DEPTH + 5);
    const extraId = theme ? `${SURROUND_SPRITES.skyExtra}@${theme}` : SURROUND_SPRITES.skyExtra;
    this.extra = manifest.sprites[extraId] ? scene.add.image(0, 0, extraId, 0).setOrigin(1, 1).setDepth(BASE_DEPTH + 2).setVisible(false) : null;
    for (const o of this.objects()) o.setScrollFactor(1);
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /** A walkable place draws its world onto a picture at (origin) scaled by `scale`; the surface follows that. */
  setMapping(origin: { x: number; y: number }, scale: number): void {
    this.origin = origin;
    this.scale = scale;
  }

  destroy(): void {
    this.scene.events.off(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
    for (const o of this.objects()) o.destroy();
  }

  private objects(): (Phaser.GameObjects.TileSprite | Phaser.GameObjects.Image)[] {
    return [this.sky, this.drift, this.near, this.far, this.haze, ...(this.extra ? [this.extra] : [])];
  }

  /** Put every layer where the camera is about to look. */
  private layout(): void {
    const cam = this.scene.cameras.main;
    const zoom = cam.zoom;
    // What the camera will show this frame (as its own pre-render works it out).
    const sx = cam.useBounds ? cam.clampX(cam.scrollX) : cam.scrollX;
    const sy = cam.useBounds ? cam.clampY(cam.scrollY) : cam.scrollY;
    const vw = cam.width / zoom;
    const vh = cam.height / zoom;
    const vx = sx + cam.width / 2 - vw / 2;
    const vy = sy + cam.height / 2 - vh / 2;
    const inv = 1 / zoom;
    const t = this.opts.animated ? this.scene.time.now / 1000 : 0;
    const m = this.motion;
    const frame = (n: number) => (this.opts.animated ? Math.floor((t * 1000) / m.frameMs) % n : 0);

    // Screen rows (at the game's own resolution).
    const horizon = Math.round(VIEW_HEIGHT * HORIZON.y);
    const hazeRows = Math.max(1, Math.round(VIEW_HEIGHT * HORIZON.haze));
    const at = (row: number) => vy + row * inv;
    const pad = 2;

    // Sky: screen-sized, its bottom row on the horizon; anything above the picture is the camera's colour.
    this.sky.setPosition(vx, at(0)).setSize(VIEW_WIDTH, horizon).setScale(inv);
    this.sky.tilePositionX = Math.round(sx * HORIZON.parallax);
    this.sky.tilePositionY = this.skyRows - horizon;
    this.drift.setPosition(vx, at(0)).setSize(VIEW_WIDTH, horizon).setScale(inv).setFrame(frame(this.driftFrames));
    this.drift.tilePositionX = Math.round(sx * HORIZON.parallax + t * m.skyDrift);
    this.drift.tilePositionY = this.skyRows - horizon;

    // Near surface: fixed to the world (its pattern lines up with the island and moves with it), drifting slowly.
    const s = this.scale;
    const nearTop = at(horizon);
    this.near.setPosition(vx - pad, nearTop).setSize(Math.ceil(vw / s) + pad * 2, Math.ceil((vy + vh - nearTop) / s) + pad).setScale(s);
    this.near.setFrame(frame(this.surfaceFrames));
    this.near.tilePositionX = Math.round((vx - pad) / s - this.origin.x + t * m.surfaceDrift[0]);
    this.near.tilePositionY = Math.round(nearTop / s - this.origin.y + t * m.surfaceDrift[1]);

    // Far strip: the same surface just under the horizon, moving slower, so it feels far away.
    this.far.setPosition(vx, nearTop).setSize(Math.ceil(VIEW_WIDTH / (s * zoom)) + 1, Math.ceil(hazeRows / (s * zoom)) + 1).setScale(s * zoom * inv);
    this.far.setFrame(frame(this.surfaceFrames));
    this.far.tilePositionX = Math.round((sx * HORIZON.farParallax) / s + t * m.surfaceDrift[0] * 0.5);
    this.far.tilePositionY = Math.round(t * m.surfaceDrift[1] * 0.5);
    this.haze.setPosition(vx, nearTop).setDisplaySize(vw, hazeRows * inv);

    // A shooting star (Starfall): one every few seconds, gliding down-right across the sky.
    if (this.extra) {
      const period = 7;
      const k = Math.floor(t / period);
      const p = (t % period) / 0.9;
      const on = this.opts.animated && p < 1;
      this.extra.setVisible(on);
      if (on) {
        const x0 = 40 + ((k * 137) % (VIEW_WIDTH - 120));
        this.extra.setPosition(vx + (x0 + p * 60) * inv, at(4 + p * 20)).setScale(inv).setAlpha(p < 0.8 ? 1 : (1 - p) * 5);
      }
    }
  }
}
