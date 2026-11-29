/**
 * Island surroundings (owner, 2026-11-29; sheet docs/plans/island-surroundings.md).
 *
 * Draws what lies around the island, behind everything else: the surface (sea,
 * swamp, brambles, clouds...) and the sky. The horizon is isometric (owner,
 * 2026-11-29): the surface is one giant diamond and we see its far corner, two
 * lines along the isometric diagonals meeting in a peak near the top middle of
 * the screen. The edge where the cliffs meet the surface is drawn with the
 * ground (iso.ts `islandEdges`), because it has to sort with the tiles.
 *
 * Looks only. Everything moves on the display clock; nothing reads or changes
 * the simulation.
 *
 * Layers, back to front:
 * - surface: fixed to the world, so it moves with the island, drifting slowly;
 * - haze: a band under the diamond's edges that fades the surface into the sky;
 * - sky: composed every frame on one picture the size of the screen: the sky,
 *   the drifting clouds (birds, stars) and the shooting star, then everything
 *   below the diamond's edges is cut away so the surface shows there.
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
  private readonly near: Phaser.GameObjects.TileSprite;
  private readonly haze: Phaser.GameObjects.Image;
  private readonly skyCanvas: Phaser.GameObjects.RenderTexture;
  /** Drawn onto the sky picture only, never shown on their own. */
  private readonly sky: Phaser.GameObjects.Image;
  private readonly drift: Phaser.GameObjects.TileSprite;
  private readonly cutout: Phaser.GameObjects.Image;
  private readonly extra: Phaser.GameObjects.Image | null;
  private readonly motion: SurroundMotion;
  private readonly surfaceFrames: number;
  private readonly driftFrames: number;
  /** Where the peak sits in the sky, haze and cutout pictures (their anchor). */
  private readonly peakInArt: readonly [number, number];
  /** Where the world's (0, 0) is drawn, and at what scale (a walkable place draws its picture at 1.25). */
  private origin = { x: 0, y: 0 };
  private scale = 1;
  /** The island's middle, across, in the place's own coordinates: the peak sits over it. */
  private centreX = 0;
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
    const skyEntry = manifest.sprites[id(SURROUND_SPRITES.sky)]!;
    this.surfaceFrames = manifest.sprites[surface]!.frames.length;
    this.driftFrames = manifest.sprites[skyDrift]!.frames.length;
    this.peakInArt = skyEntry.anchor;
    this.motion = surroundMotion(opts.theme);
    const anchored = (key: string) => {
      const e = manifest.sprites[key]!;
      return new Phaser.GameObjects.Image(scene, 0, 0, key, 0).setOrigin(e.anchor[0] / e.frameWidth, e.anchor[1] / e.frameHeight);
    };
    this.near = scene.add.tileSprite(0, 0, 8, 8, surface, 0).setOrigin(0, 0).setDepth(BASE_DEPTH);
    this.haze = anchored(id(SURROUND_SPRITES.haze)).setDepth(BASE_DEPTH + 1);
    scene.add.existing(this.haze);
    this.skyCanvas = scene.add.renderTexture(0, 0, VIEW_WIDTH, VIEW_HEIGHT).setOrigin(0, 0).setDepth(BASE_DEPTH + 2);
    this.skyCanvas.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.sky = anchored(id(SURROUND_SPRITES.sky));
    this.cutout = anchored(SURROUND_SPRITES.cutout);
    this.drift = new Phaser.GameObjects.TileSprite(scene, 0, 0, VIEW_WIDTH, skyEntry.frameHeight, skyDrift, 0).setOrigin(0, 0);
    const extraId = theme ? `${SURROUND_SPRITES.skyExtra}@${theme}` : SURROUND_SPRITES.skyExtra;
    this.extra = manifest.sprites[extraId] ? anchored(extraId) : null;
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /** A walkable place draws its world onto a picture at (origin) scaled by `scale`; the surface follows that. */
  setMapping(origin: { x: number; y: number }, scale: number): void {
    this.origin = origin;
    this.scale = scale;
  }

  /** The island's middle, across, in the place's own (projected) coordinates. */
  setCentre(x: number): void {
    this.centreX = x;
  }

  destroy(): void {
    this.scene.events.off(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
    for (const o of [this.near, this.haze, this.skyCanvas, this.sky, this.drift, this.cutout, this.extra]) o?.destroy();
  }

  /** Put every layer where the camera is about to look. */
  private layout(): void {
    const cam = this.scene.cameras.main;
    // What the camera will show this frame (as its own pre-render works it out). Option B
    // (round 9L): the canvas is RENDER_SCALE times the art's size and the camera's origin is its
    // top left, so read the camera's own origin, and count zoom in art pixels.
    const sx = cam.useBounds ? cam.clampX(cam.scrollX) : cam.scrollX;
    const sy = cam.useBounds ? cam.clampY(cam.scrollY) : cam.scrollY;
    const vw = cam.width / cam.zoom;
    const vh = cam.height / cam.zoom;
    const vx = sx + (cam.width - vw) * cam.originX;
    const vy = sy + (cam.height - vh) * cam.originY;
    const inv = vw / VIEW_WIDTH;
    const t = this.opts.animated ? this.scene.time.now / 1000 : 0;
    const m = this.motion;
    const frame = (n: number) => (this.opts.animated ? Math.floor((t * 1000) / m.frameMs) % n : 0);
    const s = this.scale;

    // The surface: fixed to the world (its pattern lines up with the island and moves with it), drifting slowly.
    const pad = 2;
    this.near.setPosition(vx - pad, vy - pad).setSize(Math.ceil(vw / s) + pad * 2, Math.ceil(vh / s) + pad * 2).setScale(s);
    this.near.setFrame(frame(this.surfaceFrames));
    this.near.tilePositionX = Math.round((vx - pad) / s - this.origin.x + t * m.surfaceDrift[0]);
    this.near.tilePositionY = Math.round((vy - pad) / s - this.origin.y + t * m.surfaceDrift[1]);

    // The peak, in screen pixels: over the island's middle, moving a little as the camera moves away from it.
    const islandX = (this.centreX + this.origin.x) * s;
    const away = vx + vw / 2 - islandX;
    const shift = Math.max(-HORIZON.maxShift, Math.min(HORIZON.maxShift, -away * HORIZON.parallax));
    const peakX = Math.round(VIEW_WIDTH / 2 + shift);
    const peakY = Math.round(VIEW_HEIGHT * HORIZON.peak);
    this.haze.setPosition(vx + peakX * inv, vy + peakY * inv).setScale(inv);

    // The sky, composed at screen size: sky, drifting layer and shooting star, then cut off below the diamond's edges.
    const rt = this.skyCanvas;
    rt.clear();
    rt.draw(this.sky, peakX, peakY);
    this.drift.setFrame(frame(this.driftFrames));
    this.drift.tilePositionX = Math.round(shift + t * m.skyDrift);
    rt.draw(this.drift, 0, peakY - this.peakInArt[1]);
    if (this.extra && this.opts.animated) {
      // A shooting star (Starfall): one every few seconds, gliding down-right across the sky.
      const period = 7;
      const k = Math.floor(t / period);
      const p = (t % period) / 0.9;
      if (p < 1) {
        const x0 = 40 + ((k * 137) % (VIEW_WIDTH - 120));
        const side = x0 + p * 60 < VIEW_WIDTH / 2 ? 0 : 1;
        this.extra.setAlpha(p < 0.8 ? 1 : (1 - p) * 5);
        // Stay well above the horizon on the star's side of the peak.
        rt.draw(this.extra, Math.round(x0 + p * 60), Math.round(peakY + 6 + side * 10 + p * 14));
      }
    }
    rt.erase(this.cutout, peakX, peakY);
    rt.render();
    rt.setPosition(vx, vy).setScale(inv);
  }
}
