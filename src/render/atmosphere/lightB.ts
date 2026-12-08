/**
 * Round 9L option B prototype (owner, 2026-11-28): light and shadow worked
 * out per SCREEN pixel by a shader, over art that stays pixel-exact.
 *
 * How it works, per screen pixel:
 * 1. Which point of the course is this? The ground's heights are in a texture;
 *    the shader walks down the line of sight until it meets the ground (a
 *    "ray march"), which gives the point's grid position and height.
 * 2. Is it a sprite instead? Standing sprites are drawn each frame into a
 *    small "mask" picture, each in its own colour; a sprite pixel gets the
 *    sprite's position, its height up the sprite, and a rounded normal made
 *    from its outline (so lights shade it from the side).
 * 3. Light it: an ambient term, the sun (or moon), and the lamps, each
 *    checked for shadow by walking from the point towards the light through
 *    the heights and past the standing things (upright cylinders).
 * 4. The result is laid over the art with a "double multiply" blend: 0.5
 *    leaves the art as drawn, less darkens it, more brightens it.
 *
 * Display only: it reads the course and positions, and changes nothing.
 * A prototype for the owner to see; the real build would bake the parts
 * that don't move (sun and lamp shadows) once per course for speed.
 */
import Phaser from 'phaser';
import type { Course } from '../../sim/course';
import { tileAt } from '../../sim/course';
import { triangles } from '../../sim/tileShape';
import { groundBump } from '../iso';
import { RENDER_SCALE, VIEW_HEIGHT, VIEW_WIDTH } from '../config';
import { SPARKLE_SURFACES, type AirB } from '../../content/atmosphere';
import { SHELVES } from '../../content/surroundings';

/** The sprite mask, in art pixels: big enough for the view zoomed out to about 0.38 (the overview). */
const MASK_W = 1024;
const MASK_H = 576;

/** The light layer's name, so screens that hide their HUD (pinned to the screen, like the light) can leave it. */
export const LIGHT_LAYER_NAME = 'light-layer';

const MAX_LIGHTS = 16;
const NO_OCC = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('noocc') === '1';
/** `?lightdebug=1` position, `2` normal, `3` sun shadow, `4` baked sun shadow, instead of light (for checking the shader). */
const DEBUG = typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('lightdebug') ?? 0) : 0;
const MAX_OCCLUDERS = 32;
const MAX_SPRITES = 254;

/** The blend mode index of "double multiply" (result = 2 x light x art), registered once. */
let blend2x = -1;
let blendAir = -1;
export function registerLightBlend(game: Phaser.Game): void {
  const r = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
  if (blend2x >= 0 || !r.gl) return;
  const gl = r.gl;
  r.addBlendMode([gl.DST_COLOR, gl.SRC_COLOR], gl.FUNC_ADD);
  // Phaser 4.2.1's addBlendMode returns one less than the new mode's index, so read it from the list.
  blend2x = r.blendModes.length - 1;
  // Step B3: the air layer is drawn premultiplied: its colour + the picture x (1 - its alpha).
  r.addBlendMode([gl.ONE, gl.ONE_MINUS_SRC_ALPHA], gl.FUNC_ADD);
  blendAir = r.blendModes.length - 1;
}

/** The ground's heights, shared by the frame shader and the bake shader. Needs uGrid, uHeight. */
const GROUND_GLSL = `
// Natural edges, part B (owner, 2026-12-07): where the course's grid point (0, 0) is in the
// height texture, so ground drawn just outside the course (the rock shelves) can be lit too.
uniform vec2 uOrigin;
// Ground height (tiles) at grid point g, and the tile's ground-bump lift (tiles); far below when there is no ground.
vec2 terrainHL(vec2 g) {
  g += uOrigin;
  if (g.x < 0.0 || g.y < 0.0 || g.x >= uGrid.x || g.y >= uGrid.y) return vec2(-100.0, 0.0);
  vec2 t = floor(g);
  // Two texels per tile, red/green/blue only: (nw, ne, se) then (sw, fold, lift).
  float v = 1.0 - (t.y + 0.5) / uGrid.y;
  vec3 c0 = texture2D(uHeight, vec2((t.x * 2.0 + 0.5) / (uGrid.x * 2.0), v)).rgb * 255.0;
  vec3 c1 = texture2D(uHeight, vec2((t.x * 2.0 + 1.5) / (uGrid.x * 2.0), v)).rgb * 255.0;
  if (c0.r < 0.5) return vec2(-100.0, 0.0);
  vec4 c = (vec4(c0, c1.r) - 8.0) / 16.0;
  float lift = c1.b / 16.0;
  vec2 f = g - t;
  if (c1.g > 127.0) {
    if (f.x + f.y <= 1.0) return vec2(c.r + (c.g - c.r) * f.x + (c.a - c.r) * f.y, lift);
    return vec2(c.b + (c.a - c.b) * (1.0 - f.x) + (c.g - c.b) * (1.0 - f.y), lift);
  }
  if (f.x >= f.y) return vec2(c.r + (c.g - c.r) * f.x + (c.b - c.g) * f.y, lift);
  return vec2(c.r + (c.a - c.r) * f.y + (c.b - c.a) * f.x, lift);
}

float terrainH(vec2 g) {
  return terrainHL(g).x;
}

// Height for shadows: the ground bumps (1-2 pixel lifts, drawn for texture only) cast none.
float shadowH(vec2 g) {
  vec2 hl = terrainHL(g);
  return hl.x - hl.y;
}

`;

/**
 * Step B2 (owner, 2026-11-29): which way a point on the ground can see, worked out
 * once per course. For a fine grid over the course (uT points per tile edge), on the
 * ground's top: can it see the sun, and each of up to 23 fixed lights (lamps,
 * mushrooms, fireflies, the exit)? Only the ground blocks here; moving things are
 * checked each frame. One yes/no bit each: red = sun and lights 0-6, green = lights
 * 7-14, blue = lights 15-22.
 */
