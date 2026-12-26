/**
 * Round 9L step B4 (sheet section 2.5): each theme's small moving pixels (dust,
 * pollen, spores, midges, leaves, sparkles, embers...). Display only: they use
 * ordinary randomness, live in the view around the camera, and never touch
 * the game. The kinds and their numbers are data (`PARTICLES_B`).
 *
 * Ones that glow are drawn over the light (the dark never hides them); the
 * rest are drawn under it, so they are lit and shaded like everything else.
 */
import Phaser from 'phaser';
import type { ParticleKind } from '../../content/atmosphere';
import type { Manifest } from '../manifest';

interface Mote {
  readonly img: Phaser.GameObjects.Image;
  readonly kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  phase: number;
  /** A swarm's centre. */
  hx: number;
  hy: number;
}

/** The part of the world on screen, in the camera's own units. */
export interface ParticleView {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export class Particles {
  private readonly motes: Mote[] = [];
  private readonly scale: number;

  /**
   * `depthLit`: under the light layer (lit like the world); `depthGlow`: over it.
   * `scale`: the size of one art pixel in the camera's units (1 on a course; a
   * walking place draws its picture larger).
   */
  constructor(scene: Phaser.Scene, manifest: Manifest, kinds: readonly ParticleKind[], amount: number, depthLit: number, depthGlow: number, scale = 1) {
    this.scale = scale;
    for (const kind of kinds) {
      const n = Math.round(Math.min(40, kind.count) * Math.max(0, amount));
      const entry = manifest.sprites[kind.sprite];
      if (!entry) continue;
      for (let i = 0; i < n; i++) {
        const c = kind.colours[i % kind.colours.length]!;
        const tint = (Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255);
        const img = scene.add
          .image(0, 0, kind.sprite, 0)
          .setOrigin(entry.anchor[0] / entry.frameWidth, entry.anchor[1] / entry.frameHeight)
          .setScale(scale)
          .setTint(tint)
          .setDepth(kind.glow ? depthGlow : depthLit)
          .setVisible(false);
        this.motes.push({ img, kind, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 0, phase: Math.random() * 6.283, hx: 0, hy: 0 });
      }
    }
  }

  destroy(): void {
    for (const m of this.motes) m.img.destroy();
    this.motes.length = 0;
  }

  setVisible(on: boolean): void {
    for (const m of this.motes) m.img.setVisible(on && m.life > 0);
  }

  /** Move everything on by `dtMs`, keeping it in the view (a little margin round it). */
  update(dtMs: number, view: ParticleView): void {
    const dt = Math.min(0.1, dtMs / 1000);
    const pad = 12 * this.scale;
    for (const m of this.motes) {
      const k = m.kind;
      const outside = m.x < view.x - pad || m.x > view.x + view.w + pad || m.y < view.y - pad || m.y > view.y + view.h + pad;
      if (m.life <= 0 || m.age >= m.life || outside) this.spawn(m, view, m.life <= 0);
      m.age += dt;
      const sp = k.speed * this.scale;
      const t = m.age + m.phase;
      switch (k.motion) {
        case 'drift':
          m.vx += (Math.random() - 0.5) * sp * dt * 2;
          m.vy += (Math.random() - 0.5) * sp * dt * 2;
          m.vx = Phaser.Math.Clamp(m.vx, -sp, sp);
          m.vy = Phaser.Math.Clamp(m.vy, -sp, sp);
          break;
        case 'fall':
          m.vx = Math.sin(t * 1.3) * sp * 0.3;
          m.vy = sp;
          break;
        case 'rise':
          m.vx = Math.sin(t * 1.1) * sp * 0.4;
          m.vy = -sp;
          break;
        case 'tumble':
          m.vx = Math.sin(t * 1.6) * sp * 0.9 + sp * 0.25;
          m.vy = sp * (0.6 + 0.4 * Math.abs(Math.cos(t * 1.6)));
          m.img.setFrame(Math.floor(t * 6) % 4);
          break;
        case 'swarm':
          m.vx += ((m.hx - m.x) * 3 + (Math.random() - 0.5) * sp * 6) * dt;
          m.vy += ((m.hy - m.y) * 3 + (Math.random() - 0.5) * sp * 6) * dt;
          m.vx *= 0.96;
          m.vy *= 0.96;
          break;
      }
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      // Fade in and out over its life; a twinkle pulses on top.
      const f = Math.min(1, m.age / 0.8, (m.life - m.age) / 0.8);
      const tw = k.twinkle ? 0.55 + 0.45 * Math.sin(t * 5) : 1;
      // Whole screen pixels only: the art grid's look is kept by the 1-pixel size.
      m.img.setPosition(m.x, m.y).setAlpha(Math.max(0, k.alpha * f * tw)).setVisible(true);
    }
  }

  /** Start a particle again somewhere in the view (anywhere at first; later from the side it drifts in from). */
  private spawn(m: Mote, view: ParticleView, first: boolean): void {
    const k = m.kind;
    m.age = 0;
    m.life = k.life * (0.7 + Math.random() * 0.6);
    m.x = view.x + Math.random() * view.w;
    m.y = view.y + Math.random() * view.h;
    if (!first && (k.motion === 'fall' || k.motion === 'tumble')) m.y = view.y + Math.random() * view.h * 0.5;
    if (!first && k.motion === 'rise') m.y = view.y + view.h * (0.5 + Math.random() * 0.5);
    m.vx = 0;
    m.vy = 0;
    // Midges keep together in a few small clouds.
    const cloud = Math.floor(Math.random() * 3);
    m.hx = view.x + view.w * (0.25 + cloud * 0.25);
    m.hy = view.y + view.h * (0.3 + (cloud % 2) * 0.35);
    if (k.motion === 'swarm') {
      m.x = m.hx + (Math.random() - 0.5) * 16 * this.scale;
      m.y = m.hy + (Math.random() - 0.5) * 10 * this.scale;
    }
  }
}
