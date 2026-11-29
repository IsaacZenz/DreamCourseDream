/**
 * Placeholder art for the island surroundings (owner, 2026-11-29; sheet
 * docs/plans/island-surroundings.md): for each theme, the surface around the
 * island, the sky above the horizon, a drifting sky layer, the haze at the
 * horizon and the edge where the cliffs meet the surface.
 *
 * Plain drawing code, called by tools/make-placeholder-art.ts. Every picture
 * is deterministic (no random numbers), so running the art script twice gives
 * the same files. Colours live here, in the art tool, never in game code.
 *
 * The surface is a seamless 256 x 128 tile: every pattern below either wraps
 * round its edges (periodic noise) or runs along the isometric diagonals
 * ((x + 2y) and (x - 2y), which repeat every 256 pixels across and 128 down).
 */
import { Image, type RGBA } from './png.ts';

export const SURFACE_W = 256;
export const SURFACE_H = 128;
export const SURFACE_FRAMES = 4;
/** The sky, haze and cutout pictures: wide enough for the peak to move sideways, deep enough for the edges to reach the screen's sides. */
export const SKY_W = 512;
export const SKY_H = 176;
/** The drifting sky layer repeats across every this many pixels (the screen's width). */
export const DRIFT_W = 384;
export const SKY_FRAMES = 2;
/** How many rows under the horizon the haze reaches. */
const HAZE_ROWS = 14;
export const EDGE_W = 16;
export const EDGE_H = 16;
/** Where each edge frame's anchor sits: the start of the cliff's bottom line. */
export const EDGE_ANCHOR = { left: [0, 4] as const, right: [0, 12] as const };

type RGB = readonly [number, number, number];