const BAKE_SLOTS = 23;
const FRAG_BAKE = `
#define MAXB ${BAKE_SLOTS}
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 outTexCoord;
uniform vec2 uGrid;
uniform sampler2D uHeight;
uniform float uZMax;
uniform vec3 uSunDir;
uniform float uSunOn;
uniform vec4 uBake[MAXB];
uniform float uBakeCount;
${GROUND_GLSL}
float seesAlong(vec3 P, vec3 dir, float maxT) {
  float t = 0.04;
  for (int i = 0; i < 400; i++) {
    if (t > maxT) break;
    vec3 q = P + dir * t;
    if (q.z > uZMax + 0.1) break;
    if (shadowH(q.xy) > q.z + 0.01) return 0.0;
    t += 0.05;
  }
  return 1.0;
}
void main () {
  // outTexCoord's y runs bottom to top; the frame shader reads this picture the same way.
  vec2 g = vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uGrid - uOrigin;
  float h = terrainH(g);
  if (h < -50.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 P = vec3(g, h + 0.03);
  float bits[3];
  bits[0] = uSunOn > 0.5 ? seesAlong(P, uSunDir, 16.0) : 0.0;
  bits[1] = 0.0;
  bits[2] = 0.0;
  for (int k = 0; k < MAXB; k++) {
    if (float(k) >= uBakeCount) break;
    vec4 l = uBake[k];
    vec3 d = l.xyz - P;
    float dist = length(d);
    if (dist >= l.w) continue;
    float v = seesAlong(P, d / max(dist, 0.001), dist - 0.08);
    if (v < 0.5) continue;
    float slot = float(k) + 1.0;
    float ch = floor(slot / 8.0);
    float bit = pow(2.0, mod(slot, 8.0));
    if (ch < 0.5) bits[0] += bit; else if (ch < 1.5) bits[1] += bit; else bits[2] += bit;
  }
  gl_FragColor = vec4(bits[0] / 255.0, bits[1] / 255.0, bits[2] / 255.0, 1.0);
}
`;

const FRAG_COMMON = `
#define MAXL ${MAX_LIGHTS}
#define MAXO ${MAX_OCCLUDERS}
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 outTexCoord;
uniform vec2 uScroll;
uniform vec2 uView;
uniform vec2 uMaskOrigin;
uniform vec2 uMaskSize;
uniform vec2 uGrid;
uniform sampler2D uHeight;
uniform sampler2D uInfo;
uniform sampler2D uMask;
uniform sampler2D uSprites;
uniform sampler2D uNormals;
uniform sampler2D uBakeTex;
uniform float uBakeT;
uniform float uLightSlot[MAXL];
uniform float uMaskFlip;
uniform float uZMax;
uniform vec3 uAmbient;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec4 uLightPos[MAXL];
uniform vec4 uLightCol[MAXL];
uniform float uLightCount;
uniform vec4 uOcc[MAXO];
uniform vec4 uOcc2[MAXO];
uniform float uOccCount;
uniform vec4 uBlob[4];
uniform float uBlobCount;
uniform float uDebug;
uniform float uTime;
uniform float uClouds;

${GROUND_GLSL}
// The grid point under screen point s at height z (tiles).
vec2 gridAt(vec2 s, float z) {
  float u = s.x / 16.0;
  float v = (s.y + z * 16.0) / 8.0;
  return vec2((u + v) * 0.5, (v - u) * 0.5);
}

// How close (in height, tiles) the last castTerrain's line of sight came to the ground.
float castNearest = 100.0;

bool castTerrain(vec2 s, out vec3 P) {
  float z = uZMax;
  float prev = z;
  castNearest = 100.0;
  for (int i = 0; i < 400; i++) {
    if (z < -1.05) break; // down to the surface: rock shelves can reach it (owner, 2026-12-08)
    vec2 g = gridAt(s, z);
    float h = terrainH(g);
    // Over no ground, ground just beside counts as near (the sides of the course); off the course
    // these lookups return at once, so open sky stays cheap.
    float hn = h;
    if (h < -50.0 && g.x > -0.1 - uOrigin.x && g.y > -0.1 - uOrigin.y && g.x < uGrid.x - uOrigin.x + 0.1 && g.y < uGrid.y - uOrigin.y + 0.1) hn = max(max(terrainH(g + vec2(0.06, 0.0)), terrainH(g - vec2(0.06, 0.0))), max(terrainH(g + vec2(0.0, 0.06)), terrainH(g - vec2(0.0, 0.06))));
    castNearest = min(castNearest, z - hn);
    if (h >= z) {
      float lo = z;
      float hi = prev;
      for (int k = 0; k < 7; k++) {
        float m = (lo + hi) * 0.5;
        if (terrainH(gridAt(s, m)) >= m) lo = m; else hi = m;
      }
      P = vec3(gridAt(s, lo), lo);
      return true;
    }
    prev = z;
    z -= 0.0625;
  }
  return false;
}

// The surface's normal at P. A point below its tile's top is on a side wall: the
// visible walls are a tile's two front edges, facing +x or +y. On a top, the
// slope is measured inside the tile only, so an edge never bends it.
vec3 terrainNormal(vec3 P) {
  vec2 t = floor(P.xy);
  vec2 f = P.xy - t;
  vec2 hl = terrainHL(P.xy);
  // The 1-2 pixel edge of a ground bump is lit like the top it belongs to.
  if (hl.x > P.z + 0.02 && hl.x - P.z > hl.y + 0.02) return f.x > f.y ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
  if (hl.x > P.z + 0.02) return vec3(0.0, 0.0, 1.0);
  float e = 0.04;
  vec2 lo = t + vec2(0.001);
  vec2 hi = t + vec2(0.999);
  vec2 x0 = clamp(P.xy - vec2(e, 0.0), lo, hi);
  vec2 x1 = clamp(P.xy + vec2(e, 0.0), lo, hi);
  vec2 y0 = clamp(P.xy - vec2(0.0, e), lo, hi);
  vec2 y1 = clamp(P.xy + vec2(0.0, e), lo, hi);
  float dx = (terrainH(x1) - terrainH(x0)) / max(x1.x - x0.x, 0.001);
  float dy = (terrainH(y1) - terrainH(y0)) / max(y1.y - y0.y, 0.001);
  return normalize(vec3(-dx, -dy, 1.0));
}

// Where the line of sight through screen point s meets the plane through P with normal N.
vec3 onPlane(vec2 s, vec3 P, vec3 N) {
  vec2 g0 = gridAt(s, 0.0);
  float den = N.x + N.y + N.z;
  if (abs(den) < 0.001) return P;
  float z = -(N.x * (g0.x - P.x) + N.y * (g0.y - P.y) - N.z * P.z) / den;
  z = clamp(z, P.z - 0.15, P.z + 0.15);
  return vec3(gridAt(s, z), z);
}

// 1 if the ground doesn't block the way from P along dir for maxT tiles, else 0.
float groundVisible(vec3 P, vec3 dir, float maxT) {
  float t = 0.04;
  for (int i = 0; i < 300; i++) {
    if (t > maxT) break;
    vec3 q = P + dir * t;
    if (q.z > uZMax + 0.1) break;
    if (shadowH(q.xy) > q.z + 0.01) return 0.0;
    t += 0.05;
  }
  return 1.0;
}

// 1 if no standing thing (an upright cylinder) blocks the way, else 0.
float thingsVisible(vec3 P, vec3 dir, float maxT, float self, vec2 lightXY, float isPoint) {
  for (int j = 0; j < MAXO; j++) {
    if (float(j) >= uOccCount) break;
    vec4 o = uOcc[j];
    vec4 o2 = uOcc2[j];
    if (abs(o2.y - self) < 0.5) continue;
    if (isPoint > 0.5 && distance(o.xy, lightXY) < o.w + 0.15) continue;
    vec2 d2 = dir.xy;
    vec2 oc = P.xy - o.xy;
    float a = dot(d2, d2);
    if (a < 1e-6) continue;
    float b = dot(oc, d2);
    float c = dot(oc, oc) - o.w * o.w;
    float disc = b * b - a * c;
    if (disc < 0.0) continue;
    float sq = sqrt(disc);
    float t0 = max((-b - sq) / a, 0.0);
    float t1 = min((-b + sq) / a, maxT);
    if (t1 < t0) continue;
    float z0 = P.z + dir.z * t0;
    float z1 = P.z + dir.z * t1;
    if (min(z0, z1) < o.z + o2.x && max(z0, z1) > o.z) return 0.0;
  }
  return 1.0;
}

float visible(vec3 P, vec3 dir, float maxT, float self, vec2 lightXY, float isPoint) {
  if (groundVisible(P, dir, maxT) < 0.5) return 0.0;
  return thingsVisible(P, dir, maxT, self, lightXY, isPoint);
}

// Step B2: the baked answer for slot k (0 = sun, 1.. = fixed lights) at ground point g:
// the four nearest grid points blended, so shadow edges stay smooth on screen.
float bakedBit(vec2 g, float k) {
  vec2 size = uGrid * uBakeT;
  vec2 f = (g + uOrigin) * uBakeT - 0.5;
  vec2 i0 = floor(f);
  vec2 w = f - i0;
  float ch = floor(k / 8.0);
  float div = pow(2.0, mod(k, 8.0));
  float sum = 0.0;
  for (int n = 0; n < 4; n++) {
    vec2 o = vec2(mod(float(n), 2.0), n < 2 ? 0.0 : 1.0);
    vec2 uv = (clamp(i0 + o, vec2(0.0), size - 1.0) + 0.5) / size;
    uv.y = 1.0 - uv.y;
    vec3 c = texture2D(uBakeTex, uv).rgb * 255.0;
    float v = ch < 0.5 ? c.r : ch < 1.5 ? c.g : c.b;
    float bit = mod(floor(v / div + 0.001), 2.0);
    float wt = (o.x > 0.5 ? w.x : 1.0 - w.x) * (o.y > 0.5 ? w.y : 1.0 - w.y);
    sum += bit * wt;
  }
  return sum;
}

// Step B3: smooth value noise (0 to 1) and two octaves of it, for clouds, fog and shafts.
float hash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash2(i);
  float b = hash2(i + vec2(1.0, 0.0));
  float c = hash2(i + vec2(0.0, 1.0));
  float d = hash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p) {
  return vnoise(p) * 0.65 + vnoise(p * 2.13 + 17.0) * 0.35;
}
// Step B3: how much a drifting cloud shades ground point g (0 = clear, 1 = full cloud).
float cloudShade(vec2 g) {
  float n = fbm2(g * 0.16 + vec2(uTime * 0.05, uTime * 0.02));
  return smoothstep(0.45, 0.68, n);
}

float maskIndex(vec2 sc) {
  vec2 uv = (floor(sc - uMaskOrigin) + 0.5) / uMaskSize;
  if (uMaskFlip > 0.5) uv.y = 1.0 - uv.y;
  vec4 m = texture2D(uMask, uv);
  if (m.a < 0.9) return 0.0;
  return floor(m.r * 255.0 + 0.5);
}

`;

