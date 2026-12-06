/**
 * Pouncehopper art (owner, 2026-12-02; art/source/pouncehopper-v1/): the launch
 * attack is split around the roll. Frames 0-1 wind up, frame 2 (the kick)
 * starts on the step the game launches it, the move loop plays while it rolls,
 * and frames 7-9 play once it stops. These tests drive the real simulation the
 * way the course scene does and check the frames against what the game did.
 */
import { describe, expect, it } from 'vitest';
import { ENEMY_ANIMS } from '../src/content/enemyAnims';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { EnemyAnimator, frameStart, LaunchWatch, launchesAhead, screenFacing, type AnimFrame } from '../src/render/enemyAnim';
import { DT } from '../src/sim/ball';
import { parseCourse } from '../src/sim/course';
import { createPlay, drainLog, takeShot, tick, type PlayState } from '../src/sim/play';

const SHEET = ENEMY_ANIMS.get('pouncehopper')!;
const ATTACK = SHEET.animations.attack!;
/** When the kick frame starts, after the wind-up starts: 420 + 150 ms. */
const LEAD = frameStart(ATTACK, 2);

/** A flat meadow (9 x 5 inside a raised rim) with a Pouncehopper in the middle and the ball at `ball`. */
function meadow(ball: [number, number]): PlayState {
  const rows: string[] = [];
  for (let y = 0; y < 7; y++) {
    const row: string[] = [];
    for (let x = 0; x < 11; x++) row.push(x === 0 || y === 0 || x === 10 || y === 6 ? 'g2' : 'g1');
    rows.push(row.join(' '));
  }
  const r = parseCourse({
    format: 2, name: 'hopper', legend: { g: 'grass' }, tiles: rows, start: ball, exit: [9, 5], quota: 1,
    objects: [{ id: 'pouncehopper', at: [5, 3] }],
  });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return createPlay(r.course, DEFAULT_TUNING, { seed: 'hopper' });
}

interface Seen {
  step: number;
  frame: AnimFrame;
  body: boolean;
  launch: boolean;
  /** The ball damaged the hopper this step. */
  hit: boolean;
}

/** Run the game until it is time to aim again, animating the hopper as the course scene does. */
function watch(p: PlayState, max = 3000): Seen[] {
  const e = p.enemies[0]!;
  const a = new EnemyAnimator(SHEET, 'right');
  const w = new LaunchWatch();
  const seen: Seen[] = [];
  const ms = () => p.clock * DT * 1000;
  for (let i = 0; i < max; i++) {
    tick(p);
    let launch = false;
    let hit = false;
    for (const ev of drainLog(p)) {
      if (ev.kind === 'launch') {
        launch = true;
        w.forget(ev.enemy);
        a.launched(ms(), screenFacing(e.fx - e.fy) ?? undefined);
      }
      if (ev.kind === 'hit' && ev.damage > 0 && !e.defeated) {
        hit = true;
        a.hurt(ms());
      }
      if (ev.kind === 'defeat') a.defeat(ms());
    }
    if (e.body) a.update(ms(), e.body.ball.vx - e.body.ball.vy, true);
    else a.update(ms(), 0, false);
    w.look(p);
    w.due(e, a, ms());
    const f = a.frame(ms());
    if (f) seen.push({ step: p.clock, frame: f, body: !!e.body, launch, hit });
    // Done: aiming again, and the hopper back to its idle loop.
    if (p.phase === 'aim' && !p.shot && seen.some((s) => s.launch) && f?.anim === 'idle') break;
  }
  return seen;
}

