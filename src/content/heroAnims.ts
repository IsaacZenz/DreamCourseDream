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
 *
 * Owner, 2026-12-06 (Rollo gameplay v3, art/source/rollo-gameplay-v3/): on a
 * course Rollo uses a smaller set of its own (20 x 20, the `-gameplay` art);
 * walking places (the town, the paths) keep the larger 32 x 32 v1 art. So the
 * strips above, `courseWalk` and `courseBall` are the course art, and
 * `townIdle` is the one strip the walking places use.
 */
import type { AnimSpec } from './enemyAnims.ts';

export interface HeroAnimSheet {
  readonly idle: AnimSpec;
  readonly curl: AnimSpec;
  readonly uncurl: AnimSpec;
  readonly roll: AnimSpec;
  /** The facing the standing strips (idle, curl, uncurl) are drawn in. */
  readonly view: 'dr' | 'dl' | 'ur' | 'ul';
  /** On a course: the standing frames for each facing, right-facing and left-facing sheets, in place of the character's walkSprite (and `<walkSprite>-left`). */
  readonly courseWalk: { readonly right: string; readonly left: string };
  /** On a course: the ball (drop-in, hatch, loading screen), in place of the character's sprite. */
  readonly courseBall: string;
  /** Walking places (town, paths): the idle strip, drawn in `view` while standing still. */
  readonly townIdle: AnimSpec;
}

export const HERO_ANIMS: ReadonlyMap<string, HeroAnimSheet> = new Map<string, HeroAnimSheet>([
  [
    // Rollo: timings from the deliveries' playback.json (v1 and gameplay v3 share them).
    'rollo',
    {
      idle: { playback: 'loop', frames: 4, art: { right: 'rollo-idle-gameplay', left: 'rollo-idle-gameplay' }, durationsMs: [310, 80, 230, 120] },
      curl: { playback: 'once', frames: 5, art: { right: 'rollo-curl-gameplay', left: 'rollo-curl-gameplay' }, durationsMs: [440, 160, 130, 140, 180] },
      uncurl: { playback: 'once', frames: 4, art: { right: 'rollo-uncurl-gameplay', left: 'rollo-uncurl-gameplay' }, durationsMs: [180, 90, 160, 550] },
      roll: { playback: 'loop', frames: 6, art: { right: 'ball-gameplay', left: 'ball-gameplay' }, durationsMs: [85, 85, 85, 85, 85, 85] },
      courseWalk: { right: 'armadillo-gameplay', left: 'armadillo-left-gameplay' },
      courseBall: 'ball-gameplay',
      townIdle: { playback: 'loop', frames: 4, art: { right: 'rollo-idle', left: 'rollo-idle' }, durationsMs: [310, 80, 230, 120] },
      view: 'dr',
    },
  ],
]);
