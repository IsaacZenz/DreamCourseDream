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
/**
 * The sky and haze pictures. The game makes them longer along the diagonals by
 * repeating HORIZON.strip columns from each side, so those outer columns hold
 * only the plain bands (no sun or moon).
 */
export const SKY_W = 512;
export const SKY_H = 176;
/** The drifting sky layer repeats across every this many pixels (the screen's width). */
export const DRIFT_W = 384;
export const SKY_FRAMES = 2;
/** How many rows under the horizon the haze reaches. */
const HAZE_ROWS = 14;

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

// ---------------------------------------------------------------------------
// Thick, shaded vines (owner, 2026-11-29: "giant brambles all tangled up with
// depth"). A vine is a smooth curve painted as a tube: lit along its upper
// side, dark along its lower side, with a one-pixel outline, a drop shadow
// on whatever is under it, bark speckles and thorns. Vines are drawn in layers
// from deep to near, so the near ones pass over the deep ones.

interface VineLook {
  /** Outline, dark, mid, light, highlight. */
  shades: [string, string, string, string, string];
  thorn: string;
  thornTip: string;
}

/** Points along a curve, about half a pixel apart, with the unit normal pointing up the screen. */
type CurvePoint = { x: number; y: number; nx: number; ny: number; s: number };

function curvePoints(f: (t: number) => [number, number]): CurvePoint[] {
  const out: CurvePoint[] = [];
  let [px, py] = f(0);
  let s = 0;
  const n = 2400;
  for (let i = 0; i <= n; i++) {
    const [x, y] = f(i / n);
    const dx = x - px;
    const dy = y - py;
    const len = Math.hypot(dx, dy);
    if (i > 0 && len < 0.45) continue;
    s += len;
    // Normal perpendicular to the direction, turned to face up the screen (the lit side).
    let nx = len ? -dy / len : 0;
    let ny = len ? dx / len : -1;
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    out.push({ x, y, nx, ny, s });
    px = x;
    py = y;
  }
  return out;
}

/**
 * Paint one vine onto `img`. `wrap`: the picture repeats (the surface tile),
 * so coordinates wrap round its edges; otherwise they are clipped.
 */
function paintVine(img: Image, pts: CurvePoint[], r: number, look: VineLook, opts: { wrap: boolean; salt: number; shadow?: boolean; thorns?: number }): void {
  const W = img.width;
  const H = img.height;
  const put = (x: number, y: number) => {
    if (opts.wrap) return { x: mod(x, W), y: mod(y, H) };
    return x >= 0 && x < W && y >= 0 && y < H ? { x, y } : null;
  };
  // For each pixel near the vine: its distance from the centre line and how far up (towards the light) it is.
  const near = new Map<number, { d: number; up: number; s: number }>();
  const reach = Math.ceil(r + 1);
  for (const p of pts) {
    for (let oy = -reach; oy <= reach; oy++) {
      for (let ox = -reach; ox <= reach; ox++) {
        const x = Math.floor(p.x) + ox;
        const y = Math.floor(p.y) + oy;
        const dx = x + 0.5 - p.x;
        const dy = y + 0.5 - p.y;
        const d = Math.hypot(dx, dy);
        if (d > r + 1) continue;
        const q = put(x, y);
        if (!q) continue;
        const key = q.y * W + q.x;
        const old = near.get(key);
        if (!old || d < old.d) near.set(key, { d, up: (dx * p.nx + dy * p.ny) / Math.max(r, 1), s: p.s });
      }
    }
  }
  // Drop shadow: darken what is under the vine, down and to the right.
  if (opts.shadow !== false) {
    for (const key of near.keys()) {
      const x = key % W;
      const y = Math.floor(key / W);
      const q = put(x + 2, y + 3);
      if (!q || near.has(q.y * W + q.x)) continue;
      const [cr, cg, cb] = img.get(q.x, q.y);
      img.set(q.x, q.y, c15([cr * 0.45, cg * 0.45, cb * 0.5]));
    }
  }
  for (const [key, v] of near) {
    const x = key % W;
    const y = Math.floor(key / W);
    let shade: number;
    if (v.d > r) shade = 0;
    else {
      // Lit from above: up = 1 on the top edge, -1 on the bottom edge.
      const lightness = 0.5 + 0.5 * v.up * Math.min(1, v.d / r) + (bayer(x, y) - 0.5) * 0.3;
      shade = 1 + Math.max(0, Math.min(3, Math.floor(lightness * 4)));
      // Bark: darker flecks along the vine.
      if (shade > 1 && hash(Math.floor(v.s / 2), Math.round(v.up * 2), opts.salt) < 0.18) shade -= 1;
    }
    img.set(x, y, col(look.shades[shade]!));
  }
  // Thorns: little hooked points standing out from the vine.
  const every = opts.thorns ?? 0;
  if (every > 0) {
    let next = hash(opts.salt, 1, 301) * every;
    for (const p of pts) {
      if (p.s < next) continue;
      next = p.s + every * (0.6 + 0.8 * hash(Math.floor(p.s), opts.salt, 303));
      const side = hash(Math.floor(p.s), opts.salt, 307) < 0.6 ? 1 : -1;
      const len = 2 + Math.floor(hash(Math.floor(p.s), opts.salt, 311) * 3);
      for (let k = 1; k <= len; k++) {
        const x = Math.floor(p.x + p.nx * side * (r + k) + (k > 1 ? 0.6 * k * (side > 0 ? 1 : -1) * 0.3 : 0));
        const y = Math.floor(p.y + p.ny * side * (r + k));
        const q = put(x, y);
        if (q) img.set(q.x, q.y, col(k === len ? look.thornTip : look.thorn));
      }
    }
  }
}

