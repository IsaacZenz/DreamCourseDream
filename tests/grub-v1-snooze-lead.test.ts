/**
 * Snoozegrub v1 and Leadgrub v1 art (owner, 2026-12-07; art/source/<id>-v1/).
 * Checks the game plays each delivery as its animations.json says, the
 * sprites are in the manifest with the delivered size and anchor, and the
 * grubs' rules are untouched (they never move or attack; the Leadgrub still
 * grants Anchor, the Snoozegrub nothing).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifestJson from '../assets/manifest.json';
import { ENEMY_ANIMS } from '../src/content/enemyAnims';
import { OBJECTS } from '../src/content/objects';
import { EnemyAnimator, stripLength } from '../src/render/enemyAnim';

const manifest = manifestJson as unknown as { sprites: Record<string, { frameWidth: number; frameHeight: number; frames: string[]; anchor: [number, number] }> };

interface Delivery {
  id: string;
  frameWidth: number;
  frameHeight: number;
  anchor: [number, number];
  animations: Record<'idle' | 'hurt' | 'defeat', { file: string; frames: number; durationsMs: number[]; playback: 'loop' | 'once' }>;
}

describe.each([
  ['snoozegrub', null],
  ['leadgrub', 'anchor'],
] as const)('%s v1 art', (id, ability) => {
  const delivery = JSON.parse(readFileSync(`art/source/${id}-v1/animations.json`, 'utf8')) as Delivery;
  const sheet = ENEMY_ANIMS.get(id)!;

  it('plays the delivered strips and timings, south-west for both facings', () => {
    expect(delivery.id).toBe(id);
    for (const name of ['idle', 'hurt', 'defeat'] as const) {
      const spec = sheet.animations[name];
      const d = delivery.animations[name];
      expect(spec.durationsMs).toEqual(d.durationsMs);
      expect(spec.frames).toBe(d.frames);
      expect(spec.playback).toBe(d.playback);
      expect(`${spec.art.left}.png`).toBe(d.file);
      expect(spec.art.right).toBe(spec.art.left);
      const s = manifest.sprites[spec.art.left]!;
      expect([s.frameWidth, s.frameHeight]).toEqual([delivery.frameWidth, delivery.frameHeight]);
      expect(s.anchor).toEqual(delivery.anchor);
      expect(s.frames.length).toBe(d.frames);
    }
    // No walking and no attack strip.
    expect(sheet.animations.move).toBeUndefined();
    expect(sheet.animations.attack).toBeUndefined();
    expect(manifest.sprites[id]!.anchor).toEqual(delivery.anchor);
  });

  it('keeps its rules', () => {
    const def = OBJECTS.get(id);
    expect(def?.kind).toBe('enemy');
    if (def?.kind !== 'enemy') return;
    expect(def.sprite).toBe(id);
    expect(def.behaviour.kind).toBe('none');
    expect(def.grantsAbility).toBe(ability);
  });

  it('idle loops, hurt plays once and returns to idle, defeat ends empty and removes it', () => {
    const a = new EnemyAnimator(sheet);
    a.update(0, 0, false);
    a.bite(100);
    expect(a.anim).toBe('idle');
    a.hurt(2000);
    expect(a.frame(2000)).toMatchObject({ anim: 'hurt', frame: 0 });
    a.update(2000 + stripLength(sheet.animations.hurt), 0, false);
    expect(a.anim).toBe('idle');
    a.defeat(5000);
    const end = 5000 + stripLength(sheet.animations.defeat);
    expect(a.frame(end - 1)!.frame).toBe(4);
    a.update(end, 0, false);
    expect(a.removed).toBe(true);
  });
});