/** The checks every launch must pass. Returns how many launches were checked. */
function checkLaunches(seen: readonly Seen[]): number {
  const launches = seen.flatMap((s, i) => (s.launch ? [i] : []));
  expect(launches.length, 'the hopper launched').toBeGreaterThan(0);
  // Frames 3-6 (the curl in flight) are never shown: the move loop stands in for them.
  for (const s of seen) if (s.frame.art.startsWith('pouncehopper-attack')) expect([0, 1, 2, 7, 8, 9]).toContain(s.frame.frame);
  const kickSteps = Math.round(frameStart(ATTACK, 3) / (DT * 1000)) - Math.round(LEAD / (DT * 1000));
  launches.forEach((at, n) => {
    const part = seen.slice(at, launches[n + 1] ?? seen.length);
    // The kick frame starts on the very step the game launches it.
    expect(part[0]!.frame).toMatchObject({ anim: 'attack', part: 'windup', frame: 2 });
    expect(seen[at - 1]!.frame.frame, 'the step before the launch is still the wind-up, or standing').not.toBe(2);
    // Rolling after the kick: the move loop, for as long as the game says it rolls.
    // (It can be launched again before it stops: the ball it bumped sets it off again, an existing rule.)
    const stopped = part.findIndex((s) => !s.body);
    const stop = stopped < 0 ? part.length : stopped;
    const rolling = part.slice(kickSteps + 1, stop);
    expect(rolling.length).toBeGreaterThan(0);
    for (const s of rolling) expect(s.frame).toMatchObject({ part: 'travel', art: expect.stringMatching(/^pouncehopper-move-s[ew]$/) });
    if (stopped < 0) return;
    // Hit while rolling: the hurt strip (a standing pose) plays when it stops, instead of the recovery.
    if (part[stop]!.frame.anim === 'hurt') {
      expect(seen.slice(0, at + stop).some((s) => s.hit), 'hurt only after a hit').toBe(true);
      // A next launch may cut it short; otherwise it ends back at rest.
      if (n === launches.length - 1) expect(part.at(-1)!.frame.anim).toBe('idle');
      return;
    }
    // Stopped: unfold and recover (frames 7, 8, 9 in order); the unfold always shows, even before a quick next launch.
    const recover = [...new Set(part.slice(stop).filter((s) => s.frame.part === 'recover').map((s) => s.frame.frame))];
    expect(recover[0]).toBe(7);
    if (n === launches.length - 1) {
      expect(recover).toEqual([7, 8, 9]);
      expect(part.at(-1)!.frame.anim).toBe('idle');
    }
  });
  return launches.length;
}

describe('Pouncehopper animation data', () => {
  it('splits the attack strip as the handoff says: kick on frame 2, recover from frame 7', () => {
    expect(ATTACK.launch).toEqual({ kickFrameIndex: 2, recoverFrameIndex: 7 });
    expect(ATTACK.frames).toBe(10);
    expect(LEAD).toBe(570);
    expect(SHEET.animations.idle.playback).toBe('loop');
  });
});

