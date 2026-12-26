/**
 * Grublet v1 art (owner, 2026-12-10; art/source/grublet-v1/). Checks the game
 * plays the delivery as its animations.json and manifest-entries.json say,
 * that the Grublet's rules are untouched, and that the Grublets a Splitting
 * enemy lets out are drawn with the new strips.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifestJson from '../assets/manifest.json';
import { ENEMY_ANIMS, type AnimSpec } from '../src/content/enemyAnims';
import { TRAIT_RULES } from '../src/content/enemyMods';
import { OBJECTS } from '../src/content/objects';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { EnemyAnimator, stripLength } from '../src/render/enemyAnim';
import { parseCourse } from '../src/sim/course';
import { createPlay, drainLog, runShot, takeShot } from '../src/sim/play';

type Sprite = { file: string; frameWidth: number; frameHeight: number; frames: string[]; anchor: [number, number] };
const manifest = manifestJson as unknown as { sprites: Record<string, Sprite> };
const delivery = JSON.parse(readFileSync('art/source/grublet-v1/animations.json', 'utf8')) as { animations: Record<string, AnimSpec> };
const entries = JSON.parse(readFileSync('art/source/grublet-v1/manifest-entries.json', 'utf8')) as Record<string, Sprite>;
const sheet = ENEMY_ANIMS.get('grublet')!;

describe('Grublet v1 art', () => {
  it('plays exactly the delivered animations (its own entry, not the grub helpers)', () => {
    expect(sheet.animations).toEqual(delivery.animations);
    expect(sheet.animations.move).toBeUndefined();
    expect(sheet.animations.attack).toBeUndefined();
  });

  it('has the delivered manifest entries, with normal maps, and keeps its single-frame picture', () => {
    for (const [id, entry] of Object.entries(entries)) {
      expect(manifest.sprites[id]).toEqual(entry);
      expect(manifest.sprites[`${id}~n`]?.frames).toEqual(entry.frames);
    }
    expect(manifest.sprites['grublet']).toEqual({ file: 'sprites/grublet.png', frameWidth: 10, frameHeight: 8, frames: ['idle'], anchor: [5, 7] });
  });

  it('keeps its rules', () => {
    const def = OBJECTS.get('grublet');
    expect(def?.kind).toBe('enemy');
    if (def?.kind !== 'enemy') return;
    expect(def.sprite).toBe('grublet');
    expect(def.stats).toEqual({ health: 1, attackDamage: 0, moveRange: 0, attackRange: 0, outerRadius: 0, innerRadius: 0 });
    expect(def.starValue).toBe(1);
    expect(def.shape).toEqual({ kind: 'round', r: 0.2 });
    expect([def.height, def.bounce, def.cost]).toEqual([0.4, 0.6, 0]);
    expect(def.behaviour.kind).toBe('none');
    expect(def.contact).toBe('never');
    expect(def.grantsAbility).toBe(null);
    expect(TRAIT_RULES).toMatchObject({ splitInto: 'grublet', splitCount: 2, splitOffset: 0.6 });
  });

  it('idle loops, hurt returns to idle, defeat ends empty and removes it', () => {
    const a = new EnemyAnimator(sheet);
    a.update(0, 0, false);
    expect(a.frame(650 + 180 + 350 + 150 + 300 + 10)).toMatchObject({ anim: 'idle', frame: 0 });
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

  it('Grublets let out by a Splitting enemy are drawn with the new strips', () => {
    const rows: string[] = [];
    for (let y = 0; y < 5; y++) {
      const row: string[] = [];
      for (let x = 0; x < 10; x++) row.push(x === 0 || y === 0 || x === 9 || y === 4 ? 'g5' : 'g1');
      rows.push(row.join(' '));
    }
    const r = parseCourse({ format: 3, name: 'grublet', legend: { g: 'grass' }, tiles: rows, start: [1, 2], exit: [8, 3], quota: 0, objects: [{ id: 'snoozegrub', at: [4, 2], traits: ['splitting'] }] });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const p = createPlay(r.course, DEFAULT_TUNING, { seed: 'sp' });
    takeShot(p, { angle: 0, power: 0.5, type: 'ground', topSpin: 0, sideSpin: 0 });
    runShot(p);
    expect(drainLog(p).filter((e) => e.kind === 'split').length).toBe(2);
    const grublets = p.enemies.filter((e) => e.def.id === 'grublet');
    expect(grublets.length).toBe(2);
    for (const g of grublets) {
      if (!g.defeated) expect(g.health).toBe(1);
      expect(ENEMY_ANIMS.get(g.def.id)).toBe(sheet);
    }
  });
});