const FRAG = FRAG_COMMON + `
void main () {
  // uView: the part of the world on screen (384 x 216 divided by the camera's own zoom).
  vec2 s = vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uView + uScroll;
  vec2 sc = s;
  vec3 P = vec3(0.0);
  vec3 N = vec3(0.0, 0.0, 1.0);
  float self = -1.0;
  float glow = 0.0;
  // Which surface this is, is decided at the middle of the ART pixel, so the light's
  // shapes line up exactly with the art's edges; the light itself is worked out
  // at the screen pixel (onPlane below), so it stays smooth.
  vec2 sMid = floor(s) + 0.5;
  bool hit = castTerrain(sMid, P);
  // An art pixel on the very edge of the ground is drawn even when its middle is just
  // off it (owner, 2026-11-29: a bright 1-pixel line up every edge): try its corners.
  // Only near the ground: open sky far from any edge skips this (step B2, speed).
  bool nearGround = castNearest < 0.4;
  for (int k = 0; k < 4; k++) {
    if (hit || !nearGround) break;
    vec2 off = vec2(mod(float(k), 2.0) < 0.5 ? -0.45 : 0.45, k < 2 ? -0.45 : 0.45);
    hit = castTerrain(sMid + off, P);
  }
  bool sprite = false;
  float idx = maskIndex(sc);
  if (idx > 0.5) {
    // Canvas textures are stored bottom row first, so row r is read at 1 - (r + 0.5) / 3.
    vec3 a = texture2D(uSprites, vec2((idx + 0.5) / 256.0, 1.0 - 0.5 / 3.0)).rgb * 255.0;
    vec3 b = texture2D(uSprites, vec2((idx + 0.5) / 256.0, 1.0 - 1.5 / 3.0)).rgb * 255.0;
    vec3 c = texture2D(uSprites, vec2((idx + 0.5) / 256.0, 1.0 - 2.5 / 3.0)).rgb * 255.0;
    float gx = (a.r * 256.0 + a.g) / 256.0;
    float gy = (a.b * 256.0 + b.r) / 256.0;
    float zf = (b.g * 256.0 + b.b) / 256.0 - 32.0;
    float fy = (c.r * 256.0 + c.g) / 4.0 - 8192.0;
    float spriteGlow = c.b / 255.0;
    if (!hit || P.x + P.y <= gx + gy + 0.35) {
      sprite = true;
      self = idx;
      glow = spriteGlow;
      P = vec3(gx, gy, zf + max(0.0, fy - s.y) / 16.0);
      // Which way this pixel of the sprite faces: from its normal map (step B2), drawn into
      // uNormals where the sprite stands. Screen right, screen up and towards the viewer
      // become the world's directions (the view looks down at the course from its front).
      vec3 V = vec3(0.612, 0.612, 0.5);
      vec3 R = vec3(0.707, -0.707, 0.0);
      vec2 nuv = (floor(sc - uMaskOrigin) + 0.5) / uMaskSize;
      if (uMaskFlip > 0.5) nuv.y = 1.0 - nuv.y;
      vec4 nm = texture2D(uNormals, nuv);
      if (nm.a > 0.5) {
        vec3 n = nm.rgb * 2.0 - 1.0;
        N = normalize(V * n.z + R * n.x + vec3(0.0, 0.0, 1.0) * n.y);
      } else {
        // No normal map: a rounded normal from the outline, leaning towards the nearest edge.
        vec2 acc = vec2(0.0);
        for (int k = 0; k < 8; k++) {
          float ang = float(k) * 0.785398;
          vec2 d = vec2(cos(ang), sin(ang));
          if (abs(maskIndex(sc + d * 2.5) - idx) > 0.5) acc += d;
          if (abs(maskIndex(sc + d * 1.25) - idx) > 0.5) acc += d;
        }
        acc /= 8.0;
        N = normalize(V + R * acc.x * 1.6 + vec3(0.0, 0.0, 1.0) * (-acc.y) * 1.6);
      }
    }
  }
  if (!hit && !sprite) {
    gl_FragColor = vec4(0.5, 0.5, 0.5, 1.0);
    return;
  }
  if (!sprite) {
    N = terrainNormal(P);
    P = onPlane(s, P, N);
  }
  if (uDebug > 0.5 && uDebug < 1.5) { gl_FragColor = vec4(fract(P.x), fract(P.y), P.z / 4.0, 1.0); return; }
  if (uDebug > 1.5 && uDebug < 2.5) { gl_FragColor = vec4(N * 0.5 + 0.5, 1.0); return; }
  if (uDebug > 2.5 && uDebug < 3.5) { float v = visible(P + N * 0.03, uSunDir, 16.0, self, vec2(0.0), 0.0); gl_FragColor = vec4(v, v, v, 1.0); return; }
  if (uDebug > 3.5) { float v = bakedBit(P.xy, 0.0); gl_FragColor = vec4(v, v, v, 1.0); return; }
  // Sprites are drawn with their own shading already, so light wraps round them
  // (half the sun reaches even the far side) instead of darkening them fully.
  vec3 L = sprite ? uAmbient * 1.15 : uAmbient * (0.85 + 0.15 * max(N.z, 0.0));
  vec3 start = P + N * 0.03;
  // The ground's tops use the baked answers for the ground; side walls and sprites trace live.
  bool baked = uBakeT > 0.5 && !sprite && N.z > 0.3;
  if (uSunCol.r + uSunCol.g + uSunCol.b > 0.001) {
    float nd = sprite ? 0.55 + 0.45 * dot(N, uSunDir) : max(dot(N, uSunDir), 0.0);
    if (nd > 0.0) {
      float v = baked ? bakedBit(P.xy, 0.0) : groundVisible(start, uSunDir, 16.0);
      if (v > 0.0) v *= thingsVisible(start, uSunDir, 16.0, self, vec2(0.0), 0.0);
      // Step B3: drifting cloud shadows take some of the sun away.
      if (uClouds > 0.001) v *= 1.0 - uClouds * cloudShade(P.xy);
      L += uSunCol * nd * v;
    }
  }
  for (int i = 0; i < MAXL; i++) {
    if (float(i) >= uLightCount) break;
    vec4 lp = uLightPos[i];
    vec3 d = lp.xyz - P;
    float dist = length(d);
    if (dist >= lp.w) continue;
    vec3 dir = d / max(dist, 0.001);
    float nd = max(dot(N, dir), 0.0) * 0.8 + 0.2;
    float edge = clamp(1.0 - pow(dist / lp.w, 4.0), 0.0, 1.0);
    float att = edge * edge / (1.0 + dist * dist * 0.35);
    if (att <= 0.002) continue;
    float slot = uLightSlot[i];
    float v = baked && slot > -0.5 ? bakedBit(P.xy, slot + 1.0) : groundVisible(start, dir, dist - 0.08);
    if (v > 0.0) v *= thingsVisible(start, dir, dist - 0.08, self, lp.xy, 1.0);
    L += uLightCol[i].rgb * nd * att * v;
  }
  // Owner, 2026-11-29: the small dark patch under the hero (the "blob" shadow) is drawn here, on the
  // finished picture, instead of as a sprite among the ground tiles, which cut it along tile edges.
  // On a course it stays straight under the ball in the air, so it still shows the ball's height.
  if (!sprite) {
    for (int b = 0; b < 4; b++) {
      if (float(b) >= uBlobCount) break;
      vec4 bl = uBlob[b];
      float d = length(P.xy - bl.xy) / bl.z;
      L *= 1.0 - bl.w * (1.0 - smoothstep(0.75, 1.0, d));
    }
  }
  // A glowing sprite (enemies) is never lit darker than its glow.
  L = max(L, vec3(glow));
  gl_FragColor = vec4(clamp(L * 0.5, 0.0, 1.0), 1.0);
}
`;

