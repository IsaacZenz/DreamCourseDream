/**
 * Island surroundings (owner, 2026-11-29; sheet docs/plans/island-surroundings.md).
 *
 * Draws what lies around the island, behind everything else: the surface (sea,
 * swamp, brambles, clouds...) and the sky. The horizon is isometric (owner,
 * 2026-11-29): the surface is one giant diamond and we see its far corner, two
 * lines along the isometric diagonals meeting in a peak. The horizon is locked
 * to the island (owner, 2026-11-29): the peak is a point in the world just
 * beyond the island's far edges (iso.ts `horizonPeak`), so it scrolls with the
 * island. The edge where the cliffs meet the surface is drawn with the ground
 * (iso.ts `islandEdges`), because it has to sort with the tiles.
 *
 * Looks only. Everything moves on the display clock; nothing reads or changes
 * the simulation.
 *
 * Layers, back to front:
 * - surface: fixed to the world, so it moves with the island, drifting slowly;
 * - sky: composed every frame on one picture the size of the screen: the sky,
 *   the drifting clouds (birds, stars) and the shooting star; then everything
 *   below the diamond's edges is cut away so the surface shows there, and the
 *   haze is laid along the edges to fade the surface into the sky.
 *
 * The sky and haze pictures are only so wide, so they are made longer along
 * the diagonals by repeating their outer HORIZON.strip columns, each copy
 * shifted down half as many rows; above those copies the sky's far colour
 * (its top-left pixel) fills in.
 *
 * The positions are worked out just before the camera draws (the scene's
 * pre-render event), so nothing lags a frame behind during the opening zoom.
 */
import Phaser from 'phaser';
import { HORIZON, SURROUND_SPRITES, surroundMotion, type SurroundMotion } from '../content/surroundings';
import { VIEW_HEIGHT, VIEW_WIDTH } from './config';
import type { ScreenPoint } from './iso';
import { themedSprite, type Manifest } from './manifest';

/** Everything here is drawn below this depth (all game objects use depths of 0 and up). */
const BASE_DEPTH = -1_000_000;
/** Frame names added to the sky and haze textures for their outer columns. */
const LEFT_STRIP = 'horizon-left';
const RIGHT_STRIP = 'horizon-right';

export interface SurroundOptions {
  theme: string;
  /** Off: a still picture (U panel; for slow machines). */
  animated: boolean;
  /** The horizon's peak in the place's own (projected) coordinates: iso.ts `horizonPeak`. */
  peak: ScreenPoint;
}

