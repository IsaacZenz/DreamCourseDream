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
  /**
   * attack only, with `releaseFrameIndex` (owner, 2026-12-10: the Stinkpuff):
   * the game event the release frame lands on: `lob` (a spit, the default) or
   * `puff` (a Stinkpuff's puff, on its turn or when the ball hits its side).
   */
  readonly releaseEvent?: 'lob' | 'puff';
  /**
   * attack only, with `releaseFrameIndex`: a wind-up started by the look-ahead
   * whose event has not come this long after the release frame started goes
   * back to idle (the ball went elsewhere). Without it the strip plays on.
   */
  readonly releaseGraceMs?: number;
  /**
   * An effect strip drawn over the enemy, frame for frame with this strip,
   * at the same foot point (owner, 2026-12-10: the Stinkpuff's wisps). It
   * runs on its own clock from the game event, so it plays out even if the
   * enemy is hurt or defeated meanwhile. Display only: it never does damage.
   */
  readonly fx?: string;
}

export interface AnimSheet {
  /**
   * idle, hurt and defeat are always there. `move` may be left out for an
   * enemy that never moves (the ability grubs): idle plays instead. `attack`
   * may be left out for an enemy that never attacks (the grubs, the Glowmoth):
   * it never bites, launches or spits.
   */
  readonly animations: Readonly<Record<'idle' | 'hurt' | 'defeat', AnimSpec>> & Readonly<Partial<Record<'move' | 'attack', AnimSpec>>>;
  /**
   * idle and move are the same poses at different speeds (owner, 2026-12-05:
   * the Glowmoth's four wing poses): switching between them keeps the frame
   * showing, so the flap never restarts when it stops or turns round.
   */
  readonly sharedPhase?: boolean;
}

/**
 * Owner, 2026-12-05: the ability grubs (Embergrub, Hopgrub, Whirlgrub v1 art).
 * They never move and never attack. One facing (down-left), so both facings
 * use the same strip. The last hurt frame is the standing pose; defeat ends on
 * an empty frame, then the gravestone rises as usual.
 */
function grubSheet(id: string): AnimSheet {
  return {
    animations: {
      idle: { playback: 'loop', frames: 6, art: { right: `${id}-idle-sw`, left: `${id}-idle-sw` }, durationsMs: [500, 230, 140, 420, 160, 230] },
      hurt: { playback: 'once', frames: 3, art: { right: `${id}-hurt-sw`, left: `${id}-hurt-sw` }, durationsMs: [140, 100, 450] },
      defeat: { playback: 'once', frames: 5, art: { right: `${id}-defeat-sw`, left: `${id}-defeat-sw` }, durationsMs: [120, 130, 160, 120, 450] },
    },
  };
}

/**
 * Ability grubs (owner, 2026-12-06: the Sparkgrub, Burrgrub, Glidegrub,
 * Gyregrub and Driftgrub v1 art, art/source/<id>-v1/animations.json). All five
 * share one drawing and one set of timings; only the colours and the mark on
 * the abdomen differ. The art faces south-west only and a grub never moves or
 * attacks, so both facings use the same strip, and `move` and `attack` are its
 * idle strip (never seen in play). The hurt strip's red frames are the damage
 * flash; its last frame is the standing pose. Defeat ends on an empty frame.
 */
function grubAnims(id: string): AnimSheet {
  const idle: AnimSpec = { playback: 'loop', frames: 6, art: { right: `${id}-idle-sw`, left: `${id}-idle-sw` }, durationsMs: [500, 230, 140, 420, 160, 230] };
  return {
    animations: {
      idle,
      move: idle,
      attack: { ...idle, playback: 'once' },
      hurt: { playback: 'once', frames: 3, art: { right: `${id}-hurt-sw`, left: `${id}-hurt-sw` }, durationsMs: [140, 100, 450] },
      defeat: { playback: 'once', frames: 5, art: { right: `${id}-defeat-sw`, left: `${id}-defeat-sw` }, durationsMs: [120, 130, 160, 120, 450] },
    },
  };
}

/** The grubs that have their own art so far. The others are still drawn as one picture. */
export const ANIMATED_GRUBS = ['sparkgrub', 'burrgrub', 'glidegrub', 'gyregrub', 'driftgrub'] as const;

