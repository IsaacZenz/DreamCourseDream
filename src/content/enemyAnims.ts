/**
 * Enemy animations (owner, 2026-11-29): which sprite strips an enemy plays and
 * for how long each frame shows. An enemy with no entry here is drawn as its
 * single `sprite`, as before. Sprites are ids in the asset manifest; each strip
 * runs left to right, and every strip of one enemy shares the same ground
 * contact point (its anchor), so states line up.
 *
 * The rules for using them are in src/render/enemyAnim.ts: face right when
 * travelling screen-right, left when screen-left, hold the facing otherwise;
 * bite (attack) so that its contact frame lands on the step the enemy touches
 * the ball; hurt plays in full when it is damaged and survives; defeat plays
 * once and the enemy is removed after it (its gravestone appears then).
 *
 * An enemy that launches itself and rolls (the Pouncehopper) gives its attack
 * a `launch` split instead of a contact frame: the strip plays up to its kick
 * frame, timed so the kick lands on the step the game launches it; `move`
 * loops while it rolls; the strip's last frames play once it stops.
 */
export type AnimName = 'idle' | 'move' | 'attack' | 'hurt' | 'defeat';
export type Facing = 'left' | 'right';

export interface AnimSpec {
  readonly playback: 'hold' | 'loop' | 'once';
  readonly frames: number;
  /** The strip for each facing: a sprite id in the game, a file in the art bench. */
  readonly art: { readonly right: string; readonly left: string };
  readonly durationsMs?: readonly number[];
  /** attack only: the frame on which the bite lands (the knock-back). */
  readonly contactFrameIndex?: number;
  /**
   * attack only, for an enemy that launches itself (owner, 2026-12-02: the
   * Pouncehopper). Frames 0 to `kickFrameIndex` are the wind-up and kick; the
   * kick frame starts on the step the game launches it. While it rolls, `move`
   * loops. Frames from `recoverFrameIndex` to the end play once it stops.
   * The frames in between (the curl in flight) are for playing the strip on
   * its own and are skipped in the game.
   */
  readonly launch?: { readonly kickFrameIndex: number; readonly recoverFrameIndex: number };
  /**
   * attack only, for an enemy that spits (owner, 2026-12-02: the Spittlebug):
   * the frame that starts on the step the game fires its projectile (the
   * `lob` event). The frames before it are the wind-up, started early by a
   * look-ahead; the game draws the projectile itself.
   */
  readonly releaseFrameIndex?: number;
}

export interface AnimSheet {
  readonly animations: Readonly<Record<AnimName, AnimSpec>>;
}