/**
 * Step B3: the air, drawn over the lit picture (premultiplied: colour + picture x (1 - alpha)).
 * Fog lies in the low ground (and over things standing there), haze covers the far (top) part
 * of the view, light shafts, halos round the lights and sparkles on water add light.
 */
const FRAG_AIR = FRAG_COMMON + `
uniform float uFog;
uniform vec3 uFogCol;
uniform float uHaze;
uniform vec3 uHazeCol;
uniform float uShafts;
uniform vec3 uShaftCol;
uniform float uGlow;
uniform float uSparkle;
uniform float uZMin;

void main () {
  vec2 s = vec2(outTexCoord.x, 1.0 - outTexCoord.y) * uView + uScroll;
  float sy01 = (s.y - uScroll.y) / uView.y;
  vec3 P = vec3(0.0);
  bool hit = castTerrain(floor(s) + 0.5, P);
  bool solid = hit;
  bool sprite = false;
  float idx = maskIndex(s);
  if (idx > 0.5) {
    vec3 a = texture2D(uSprites, vec2((idx + 0.5) / 256.0, 1.0 - 0.5 / 3.0)).rgb * 255.0;
    vec3 b = texture2D(uSprites, vec2((idx + 0.5) / 256.0, 1.0 - 1.5 / 3.0)).rgb * 255.0;
    vec3 c = texture2D(uSprites, vec2((idx + 0.5) / 256.0, 1.0 - 2.5 / 3.0)).rgb * 255.0;
    float gx = (a.r * 256.0 + a.g) / 256.0;
    float gy = (a.b * 256.0 + b.r) / 256.0;
    float zf = (b.g * 256.0 + b.b) / 256.0 - 32.0;
    float fy = (c.r * 256.0 + c.g) / 4.0 - 8192.0;
    if (!hit || P.x + P.y <= gx + gy + 0.35) {
      solid = true;
      sprite = true;
      P = vec3(gx, gy, zf + max(0.0, fy - s.y) / 16.0);
    }
  }
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  // Fog: thickest in the course's lowest ground, a thin film higher up, drifting in two layers.
  if (solid && uFog > 0.001) {
    float low = 1.0 - smoothstep(uZMin, uZMin + 1.25, P.z);
    float n = fbm2(P.xy * 0.45 + vec2(uTime * 0.12, uTime * 0.05));
    float n2 = vnoise(P.xy * 1.3 - vec2(uTime * 0.21, uTime * 0.07));
    float d = clamp(uFog * (0.22 + 0.78 * low) * (0.4 + 0.6 * n) * (0.8 + 0.4 * n2), 0.0, 0.85);
    // Standing things (the hero, enemies, pickups) stay easy to read: half as much fog over them.
    if (sprite) d *= 0.5;
    col = uFogCol * d;
    alpha = d;
  }
  // Haze: the far part of the view (the top of the screen) fades towards the haze colour.
  float hz = uHaze * (1.0 - smoothstep(0.0, 0.65, sy01));
  col = uHazeCol * hz + col * (1.0 - hz);
  alpha = hz + alpha * (1.0 - hz);
  vec3 add = vec3(0.0);
  // Light shafts: angled strips fixed to the world, swaying a little and fading in and out.
  if (uShafts > 0.001) {
    float u = (s.x - s.y * 0.55) / 40.0;
    float k = floor(u);
    float on = step(0.55, hash2(vec2(k, 3.0)));
    float w = 0.12 + 0.14 * hash2(vec2(k, 7.0));
    float dist = abs(fract(u) - 0.5 - 0.12 * sin(uTime * 0.3 + k * 1.7));
    float shape = 1.0 - smoothstep(w * 0.4, w, dist);
    float fade = 0.5 + 0.5 * sin(uTime * 0.22 + hash2(vec2(k, 11.0)) * 6.283);
    add += uShaftCol * uShafts * on * shape * fade * (1.0 - 0.7 * sy01);
  }
  // Glow: a small halo round each light, on screen.
  if (uGlow > 0.001) {
    for (int i = 0; i < MAXL; i++) {
      if (float(i) >= uLightCount) break;
      vec4 lp = uLightPos[i];
      vec2 at = vec2((lp.x - lp.y) * 16.0, (lp.x + lp.y) * 8.0 - lp.z * 16.0);
      float r = 5.0 + min(lp.w, 4.0) * 2.0;
      float d = length(s - at) / r;
      if (d > 2.0) continue;
      vec3 lc = uLightCol[i].rgb;
      lc /= max(max(lc.r, max(lc.g, lc.b)), 0.001);
      add += lc * uGlow * 0.3 * exp(-d * d * 2.5);
    }
  }
  // Sparkle: a few art pixels on water and ice twinkle.
  if (hit && !sprite && uSparkle > 0.001) {
    vec2 t = floor(P.xy) + uOrigin;
    vec2 uv = vec2((t.x + 0.5) / uGrid.x, 1.0 - (t.y + 0.5) / uGrid.y);
    if (texture2D(uInfo, uv).r > 0.5 && terrainH(P.xy) - P.z < 0.03) {
      float h = hash2(floor(s));
      if (h > 0.965) {
        float tw = pow(max(0.0, sin(uTime * 2.2 + h * 90.0)), 14.0);
        add += vec3(1.0) * uSparkle * tw * 0.8;
      }
    }
  }
  gl_FragColor = vec4(col + add, alpha);
}
`;

