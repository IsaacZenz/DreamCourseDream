/**
 * Stinkpuff art (owner, 2026-12-10; art/source/stinkpuff-v1/): the attack's
 * burst frame (2) starts on the step of the game's `puff` event, never on the
 * ring telegraph (`puffMark`); the poison wisps play from the puff on their own
 * clock; a ball landing on its back (the aerial pin) never sets off an attack.
 * These tests drive the real simulation the way the course scene does and
 * check the frames against what the game did. They also check the game's
 * puff rules are the same as before the art.
 */
import { describe, expect, it } from 'vitest';
import { ENEMY_ANIMS } from '../src/content/enemyAnims';
import { OBJECTS } from '../src/content/objects';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { EnemyAnimator, frameStart, FxPlayer, LaunchWatch, type AnimFrame, type FxFrame } from '../src/render/enemyAnim';
import { DT } from '../src/sim/ball';
import { parseCourse } from '../src/sim/course';
import { createPlay, drainLog, takeShot, tick, type PlayEvent, type PlayState } from '../src/sim/play';
import manifest from '../assets/manifest.json';

const SHEET = ENEMY_ANIMS.get('stinkpuff')!;
const ATTACK = SHEET.animations.attack!;
const DEFEAT = SHEET.animations.defeat;
const sprites = manifest.sprites as Record<string, { frameWidth: number; frameHeight: number; frames: string[]; anchor: number[] }>;

/** A flat meadow with a Stinkpuff at (5.5, 2.5) and the ball at `ball`. */
function meadow(ball: [number, number], rank = 0): PlayState {
  const rows: string[] = [];
  for (let y = 0; y < 5; y++) {
    const row: string[] = [];
    for (let x = 0; x < 11; x++) row.push(x === 0 || y === 0 || x === 10 || y === 4 ? 'g5' : 'g1');
    rows.push(row.join(' '));
  }
  const r = parseCourse({
    format: 3, name: 'puff', legend: { g: 'grass' }, tiles: rows, start: ball, exit: [9, 3], quota: 0,
    objects: [{ id: 'stinkpuff', at: [5, 2], ...(rank && { rank }) }],
  });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return createPlay(r.course, DEFAULT_TUNING, { seed: 'puff' });
}

interface Seen {
  step: number;
  frame: AnimFrame | null;
  fx: Map<string, FxFrame>;
  events: PlayEvent[];
}

/** Run the game for up to `max` steps (until the player can shoot again), animating the Stinkpuff as the course scene does. */
function watch(p: PlayState, a: EnemyAnimator, fx: FxPlayer, max: number): Seen[] {
  const e = p.enemies[0]!;
  const w = new LaunchWatch();
  const seen: Seen[] = [];
  const ms = () => p.clock * DT * 1000;
  for (let i = 0; i < max && p.status === 'playing'; i++) {
    tick(p);
    const events = drainLog(p);
    for (const ev of events) {
      if (ev.kind === 'puff' && ev.enemy === e.uid) {
        w.forget(ev.enemy);
        if (!e.defeated) a.spat(ms());
        fx.play('attack', ATTACK, ms(), ATTACK.releaseFrameIndex);
      }
      if (ev.kind === 'hit' && ev.damage > 0 && !e.defeated) a.hurt(ms());
      if (ev.kind === 'defeat') {
        a.defeat(ms());
        fx.play('defeat', DEFEAT, ms());
      }
    }
    a.update(ms(), 0, false);
    w.look(p);
    if (!e.defeated) w.due(e, a, ms());
    seen.push({ step: p.clock, frame: a.frame(ms()), fx: fx.frames(ms()), events });
  }
  return seen;
}

const shoot = (p: PlayState, angle: number, power: number, type: 'ground' | 'lofted' = 'ground') => takeShot(p, { angle, power, type, topSpin: 0, sideSpin: 0 });