export const ENEMY_ANIMS: ReadonlyMap<string, AnimSheet> = new Map<string, AnimSheet>([
  [
    // Skitter Ant: the Ember Scout v1 art (art/source/ember-scout-v1/animations.json).
    'skitter-ant',
    {
      animations: {
        idle: { playback: 'hold', frames: 1, art: { right: 'skitter-ant', left: 'skitter-ant-idle-sw' } },
        move: { playback: 'loop', frames: 4, art: { right: 'skitter-ant-scuttle-se', left: 'skitter-ant-scuttle-sw' }, durationsMs: [100, 100, 100, 100] },
        attack: { playback: 'once', frames: 3, art: { right: 'skitter-ant-bite-se', left: 'skitter-ant-bite-sw' }, durationsMs: [120, 80, 100], contactFrameIndex: 1 },
        hurt: { playback: 'once', frames: 2, art: { right: 'skitter-ant-red-recoil-se', left: 'skitter-ant-red-recoil-sw' }, durationsMs: [90, 130] },
        defeat: { playback: 'once', frames: 4, art: { right: 'skitter-ant-defeat-se', left: 'skitter-ant-defeat-sw' }, durationsMs: [90, 130, 110, 230] },
      },
    },
  ],
  [
    // Mudroller: the Mudroller v1 art (art/source/mudroller-v1/, timings from its timing/*.json).
    // A file's suffix is where the beetle's HEAD points. It pushes its spikeball
    // backwards, so the ball leads: travelling screen-right shows the head-left
    // (sw) strip, travelling screen-left the head-right (se) strip.
    'mudroller',
    {
      animations: {
        idle: { playback: 'hold', frames: 1, art: { right: 'mudroller-idle-sw', left: 'mudroller-idle-se' } },
        move: { playback: 'loop', frames: 4, art: { right: 'mudroller-move-sw', left: 'mudroller-move-se' }, durationsMs: [100, 100, 100, 100] },
        attack: { playback: 'once', frames: 3, art: { right: 'mudroller-attack-sw', left: 'mudroller-attack-se' }, durationsMs: [120, 80, 100], contactFrameIndex: 1 },
        hurt: { playback: 'once', frames: 2, art: { right: 'mudroller-hurt-sw', left: 'mudroller-hurt-se' }, durationsMs: [90, 130] },
        defeat: { playback: 'once', frames: 4, art: { right: 'mudroller-defeat-sw', left: 'mudroller-defeat-se' }, durationsMs: [90, 130, 110, 230] },
      },
    },
  ],
  [
    // Pouncehopper: the Pouncehopper v1 art (art/source/pouncehopper-v1/animations.json), owner 2026-12-02.
    // Attack: frames 0-2 wind up and kick, the move loop rolls, frames 7-9 unfold and recover (the delivery's handoff note).
    'pouncehopper',
    {
      animations: {
        idle: { playback: 'loop', frames: 4, art: { right: 'pouncehopper', left: 'pouncehopper-idle-sw' }, durationsMs: [810, 220, 150, 220] },
        move: { playback: 'loop', frames: 4, art: { right: 'pouncehopper-move-se', left: 'pouncehopper-move-sw' }, durationsMs: [95, 95, 95, 95] },
        attack: {
          playback: 'once',
          frames: 10,
          art: { right: 'pouncehopper-attack-se', left: 'pouncehopper-attack-sw' },
          durationsMs: [420, 150, 100, 95, 95, 95, 95, 85, 120, 300],
          launch: { kickFrameIndex: 2, recoverFrameIndex: 7 },
        },
        hurt: { playback: 'once', frames: 3, art: { right: 'pouncehopper-hurt-se', left: 'pouncehopper-hurt-sw' }, durationsMs: [120, 150, 730] },
        defeat: { playback: 'once', frames: 5, art: { right: 'pouncehopper-defeat-se', left: 'pouncehopper-defeat-sw' }, durationsMs: [120, 100, 100, 340, 300] },
      },
    },
  ],
  [
    // Spittlebug: the Spittlebug v1 art (art/source/spittlebug-v1/animations.json), owner 2026-12-02.
    // It never walks (its rules do not move it), so `move` is there for review only.
    // It turns to face where it spits; the spit leaves on attack frame 3. Defeat ends on an empty frame.
    'spittlebug',
    {
      animations: {
        idle: { playback: 'loop', frames: 6, art: { right: 'spittlebug', left: 'spittlebug-idle-sw' }, durationsMs: [1380, 90, 100, 120, 110, 100] },
        move: { playback: 'loop', frames: 4, art: { right: 'spittlebug-move-se', left: 'spittlebug-move-sw' }, durationsMs: [170, 110, 170, 110] },
        attack: { playback: 'once', frames: 6, art: { right: 'spittlebug-attack-se', left: 'spittlebug-attack-sw' }, durationsMs: [140, 130, 160, 90, 140, 240], releaseFrameIndex: 3 },
        hurt: { playback: 'once', frames: 4, art: { right: 'spittlebug-hurt-se', left: 'spittlebug-hurt-sw' }, durationsMs: [100, 100, 75, 150] },
        defeat: { playback: 'once', frames: 5, art: { right: 'spittlebug-defeat-se', left: 'spittlebug-defeat-sw' }, durationsMs: [100, 115, 150, 160, 110] },
      },
    },
  ],
]);
