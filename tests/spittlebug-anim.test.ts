/**
 * Spittlebug art (owner, 2026-12-02; art/source/spittlebug-v1/): the attack's
 * release frame (3) starts on the step the game fires the spit (its `lob`
 * event), with the wind-up (frames 0-2) started early by the look-ahead, and
 * the bug faces where it spits. These tests drive the real simulation the way
 * the course scene does and check the frames against what the game did.
 */
import { describe, expect, it } from 'vitest';
import { ENEMY_ANIMS } from '../src/content/enemyAnims';
import { OBJECTS } from '../src/content/objects';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { EnemyAnimator, frameStart, LaunchWatch, screenFacing, type AnimFrame } from '../src/render/enemyAnim';
import { DT } from '../src/sim/ball';
import { parseCourse } from '../src/sim/course';
import { createPlay, drainLog, takeShot, tick, type PlayState } from '../src/sim/play';

const SHEET = ENEMY_ANIMS.get('spittlebug')!;
const ATTACK = SHEET.animations.attack!;

/** A flat meadow with a Spittlebug in the middle (5.5, 3.5) and the ball at `ball`. */
function meadow(ball: [number, number]): PlayState {
  const rows: string[] = [];
  for (let y = 0; y < 7; y++) {
    const row: string[] = [];
    for (let x = 0; x < 11; x++) row.push(x === 0 || y === 0 || x === 10 || y === 6 ? 'g2' : 'g1');
    rows.push(row.join(' '));
  }
  const r = parseCourse({
    format: 2, name: 'spit', legend: { g: 'grass' }, tiles: rows, start: ball, exit: [9, 5], quota: 1,
    objects: [{ id: 'spittlebug', at: [5, 3] }],
  });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return createPlay(r.course, DEFAULT_TUNING, { seed: 'spit' });
}

interface Seen {
  step: number;
  frame: AnimFrame | null;
  spit: boolean;
}

/** Run the game for `max` steps, animating the bug as the course scene does. */
function watch(p: PlayState, a: EnemyAnimator, max: number): Seen[] {
  const e = p.enemies[0]!;
  const w = new LaunchWatch();
  const seen: Seen[] = [];
  const ms = () => p.clock * DT * 1000;
  for (let i = 0; i < max && p.status === 'playing'; i++) {
    tick(p);
    let spit = false;
    for (const ev of drainLog(p)) {
      if (ev.kind === 'lob' && ev.enemy === e.uid) {
        spit = true;
        w.forget(ev.enemy);
        a.spat(ms(), screenFacing(e.fx - e.fy) ?? undefined);
      }
      if (ev.kind === 'hit' && ev.damage > 0 && !e.defeated) a.hurt(ms());
      if (ev.kind === 'defeat') a.defeat(ms());
    }
    a.update(ms(), e.vx - e.vy, Math.hypot(e.vx, e.vy) > 1e-9);
    w.look(p);
    w.due(e, a, ms());
    seen.push({ step: p.clock, frame: a.frame(ms()), spit });
  }
  return seen;
}

/** The bug is ready to spit at the ball on the next enemy turn; a soft tap away from it ends the player's turn. */
function spitAt(ball: [number, number], away: number): { p: PlayState; seen: Seen[] } {
  const p = meadow(ball);
  const e = p.enemies[0]!;
  e.activated = true;
  e.lobTarget = { x: p.ball.x, y: p.ball.y };
  takeShot(p, { angle: away, power: 0.12, type: 'ground', topSpin: 0, sideSpin: 0 });
  const a = new EnemyAnimator(SHEET, ball[0] < 5 ? 'right' : 'left');
  return { p, seen: watch(p, a, 1500) };
}

describe('Spittlebug animation data', () => {
  it('uses the delivered timings, releases on frame 3, and keeps its own sprite id for its standing picture', () => {
    expect(ATTACK.releaseFrameIndex).toBe(3);
    expect(ATTACK.durationsMs).toEqual([140, 130, 160, 90, 140, 240]);
    expect(frameStart(ATTACK, 3)).toBe(430);
    expect(SHEET.animations.idle.playback).toBe('loop');
    const def = OBJECTS.get('spittlebug');
    expect(def?.kind === 'enemy' && def.sprite).toBe('spittlebug');
    expect(SHEET.animations.idle.art.right).toBe('spittlebug');
  });
});

describe('Spittlebug spit, on the real simulation', () => {
  for (const [side, ball, away, facing, art] of [
    ['left', [2, 3], Math.PI, 'left', 'spittlebug-attack-sw'],
    ['right', [8, 3], 0, 'right', 'spittlebug-attack-se'],
  ] as const) {
    it(`ball to the screen-${side}: the release frame starts on the spit step, facing the ball`, () => {
      const { seen } = spitAt(ball as unknown as [number, number], away);
      const at = seen.findIndex((s) => s.spit);
      expect(at, 'the bug spat').toBeGreaterThan(0);
      // On the very step the spit leaves: frame 3, facing the ball.
      expect(seen[at]!.frame).toMatchObject({ anim: 'attack', frame: 3, facing, art });
      expect(seen[at - 1]!.frame).toMatchObject({ anim: 'attack', frame: 2 });
      // Foreseen: the wind-up started on frame 0, about 430 ms (52 steps) before.
      const start = seen.findIndex((s) => s.frame?.anim === 'attack');
      expect(seen[start]!.frame!.frame).toBe(0);
      expect(at - start).toBeGreaterThanOrEqual(Math.floor(430 / (DT * 1000)) - 1);
      // Then frames 4 and 5 once, and back to the idle loop, still facing the ball.
      const after = seen.slice(at).map((s) => s.frame!);
      const frames = [...new Set(after.filter((f) => f.anim === 'attack').map((f) => f.frame))];
      expect(frames).toEqual([3, 4, 5]);
      const back = after.find((f) => f.anim !== 'attack');
      expect(back).toMatchObject({ anim: 'idle', facing });
    });
  }
});

describe('Spittlebug animator', () => {
  it('a spit nobody foresaw starts straight on the release frame', () => {
    const a = new EnemyAnimator(SHEET);
    a.spat(500, 'left');
    expect(a.frame(500)).toMatchObject({ anim: 'attack', frame: 3, art: 'spittlebug-attack-sw' });
  });

  it('a foreseen spit is not restarted when it comes', () => {
    const a = new EnemyAnimator(SHEET);
    a.spit(1000, 'right');
    expect(a.frame(570)).toMatchObject({ anim: 'attack', frame: 0 });
    a.spat(1000, 'right');
    expect(a.frame(1000)).toMatchObject({ anim: 'attack', frame: 3 });
    expect(a.start).toBe(570);
  });

  it('never bites: a spitter ignores the bite timing', () => {
    const a = new EnemyAnimator(SHEET);
    a.bite(100);
    expect(a.frame(100)).toMatchObject({ anim: 'idle' });
  });

  it('defeat plays once, ending on its empty frame, then the enemy is removed', () => {
    const a = new EnemyAnimator(SHEET);
    a.defeat(0);
    a.update(560, 0, false);
    expect(a.frame(560)).toMatchObject({ anim: 'defeat', frame: 4 });
    a.update(640, 0, false);
    expect(a.frame(640)).toBeNull();
  });
});
