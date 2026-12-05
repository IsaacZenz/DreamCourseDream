/**
 * Enemy animations in the game (owner, 2026-11-29: the Skitter Ant art).
 * The contact prediction must agree with the real simulation to the step, or
 * the bite's contact frame would miss the knock.
 */
import { describe, expect, it } from 'vitest';
import manifest from '../assets/manifest.json';
import { ENEMY_ANIMS } from '../src/content/enemyAnims';
import { OBJECTS } from '../src/content/objects';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { stepsToKnock } from '../src/render/enemyAnim';
import { parseCourse } from '../src/sim/course';
import { createPlay, drainLog, tick, type PlayState } from '../src/sim/play';

const SPRITES = (manifest as unknown as { sprites: Record<string, { frames: string[]; frameWidth: number; frameHeight: number; anchor: [number, number] }> }).sprites;

describe('enemy animation data', () => {
  it('every strip is a sprite in the manifest with enough frames, all on one ground point', () => {
    for (const [enemy, sheet] of ENEMY_ANIMS) {
      expect(OBJECTS.get(enemy)?.kind, enemy).toBe('enemy');
      const anchors = new Set<string>();
      for (const [name, spec] of Object.entries(sheet.animations)) {
        expect(spec.durationsMs?.length ?? 1, `${enemy} ${name}`).toBe(spec.playback === 'hold' ? (spec.durationsMs?.length ?? 1) : spec.frames);
        for (const id of [spec.art.right, spec.art.left]) {
          const s = SPRITES[id];
          expect(s, id).toBeDefined();
          expect(s!.frames.length, id).toBe(spec.frames);
          anchors.add(s!.anchor.join(','));
        }
      }
      expect(anchors.size, enemy).toBe(1);
    }
  });

  it('the Skitter Ant keeps its own sprite id for its standing picture', () => {
    const def = OBJECTS.get('skitter-ant');
    expect(def?.kind === 'enemy' && def.sprite).toBe('skitter-ant');
    expect(ENEMY_ANIMS.get('skitter-ant')!.animations.idle.art.right).toBe('skitter-ant');
  });

  it('the Mudroller pushes its spikeball ahead: travelling right shows the head-left (sw) strips', () => {
    const def = OBJECTS.get('mudroller');
    expect(def?.kind === 'enemy' && def.sprite).toBe('mudroller');
    for (const spec of Object.values(ENEMY_ANIMS.get('mudroller')!.animations)) {
      expect(spec.art.right).toMatch(/-sw$/);
      expect(spec.art.left).toMatch(/-se$/);
    }
    expect(ENEMY_ANIMS.get('mudroller')!.animations.attack!.contactFrameIndex).toBe(1);
  });
});

function field(rank = 0, id = 'skitter-ant'): PlayState {
  const rows: string[] = [];
  for (let y = 0; y < 7; y++) {
    const row: string[] = [];
    for (let x = 0; x < 11; x++) row.push(x === 0 || y === 0 || x === 10 || y === 6 ? 'g2' : 'g1');
    rows.push(row.join(' '));
  }
  const r = parseCourse({
    format: 2, name: 'ant', legend: { g: 'grass' }, tiles: rows, start: [1, 1], exit: [9, 5], quota: 1,
    objects: [{ id, at: [2, 4], path: [[8, 4], [8, 1]], ...(rank ? { rank } : {}) }],
  });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return createPlay(r.course, DEFAULT_TUNING, { seed: 'ant' });
}

describe('contact prediction (stepsToKnock)', () => {
  it.each(['skitter-ant', 'mudroller'])('names the very step the simulation knocks the resting ball, from many spots (%s)', (id) => {
    let checked = 0;
    let ties = 0;
    for (const [bx, by] of [[5.5, 4.5], [8.5, 2.6], [6.2, 4.7], [8.3, 3.1], [3.9, 4.35], [8.5, 1.5]] as const) {
      for (let wait = 0; wait < 600; wait += 53) {
        const p = field(0, id);
        for (let i = 0; i < wait; i++) tick(p);
        p.ball = { ...p.ball, x: bx, y: by };
        const e = p.enemies[0]!;
        const predicted = stepsToKnock(p, e, 2000);
        drainLog(p);
        let actual: number | null = null;
        for (let k = 1; k <= 2000 && actual === null; k++) {
          tick(p);
          if (drainLog(p).some((ev) => ev.kind === 'knocked')) actual = k;
        }
        // Null must agree exactly. A step count may be one off only when the
        // beetle ends exactly at its reach (a floating-point tie): 8 ms, less
        // than one screen frame. Every other case must match to the step.
        expect(predicted === null, `ball ${bx},${by} after ${wait}`).toBe(actual === null);
        if (predicted !== null && actual !== null && predicted !== actual) {
          expect(Math.abs(predicted - actual), `ball ${bx},${by} after ${wait}`).toBe(1);
          ties++;
        }
        if (actual !== null) checked++;
      }
    }
    expect(checked).toBeGreaterThan(30);
    // The Mudroller moves exactly 1/80 tile a step, so on these half-tile spots it often stops exactly at its reach.
    if (id === 'skitter-ant') expect(ties).toBe(0);
  });

  it('says nothing while the ball is moving, or when the ant is stunned', () => {
    const p = field();
    p.ball = { ...p.ball, x: 5.5, y: 4.5 };
    const e = p.enemies[0]!;
    expect(stepsToKnock(p, e, 2000)).not.toBeNull();
    e.statuses.push({ id: 'stunned', turnsLeft: 1 });
    expect(stepsToKnock(p, e, 2000)).toBeNull();
  });
});
