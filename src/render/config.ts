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
 * Round 9L option B prototype (owner, 2026-11-28): `?light=b` in the address
 * draws the game on a canvas the size of the screen, with the art scaled up by
 * a whole number (so every art pixel is still an exact square), and light and
 * shadow worked out per screen pixel by a shader. Off by default; a build made
 * with VITE_LIGHT_B=1 has it on (for a test build, whose address can't carry `?light=b`).
 */
export const LIGHT_B =
  typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('light') === 'b' || import.meta.env?.VITE_LIGHT_B === '1');

/** How many screen pixels each art pixel covers when the canvas is screen-sized (option B); 1 otherwise. */
export const RENDER_SCALE = LIGHT_B ? integerScale(window.innerWidth, window.innerHeight) : 1;