describe('Stinkpuff art data', () => {
  it('is the approved 20 x 17 art with its feet on the anchor, and the wisps share that foot point', () => {
    for (const id of ['stinkpuff', 'stinkpuff-attack-sw', 'stinkpuff-hurt-sw', 'stinkpuff-defeat-sw']) {
      expect(sprites[id], id).toMatchObject({ frameWidth: 20, frameHeight: 17, anchor: [10, 15] });
    }
    for (const id of ['stinkpuff-poison-wisps-fx', 'stinkpuff-defeat-wisp-fx']) {
      expect(sprites[id], id).toMatchObject({ frameWidth: 40, frameHeight: 32, anchor: [20, 23] });
      // Gas casts no shading of its own.
      expect(sprites[`${id}~n`]).toBeUndefined();
    }
    // The character canvas sits at [10, 8] in the effect canvas: the same foot point.
    expect(20 - 10).toBe(10);
    expect(23 - 15).toBe(8);
    const def = OBJECTS.get('stinkpuff');
    expect(def?.kind === 'enemy' && def.sprite).toBe('stinkpuff');
    expect(SHEET.animations.idle.art.left).toBe('stinkpuff');
    expect(ATTACK.fx).toBe('stinkpuff-poison-wisps-fx');
    expect(DEFEAT.fx).toBe('stinkpuff-defeat-wisp-fx');
    expect(ATTACK.releaseEvent).toBe('puff');
  });

  it('its rules are unchanged: puff ring 1.5, hit puff 1.2, poison, weak from above, never touches', () => {
    const def = OBJECTS.get('stinkpuff');
    if (def?.kind !== 'enemy') throw new Error('no stinkpuff');
    expect(def.behaviour).toEqual({ kind: 'pulse', radius: 1.5, hitRadius: 1.2, status: 'poisoned' });
    expect(def.contact).toBe('never');
    expect(def.weakSpots).toEqual(['above']);
    expect(def.stats).toMatchObject({ health: 1, outerRadius: 2.5, innerRadius: 1.2 });
  });

  it('skips the preview holds in play: hurt is red from the hit to the end, attack bursts 320 ms after it starts', () => {
    const a = new EnemyAnimator(SHEET);
    a.hurt(1000);
    const shown = [1000, 1060, 1100, 1200, 1265].map((t) => {
      a.update(t, 0, false);
      return a.frame(t)!;
    });
    // Frames 1-3 are the red ones; frame 0 and 4 are the idle pose.
    expect(shown.map((f) => [f.anim, f.frame])).toEqual([['hurt', 1], ['hurt', 1], ['hurt', 2], ['hurt', 3], ['hurt', 3]]);
    a.update(1271, 0, false);
    expect(a.frame(1271)).toMatchObject({ anim: 'idle', frame: 0 });
    expect(frameStart(ATTACK, 2)).toBe(320);
  });
});

describe('Stinkpuff puff on its turn, on the real simulation', () => {
  it('the ring telegraph starts nothing; the burst frame and the wisps start on the puff step', () => {
    // Stop inside its outer radius: it wakes and marks its ring; the next turn it puffs.
    const p = meadow([3, 2]);
    shoot(p, 0, 0.02);
    const a = new EnemyAnimator(SHEET, 'left');
    const fx = new FxPlayer();
    const first = watch(p, a, fx, 3000);
    expect(first.some((s) => s.events.some((ev) => ev.kind === 'puffMark'))).toBe(true);
    expect(first.some((s) => s.events.some((ev) => ev.kind === 'puff'))).toBe(false);
    expect(first.every((s) => s.frame?.anim === 'idle'), 'the telegraph alone never plays the attack').toBe(true);
    expect(first.every((s) => s.fx.size === 0)).toBe(true);

    shoot(p, Math.PI, 0.02);
    const seen = watch(p, a, fx, 3000);
    const at = seen.findIndex((s) => s.events.some((ev) => ev.kind === 'puff'));
    expect(at, 'it puffed').toBeGreaterThan(0);
    expect(seen[at]!.frame).toMatchObject({ anim: 'attack', frame: 2, art: 'stinkpuff-attack-sw' });
    expect(seen[at - 1]!.frame).toMatchObject({ anim: 'attack', frame: 1 });
    // The wisps begin on the puff step, on their first drawn frame (2), and not a step before.
    expect(seen[at]!.fx.get('attack')).toEqual({ art: 'stinkpuff-poison-wisps-fx', frame: 2 });
    expect(seen[at - 1]!.fx.size).toBe(0);
    // Foreseen: the swell (frame 1) started up to 320 ms (38 steps) before; after a soft tap the
    // puff comes about 36 steps after the shot, so then it starts as soon as the shot does.
    const start = seen.findIndex((s) => s.frame?.anim === 'attack');
    expect(seen[start]!.frame!.frame).toBe(1);
    expect(at - start).toBeGreaterThanOrEqual(Math.min(at, Math.floor(320 / (DT * 1000))) - 1);
    // Body and wisps stay frame for frame together, through 3, 4, 5, then back to idle.
    const after = seen.slice(at);
    for (const s of after) if (s.frame?.anim === 'attack') expect(s.fx.get('attack')?.frame).toBe(s.frame.frame);
    expect([...new Set(after.filter((s) => s.frame?.anim === 'attack').map((s) => s.frame!.frame))]).toEqual([2, 3, 4, 5]);
    expect(after.find((s) => s.frame?.anim !== 'attack')?.frame).toMatchObject({ anim: 'idle' });
    expect(after.at(-1)!.fx.size).toBe(0);
  });
});

