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

/** The sprite mask, in art pixels: big enough for the view zoomed out to about 0.38 (the overview). */
const MASK_W = 1024;
const MASK_H = 576;

/** The light layer's name, so screens that hide their HUD (pinned to the screen, like the light) can leave it. */
export const LIGHT_LAYER_NAME = 'light-layer';

const MAX_LIGHTS = 16;
const NO_OCC = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('noocc') === '1';
/** `?lightdebug=1` position, `2` normal, `3` sun shadow, instead of light (for checking the shader). */
const DEBUG = typeof window !== 'undefined' ? Number(new URLSearchParams(window.location.search).get('lightdebug') ?? 0) : 0;
const MAX_OCCLUDERS = 32;
const MAX_SPRITES = 254;

/** The blend mode index of "double multiply" (result = 2 x light x art), registered once. */
let blend2x = -1;
export function registerLightBlend(game: Phaser.Game): void {
  const r = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
  if (blend2x >= 0 || !r.gl) return;
  const gl = r.gl;
  r.addBlendMode([gl.DST_COLOR, gl.SRC_COLOR], gl.FUNC_ADD);
  // Phaser 4.2.1's addBlendMode returns one less than the new mode's index, so read it from the list.
  blend2x = r.blendModes.length - 1;
}

const FRAG = `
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
uniform float uDebug;

// Ground height (tiles) at grid point g, and the tile's ground-bump lift (tiles); far below when there is no ground.
vec2 terrainHL(vec2 g) {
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

// The grid point under screen point s at height z (tiles).
vec2 gridAt(vec2 s, float z) {
  float u = s.x / 16.0;
  float v = (s.y + z * 16.0) / 8.0;
  return vec2((u + v) * 0.5, (v - u) * 0.5);
}

bool castTerrain(vec2 s, out vec3 P) {
  float z = uZMax;
  float prev = z;
  for (int i = 0; i < 400; i++) {
    if (z < -0.75) break;
    if (terrainH(gridAt(s, z)) >= z) {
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

// 1 if nothing blocks the way from P along dir for maxT tiles, else 0.
float visible(vec3 P, vec3 dir, float maxT, float self, vec2 lightXY, float isPoint) {
  float t = 0.04;
  for (int i = 0; i < 300; i++) {
    if (t > maxT) break;
    vec3 q = P + dir * t;
    if (q.z > uZMax + 0.1) break;
    if (shadowH(q.xy) > q.z + 0.01) return 0.0;
    t += 0.05;
  }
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

float maskIndex(vec2 sc) {
  vec2 uv = (floor(sc - uMaskOrigin) + 0.5) / uMaskSize;
  if (uMaskFlip > 0.5) uv.y = 1.0 - uv.y;
  vec4 m = texture2D(uMask, uv);
  if (m.a < 0.9) return 0.0;
  return floor(m.r * 255.0 + 0.5);
}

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
  for (int k = 0; k < 4; k++) {
    if (hit) break;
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
  if (uDebug > 2.5) { float v = visible(P + N * 0.03, uSunDir, 16.0, self, vec2(0.0), 0.0); gl_FragColor = vec4(v, v, v, 1.0); return; }
  // Sprites are drawn with their own shading already, so light wraps round them
  // (half the sun reaches even the far side) instead of darkening them fully.
  vec3 L = sprite ? uAmbient * 1.15 : uAmbient * (0.85 + 0.15 * max(N.z, 0.0));
  vec3 start = P + N * 0.03;
  if (uSunCol.r + uSunCol.g + uSunCol.b > 0.001) {
    float nd = sprite ? 0.55 + 0.45 * dot(N, uSunDir) : max(dot(N, uSunDir), 0.0);
    if (nd > 0.0) L += uSunCol * nd * visible(start, uSunDir, 16.0, self, vec2(0.0), 0.0);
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
    L += uLightCol[i].rgb * nd * att * visible(start, dir, dist - 0.08, self, lp.xy, 1.0);
  }
  // A glowing sprite (enemies) is never lit darker than its glow.
  L = max(L, vec3(glow));
  gl_FragColor = vec4(clamp(L * 0.5, 0.0, 1.0), 1.0);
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
  private state = {
    scroll: [0, 0],
    view: [VIEW_WIDTH, VIEW_HEIGHT],
    maskOrigin: [0, 0],
    sun: { ambient: [1, 1, 1], dir: [0, 0, 1], colour: [0, 0, 0] } as SunLight,
    lightPos: new Float32Array(MAX_LIGHTS * 4),
    lightCol: new Float32Array(MAX_LIGHTS * 4),
    lightCount: 0,
    occ: new Float32Array(MAX_OCCLUDERS * 4),
    occ2: new Float32Array(MAX_OCCLUDERS * 4),
    occCount: 0,
  };

  constructor(scene: Phaser.Scene, course: Course, depth: number, key: string, quality: 'full' | 'light' = 'full') {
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

    // Big enough for the overview's zoomed-out view (down to MASK_SCALE of the normal zoom).
    this.mask = scene.add.renderTexture(0, 0, MASK_W, MASK_H).setVisible(false);
    this.normals = scene.add.renderTexture(0, 0, MASK_W, MASK_H).setVisible(false);
    // Per sprite, three texels down a column (red, green, blue only: browsers alter colours where alpha isn't 255).
    this.spriteTex = scene.textures.createCanvas(`${key}-s`, 256, 3)!;
    this.spriteData = this.spriteTex.getContext().createImageData(256, 3);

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
            set('uMaskFlip', 1);
            set('uView', st.view);
            set('uMaskOrigin', st.maskOrigin);
            set('uMaskSize', [MASK_W, MASK_H]);
            set('uGrid', [gridW, gridH]);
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
            set('uDebug', DEBUG);
          },
        } as unknown as Phaser.Types.GameObjects.Shader.ShaderQuadConfig,
        0,
        0,
        VIEW_WIDTH,
        VIEW_HEIGHT,
        [`${key}-h`, `${key}-h`, this.mask.texture.key, `${key}-s`, this.normals.texture.key],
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
  }

  destroy(): void {
    this.shader.destroy();
    this.mask.destroy();
    this.normals.destroy();
    this.lowRes?.destroy();
  }

  setVisible(on: boolean): void {
    this.shader.setVisible(on);
    this.lowRes?.setVisible(on);
  }

  /** Update for this frame: what stands where, the lights, and the sun. */
  /**
   * Update for this frame: what stands where, the lights, and the sun.
   * `view` is the part of the course on screen, in the course's own pixels:
   * by default what the camera shows (the course screen); a screen that draws
   * its world scaled onto a picture (the walking places) passes its own.
   */
  update(sprites: readonly StandingSprite[], lights: readonly PointLight[], sun: SunLight, view?: { x: number; y: number; w: number; h: number }): void {
    const cam = this.scene.cameras.main;
    const st = this.state;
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
    } else this.shader.setSize(VIEW_WIDTH / zoom, VIEW_HEIGHT / zoom);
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
    near.forEach(({ l }, k) => {
      st.lightPos.set([l.x, l.y, l.z, l.radius], k * 4);
      st.lightCol.set([l.r, l.g, l.b, 0], k * 4);
    });
    st.lightCount = near.length;
  }
}