/** The three depths of bramble: far down and dark, middle, and the near tangle on top. */
const BRAMBLE_LAYERS: VineLook[] = [
  { shades: ['#06030a', '#140c1a', '#1e1424', '#281c30', '#32243a'], thorn: '#3a2c40', thornTip: '#4a3a50' },
  { shades: ['#08040c', '#1e1226', '#2e1e38', '#42304c', '#584262'], thorn: '#5a4662', thornTip: '#76607c' },
  { shades: ['#0a050e', '#2a1832', '#422a4a', '#5e4266', '#7e5e84'], thorn: '#8a7090', thornTip: '#b8a0bc' },
];

/** One bramble vine that wraps round the surface tile: crossing it kx times across and ky times down, wobbling on the way. */
function brambleCurve(salt: number, sway: number): (t: number) => [number, number] {
  const dirs: [number, number][] = [[1, 0], [1, 0], [0, 1], [1, 1], [1, -1], [2, 1]];
  const [kx, ky] = dirs[Math.floor(hash(salt, 0, 401) * dirs.length)]!;
  const x0 = hash(salt, 1, 401) * SURFACE_W;
  const y0 = hash(salt, 2, 401) * SURFACE_H;
  const waves = [1, 2, 3].map((i) => ({ i: i + Math.floor(hash(salt, i, 409) * 2), a: (6 + hash(salt, i, 419) * 22) / i, p: hash(salt, i, 421) * Math.PI * 2 }));
  const wob = (t: number) => waves.reduce((v, w, j) => v + w.a * Math.sin(2 * Math.PI * w.i * t + w.p + (j === 0 ? sway : 0)), 0);
  const wob2 = (t: number) => waves.reduce((v, w) => v + w.a * 0.6 * Math.cos(2 * Math.PI * w.i * t + w.p * 1.7), 0);
  return (t) => [x0 + SURFACE_W * kx * t + (ky ? wob(t) : wob2(t) * 0.4), y0 + SURFACE_H * ky * t + (kx ? wob(t) * (ky ? 0.5 : 1) : wob2(t) * 0.4)];
}