/** A sprite standing on the course: its image and where it stands. */
export interface StandingSprite {
  readonly img: Phaser.GameObjects.Image;
  /** Grid position and ground height (tiles) of its foot. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Casts a shadow (an upright cylinder this tall and wide, in tiles). */
  readonly occludes: boolean;
  /** Never lit darker than this share of how it is drawn (enemies' faint glow); 0 = no glow. */
  readonly glow?: number;
  /** Its shadow's radius in tiles (big buildings); by default from the sprite's width. */
  readonly radius?: number;
}

/** A light, in grid coordinates and tiles; colour already times its strength. */
export interface PointLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** It never moves (lamps, mushrooms, fireflies, the exit): its shadows from the ground are baked (step B2). */
  readonly fixed?: boolean;
}

/** A fixed light's bake slot is found by where it is. */
function lightKey(l: { x: number; y: number; z: number }): string {
  return `${l.x.toFixed(3)},${l.y.toFixed(3)},${l.z.toFixed(3)}`;
}

export interface SunLight {
  readonly ambient: readonly [number, number, number];
  /** Towards the sun (any length). */
  readonly dir: readonly [number, number, number];
  readonly colour: readonly [number, number, number];
}

export class LightB {
  private readonly scene: Phaser.Scene;
  private readonly shader: Phaser.GameObjects.Shader;
  private readonly mask: Phaser.GameObjects.RenderTexture;
  /** Step B2: each standing sprite's normal map, drawn where the sprite stands (the shader reads it). */
  private readonly normals: Phaser.GameObjects.RenderTexture;
  private readonly spriteTex: Phaser.Textures.CanvasTexture;
  private readonly spriteData: ImageData;
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly zMax: number;
  /**
   * The "light" setting (owner, 2026-11-29, for weaker computers): the shader
   * draws into a small picture with one pixel per art pixel, shown stretched
   * over the screen; about 9 to 16 times less work than one per screen pixel.
   */
  private readonly lowRes: Phaser.GameObjects.Image | null = null;
  /** Step B3: the air layer (fog, haze, shafts, glow, sparkle), and its small picture in the light setting. */
  private readonly air: Phaser.GameObjects.Shader;
  private readonly airLowRes: Phaser.GameObjects.Image | null = null;
  private airOn = true;
  private visible = true;
  private readonly bake: Phaser.GameObjects.Shader | null = null;
  private baked = false;
  private state = {
    scroll: [0, 0],
    view: [VIEW_WIDTH, VIEW_HEIGHT],
    maskOrigin: [0, 0],
    sun: { ambient: [1, 1, 1], dir: [0, 0, 1], colour: [0, 0, 0] } as SunLight,
    lightPos: new Float32Array(MAX_LIGHTS * 4),
    lightCol: new Float32Array(MAX_LIGHTS * 4),
    lightSlot: new Float32Array(MAX_LIGHTS).fill(-1),
    lightCount: 0,
    occ: new Float32Array(MAX_OCCLUDERS * 4),
    occ2: new Float32Array(MAX_OCCLUDERS * 4),
    occCount: 0,
    blobs: new Float32Array(16),
    blobCount: 0,
    time: 0,
    clouds: 0,
    fog: 0,
    fogCol: [0, 0, 0],
    haze: 0,
    hazeCol: [0, 0, 0],
    shafts: 0,
    shaftCol: [0, 0, 0],
    glow: 0,
    sparkle: 0,
  };