function hex(h: string): RGB {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Round to 15-bit colour, like the 16-bit consoles. */
function c15(rgb: RGB, alpha = 255): RGBA {
  const q = (v: number) => {
    const five = Math.max(0, Math.min(31, Math.round(v / 8.226)));
    return (five << 3) | (five >> 2);
  };
  return [q(rgb[0]), q(rgb[1]), q(rgb[2]), Math.max(0, Math.min(255, Math.round(alpha)))];
}

const col = (h: string, alpha = 255) => c15(hex(h), alpha);

function mix(a: string, b: string, t: number): RGB {
  const p = hex(a);
  const q = hex(b);
  return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
}

function hash(x: number, y: number, salt = 0): number {
  let h = (x * 374761393 + y * 668265263 + salt * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const mod = (v: number, m: number) => ((v % m) + m) % m;

/** 4 x 4 ordered dither threshold, 0..1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x: number, y: number) => (BAYER[mod(y, 4) * 4 + mod(x, 4)]! + 0.5) / 16;

/** Pick one of `n` levels for a value 0..1, dithered so steps blend like 16-bit art. */
const level = (v: number, n: number, x: number, y: number) => Math.max(0, Math.min(n - 1, Math.floor(v * (n - 1) + bayer(x, y))));

/** Smooth value noise that wraps round a w x h picture (cell must divide both). */
function noise(x: number, y: number, w: number, h: number, cell: number, salt: number): number {
  const cw = w / cell;
  const ch = h / cell;
  const gx = x / cell;
  const gy = y / cell;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const s = (t: number) => t * t * (3 - 2 * t);
  const v = (i: number, j: number) => hash(mod(i, cw), mod(j, ch), salt);
  const a = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * s(fx);
  const b = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * s(fx);
  return a + (b - a) * s(fy);
}

/** Layered noise, 0..1, wrapping round the surface tile. */
function fbm(x: number, y: number, salt: number, cells: readonly number[] = [64, 32, 16, 8]): number {
  let sum = 0;
  let wsum = 0;
  cells.forEach((c, i) => {
    const wgt = 1 / (i + 1);
    sum += noise(mod(x, SURFACE_W), mod(y, SURFACE_H), SURFACE_W, SURFACE_H, c, salt + i * 17) * wgt;
    wsum += wgt;
  });
  return sum / wsum;
}

function setWrap(img: Image, x: number, y: number, c: RGBA): void {
  img.set(mod(x, img.width), mod(y, img.height), c);
}

function fill(img: Image, f: (x: number, y: number) => RGBA | null): void {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const c = f(x, y);
      if (c) img.set(x, y, c);
    }
  }
}

/** Lattice spots for scattered details: one per cell, at a hashed place, `count` cells across the tile. */
function spots(cellW: number, cellH: number, salt: number): { x: number; y: number; r: number }[] {
  const out: { x: number; y: number; r: number }[] = [];
  for (let j = 0; j < SURFACE_H / cellH; j++) {
    for (let i = 0; i < SURFACE_W / cellW; i++) {
      out.push({ x: i * cellW + Math.floor(hash(i, j, salt) * cellW), y: j * cellH + Math.floor(hash(i, j, salt + 1) * cellH), r: hash(i, j, salt + 2) });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Surfaces

/** Rolling sea (day and night): swell bands along the diagonal, noise, and wave crests that rise and fall. */
function drawSea(frame: number, p: { shades: string[]; crest: string; foam: string; glint?: string }): Image {
  const img = new Image(SURFACE_W, SURFACE_H);
  fill(img, (x, y) => {
    const swell = 0.5 + 0.5 * Math.sin((2 * Math.PI * ((x + 2 * y) / 64 + frame / SURFACE_FRAMES)));
    const n = fbm(x, y, 11);
    const v = 0.5 * swell + 0.5 * n;
    return col(p.shades[level(v, p.shades.length, x, y)]!);
  });
  // Crests: short strokes along the wave fronts (up-right), growing then fading over the frames.
  for (const s of spots(32, 16, 21)) {
    const stage = (frame + Math.floor(s.r * SURFACE_FRAMES)) % SURFACE_FRAMES;
    const len = [0, 4, 7, 4][stage]!;
    for (let i = 0; i < len; i++) {
      const x = s.x + i;
      const y = s.y - Math.floor(i / 2);
      setWrap(img, x, y, col(p.crest));
      if (stage === 2 && i > 1 && i < len - 1) setWrap(img, x, y - 1, col(p.foam));
    }
  }
  if (p.glint) {
    for (const s of spots(16, 16, 31)) if ((frame + Math.floor(s.r * 8)) % 4 === 0) setWrap(img, s.x, s.y, col(p.glint));
  }
  return img;
}

function drawBog(frame: number): Image {
  const img = new Image(SURFACE_W, SURFACE_H);
  const shades = ['#141a12', '#1a2216', '#202a1c', '#263222'];
  fill(img, (x, y) => col(shades[level(fbm(x, y, 41, [32, 8]), shades.length, x, y)]!));
  // Duckweed specks.
  fill(img, (x, y) => (hash(x, y, 43) < 0.02 ? col('#4a6a26') : null));
  // Lily pads: flat ovals with a notch.
  for (const s of spots(32, 32, 47)) {
    if (s.r < 0.25) continue;
    const bob = (frame + Math.floor(s.r * 4)) % 4 === 0 ? 1 : 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        if ((dx * dx) / 16 + (dy * dy) / 4 > 1.05) continue;
        if (dx > 0 && dx < 3 && dy === -1 + (dx > 1 ? 0 : 0) && dy < 0) continue;
        setWrap(img, s.x + dx, s.y + dy + bob, col(dy < 0 ? '#76a83e' : dy === 2 ? '#3c6022' : '#5a8a30'));
      }
    }
  }
  // Reed clumps: a few dark stems with seed heads.
  for (const s of spots(64, 32, 53)) {
    for (let k = 0; k < 4; k++) {
      const h = 4 + Math.floor(hash(s.x, k, 55) * 4);
      for (let i = 0; i < h; i++) setWrap(img, s.x + k * 2 - 3, s.y - i, col(i === h - 1 ? '#a08a48' : '#1e2812'));
    }
  }
  // Bubbles: a dot, a ring, a pop.
  for (const s of spots(32, 16, 61)) {
    const stage = (frame + Math.floor(s.r * SURFACE_FRAMES)) % SURFACE_FRAMES;
    const light = col('#8aa060');
    if (stage === 1) setWrap(img, s.x, s.y, light);
    if (stage === 2) for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) setWrap(img, s.x + dx, s.y + dy, light);
    if (stage === 3) for (const [dx, dy] of [[-2, 0], [2, 0], [0, -2]] as const) setWrap(img, s.x + dx, s.y + dy, col('#5e7440'));
  }
  return img;
}

function drawBrambles(frame: number): Image {
  const img = new Image(SURFACE_W, SURFACE_H);
  const base = ['#140c18', '#1c1220', '#241828'];
  fill(img, (x, y) => col(base[level(fbm(x, y, 71, [64, 32]), base.length, x, y)]!));
  // Vines: the contour lines of two noise fields, crossing into a tangle.
  for (const [salt, cell] of [[73, [32, 16]], [79, [16, 8]]] as const) {
    fill(img, (x, y) => {
      const n = fbm(x, y, salt, cell);
      const d = Math.abs(n - 0.5);
      if (d < 0.014) return col('#4a3648');
      if (d < 0.026) return col(fbm(x, y - 1, salt, cell) > n ? '#30223a' : '#3a2a40');
      return null;
    });
  }
  // Thorns: pale points sticking up from the vines.
  fill(img, (x, y) => {
    const n = fbm(x, y + 1, 73, [32, 16]);
    return Math.abs(n - 0.5) < 0.014 && hash(x, y, 83) < 0.09 ? col('#907888') : null;
  });
  // Dark leaves that sway a pixel.
  for (const s of spots(16, 16, 89)) {
    if (s.r < 0.4) continue;
    const sway = (frame + Math.floor(s.r * 4)) % 4 < 2 ? 0 : 1;
    const leaf: [number, number, string][] = [[0, 0, '#2c4a2e'], [1, 0, '#2c4a2e'], [2, -1, '#2c4a2e'], [1, -1, '#406a3a'], [0, 1, '#1c3020'], [1, 1, '#1c3020']];
    for (const [dx, dy, c] of leaf) setWrap(img, s.x + dx + (dy < 0 ? sway : 0), s.y + dy, col(c));
  }
  return img;
}

function drawCloudSea(frame: number): Image {
  const img = new Image(SURFACE_W, SURFACE_H);
  const gap = ['#0c0620', '#120a2a'];
  const body = ['#5a4888', '#7a62a8', '#a890d0', '#d0c0ee'];
  fill(img, (x, y) => {
    const n = fbm(x, y, 101, [64, 32, 16, 8]);
    if (n < 0.47) {
      // Gaps: deep night far below, with faint twinkling stars.
      if (hash(x, y, 103) < 0.012 && (frame + Math.floor(hash(x, y, 107) * 4)) % 4 !== 0) return col('#a8a0d8');
      return col(gap[level((0.47 - n) * 6, gap.length, x, y)]!);
    }
    // Lit from above: brighter where the cloud rises towards the top.
    const above = fbm(x, y - 3, 101, [64, 32, 16, 8]);
    const v = Math.min(1, (n - 0.47) * 3 + (n - above) * 6 + 0.25);
    return col(body[level(v, body.length, x, y)]!);
  });
  return img;
}

function drawCaveLake(frame: number): Image {
  const img = new Image(SURFACE_W, SURFACE_H);
  const shades = ['#06080c', '#0a0e14', '#0e141c'];
  fill(img, (x, y) => {
    const ripple = 0.5 + 0.5 * Math.sin(2 * Math.PI * ((x - 2 * y) / 128 + frame / SURFACE_FRAMES));
    return col(shades[level(0.6 * fbm(x, y, 121, [32, 16]) + 0.4 * ripple * 0.6, shades.length, x, y)]!);
  });
  for (const s of spots(16, 16, 127)) {
    const stage = (frame + Math.floor(s.r * SURFACE_FRAMES)) % SURFACE_FRAMES;
    if (stage === 0) continue;
    setWrap(img, s.x, s.y, col(stage === 2 ? '#a0f0e8' : '#3a9a98'));
    if (stage === 2) for (const [dx, dy] of [[-1, 0], [1, 0]] as const) setWrap(img, s.x + dx, s.y + dy, col('#1e5a5a'));
  }
  return img;
}

function drawFog(frame: number): Image {
  const img = new Image(SURFACE_W, SURFACE_H);
  const shades = ['#2a2436', '#3a3448', '#4a445a', '#5e5870', '#77708a'];
  fill(img, (x, y) => {
    const a = fbm(x + frame * 4, y, 131, [32, 16]);
    const b = fbm(x - frame * 4, y + frame * 2, 137, [16, 8]);
    return col(shades[level(0.6 * a + 0.4 * b, shades.length, x, y)]!);
  });
  return img;
}

export const SURFACES: Record<string, (frame: number) => Image> = {
  day: (f) => drawSea(f, { shades: ['#1c4890', '#225aa8', '#2a6cbc', '#3880cc'], crest: '#8cc0ec', foam: '#f0f8ff' }),
  night: (f) => drawSea(f, { shades: ['#060c22', '#0a1430', '#0f1c40', '#16264e'], crest: '#2e4a80', foam: '#6a88c0', glint: '#e8f0ff' }),
  bog: drawBog,
  thornwood: drawBrambles,
  starfall: drawCloudSea,
  underground: drawCaveLake,
  spooky: drawFog,
};

// ---------------------------------------------------------------------------
// Skies (owner, 2026-11-29: an isometric horizon). The surface is one giant
// isometric diamond and we see its far corner: two lines along the isometric
// diagonals (2 across for 1 down) meeting in a peak. The sky picture is
// see-through below those lines; its colour goes from the horizon colour along
// the lines up to the top colour further away from them.

interface SkyLook {
  /** Colours from far above the horizon down to the horizon itself (the last stop; the haze fades the surface into it). */
  stops: string[];
  disc?: { x: number; y: number; r: number; color: string; glow?: string; crescent?: boolean; craters?: string };
}

const SKIES: Record<string, SkyLook> = {
  day: { stops: ['#3070c8', '#5a98dc', '#9cccf0', '#cfe8f8'], disc: { x: 380, y: 30, r: 6, color: '#fff8d8', glow: '#f8f0b0' } },
  bog: { stops: ['#4a5848', '#6a7860', '#94a080', '#b4bc9c'], disc: { x: 140, y: 40, r: 8, color: '#d8dcb8', glow: '#bcc49c' } },
  thornwood: { stops: ['#20122e', '#4a1e44', '#8a3448', '#d0684c'], disc: { x: 360, y: 62, r: 9, color: '#f0a060', glow: '#e07a50' } },
  starfall: { stops: ['#080314', '#140a2a', '#24143e', '#3c2462'], disc: { x: 370, y: 28, r: 10, color: '#f0e8ff', craters: '#c8bce0', glow: '#5a4488' } },
  night: { stops: ['#03041a', '#070c28', '#0e1638', '#1a2450'], disc: { x: 130, y: 28, r: 6, color: '#f0f0d8', crescent: true } },
  underground: { stops: ['#1a140e', '#120e0a', '#0a0806', '#080605'] },
  spooky: { stops: ['#1c1426', '#30243e', '#4c3e5a', '#6a5a7a'], disc: { x: 320, y: 28, r: 11, color: '#e8e4d0', craters: '#c8c4b0' } },
};

/** The horizon colour of a theme's sky, for the haze. */
export const skyHorizon = (theme: string) => (SKIES[theme] ?? SKIES['day']!).stops.at(-1)!;

/** The peak of the diamond in the sky, haze and cutout pictures (their anchor). */
export const PEAK = [256, 16] as const;
/** The first row below the horizon in column x: the diamond's two far edges. */
export const horizonRow = (x: number) => PEAK[1] + Math.floor(Math.abs(x + 0.5 - PEAK[0]) / 2);
/** How far above the horizon the sky reaches its top colour. */
const SKY_FADE = 110;

function gradient(stops: string[], t: number): RGB {
  const s = Math.min(stops.length - 1.0001, t * (stops.length - 1));
  const i = Math.floor(s);
  return mix(stops[i]!, stops[i + 1]!, s - i);
}

export function drawSky(theme: string): Image {
  const look = SKIES[theme] ?? SKIES['day']!;
  const img = new Image(SKY_W, SKY_H);
  // Banded like a 16-bit sky: 8 bands following the diamond's edges, dithered at each step.
  fill(img, (x, y) => {
    const d = horizonRow(x) - y;
    if (d <= 0) return null;
    const t = 1 - Math.min(1, d / SKY_FADE);
    const band = Math.min(7, Math.floor(t * 8 + bayer(x, y) - 0.5));
    return c15(gradient(look.stops, Math.max(0, band) / 7));
  });
  const d = look.disc;
  if (d) {
    for (let y = -d.r - 3; y <= d.r + 3; y++) {
      for (let x = -d.r - 3; x <= d.r + 3; x++) {
        const r = Math.hypot(x, y);
        const px = d.x + x;
        const py = d.y + y;
        if (py < 0 || py >= horizonRow(px)) continue;
        if (r <= d.r) {
          if (d.crescent && Math.hypot(x + 3, y - 1) <= d.r) continue;
          const crater = d.craters && hash(Math.floor((x + 20) / 3), Math.floor((y + 20) / 3), 151) < 0.25 && r < d.r - 1;
          img.set(px, py, col(crater ? d.craters! : d.color));
        } else if (d.glow && r <= d.r + 3 && bayer(px, py) < (d.r + 3 - r) / 3) img.set(px, py, col(d.glow));
      }
    }
  }
  if (theme === 'underground') {
    // A cave roof: stalactites hanging from dark rock.
    for (let x = 0; x < SKY_W; x++) {
      const k = Math.floor(x / 6);
      const long = hash(k, 0, 161);
      const tip = 8 + Math.floor((long < 0.3 ? 30 : 10) * hash(k, 1, 163));
      const half = 3 - Math.abs((x % 6) - 2.5);
      const len = Math.max(8, Math.floor(tip * (half / 3)));
      for (let y = 0; y < Math.min(horizonRow(x), len + 2); y++) img.set(x, y, col(y < 9 ? '#2a2016' : x % 6 === 1 ? '#4a3c2c' : '#2e241a'));
    }
  }
  return img;
}

/** Solid below the diamond's edges: the game cuts the drifting clouds off with it. */
export function drawCutout(): Image {
  const img = new Image(SKY_W, SKY_H);
  fill(img, (x, y) => (y >= horizonRow(x) ? [255, 255, 255, 255] : null));
  return img;
}

/** The layer over the sky that drifts: clouds, haze streaks, birds, stars. Frame 1 twinkles or flaps. Repeats across. */
export function drawSkyDrift(theme: string, frame: number): Image {
  const img = new Image(DRIFT_W, SKY_H);
  const puff = (cx: number, cy: number, w: number, h: number, light: string, shade: string, alpha = 255) => {
    for (let y = -h; y <= 1; y++) {
      for (let x = -w; x <= w; x++) {
        const bump = Math.sin((x / w) * Math.PI * 1.5 + cx) * 1.5;
        if ((x * x) / (w * w) + (y * y) / (h * h) > 1 + bump * 0.08) continue;
        const px = mod(cx + x, DRIFT_W);
        const py = cy + y;
        if (py >= 0 && py < SKY_H) img.set(px, py, col(y >= 0 ? shade : light, alpha));
      }
    }
  };
  const stars = (density: number, color: string) => {
    fill(img, (x, y) => {
      if (y < 8 || hash(x, y, 171) > density) return null;
      const on = (frame + Math.floor(hash(x, y, 173) * 2)) % 2 === 0 || hash(x, y, 177) < 0.5;
      return on ? col(color, Math.max(90, 255 - y * 2)) : null;
    });
  };
  if (theme === 'day') {
    for (let k = 0; k < 6; k++) puff(20 + k * 64 + Math.floor(hash(k, 0, 181) * 30), 22 + Math.floor(hash(k, 1, 181) * 50), 10 + Math.floor(hash(k, 2, 181) * 8), 4, '#ffffff', '#d8e8f4');
  } else if (theme === 'bog' || theme === 'spooky') {
    for (let k = 0; k < 10; k++) {
      const y = 16 + Math.floor(hash(k, 1, 191) * 70);
      const x0 = Math.floor(hash(k, 0, 191) * DRIFT_W);
      const len = 30 + Math.floor(hash(k, 2, 191) * 50);
      for (let i = 0; i < len; i++) {
        if (bayer(x0 + i, y) > 0.7) continue;
        img.set(mod(x0 + i, DRIFT_W), y, col(theme === 'bog' ? '#c8d0b4' : '#241c30', 150));
        if (i > 4 && i < len - 4 && bayer(x0 + i, y + 1) < 0.4) img.set(mod(x0 + i, DRIFT_W), y + 1, col(theme === 'bog' ? '#c8d0b4' : '#241c30', 110));
      }
    }
  } else if (theme === 'thornwood') {
    // Birds far off: small "v" shapes, wings up then down.
    for (let k = 0; k < 5; k++) {
      const x = 30 + k * 76 + Math.floor(hash(k, 0, 201) * 40);
      const y = 18 + Math.floor(hash(k, 1, 201) * 40);
      const up = (frame + k) % 2 === 0;
      for (const [dx, dy] of up ? [[-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1]] : [[-2, 1], [-1, 0], [0, 0], [1, 0], [2, 1]]) img.set(x + dx!, y + dy!, col('#140a1a'));
    }
  } else if (theme === 'starfall') stars(0.03, '#f0e8ff');
  else if (theme === 'night') stars(0.02, '#e0e8ff');
  else if (theme === 'underground') {
    // Glow-worms on the cave roof.
    fill(img, (x, y) => (y > 8 && y < 30 && hash(x, y, 211) < 0.01 && (frame + Math.floor(hash(x, y, 213) * 2)) % 2 === 0 ? col('#60e0d0') : null));
  }
  return img;
}

/** The haze: a band under the diamond's edges in the sky's horizon colour, solid at the line and fading out downwards. */
export function drawHaze(theme: string): Image {
  const img = new Image(SKY_W, SKY_H);
  const c = hex(skyHorizon(theme));
  fill(img, (x, y) => {
    const k = y - horizonRow(x);
    return k >= 0 && k < HAZE_ROWS ? c15(c, 255 * (1 - k / HAZE_ROWS) ** 1.6) : null;
  });
  return img;
}

/** A shooting star (Starfall): a short bright streak, gliding across the sky now and then. */
export function drawShootingStar(): Image {
  const img = new Image(16, 6);
  for (let i = 0; i < 14; i++) img.set(i, 1 + Math.floor(i / 3), col('#fff8ff', 40 + i * 15));
  img.set(14, 5, col('#ffffff'));
  img.set(15, 5, col('#ffffff'));
  return img;
}

// ---------------------------------------------------------------------------
// The edge: where a cliff's bottom line meets the surface.

interface EdgeLook {
  /** Colours from the line outwards (row 0 is the line itself, then below it). */
  band: string[];
  alpha?: number;
  /** Things rising up the cliff from the line: colour, how often, how tall. */
  rise?: { color: string; tip?: string; chance: number; max: number };
}

const EDGES: Record<string, EdgeLook> = {
  day: { band: ['#f0f8ff', '#c0e0f8', '#7ab0e4'], rise: { color: '#f0f8ff', chance: 0.25, max: 1 } },
  night: { band: ['#7890c0', '#40588c', '#22386a'] },
  bog: { band: ['#4a3a22', '#5e4a2c', '#3a3020'], rise: { color: '#1e2812', tip: '#a08a48', chance: 0.18, max: 5 } },
  thornwood: { band: ['#3a2a3e', '#2a1c30', '#46344a'], rise: { color: '#46344a', tip: '#b098a8', chance: 0.3, max: 6 } },
  starfall: { band: ['#e0d4f4', '#b8a4e0', '#8a74c0'], alpha: 220, rise: { color: '#d0c0ee', chance: 0.12, max: 2 } },
  underground: { band: ['#1e2a30', '#141c22', '#0e141a'], rise: { color: '#2a3a40', tip: '#80c0c0', chance: 0.12, max: 2 } },
  spooky: { band: ['#8a8098', '#6a627a', '#4e4860'], alpha: 180, rise: { color: '#8a8098', chance: 0.4, max: 4 } },
};

/**
 * One edge frame. `side` left: the cliff's bottom line runs down-right from the
 * anchor (0, 4) to (16, 12); right: up-right from (0, 12) to (16, 4). The band
 * lies on the surface just in front of the line; the rising bits climb the cliff.
 */
export function drawEdge(theme: string, side: 'left' | 'right', frame: number): Image {
  const look = EDGES[theme] ?? EDGES['day']!;
  const img = new Image(EDGE_W, EDGE_H);
  const alpha = look.alpha ?? 255;
  for (let x = 0; x < EDGE_W; x++) {
    const lineY = side === 'left' ? 4 + Math.floor(x / 2) : 12 - Math.ceil(x / 2);
    // The band laps in and out: one pixel wider on alternate frames, at different places.
    const lap = (hash(x >> 2, frame, side === 'left' ? 221 : 223) < 0.5 ? 1 : 0) + (frame % 2);
    const depth = Math.min(look.band.length, 2 + lap);
    // Start one row up, lapping onto the cliff's bottom row, so no gap shows when the view is scaled.
    for (let i = -1; i < depth; i++) img.set(x, lineY + i, col(look.band[Math.max(0, i)]!, alpha));
    const r = look.rise;
    if (r && hash(x, frame >> 1, 227) < r.chance) {
      const h = 1 + Math.floor(hash(x, 1, 229) * r.max);
      const sway = frame % 2 === 1 && h > 2 ? 1 : 0;
      for (let k = 1; k <= h; k++) {
        const px = x + (k === h ? sway : 0);
        if (px < EDGE_W && lineY - k >= 0) img.set(px, lineY - k, col(k === h && r.tip ? r.tip : r.color, alpha));
      }
    }
  }
  return img;
}

export const SURROUND_THEMES = ['day', 'bog', 'thornwood', 'starfall', 'night', 'underground', 'spooky'] as const;