function drawBrambles(frame: number): Image {
  const img = new Image(SURFACE_W, SURFACE_H);
  // The deep dark between the vines.
  const base = ['#040206', '#07040a', '#0b060e'];
  fill(img, (x, y) => col(base[level(fbm(x, y, 71, [64, 32]), base.length, x, y)]!));
  // A slow sway of the near vines only (about a pixel), so the tangle shifts without crawling.
  const sway = 0.05 * Math.sin((2 * Math.PI * frame) / SURFACE_FRAMES);
  const counts = [9, 7, 5];
  const radii = [2.5, 3.5, 4.5];
  BRAMBLE_LAYERS.forEach((look, layer) => {
    for (let i = 0; i < counts[layer]!; i++) {
      const salt = 500 + layer * 50 + i;
      const r = radii[layer]! + hash(salt, 3, 431) * 1.5;
      const pts = curvePoints(brambleCurve(salt, layer === 2 ? sway : 0));
      paintVine(img, pts, r, look, { wrap: true, salt, thorns: layer === 0 ? 0 : 22 - layer * 6 });
    }
  });
  // A few dark leaves on the near tangle.
  for (const s of spots(32, 32, 89)) {
    if (s.r < 0.5) continue;
    const c = img.get(s.x, s.y);
    if (c[0] + c[1] + c[2] < 120) continue;
    const leaf: [number, number, string][] = [[0, 0, '#1e3a24'], [1, 0, '#2c4a2e'], [2, -1, '#2c4a2e'], [1, -1, '#406a3a'], [3, -2, '#406a3a'], [0, 1, '#142418'], [1, 1, '#142418']];
    for (const [dx, dy, c2] of leaf) setWrap(img, s.x + dx, s.y + dy, col(c2));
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

/** The peak of the diamond in the sky and haze pictures (their anchor). */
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

/** `withDisc` false leaves out the sun or moon (the tests use it to check the plain bands repeat). */
export function drawSky(theme: string, withDisc = true): Image {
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
  const d = withDisc ? look.disc : undefined;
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
    // A cave roof: stalactites hanging from dark rock (here, not in the sky picture, so it stays a flat roof
    // when the game repeats the sky along the diagonals; repeats every DRIFT_W across).
    for (let x = 0; x < DRIFT_W; x++) {
      const k = Math.floor(x / 6);
      const long = hash(k, 0, 161);
      const tip = 8 + Math.floor((long < 0.3 ? 30 : 10) * hash(k, 1, 163));
      const half = 3 - Math.abs((x % 6) - 2.5);
      const len = Math.max(8, Math.floor(tip * (half / 3)));
      for (let y = 0; y < len + 2; y++) img.set(x, y, col(y < 9 ? '#2a2016' : x % 6 === 1 ? '#4a3c2c' : '#2e241a'));
    }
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
// The edge: where a cliff's bottom line meets the surface (owner, 2026-11-29:
// not a clean line; the surface climbs and tangles into the bottom of the
// cliff, unevenly). Each side has EDGE_VARIANTS different frames, picked per
// tile, each with a second frame for the animation ("left-2", "left-2~1").
//
// Both sides share one anchor, the start of the cliff's bottom line: a left
// edge's line runs down-right from it (2 across for 1 down), a right edge's
// line runs up-right. Every variant starts and ends at the same low height,
// so neighbouring edges join whichever variants they are.

export { EDGE_VARIANTS } from '../src/content/surroundings.ts';
export const EDGE_W = 48;
export const EDGE_H = 56;
/**
 * The start of the cliff's bottom line in each frame. The edge's own stretch of
 * line runs from here 16 pixels across; the 16 pixels either side overlap the
 * neighbouring edges, so their mounds and vines weave into one another.
 */
export const EDGE_ANCHOR = [16, 34] as const;

/** The first row at or below the cliff's bottom line (extended both ways) in column x. */
const edgeLine = (side: 'left' | 'right', x: number) => EDGE_ANCHOR[1] + (side === 'left' ? 1 : -1) * Math.floor((x + 0.5 - EDGE_ANCHOR[0]) / 2);

/** Mounds along the line: foam, mud, cloud or fog puffs. */
interface PuffLook {
  /** Shadow, body, light, highlight. */
  shades: [string, string, string, string];
  alpha?: number;
  /** Puff radius range. */
  r: [number, number];
  /** Extras: tall stems (reeds), droplets above (spray), glints (wet rock). */
  stems?: { color: string; tip: string; tall: [number, number] };
  spray?: string;
  glint?: string;
  /** Puffs breathe in and out a pixel between the two frames. */
  breathe?: boolean;
}

const PUFFS: Record<string, PuffLook> = {
  day: { shades: ['#5a9ad8', '#a8d4f4', '#e0f0fc', '#ffffff'], r: [2, 6], spray: '#f0f8ff', breathe: true },
  night: { shades: ['#22386a', '#40588c', '#6a84b8', '#90a8d8'], r: [2, 5], breathe: true },
  bog: { shades: ['#2a2014', '#3e3020', '#56442c', '#6a5636'], r: [2, 5], stems: { color: '#1e2812', tip: '#a08a48', tall: [6, 16] } },
  starfall: { shades: ['#6a54a0', '#a890d0', '#d0c0ee', '#f4ecff'], alpha: 235, r: [3, 8], breathe: true },
  underground: { shades: ['#0e141a', '#1a242a', '#28343a', '#3a4a50'], r: [2, 6], glint: '#80c0c0' },
  spooky: { shades: ['#3e3850', '#5a5470', '#7a7490', '#9a94ac'], alpha: 190, r: [3, 8], breathe: true },
};

/** Where things may sit along the line: the edge's own stretch, reaching a little into each neighbour's. */
const SPAN: [number, number] = [8, 40];

function drawPuffEdge(look: PuffLook, side: 'left' | 'right', variant: number, frame: number): Image {
  const img = new Image(EDGE_W, EDGE_H);
  const alpha = look.alpha ?? 255;
  const salt = (side === 'left' ? 600 : 700) + variant * 13;
  // A band along the edge's own stretch (its first row and a few below), so the edge is never thin.
  for (let x = EDGE_ANCHOR[0]; x < EDGE_ANCHOR[0] + 16; x++) {
    const l = edgeLine(side, x);
    for (let y = l - 2; y <= l + 3; y++) img.set(x, y, col(look.shades[y <= l - 1 ? 2 : 1]!, alpha));
  }
  // Mounds of different sizes climbing the cliff, some reaching into the neighbours.
  const count = 3 + Math.floor(hash(variant, 0, salt) * 3);
  for (let k = 0; k < count; k++) {
    const cx = SPAN[0] + Math.floor(((k + hash(variant, k, salt + 1)) / count) * (SPAN[1] - SPAN[0]));
    let r = look.r[0] + Math.floor(hash(variant, k, salt + 2) * (look.r[1] - look.r[0] + 1));
    if (look.breathe && (frame + k) % 2 === 1) r += 1;
    const cy = edgeLine(side, cx) + Math.floor(r * 0.3);
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = Math.max(0, cx - r); x <= Math.min(EDGE_W - 1, cx + r); x++) {
        const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        if (d > r) continue;
        const up = (cy - (y + 0.5)) / r;
        const shade = d > r - 1 && up < -0.2 ? 0 : up > 0.55 ? 3 : up > 0.05 ? 2 : 1;
        img.set(x, y, col(look.shades[shade]!, alpha));
      }
    }
  }
  if (look.stems) {
    for (let k = 0; k < 5; k++) {
      const x = SPAN[0] + Math.floor(hash(variant, k, salt + 5) * (SPAN[1] - SPAN[0]));
      const tall = look.stems.tall[0] + Math.floor(hash(variant, k, salt + 6) * (look.stems.tall[1] - look.stems.tall[0]));
      const l = edgeLine(side, x);
      for (let i = 1; i <= tall; i++) {
        const sway = frame === 1 && i > tall - 3 ? 1 : 0;
        img.set(x + sway, l - i, col(i >= tall - 1 ? look.stems.tip : look.stems.color));
      }
    }
  }
  if (look.spray) {
    for (let k = 0; k < 5; k++) {
      if (hash(variant, k + frame * 7, salt + 8) < 0.4) continue;
      const x = SPAN[0] + Math.floor(hash(variant, k + frame * 7, salt + 9) * (SPAN[1] - SPAN[0]));
      img.set(x, edgeLine(side, x) - 7 - Math.floor(hash(variant, k, salt + 10) * 6), col(look.spray));
    }
  }
  if (look.glint) {
    for (let k = 0; k < 3; k++) {
      if ((frame + k) % 2) continue;
      const x = SPAN[0] + Math.floor(hash(variant, k, salt + 11) * (SPAN[1] - SPAN[0]));
      img.set(x, edgeLine(side, x) - 2, col(look.glint));
    }
  }
  return img;
}

/**
 * Thornwood: the bramble sea climbing the cliff. Thick vines lie tangled along
 * the base, and loops and arches of vine climb the cliff and curl back down,
 * reaching into the neighbouring edges so the whole base is one tangle.
 */
function drawBrambleEdge(side: 'left' | 'right', variant: number, frame: number): Image {
  const img = new Image(EDGE_W, EDGE_H);
  const salt = (side === 'left' ? 800 : 900) + variant * 17;
  const along = (x: number, lift: number) => edgeLine(side, x) - lift;
  // Two thick vines lying along the base, wobbling, the deeper one first.
  for (let k = 0; k < 2; k++) {
    const layer = k === 0 ? 1 : 2;
    const x0 = 2 + Math.floor(hash(variant, k, salt + 1) * 8);
    const x1 = EDGE_W - 3 - Math.floor(hash(variant, k, salt + 2) * 8);
    const ph = hash(variant, k, salt + 3) * Math.PI * 2;
    const pts = curvePoints((t) => {
      const x = x0 + (x1 - x0) * t;
      return [x, along(x, 1 + k * 2 + 2 * Math.sin(ph + t * 7))];
    });
    paintVine(img, pts, k === 0 ? 2.4 : 2.8, BRAMBLE_LAYERS[layer]!, { wrap: false, salt: salt + k, thorns: 7, shadow: false });
  }
  // Loops and arches climbing the cliff.
  const arches = 2 + Math.floor(hash(variant, 0, salt + 4) * 3);
  for (let k = 0; k < arches; k++) {
    const layer = k === 0 && arches > 2 ? 1 : 2;
    const x0 = SPAN[0] - 4 + Math.floor(hash(variant, k, salt + 5) * 22);
    const w = 8 + Math.floor(hash(variant, k, salt + 6) * 12);
    const x1 = Math.min(EDGE_W - 4, x0 + w);
    const h = 6 + Math.floor(hash(variant, k, salt + 7) * 11);
    const curl = hash(variant, k, salt + 8) < 0.22;
    const lean = (hash(variant, k, salt + 9) - 0.5) * 6 + (frame === 1 && layer === 2 ? 1 : 0);
    const pts = curvePoints((t) => {
      // An arch, or a loop that curls over at the top.
      const a = curl ? Math.PI * 1.35 * t : Math.PI * t;
      const x = x0 + (x1 - x0) * (curl ? 0.5 - 0.5 * Math.cos(a) : t) + lean * Math.sin(Math.PI * t);
      return [x, along(x0 + (x1 - x0) * t, 0) + 1 - h * Math.sin(a)];
    });
    paintVine(img, pts, layer === 2 ? 2.2 : 1.8, BRAMBLE_LAYERS[layer]!, { wrap: false, salt: salt + 20 + k, thorns: 5, shadow: false });
  }
  return img;
}

export function drawEdge(theme: string, side: 'left' | 'right', variant: number, frame: number): Image {
  if (theme === 'thornwood') return drawBrambleEdge(side, variant, frame);
  return drawPuffEdge(PUFFS[theme] ?? PUFFS['day']!, side, variant, frame);
}

export const SURROUND_THEMES = ['day', 'bog', 'thornwood', 'starfall', 'night', 'underground', 'spooky'] as const;
