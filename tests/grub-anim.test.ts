/**
 * Ability grub art (owner, 2026-12-06; art/source/<id>-v1/): the Sparkgrub,
 * Burrgrub, Glidegrub, Gyregrub and Driftgrub. Checks that the game plays
 * each delivery as its animations.json says: idle loops, hurt plays once and
 * goes back to idle, defeat plays once and the grub is then removed (so its
 * gravestone can rise). Also checks the sprites are in the manifest with the
 * delivered frame size, anchor and frame count, and that the grubs' rules
 * (their ability drop) are untouched.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMATED_GRUBS, ENEMY_ANIMS, type AnimName } from '../src/content/enemyAnims';
import { OBJECTS } from '../src/content/objects';
import { EnemyAnimator, stripLength } from '../src/render/enemyAnim';

interface Delivery {
  id: string;
  frameWidth: number;
  frameHeight: number;
  anchor: [number, number];
  animations: Record<'idle' | 'hurt' | 'defeat', { file: string; frameDurationsMs: number[]; loop: boolean }>;
}

const manifest = JSON.parse(readFileSync('assets/manifest.json', 'utf8')) as {
  sprites: Record<string, { frameWidth: number; frameHeight: number; frames: string[]; anchor: [number, number] }>;
};
const ABILITY: Record<string, string> = { sparkgrub: 'static', burrgrub: 'burr', glidegrub: 'kite', gyregrub: 'gyre', driftgrub: 'drift' };

describe.each(ANIMATED_GRUBS)('%s art', (id) => {
  const delivery = JSON.parse(readFileSync(`art/source/${id}-v1/animations.json`, 'utf8')) as Delivery;
  const sheet = ENEMY_ANIMS.get(id)!;

  it('plays the timings in the delivery', () => {
    expect(delivery.id).toBe(id);
    for (const name of ['idle', 'hurt', 'defeat'] as const) {
      const spec = sheet.animations[name];
      const d = delivery.animations[name];
      expect(spec.durationsMs).toEqual(d.frameDurationsMs);
      expect(spec.frames).toBe(d.frameDurationsMs.length);
      expect(spec.playback).toBe(d.loop ? 'loop' : 'once');
      // South-west only: both facings draw the delivered strip.
      expect(spec.art.left).toBe(`${id}-${name}-sw`);
      expect(spec.art.right).toBe(`${id}-${name}-sw`);
    }
  });

  it('has every strip in the manifest with the delivered size and anchor', () => {
    for (const art of [id, `${id}-idle-sw`, `${id}-hurt-sw`, `${id}-defeat-sw`]) {
      const s = manifest.sprites[art]!;
      expect(s, art).toBeDefined();
      expect([s.frameWidth, s.frameHeight]).toEqual([delivery.frameWidth, delivery.frameHeight]);
      expect(s.anchor).toEqual(delivery.anchor);
    }
    for (const name of ['idle', 'hurt', 'defeat'] as AnimName[]) {
      expect(manifest.sprites[`${id}-${name}-sw`]!.frames.length).toBe(sheet.animations[name]!.frames);
    }
  });

  it('keeps its rules: never moves, never attacks, drops its ability', () => {
    const def = OBJECTS.get(id);
    expect(def?.kind).toBe('enemy');
    if (def?.kind !== 'enemy') return;
    expect(def.sprite).toBe(id);
    expect(def.behaviour.kind).toBe('none');
    expect(def.contact).toBe('never');
    expect(def.grantsAbility).toBe(ABILITY[id]);
  });

  it('loops idle while it stands', () => {
    const a = new EnemyAnimator(sheet);
    const len = stripLength(sheet.animations.idle);
    const seen: number[] = [];
    for (let t = 0; t < len * 2; t += 10) {
      a.update(t, 0, false);
      seen.push(a.frame(t)!.frame);
    }
    expect(a.anim).toBe('idle');
    expect(new Set(seen)).toEqual(new Set([0, 1, 2, 3, 4, 5]));
    // Frame 0 shows for its 500 ms both times round.
    expect(a.frame(0)!.frame).toBe(0);
    expect(a.frame(len + 499)!.frame).toBe(0);
    expect(a.frame(len + 500)!.frame).toBe(1);
  });

  it('plays hurt once, then goes back to idle', () => {
    const a = new EnemyAnimator(sheet);
    a.update(0, 0, false);
    a.hurt(1000);
    expect(a.frame(1000)).toMatchObject({ anim: 'hurt', frame: 0, art: `${id}-hurt-sw` });
    expect(a.frame(1000 + 140)!.frame).toBe(1);
    expect(a.frame(1000 + 240)!.frame).toBe(2);
    a.update(1000 + 689, 0, false);
    expect(a.anim).toBe('hurt');
    a.update(1000 + 690, 0, false);
    expect(a.anim).toBe('idle');
    expect(a.frame(1000 + 690)).toMatchObject({ frame: 0, art: `${id}-idle-sw` });
  });

  it('plays defeat once, ends on its empty frame, then is removed', () => {
    const a = new EnemyAnimator(sheet);
    a.update(0, 0, false);
    a.defeat(2000);
    const total = stripLength(sheet.animations.defeat); // 980 ms
    expect(a.frame(2000)).toMatchObject({ anim: 'defeat', frame: 0, art: `${id}-defeat-sw` });
    // The last (empty) frame shows for its 450 ms before the gravestone.
    expect(a.frame(2000 + total - 451)!.frame).toBe(3);
    expect(a.frame(2000 + total - 450)!.frame).toBe(4);
    a.update(2000 + total - 1, 0, false);
    expect(a.removed).toBe(false);
    a.update(2000 + total, 0, false);
    expect(a.removed).toBe(true);
    // A hit after defeat changes nothing.
    a.hurt(2000 + total + 10);
    expect(a.removed).toBe(true);
  });
});