  /** Step B2: each fixed light's slot in the baked picture. */
  private readonly slotOf = new Map<string, number>();

  /**
   * `fixed`: the sun's direction and the lights that never move, for the bake
   * (step B2): their shadows from the ground are worked out once, here.
   */
  constructor(
    scene: Phaser.Scene,
    course: Course,
    depth: number,
    key: string,
    quality: 'full' | 'light' = 'full',
    fixed?: { sunDir: readonly [number, number, number]; lights: readonly PointLight[] },
    /** Natural edges, part B: `course` is a drawing copy moved this many tiles in (room for the shelves). */
    origin = 0,
  ) {
    this.scene = scene;
    this.gridW = course.width;
    this.gridH = course.height;
    // Heights: each tile's four corners in quarter steps (= 1/16 tile) + 8; 0 = no ground. Two texels
    // per tile, (nw, ne, se) and (sw, fold, -), using red, green and blue only: browsers alter colours
    // stored with alpha below 255. Fold: 255 when the tile folds along ne-sw (src/sim/tileShape.ts triangles()).
    const heights = scene.textures.createCanvas(`${key}-h`, course.width * 2, course.height)!;
    const hd = heights.getContext().createImageData(course.width * 2, course.height);
    let top = 0;
    for (let y = 0; y < course.height; y++) {
      for (let x = 0; x < course.width; x++) {
        const t = tileAt(course, x, y);
        const i = (y * course.width * 2 + x * 2) * 4;
        hd.data[i + 3] = 255;
        hd.data[i + 7] = 255;
        if (!t) continue;
        const lift = groundBump(t);
        const q = (k: number) => Math.max(1, Math.min(255, t.corners[k]! * 4 + lift + 8));
        hd.data[i] = q(0);
        hd.data[i + 1] = q(1);
        hd.data[i + 2] = q(2);
        hd.data[i + 4] = q(3);
        hd.data[i + 5] = triangles(t.shape)[0][2] === 3 ? 255 : 0;
        hd.data[i + 6] = lift;
        for (const c of t.corners) top = Math.max(top, (c * 4 + lift) / 16);
      }
    }
    heights.getContext().putImageData(hd, 0, 0);
    heights.refresh();
    this.zMax = top + 0.5;
    // Step B3: per tile, red = a surface that sparkles (water, ice); and the lowest ground, where fog lies.
    const info = scene.textures.createCanvas(`${key}-i`, course.width, course.height)!;
    const id = info.getContext().createImageData(course.width, course.height);
    let low = Infinity;
    for (let y = 0; y < course.height; y++) {
      for (let x = 0; x < course.width; x++) {
        const t = tileAt(course, x, y);
        const i = (y * course.width + x) * 4;
        id.data[i + 3] = 255;
        if (!t) continue;
        if (SPARKLE_SURFACES.includes(t.surface)) id.data[i] = 255;
        // Fog lies on the lowest ground of the course itself, not on the shelves below it.
        if (t.surface === SHELVES.surface) continue;
        low = Math.min(low, Math.min(...t.corners) / 4);
      }
    }
    info.getContext().putImageData(id, 0, 0);
    info.refresh();
    const zMin = Number.isFinite(low) ? low : 0;

    // Big enough for the overview's zoomed-out view (down to MASK_SCALE of the normal zoom).
    this.mask = scene.add.renderTexture(0, 0, MASK_W, MASK_H).setVisible(false);
    this.normals = scene.add.renderTexture(0, 0, MASK_W, MASK_H).setVisible(false);
    // Per sprite, three texels down a column (red, green, blue only: browsers alter colours where alpha isn't 255).
    this.spriteTex = scene.textures.createCanvas(`${key}-s`, 256, 3)!;
    this.spriteData = this.spriteTex.getContext().createImageData(256, 3);

    // Step B2: the bake. Up to 32 grid points per tile edge, as many as the graphics card allows.
    const maxTex = Math.min(4096, (scene.renderer as unknown as { getMaxTextureSize?: () => number }).getMaxTextureSize?.() ?? 4096);
    const T = fixed ? Math.max(4, Math.min(32, Math.floor(maxTex / Math.max(course.width, course.height)))) : 0;
    if (fixed) {
      const lights = fixed.lights.slice(0, BAKE_SLOTS);
      lights.forEach((l, k) => this.slotOf.set(lightKey(l), k));
      const arr = new Float32Array(BAKE_SLOTS * 4);
      lights.forEach((l, k) => arr.set([l.x, l.y, l.z, l.radius], k * 4));
      const len = Math.hypot(...fixed.sunDir) || 1;
      const dir = fixed.sunDir.map((c) => c / len);
      const gw = course.width;
      const gh = course.height;
      const zm = this.zMax;
      const bake = new Phaser.GameObjects.Shader(
        scene,
        {
          name: 'light-bake',
          fragmentSource: FRAG_BAKE,
          setupUniforms: (set: (name: string, value: unknown) => void) => {
            set('uHeight', 0);
            set('uGrid', [gw, gh]);
            set('uOrigin', [origin, origin]);
            set('uZMax', zm);
            set('uSunDir', dir);
            set('uSunOn', 1);
            set('uBake[0]', arr);
            set('uBakeCount', lights.length);
          },
        } as unknown as Phaser.Types.GameObjects.Shader.ShaderQuadConfig,
        0,
        0,
        gw * T,
        gh * T,
        [`${key}-h`],
      );
      // Renders into its own picture; it is never on the display list. Rendered (again) on the
      // first update, once the height texture is on the graphics card (see update()).
      bake.setRenderToTexture(`${key}-bake`);
      scene.textures.get(`${key}-bake`).setFilter(Phaser.Textures.FilterMode.NEAREST);
      this.bake = bake;
    }

    const st = this.state;
    const gridW = this.gridW;
    const gridH = this.gridH;
    const zMax = this.zMax;
    this.shader = scene.add
      .shader(
        {
          name: 'light-b',
          fragmentSource: FRAG,
          setupUniforms: (set: (name: string, value: unknown) => void) => {
            set('uHeight', 0);
            set('uInfo', 1);
            set('uMask', 2);
            set('uSprites', 3);
            set('uNormals', 4);
            set('uBakeTex', 5);
            set('uBakeT', T);
            set('uLightSlot[0]', st.lightSlot);
            set('uMaskFlip', 1);
            set('uView', st.view);
            set('uMaskOrigin', st.maskOrigin);
            set('uMaskSize', [MASK_W, MASK_H]);
            set('uGrid', [gridW, gridH]);
            set('uOrigin', [origin, origin]);
            set('uZMax', zMax);
            set('uScroll', st.scroll);
            set('uAmbient', st.sun.ambient);
            set('uSunDir', st.sun.dir);
            set('uSunCol', st.sun.colour);
            set('uLightPos[0]', st.lightPos);
            set('uLightCol[0]', st.lightCol);
            set('uLightCount', st.lightCount);
            set('uOcc[0]', st.occ);
            set('uOcc2[0]', st.occ2);
            set('uOccCount', st.occCount);
            set('uBlob[0]', st.blobs);
            set('uBlobCount', st.blobCount);
            set('uDebug', DEBUG);
            set('uTime', st.time);
            set('uClouds', st.clouds);
          },
        } as unknown as Phaser.Types.GameObjects.Shader.ShaderQuadConfig,
        0,
        0,
        VIEW_WIDTH,
        VIEW_HEIGHT,
        [`${key}-h`, `${key}-i`, this.mask.texture.key, `${key}-s`, this.normals.texture.key, fixed ? `${key}-bake` : `${key}-h`],
      )
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(depth)
      .setName(LIGHT_LAYER_NAME);
    registerLightBlend(scene.game);
    if (quality === 'light') {
      // The shader still renders each frame (it stays on the display list), but into its own picture.
      this.shader.setRenderToTexture(`${key}-lo`);
      scene.textures.get(`${key}-lo`).setFilter(Phaser.Textures.FilterMode.NEAREST);
      this.lowRes = scene.add
        .image(0, 0, `${key}-lo`)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(depth + 0.5)
        .setName(LIGHT_LAYER_NAME);
      if (blend2x >= 0) this.lowRes.setBlendMode(blend2x);
    } else if (blend2x >= 0) this.shader.setBlendMode(blend2x);

    // Step B3: the air, over the light. Same view, textures and lights; its own numbers.
    this.air = scene.add
      .shader(
        {
          name: 'air-b',
          fragmentSource: FRAG_AIR,
          setupUniforms: (set: (name: string, value: unknown) => void) => {
            set('uHeight', 0);
            set('uInfo', 1);
            set('uMask', 2);
            set('uSprites', 3);
            set('uMaskFlip', 1);
            set('uView', st.view);
            set('uMaskOrigin', st.maskOrigin);
            set('uMaskSize', [MASK_W, MASK_H]);
            set('uGrid', [gridW, gridH]);
            set('uOrigin', [origin, origin]);
            set('uZMax', zMax);
            set('uZMin', zMin);
            set('uScroll', st.scroll);
            set('uLightPos[0]', st.lightPos);
            set('uLightCol[0]', st.lightCol);
            set('uLightCount', st.lightCount);
            set('uTime', st.time);
            set('uFog', st.fog);
            set('uFogCol', st.fogCol);
            set('uHaze', st.haze);
            set('uHazeCol', st.hazeCol);
            set('uShafts', st.shafts);
            set('uShaftCol', st.shaftCol);
            set('uGlow', st.glow);
            set('uSparkle', st.sparkle);
          },
        } as unknown as Phaser.Types.GameObjects.Shader.ShaderQuadConfig,
        0,
        0,
        VIEW_WIDTH,
        VIEW_HEIGHT,
        [`${key}-h`, `${key}-i`, this.mask.texture.key, `${key}-s`],
      )
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(depth + 0.6)
      .setName(LIGHT_LAYER_NAME);
    if (quality === 'light') {
      this.air.setRenderToTexture(`${key}-alo`);
      scene.textures.get(`${key}-alo`).setFilter(Phaser.Textures.FilterMode.NEAREST);
      this.airLowRes = scene.add
        .image(0, 0, `${key}-alo`)
        .setOrigin(0, 0)
        .setScrollFactor(0)
        .setDepth(depth + 0.7)
        .setName(LIGHT_LAYER_NAME);
      if (blendAir >= 0) this.airLowRes.setBlendMode(blendAir);
    } else if (blendAir >= 0) this.air.setBlendMode(blendAir);
  }

