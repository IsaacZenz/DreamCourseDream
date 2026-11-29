/**
 * Ember Scout art test (2026-11-29): the animation mapping, checked against the
 * real simulation. See tools/scout-bench/.
 */
import { describe, expect, it } from 'vitest';
import sheetJson from '../art/source/ember-scout-v1/animations.json';
import { EnemyAnimator, frameAt, stripLength } from '../src/render/enemyAnim';
import { ScoutBench, sheetFromDelivery, type DeliverySheet } from '../tools/scout-bench/bench';

const SHEET = sheetFromDelivery(sheetJson as unknown as DeliverySheet);

/** Run the bench until `done` or `max` steps. Returns the steps taken. */
function runUntil(b: ScoutBench, done: () => boolean, max = 6000): number {
  for (let i = 0; i < max; i++) {
    if (done()) return i;
    b.step();
  }
  throw new Error('timed out');
}

describe('frame timing from animations.json', () => {
  it('reads the strips as given', () => {
    const a = SHEET.animations;
    expect(stripLength(a.attack)).toBe(300);
    expect(frameAt(a.attack, 119.9)).toBe(0);
    expect(frameAt(a.attack, 120)).toBe(1);
    expect(frameAt(a.attack, 200)).toBe(2);
    expect(frameAt(a.attack, 300)).toBeNull();
    expect(frameAt(a.move, 450)).toBe(0);
    expect(frameAt(a.idle, 9999)).toBe(0);
    expect(stripLength(a.defeat)).toBe(560);
  });

  it('facing follows screen-right / screen-left and holds through a pause', () => {
    const an = new EnemyAnimator(SHEET, 'left');
    an.update(0, 0.01, true);
    expect(an.frame(0)!.facing).toBe('right');
    an.update(10, 0, false);
    expect(an.frame(10)).toMatchObject({ anim: 'idle', facing: 'right', frame: 0 });
    an.update(20, -0.01, true);
    expect(an.frame(20)).toMatchObject({ anim: 'move', facing: 'left' });
    // Straight up or down the screen: no sideways movement, facing held.
    an.update(30, 0, true);
    expect(an.frame(30)!.facing).toBe('left');
  });

  it('hurt plays in full, then the usual colours come back; defeat removes after its last hold', () => {
    const an = new EnemyAnimator(SHEET);
    an.update(0, 1, true);
    an.hurt(100);
    an.update(150, -1, true);
    expect(an.frame(150)).toMatchObject({ anim: 'hurt', facing: 'right', frame: 0 });
    an.update(250, -1, true);
    expect(an.frame(250)).toMatchObject({ anim: 'hurt', frame: 1 });
    an.update(320, -1, true);
    expect(an.frame(320)).toMatchObject({ anim: 'move', facing: 'left' });
    an.defeat(400);
    an.update(959, 0, false);
    expect(an.frame(959)).toMatchObject({ anim: 'defeat', frame: 3 });
    an.update(960, 0, false);
    expect(an.frame(960)).toBeNull();
  });
});

describe('the bench drives the real simulation', () => {
  const sheet = SHEET;

  it('patrols both ways and faces each way', () => {
    const b = new ScoutBench(sheet);
    const seen = new Set<string>();
    for (let i = 0; i < 120 * 12; i++) {
      b.step();
      const f = b.anim.frame(b.now)!;
      seen.add(`${f.anim}-${f.facing}`);
    }
    expect(seen).toEqual(new Set(['move-right', 'move-left']));
  });

  it('the scout runs into the armadillo: the knock-back lands on bite frame 1', () => {
    const b = new ScoutBench(sheet);
    b.step();
    b.armadilloAhead();
    const health = b.play.health;
    let knockFrame: number | null = null;
    runUntil(b, () => {
      const knocked = b.notes.find((n) => n.text.startsWith('Scout bit'));
      if (knocked) knockFrame = knocked.ok ? 1 : -1;
      return knocked !== undefined;
    });
    expect(knockFrame).toBe(1);
    // The Skitter Ant knocks but never hurts.
    expect(b.play.health).toBe(health);
    expect(b.scout.health).toBe(1);
    expect(b.play.shot).not.toBeNull();
  });

  it('the bite lands on frame 1 wherever the scout is on its round', () => {
    for (const rank of [0, 1] as const) {
      for (let wait = 0; wait < 120 * 6; wait += 37) {
        const b = new ScoutBench(sheet, rank);
        for (let i = 0; i <= wait; i++) b.step();
        expect(b.armadilloAhead()).toBe(true);
        runUntil(b, () => b.notes.some((n) => n.text.startsWith('Scout bit')), 1200);
        expect(b.notes.find((n) => n.text.startsWith('Scout bit'))!.ok, `rank ${rank}, after ${wait} steps`).toBe(true);
      }
    }
  });

  it('a plain Skitter Ant (1 health) is defeated by the first hit: no red recoil, defeat once, removed', () => {
    const b = new ScoutBench(sheet);
    b.step();
    b.armadilloBeside();
    expect(b.shootAtScout()).toBe(true);
    let sawHurt = false;
    runUntil(b, () => {
      if (b.anim.anim === 'hurt') sawHurt = true;
      return b.anim.removed;
    });
    expect(sawHurt).toBe(false);
    expect(b.scout.defeated).toBe(true);
  });

  it('a Veteran (2 health): full red recoil; a second hit defeats it and it is removed', () => {
    const b = new ScoutBench(sheet, 1);
    b.step();
    b.armadilloBeside();
    expect(b.shootAtScout()).toBe(true);
    runUntil(b, () => b.anim.anim === 'hurt');
    expect(b.scout.health).toBe(1);
    const start = b.now;
    const frames: number[] = [];
    runUntil(b, () => {
      const f = b.anim.frame(b.now)!;
      if (f.anim !== 'hurt') return true;
      if (frames.at(-1) !== f.frame) frames.push(f.frame);
      return false;
    });
    expect(frames).toEqual([0, 1]);
    expect(b.now - start).toBeGreaterThanOrEqual(220 - 1e-6);
    expect(['move', 'idle']).toContain(b.anim.anim);

    runUntil(b, () => b.canShoot());
    b.armadilloBeside();
    expect(b.shootAtScout()).toBe(true);
    runUntil(b, () => b.anim.anim === 'defeat');
    expect(b.scout.defeated).toBe(true);
    const defeatAt = b.now;
    expect(b.anim.frame(b.now)!.frame).toBe(0);
    runUntil(b, () => b.anim.removed);
    expect(b.now - defeatAt).toBeGreaterThanOrEqual(560 - 1e-6);
    expect(b.now - defeatAt).toBeLessThan(560 + 9);
  });
});
