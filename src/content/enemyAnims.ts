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
]);
