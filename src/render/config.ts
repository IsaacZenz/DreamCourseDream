/** Internal resolution in pixels. Everything is drawn at this size, then scaled up. See DESIGN.md section 4. */
export const VIEW_WIDTH = 384;
export const VIEW_HEIGHT = 216;

/**
 * The largest whole-number scale that fits the window. Whole numbers keep every
 * game pixel the same size on screen, so the pixel art stays sharp. Never below 1.
 */
export function integerScale(windowWidth: number, windowHeight: number): number {
  return Math.max(1, Math.floor(Math.min(windowWidth / VIEW_WIDTH, windowHeight / VIEW_HEIGHT)));
}

/**
 * Option B (owner, 2026-11-28; docs/plans/milestone-9-light.md section 9):
 * the game draws on a canvas the size of the screen, and every camera scales
 * the art by a whole number (RENDER_SCALE), so every art pixel is still an
 * exact square while light and shadow are worked out per screen pixel.
 * `?light=a` in the address goes back to option A (a 384 x 216 canvas
 * stretched by the browser, with the flat light map), for comparing.
 */
export const LIGHT_B = typeof window === 'undefined' || new URLSearchParams(window.location.search).get('light') !== 'a';

/** How many screen pixels each art pixel covers (option B); 1 with option A. Changes when the window is resized. */
export let RENDER_SCALE = LIGHT_B && typeof window !== 'undefined' ? integerScale(window.innerWidth, window.innerHeight) : 1;

/** The window was resized: the new whole-number scale (option B). */
export function setRenderScale(scale: number): void {
  RENDER_SCALE = scale;
}

/** A camera scaled from the top left, so its scroll is the world point at the screen's top left, as with a 384 x 216 canvas. */
interface PixelCamera {
  setOrigin(x: number, y?: number): unknown;
  setZoom(z: number): unknown;
  useBounds: boolean;
}

/**
 * Set a scene's camera for option B: scaled from its top left by
 * `zoom` x RENDER_SCALE. `zoom` is the scene's own zoom (1 = the normal
 * view; the opening zoom and the overview use others). Phaser's own bounds
 * clamp assumes a camera scaled from its middle, so scenes keep their camera
 * inside the world themselves.
 */
export function pixelCamera(cam: PixelCamera, zoom = 1): void {
  cam.setOrigin(0, 0);
  cam.setZoom(zoom * RENDER_SCALE);
  cam.useBounds = false;
}

/**
 * Owner, 2026-11-29: smooth movement. Things at rest sit exactly on the art's
 * pixel grid (whole art pixels); things in motion, and the camera, move in
 * screen pixels (1 / RENDER_SCALE of an art pixel), so motion glides instead
 * of stepping. Art pixels stay the same size and shape either way.
 */
export function snapPx(v: number, moving = false): number {
  return moving ? Math.round(v * RENDER_SCALE) / RENDER_SCALE : Math.round(v);
}
