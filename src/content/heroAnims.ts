/**
 * Hero animations (owner, 2026-12-05: the Rollo v1 art, art/source/rollo-v1/).
 * Which strips a character plays on a course, and for how long each frame
 * shows. A character with no entry here is drawn as before: a standing frame
 * for its facing, and its ball's first frame while rolling.
 *
 * The rules for using them are in src/render/heroAnim.ts:
 * - standing still: `idle` loops (it is drawn in the `view` facing only; other
 *   facings show their standing frame);
 * - charging the shot: `curl` plays once and holds its last frame (curled up);
 * - rolling (a shot or a knock): `roll` loops while the ball moves, on the
 *   character's ball sprite; all directions use the same loop;
 * - the shot over: `uncurl` plays once, then idle.
 * The curl and uncurl are drawn in the `view` facing. In another facing the
 * curl starts on its second frame and the uncurl stops before its last frame
 * (both are the `view` standing pose), so the hero never turns to face the
 * camera for a moment.
 */
import type { AnimSpec } from './enemyAnims.ts';

export interface HeroAnimSheet {
  readonly idle: AnimSpec;
  readonly curl: AnimSpec;
  readonly uncurl: AnimSpec;
  readonly roll: AnimSpec;
  /** The facing the standing strips (idle, curl, uncurl) are drawn in. */
  readonly view: 'dr' | 'dl' | 'ur' | 'ul';
}

export const HERO_ANIMS: ReadonlyMap<string, HeroAnimSheet> = new Map<string, HeroAnimSheet>([
  [
    // Rollo: timings from the delivery's playback.json.
    'rollo',
    {
      idle: { playback: 'loop', frames: 4, art: { right: 'rollo-idle', left: 'rollo-idle' }, durationsMs: [310, 80, 230, 120] },
      curl: { playback: 'once', frames: 5, art: { right: 'rollo-curl', left: 'rollo-curl' }, durationsMs: [440, 160, 130, 140, 180] },
      uncurl: { playback: 'once', frames: 4, art: { right: 'rollo-uncurl', left: 'rollo-uncurl' }, durationsMs: [180, 90, 160, 550] },
      roll: { playback: 'loop', frames: 6, art: { right: 'ball', left: 'ball' }, durationsMs: [85, 85, 85, 85, 85, 85] },
      view: 'dr',
    },
  ],
]);