  destroy(): void {
    this.shader.destroy();
    this.mask.destroy();
    this.normals.destroy();
    this.lowRes?.destroy();
    this.bake?.destroy();
    this.air.destroy();
    this.airLowRes?.destroy();
  }

  setVisible(on: boolean): void {
    this.visible = on;
    this.shader.setVisible(on);
    this.lowRes?.setVisible(on);
    this.air.setVisible(on && this.airOn);
    this.airLowRes?.setVisible(on && this.airOn);
  }

  /** Update for this frame: what stands where, the lights, and the sun. */
  /**
   * Update for this frame: what stands where, the lights, and the sun.
   * `view` is the part of the course on screen, in the course's own pixels:
   * by default what the camera shows (the course screen); a screen that draws
   * its world scaled onto a picture (the walking places) passes its own.
   */
  /**
   * `blobs`: small dark patches on the ground (grid x, y; radius in tiles; how dark, 0 to 1), at most 4:
   * the shadow straight under the hero or the ball.
   */
  update(
    sprites: readonly StandingSprite[],
    lights: readonly PointLight[],
    sun: SunLight,
    view?: { x: number; y: number; w: number; h: number },
    blobs: readonly { x: number; y: number; r: number; dark: number }[] = [],
    air: AirB | null = null,
  ): void {
    // Step B3: the air's numbers (null: the air switched off).
    this.airOn = !!air;
    this.air.setVisible(this.visible && this.airOn);
    this.airLowRes?.setVisible(this.visible && this.airOn);
    const sa = this.state;
    sa.time = (this.scene.time.now / 1000) % 3600;
    sa.clouds = air?.clouds ?? 0;
    sa.fog = air?.fog ?? 0;
    sa.fogCol = [...(air?.fogColour ?? [0, 0, 0])];
    sa.haze = air?.haze ?? 0;
    sa.hazeCol = [...(air?.hazeColour ?? [0, 0, 0])];
    sa.shafts = air?.shafts ?? 0;
    sa.shaftCol = [...(air?.shaftColour ?? [0, 0, 0])];
    sa.glow = air?.glow ?? 0;
    sa.sparkle = air?.sparkle ?? 0;
    this.state.blobs.fill(0);
    blobs.slice(0, 4).forEach((b, k) => this.state.blobs.set([b.x, b.y, b.r, b.dark], k * 4));
    this.state.blobCount = Math.min(4, blobs.length);
    const cam = this.scene.cameras.main;
    const st = this.state;
    if (this.bake && !this.baked) {
      this.bake.renderImmediate();
      this.baked = true;
    }
    // The camera's own zoom (the opening zoom, the overview): the screen shows 384 x 216 divided by it.
    const zoom = cam.zoom / RENDER_SCALE;
    let sx = view?.x ?? cam.scrollX;
    let sy = view?.y ?? cam.scrollY;
    let vw = view?.w ?? VIEW_WIDTH / zoom;
    let vh = view?.h ?? VIEW_HEIGHT / zoom;
    if (this.lowRes) {
      // One texel per art pixel of the course, lined up with the art's grid: start at a whole art pixel,
      // one texel wider and taller, and shift the picture back by the camera's fraction of a pixel.
      // `k` turns the course's pixels into this screen's units (1, or the walking places' picture scale).
      const k = (VIEW_WIDTH / zoom) / vw;
      const fx = sx - Math.floor(sx);
      const fy = sy - Math.floor(sy);
      sx = Math.floor(sx);
      sy = Math.floor(sy);
      vw = Math.ceil(vw) + 1;
      vh = Math.ceil(vh) + 1;
      this.shader.setSize(vw, vh);
      this.lowRes.setPosition(-fx * k, -fy * k).setDisplaySize(vw * k, vh * k);
      this.air.setSize(vw, vh);
      this.airLowRes?.setPosition(-fx * k, -fy * k).setDisplaySize(vw * k, vh * k);
    } else {
      this.shader.setSize(VIEW_WIDTH / zoom, VIEW_HEIGHT / zoom);
      this.air.setSize(VIEW_WIDTH / zoom, VIEW_HEIGHT / zoom);
    }
    st.scroll = [sx, sy];
    st.view = [vw, vh];
    const mx = Math.round(sx);
    const my = Math.round(sy);
    st.maskOrigin = [mx, my];
    const len = Math.hypot(...sun.dir) || 1;
    st.sun = { ...sun, dir: [sun.dir[0] / len, sun.dir[1] / len, sun.dir[2] / len] };

    // The mask: each visible standing sprite in its own colour (red = its number), back to front.
    const shown = sprites.filter((s) => s.img.visible && s.img.alpha > 0.9).sort((a, b) => a.img.depth - b.img.depth).slice(0, MAX_SPRITES);
    const d = this.spriteData.data;
    d.fill(0);
    this.mask.clear();
    const saved: { img: Phaser.GameObjects.Image; tint: number; mode: Phaser.TintModes }[] = [];
    shown.forEach((s, i) => {
      const n = i + 1;
      // Bytes in order: gx hi, gx lo, gy hi | gy lo, z hi, z lo | foot y hi, foot y lo, glow.
      const bytes: number[] = [];
      for (const v of [s.x * 256, s.y * 256, (s.z + 32) * 256, (s.img.y + 8192) * 4]) {
        const q = Math.max(0, Math.min(65535, Math.round(v)));
        bytes.push(q >> 8, q & 255);
      }
      bytes.push(Math.round(Math.max(0, Math.min(1, s.glow ?? 0)) * 255));
      for (let k = 0; k < 9; k++) d[Math.floor(k / 3) * 1024 + n * 4 + (k % 3)] = bytes[k]!;
      saved.push({ img: s.img, tint: s.img.tintTopLeft, mode: s.img.tintMode });
      s.img.setTint(n << 16).setTintMode(Phaser.TintModes.FILL);
      this.mask.draw(s.img, -mx, -my);
    });
    for (let i = 0; i < 768; i++) d[i * 4 + 3] = 255;
    this.mask.render();
    for (const s of saved) s.img.setTint(s.tint).setTintMode(s.mode);
    // The normal maps: each sprite drawn again, in the same order and place, with its "<id>~n"
    // picture (a themed sprite "<id>@<theme>" uses its plain one's). Drawing happens at render(),
    // so the pictures are swapped for all of them first and put back after.
    this.normals.clear();
    const textures = this.scene.textures;
    const swapped: { img: Phaser.GameObjects.Image; key: string; frame: string | number; tint: number; mode: Phaser.TintModes }[] = [];
    for (const s of shown) {
      const key = s.img.texture.key;
      const nkey = `${key.split('@')[0]}~n`;
      if (!textures.exists(nkey)) continue;
      const frame = s.img.frame.name;
      // A tint (an enemy's element, a defeated grey) would change the directions: draw untinted.
      swapped.push({ img: s.img, key, frame, tint: s.img.tintTopLeft, mode: s.img.tintMode });
      s.img.setTexture(nkey, frame).setTint(0xffffff).setTintMode(Phaser.TintModes.MULTIPLY);
      this.normals.draw(s.img, -mx, -my);
    }
    this.normals.render();
    for (const w of swapped) w.img.setTexture(w.key, w.frame).setTint(w.tint).setTintMode(w.mode);
    this.spriteTex.getContext().putImageData(this.spriteData, 0, 0);
    this.spriteTex.refresh();

    // Shadow casters: the standing sprites nearest the view, as upright cylinders.
    st.occ.fill(0);
    st.occ2.fill(0);
    const casters = shown.map((s, i) => ({ s, i })).filter(({ s }) => s.occludes).slice(0, MAX_OCCLUDERS);
    casters.forEach(({ s, i }, k) => {
      const h = s.img.displayOriginY / 16;
      const r = s.radius ?? Math.max(0.08, (s.img.width * 0.32) / 22.6);
      st.occ.set([s.x, s.y, s.z, r], k * 4);
      st.occ2.set([h, i + 1, 0, 0], k * 4);
    });
    st.occCount = NO_OCC ? 0 : casters.length;

    // Lights: the ones nearest the middle of the view.
    const mid = { x: sx + vw / 2, y: sy + vh / 2 };
    const near = [...lights]
      .map((l) => ({ l, d: Math.hypot((l.x - l.y) * 16 - mid.x, (l.x + l.y) * 8 - l.z * 16 - mid.y) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_LIGHTS);
    st.lightPos.fill(0);
    st.lightCol.fill(0);
    st.lightSlot.fill(-1);
    near.forEach(({ l }, k) => {
      st.lightPos.set([l.x, l.y, l.z, l.radius], k * 4);
      st.lightCol.set([l.r, l.g, l.b, 0], k * 4);
      if (l.fixed) st.lightSlot[k] = this.slotOf.get(lightKey(l)) ?? -1;
    });
    st.lightCount = near.length;
  }
}