describe('Stinkpuff hit by the ball', () => {
  it('a side hit puffs (poison as before); defeat follows on the same step and the wisps still play', () => {
    const p = meadow([1, 2]);
    shoot(p, 0, 0.5);
    const a = new EnemyAnimator(SHEET, 'left');
    const fx = new FxPlayer();
    const seen = watch(p, a, fx, 3000);
    const at = seen.findIndex((s) => s.events.some((ev) => ev.kind === 'puff'));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(seen[at]!.events.some((ev) => ev.kind === 'puff' && ev.hit)).toBe(true);
    expect(p.ballStatuses.map((s) => s.id)).toContain('poisoned');
    // One hit kills it: the defeat strip shows, from its first red frame, with both wisp strips.
    expect(seen[at]!.frame).toMatchObject({ anim: 'defeat', frame: 1 });
    expect(seen[at]!.fx.get('attack')?.frame).toBe(2);
    expect(seen[at]!.fx.has('defeat')).toBe(true);
    // The defeat plays out to its empty frame and the Stinkpuff is removed.
    expect(seen.some((s) => s.frame === null)).toBe(true);
    expect(seen.at(-1)!.fx.size).toBe(0);
  });

  it('a veteran that survives a side hit puffs, then turns red', () => {
    const p = meadow([1, 2], 1);
    shoot(p, 0, 0.5);
    const a = new EnemyAnimator(SHEET, 'left');
    const seen = watch(p, a, new FxPlayer(), 3000);
    const at = seen.findIndex((s) => s.events.some((ev) => ev.kind === 'puff'));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(p.enemies[0]!.defeated).toBe(false);
    expect(seen[at]!.frame).toMatchObject({ anim: 'hurt', frame: 1 });
    expect(seen[at]!.fx.get('attack')?.frame).toBe(2);
  });

  it('the aerial pin (the ball comes down on its back) never puffs and never plays the attack', () => {
    // Search lofted shots for one that lands on it: the game's rule is that it never puffs then.
    let pinned = 0;
    for (let k = 0; k < 60; k++) {
      const p = meadow([2, 2]);
      shoot(p, 0, 0.2 + k * 0.006, 'lofted');
      const a = new EnemyAnimator(SHEET, 'left');
      const seen = watch(p, a, new FxPlayer(), 3000);
      const hitAt = seen.findIndex((s) => s.events.some((ev) => ev.kind === 'hit'));
      if (hitAt < 0) continue;
      const puffAt = seen.findIndex((s) => s.events.some((ev) => ev.kind === 'puff'));
      if (puffAt >= 0 && puffAt <= hitAt) continue; // a side hit (it rolled in after landing)
      pinned++;
      expect(seen.slice(0, hitAt + 1).some((s) => s.frame?.anim === 'attack'), `power ${0.2 + k * 0.006}`).toBe(false);
      expect(seen[hitAt]!.fx.has('attack')).toBe(false);
      expect(seen[hitAt]!.frame?.anim).toBe('defeat');
    }
    expect(pinned, 'some lofted shot lands on its back').toBeGreaterThan(0);
  });
});

describe('Stinkpuff animator', () => {
  it('a puff nobody foresaw starts straight on the burst frame', () => {
    const a = new EnemyAnimator(SHEET);
    a.spat(500);
    expect(a.frame(500)).toMatchObject({ anim: 'attack', frame: 2 });
  });

  it('a foreseen puff that never comes stands back down within a few steps', () => {
    const a = new EnemyAnimator(SHEET);
    a.spit(1000);
    a.update(700, 0, false);
    expect(a.frame(700)).toMatchObject({ anim: 'attack', frame: 1 });
    a.update(1000, 0, false);
    expect(a.frame(1000)).toMatchObject({ anim: 'attack', frame: 2 });
    a.update(1000 + ATTACK.releaseGraceMs! + 10, 0, false);
    expect(a.frame(1060)).toMatchObject({ anim: 'idle' });
  });

  it('wisps are display only: the effect player plays out on its own clock and ends', () => {
    const fx = new FxPlayer();
    fx.play('attack', ATTACK, 0, 2);
    expect(fx.frames(0).get('attack')?.frame).toBe(2);
    expect(fx.frames(100).get('attack')?.frame).toBe(3);
    expect(fx.frames(100 + 140 + 180 + 250).size).toBe(0);
  });
});