export const ENEMY_ANIMS: ReadonlyMap<string, AnimSheet> = new Map<string, AnimSheet>([
  ...ANIMATED_GRUBS.map((id) => [id, grubAnims(id)] as const),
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
  [
    // Stinkpuff: the Stinkpuff v1 art (art/source/stinkpuff-v1/manifest.json), owner 2026-12-10.
    // It never moves and has no real facing (its puff is a ring round it), so it always shows
    // the approved south-west art. The delivered timings include display pauses for the preview;
    // in play a 0 ms frame is skipped: attack, hurt and defeat frame 0 are its idle pose (the
    // leading hold), and the trailing holds are shortened.
    // Attack: frame 1 swells (the wind-up), frame 2 is the burst. Frame 2 starts on the step of the
    // game's `puff` event, never on the ring telegraph (`puffMark`). The poison wisps are their own
    // strip, drawn over it frame for frame from the puff. Hurt is red on every frame it plays.
    // Defeat ends on an empty frame with the last of its cosmetic wisps, then the gravestone rises.
    'stinkpuff',
    {
      animations: {
        idle: { playback: 'loop', frames: 5, art: { right: 'stinkpuff', left: 'stinkpuff' }, durationsMs: [850, 250, 450, 180, 650] },
        attack: {
          playback: 'once',
          frames: 6,
          art: { right: 'stinkpuff-attack-sw', left: 'stinkpuff-attack-sw' },
          durationsMs: [0, 320, 100, 140, 180, 250],
          releaseFrameIndex: 2,
          releaseEvent: 'puff',
          releaseGraceMs: 50,
          fx: 'stinkpuff-poison-wisps-fx',
        },
        hurt: { playback: 'once', frames: 5, art: { right: 'stinkpuff-hurt-sw', left: 'stinkpuff-hurt-sw' }, durationsMs: [0, 70, 100, 100, 0] },
        defeat: { playback: 'once', frames: 6, art: { right: 'stinkpuff-defeat-sw', left: 'stinkpuff-defeat-sw' }, durationsMs: [0, 100, 120, 140, 150, 300], fx: 'stinkpuff-defeat-wisp-fx' },
      },
    },
  ],
  // Ability grubs: the Embergrub, Hopgrub and Whirlgrub v1 art (art/source/<id>-v1/animations.json), owner 2026-12-05.
  ['embergrub', grubSheet('embergrub')],
  // Owner, 2026-12-07: the Snoozegrub v1 and Leadgrub v1 art (art/source/<id>-v1/animations.json), same layout and timings.
  ['snoozegrub', grubSheet('snoozegrub')],
  ['leadgrub', grubSheet('leadgrub')],
  ['hopgrub', grubSheet('hopgrub')],
  ['whirlgrub', grubSheet('whirlgrub')],
  [
    // Grublet: the Grublet v1 art (art/source/grublet-v1/animations.json), owner 2026-12-10.
    // Its own sizes (10 x 8, anchor 5,7) and timings, so not grubSheet or grubAnims.
    // It never moves or attacks. One facing (south-west) for both. Hurt is red until
    // its last frame, the standing pose; defeat ends empty, then the gravestone rises.
    // It has 1 health, so a hit that lands normally defeats it and hurt is rarely seen.
    'grublet',
    {
      animations: {
        idle: { playback: 'loop', frames: 5, art: { right: 'grublet-idle-sw', left: 'grublet-idle-sw' }, durationsMs: [650, 180, 350, 150, 300] },
        hurt: { playback: 'once', frames: 3, art: { right: 'grublet-hurt-sw', left: 'grublet-hurt-sw' }, durationsMs: [100, 160, 650] },
        defeat: { playback: 'once', frames: 5, art: { right: 'grublet-defeat-sw', left: 'grublet-defeat-sw' }, durationsMs: [100, 100, 110, 120, 650] },
      },
    },
  ],
  [
    // Glowmoth: the Glowmoth v1 art (art/source/glowmoth-v1/animations.json), owner 2026-12-05.
    // It floats on its patrol and never attacks. Idle and move share the four wing poses
    // (sharedPhase), so a stop or a turn keeps the flap going. Hurt and defeat have the
    // four-pixel drop painted in and taller canvases below the same anchor; defeat ends empty.
    'glowmoth',
    {
      animations: {
        idle: { playback: 'loop', frames: 4, art: { right: 'glowmoth', left: 'glowmoth-idle-left' }, durationsMs: [110, 60, 100, 70] },
        move: { playback: 'loop', frames: 4, art: { right: 'glowmoth-move-right', left: 'glowmoth-move-left' }, durationsMs: [120, 40, 80, 80] },
        hurt: { playback: 'once', frames: 5, art: { right: 'glowmoth-hurt-right', left: 'glowmoth-hurt-left' }, durationsMs: [100, 70, 70, 60, 170] },
        defeat: { playback: 'once', frames: 6, art: { right: 'glowmoth-defeat-right', left: 'glowmoth-defeat-left' }, durationsMs: [85, 70, 110, 90, 80, 360] },
      },
      sharedPhase: true,
    },
  ],
]);

/**
 * Burrowing enemies (owner, 2026-12-02: the Mole Cricket v2 art,
 * art/source/mole-cricket-v2/). Their pictures follow the game's burrow
 * states, not their movement, so they have their own table. The rules for
 * using it are in src/render/enemyAnim.ts (BurrowAnimator):
 * - idle while buried and asleep, move while set off (about to pop); both face
 *   the screen and include their soil, so `art.right` and `art.left` are the same;
 * - attack while in the air, the frame chosen by how far through the flight it
 *   is: the first `ascentFrames` frames while rising, the rest while falling;
 * - surfaced from its first touch of the ground until it burrows again;
 * - hurt once on a hit it survives, then back to the state it is in; defeat
 *   once, and the enemy is removed after the last (empty) frame;
 * - `launchHole` marks the takeoff spot until it lands.
 */