export class Surroundings {
  private readonly near: Phaser.GameObjects.TileSprite;
  private readonly skyCanvas: Phaser.GameObjects.RenderTexture;
  private readonly skyKey: string;
  private readonly hazeKey: string;
  /** The sky's far colour (its top-left pixel), filled in above the repeated strips; null if see-through. */
  private readonly skyFar: number | null;
  /** Drawn onto the sky picture only, never shown on their own. */
  private readonly drift: Phaser.GameObjects.TileSprite;
  private readonly eraser: Phaser.GameObjects.Graphics;
  private readonly extra: Phaser.GameObjects.Image | null;
  private readonly motion: SurroundMotion;
  private readonly surfaceFrames: number;
  private readonly driftFrames: number;
  /** Where the peak sits in the sky and haze pictures (their anchor), and their size. */
  private readonly peakInArt: readonly [number, number];
  private readonly artWidth: number;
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
    this.skyKey = id(SURROUND_SPRITES.sky);
    this.hazeKey = id(SURROUND_SPRITES.haze);
    const skyEntry = manifest.sprites[this.skyKey]!;
    this.surfaceFrames = manifest.sprites[surface]!.frames.length;
    this.driftFrames = manifest.sprites[skyDrift]!.frames.length;
    this.peakInArt = skyEntry.anchor;
    this.artWidth = skyEntry.frameWidth;
    this.motion = surroundMotion(opts.theme);
    // The outer columns of the sky and haze pictures, as frames of their own (once per texture).
    for (const key of [this.skyKey, this.hazeKey]) {
      const tex = scene.textures.get(key);
      const e = manifest.sprites[key]!;
      if (!tex.has(LEFT_STRIP)) tex.add(LEFT_STRIP, 0, 0, 0, HORIZON.strip, e.frameHeight);
      if (!tex.has(RIGHT_STRIP)) tex.add(RIGHT_STRIP, 0, e.frameWidth - HORIZON.strip, 0, HORIZON.strip, e.frameHeight);
    }
    const far = scene.textures.getPixel(0, 0, this.skyKey, 0);
    this.skyFar = far && far.alpha > 0 ? far.color : null;
    this.near = scene.add.tileSprite(0, 0, 8, 8, surface, 0).setOrigin(0, 0).setDepth(BASE_DEPTH);
    this.skyCanvas = scene.add.renderTexture(0, 0, VIEW_WIDTH, VIEW_HEIGHT).setOrigin(0, 0).setDepth(BASE_DEPTH + 2);
    this.skyCanvas.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    this.drift = new Phaser.GameObjects.TileSprite(scene, 0, 0, VIEW_WIDTH, skyEntry.frameHeight, skyDrift, 0).setOrigin(0, 0);
    this.eraser = new Phaser.GameObjects.Graphics(scene);
    const extraId = theme ? `${SURROUND_SPRITES.skyExtra}@${theme}` : SURROUND_SPRITES.skyExtra;
    if (manifest.sprites[extraId]) {
      const e = manifest.sprites[extraId];
      this.extra = new Phaser.GameObjects.Image(scene, 0, 0, extraId, 0).setOrigin(e.anchor[0] / e.frameWidth, e.anchor[1] / e.frameHeight);
    } else this.extra = null;
    scene.events.on(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /** A walkable place draws its world onto a picture at (origin) scaled by `scale`; the surface and horizon follow that. */
  setMapping(origin: { x: number; y: number }, scale: number): void {
    this.origin = origin;
    this.scale = scale;
  }

  destroy(): void {
    this.scene.events.off(Phaser.Scenes.Events.PRE_RENDER, this.onPreRender);
    for (const o of [this.near, this.skyCanvas, this.drift, this.eraser, this.extra]) o?.destroy();
  }

  /**
   * Draw a sky-shaped picture (sky or haze) with its peak at (px, py) on the
   * sky canvas, made longer along both diagonals by repeating its outer strips.
   */
  private stampAlongHorizon(key: string, px: number, py: number): void {
    const rt = this.skyCanvas;
    const S = HORIZON.strip;
    const top = py - this.peakInArt[1];
    const left = px - this.peakInArt[0];
    const at = { originX: 0, originY: 0 };
    rt.stamp(key, 0, left, top, at);
    // Right: copies of the right-hand strip, each S across and S/2 down from the last.
    for (let k = 1; ; k++) {
      const x = left + this.artWidth - S + S * k;
      const y = top + (S / 2) * k;
      if (x >= VIEW_WIDTH || y >= VIEW_HEIGHT) break;
      if (x + S > 0) rt.stamp(key, RIGHT_STRIP, x, y, at);
    }
    // Left: the same with the left-hand strip.
    for (let k = 1; ; k++) {
      const x = left - S * k;
      const y = top + (S / 2) * k;
      if (x + S <= 0 || y >= VIEW_HEIGHT) break;
      if (x < VIEW_WIDTH) rt.stamp(key, LEFT_STRIP, x, y, at);
    }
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

    // The peak, in screen pixels: a point in the world, so it scrolls with the island (owner, 2026-11-29).
    const peakX = Math.round(((this.opts.peak.x + this.origin.x) * s - vx) / inv);
    const peakY = Math.round(((this.opts.peak.y + this.origin.y) * s - vy) / inv);

    // The sky, composed at screen size: far colour, sky, drifting layer and shooting star.
    const rt = this.skyCanvas;
    rt.clear();
    if (this.skyFar !== null) rt.fill(this.skyFar);
    this.stampAlongHorizon(this.skyKey, peakX, peakY);
    this.drift.setFrame(frame(this.driftFrames));
    this.drift.tilePositionX = Math.round(t * m.skyDrift - peakX);
    rt.draw(this.drift, 0, peakY - this.peakInArt[1]);
    if (this.extra && this.opts.animated) {
      // A shooting star (Starfall): one every few seconds, gliding down-right across the sky.
      const period = 7;
      const k = Math.floor(t / period);
      const p = (t % period) / 0.9;
      if (p < 1) {
        const x0 = 40 + ((k * 137) % (VIEW_WIDTH - 120));
        const sx0 = x0 + p * 60;
        this.extra.setAlpha(p < 0.8 ? 1 : (1 - p) * 5);
        // Stay well above the horizon under the star.
        rt.draw(this.extra, Math.round(sx0), Math.round(peakY + Math.abs(sx0 - peakX) / 2 - 12 + p * 6));
      }
    }
    // Cut away everything below the diamond's two edges (one row low: the haze's solid top row covers the seam)...
    const g = this.eraser.clear().fillStyle(0xffffff, 1);
    const line = (x: number) => peakY + Math.abs(x - peakX) / 2 + 1;
    const pts = [new Phaser.Math.Vector2(-1, line(-1))];
    if (peakX > -1 && peakX < VIEW_WIDTH + 1) pts.push(new Phaser.Math.Vector2(peakX, line(peakX)));
    pts.push(new Phaser.Math.Vector2(VIEW_WIDTH + 1, line(VIEW_WIDTH + 1)));
    pts.push(new Phaser.Math.Vector2(VIEW_WIDTH + 1, VIEW_HEIGHT + 1), new Phaser.Math.Vector2(-1, VIEW_HEIGHT + 1));
    g.fillPoints(pts, true);
    rt.erase(g);
    // ...then lay the haze along them, fading the surface into the sky.
    this.stampAlongHorizon(this.hazeKey, peakX, peakY);
    rt.render();
    rt.setPosition(vx, vy).setScale(inv);
  }
}