describe('Pouncehopper launch, on the real simulation', () => {
  it('enemy turn: the wind-up starts early and the kick lands on the launch step', () => {
    const p = meadow([3, 3]);
    p.enemies[0]!.activated = true;
    // A soft tap away from the hopper; it launches at the ball on the enemy turn.
    takeShot(p, { angle: Math.PI, power: 0.15, type: 'ground', topSpin: 0, sideSpin: 0 });
    const seen = watch(p);
    checkLaunches(seen);
    // Foreseen: the wind-up started well before the kick, on frame 0.
    const at = seen.findIndex((s) => s.launch);
    const start = seen.findIndex((s) => s.frame.part === 'windup');
    expect(at - start).toBeGreaterThan(20);
    expect(seen[start]!.frame.frame).toBe(0);
  });

  it('mid-shot: the ball rolling past sets it off at once, and the strip is still on time', () => {
    const p = meadow([2, 3]);
    // Straight past the hopper (it stands at 5.5, 3.5): close enough to set it off.
    takeShot(p, { angle: 0.12, power: 0.5, type: 'ground', topSpin: 0, sideSpin: 0 });
    const seen = watch(p);
    checkLaunches(seen);
    // Foreseen even mid-shot (no input while it rolls): the wind-up showed before the kick.
    expect(seen.findIndex((s) => s.launch) - seen.findIndex((s) => s.frame.part === 'windup')).toBeGreaterThan(20);
    // The ball hit it while it rolled, and the hurt showed once it stopped.
    expect(seen.some((s) => s.hit)).toBe(true);
    expect(seen.some((s) => s.frame.anim === 'hurt')).toBe(true);
  });

  it('the look-ahead names the exact launch step, from many shots', () => {
    let checked = 0;
    for (const angle of [-0.3, 0, 0.12, 0.4]) {
      for (const power of [0.3, 0.6]) {
        const p = meadow([2, 3]);
        p.enemies[0]!.activated = true;
        takeShot(p, { angle, power, type: 'ground', topSpin: 0, sideSpin: 0 });
        const uid = p.enemies[0]!.uid;
        const guesses: number[] = [];
        for (let i = 0; i < 3000 && p.status === 'playing'; i++) {
          if (i % 10 === 0) {
            const g = launchesAhead(p, new Set([uid]), 80).get(uid);
            if (g) guesses.push(g.step);
          }
          tick(p);
          if (drainLog(p).some((ev) => ev.kind === 'launch')) {
            // Every guess made in the 80 steps before named this very step.
            expect(guesses.length, `angle ${angle} power ${power}`).toBeGreaterThan(0);
            for (const g of guesses) expect(g, `angle ${angle} power ${power}`).toBe(p.clock);
            checked++;
            break;
          }
        }
      }
    }
    expect(checked).toBe(8);
  });
});

describe('Pouncehopper animator', () => {
  const kickEnd = frameStart(ATTACK, 3);

  it('a wind-up that never launches stands back down', () => {
    const a = new EnemyAnimator(SHEET);
    a.windUp(1000);
    a.update(1000, 0, false);
    expect(a.frame(1000)).toMatchObject({ part: 'windup', frame: 2 });
    a.update(1000 - LEAD + kickEnd + 100, 0, false);
    expect(a.frame(1000 - LEAD + kickEnd + 100)).toMatchObject({ anim: 'idle' });
  });

  it('a launch nobody foresaw starts straight on the kick frame', () => {
    const a = new EnemyAnimator(SHEET);
    a.launched(500, 'left');
    expect(a.frame(500)).toMatchObject({ anim: 'attack', part: 'windup', frame: 2, facing: 'left', art: 'pouncehopper-attack-sw' });
  });

  it('hurt while rolling waits for the stop, then plays instead of the recovery', () => {
    const a = new EnemyAnimator(SHEET);
    a.launched(0);
    a.update(200, 1, true);
    expect(a.frame(200)).toMatchObject({ part: 'travel' });
    a.hurt(250);
    a.update(300, 1, true);
    expect(a.frame(300)).toMatchObject({ part: 'travel', art: 'pouncehopper-move-se' });
    a.update(400, 0, false);
    expect(a.frame(400)).toMatchObject({ anim: 'hurt', frame: 0 });
    a.update(400 + 1000, 0, false);
    expect(a.frame(1400)).toMatchObject({ anim: 'idle' });
  });

  it('the curl faces the way it rolls, so a bounce turns it round', () => {
    const a = new EnemyAnimator(SHEET);
    a.launched(0, 'right');
    a.update(150, 1, true);
    expect(a.frame(150)!.art).toBe('pouncehopper-move-se');
    a.update(160, -1, true);
    expect(a.frame(160)!.art).toBe('pouncehopper-move-sw');
  });

  it('defeat plays once, ending on its empty frame, then the enemy is removed', () => {
    const a = new EnemyAnimator(SHEET);
    a.defeat(0);
    a.update(661, 0, false);
    expect(a.frame(661)).toMatchObject({ anim: 'defeat', frame: 4 });
    a.update(960, 0, false);
    expect(a.frame(960)).toBeNull();
  });
});