export type BurrowAnimName = 'idle' | 'move' | 'attack' | 'surfaced' | 'hurt' | 'defeat';

export interface BurrowAnimSheet {
  readonly animations: Readonly<Record<BurrowAnimName, AnimSpec>>;
  /** attack: how many of its frames show while rising (the rest show while falling). */
  readonly ascentFrames: number;
  /** The sprite left at the takeoff spot until it lands. */
  readonly launchHole: string;
}

export const BURROW_ANIMS: ReadonlyMap<string, BurrowAnimSheet> = new Map<string, BurrowAnimSheet>([
  [
    // Mole Cricket: the Mole Cricket v2 art (art/source/mole-cricket-v2/animations.json).
    // Attack timings in the delivery are for its preview only; in the game the flight picks the frame.
    'mole-cricket',
    {
      animations: {
        idle: { playback: 'loop', frames: 5, art: { right: 'mole-cricket-idle-front', left: 'mole-cricket-idle-front' }, durationsMs: [1050, 160, 320, 180, 150] },
        move: { playback: 'loop', frames: 4, art: { right: 'mole-cricket-move-front', left: 'mole-cricket-move-front' }, durationsMs: [90, 80, 90, 80] },
        attack: { playback: 'once', frames: 7, art: { right: 'mole-cricket-attack-right', left: 'mole-cricket-attack-left' }, durationsMs: [100, 100, 100, 100, 100, 100, 100] },
        surfaced: { playback: 'hold', frames: 1, art: { right: 'mole-cricket', left: 'mole-cricket-surfaced-left' } },
        hurt: { playback: 'once', frames: 4, art: { right: 'mole-cricket-hurt-right', left: 'mole-cricket-hurt-left' }, durationsMs: [110, 90, 80, 100] },
        defeat: { playback: 'once', frames: 7, art: { right: 'mole-cricket-defeat-right', left: 'mole-cricket-defeat-left' }, durationsMs: [90, 100, 120, 110, 110, 100, 120] },
      },
      ascentFrames: 4,
      launchHole: 'mole-cricket-launch-hole',
    },
  ],
]);


/**
 * Eight-direction enemies (owner, 2026-12-07: the Trapjaw v1 art,
 * art/source/trapjaw-v1/). Its front guard, bite and weak rear are rules, so
 * the picture must show exactly which way it faces. Each strip is one sheet:
 * eight rows, one per screen direction in DIRECTIONS_8 order (the way the
 * jaws point), and one column per frame; frame index = row * frames + column.
 * The rules for using it are in src/render/enemyAnim.ts (DirAnimator).
 */
export const DIRECTIONS_8 = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Dir8 = (typeof DIRECTIONS_8)[number];

export interface DirAnimSpec {
  readonly playback: 'loop' | 'once';
  /** Frames in each direction's row. */
  readonly frames: number;
  /** The sheet's sprite id. */
  readonly art: string;
  readonly durationsMs: readonly number[];
  /** attack only: the frame on which the jaws snap shut (the bite lands). */
  readonly contactFrameIndex?: number;
  /** In the game the strip starts on this frame (the frames before it are for the strip played on its own). */
  readonly startFrameIndex?: number;
}

export interface DirAnimSheet {
  readonly animations: Readonly<Record<'idle' | 'attack' | 'hurt' | 'defeat', DirAnimSpec>>;
  /** A turn steps through the idle pose of each direction in between, this long each (shortest way round). */
  readonly turnStepMs: number;
}

export const DIR_ANIMS: ReadonlyMap<string, DirAnimSheet> = new Map<string, DirAnimSheet>([
  [
    // Trapjaw v1 (art/source/trapjaw-v1/art/drawn/trapjaw-animation-manifest.json): the delivered timings.
    // The jaws snap shut on attack frame 2 (the short 70 ms frame). Defeat ends on an empty frame.
    'trapjaw',
    {
      animations: {
        idle: { playback: 'loop', frames: 5, art: 'trapjaw-idle-8dir', durationsMs: [700, 140, 300, 140, 500] },
        attack: { playback: 'once', frames: 6, art: 'trapjaw-attack-8dir', durationsMs: [220, 280, 70, 120, 100, 220], contactFrameIndex: 2 },
        // Hurt frame 0 is the plain standing pose (300 ms): the game starts on frame 1 so it turns red on the hit itself.
        hurt: { playback: 'once', frames: 5, art: 'trapjaw-hurt-8dir', durationsMs: [300, 100, 110, 120, 500], startFrameIndex: 1 },
        defeat: { playback: 'once', frames: 6, art: 'trapjaw-defeat-8dir', durationsMs: [250, 110, 150, 150, 100, 450] },
      },
      turnStepMs: 80,
    },
  ],
]);
