/**
 * Enemy animation controller (owner, 2026-11-29; first used by the Skitter
 * Ant, from the Ember Scout v1 art).
 *
 * Plain TypeScript with no Phaser and no browser code, so the timing can be
 * unit tested in Node. It never changes the game: it only decides which strip
 * and frame to draw, from the enemy's movement and from what the simulation
 * reports. The strips and their timings are data (src/content/enemyAnims.ts).
 *
 * Times are in milliseconds of simulation time (tick * 1000 / 120), never the
 * wall clock, so the same run always shows the same frames.
 *
 * The rules come from the Ember Scout art delivery (art/source/ember-scout-v1/BRIEF.txt):
 * - Face right when travelling screen-right (south-east and north-east), left
 *   when travelling screen-left. Hold the last facing when there is no
 *   sideways movement on screen (a pause, or moving straight up or down).
 * - idle is one held frame; move loops.
 * - attack, hurt and defeat play once from their first frame. The facing is
 *   locked while they play, so a strip never flips halfway.
 * - After attack or hurt the scout goes back to move or idle (its usual
 *   colours). After defeat it is removed.
 */

import type { AnimName, AnimSheet, AnimSpec, Facing } from '../content/enemyAnims.ts';
import { DT, groundAt } from '../sim/ball.ts';
import { STATUSES } from '../content/statuses.ts';
import { floatOf, pathAt, type EnemyState, type PlayState } from '../sim/play.ts';

export type { AnimName, AnimSheet, AnimSpec, Facing };

/** What to draw this moment. */
export interface AnimFrame {
  readonly anim: AnimName;
  readonly frame: number;
  readonly facing: Facing;
  /** The strip to draw (from `art`). */
  readonly art: string;
}

/** Rounding slack so a frame boundary at exactly 120 ms counts as reached. */
const EPS = 1e-6;

const ONE_SHOT: ReadonlySet<AnimName> = new Set(['attack', 'hurt', 'defeat']);

/** Total length of a strip in ms (0 for a held frame). */
export function stripLength(spec: AnimSpec): number {
  return (spec.durationsMs ?? []).reduce((a, b) => a + b, 0);
}

/** When frame `index` of a strip starts, in ms after the strip starts. */
export function frameStart(spec: AnimSpec, index: number): number {
  let t = 0;
  for (let i = 0; i < index; i++) t += spec.durationsMs?.[i] ?? 0;
  return t;
}

/** The frame shown `t` ms into a strip, or null if a one-shot strip has finished. */
export function frameAt(spec: AnimSpec, t: number): number | null {
  if (spec.playback === 'hold' || !spec.durationsMs?.length) return 0;
  const total = stripLength(spec);
  if (spec.playback === 'loop') t = ((t % total) + total) % total;
  else if (t >= total - EPS) return null;
  let acc = 0;
  for (let i = 0; i < spec.durationsMs.length; i++) {
    acc += spec.durationsMs[i]!;
    if (t < acc - EPS) return i;
  }
  return spec.durationsMs.length - 1;
}

export class EnemyAnimator {
  anim: AnimName = 'idle';
  /** When the current strip started (ms). */
  start = 0;
  facing: Facing;
  removed = false;
  private readonly sheet: AnimSheet;

  constructor(sheet: AnimSheet, facing: Facing = 'right') {
    this.sheet = sheet;
    this.facing = facing;
  }

  spec(name: AnimName = this.anim): AnimSpec {
    return this.sheet.animations[name];
  }

  /** attack, hurt or defeat is playing. */
  get busy(): boolean {
    return ONE_SHOT.has(this.anim);
  }

  /**
   * Called every simulation step with the scout's movement on screen.
   * `screenDx`: sideways movement on screen this step (positive = right).
   * `moving`: it moved at all this step.
   */
  update(now: number, screenDx: number, moving: boolean): void {
    if (this.removed) return;
    if (this.busy) {
      if (frameAt(this.spec(), now - this.start) !== null) return;
      // The one-shot strip is over.
      if (this.anim === 'defeat') {
        this.removed = true;
        return;
      }
      this.anim = 'idle';
      this.start = now;
    }
    if (Math.abs(screenDx) > EPS) this.facing = screenDx > 0 ? 'right' : 'left';
    const want: AnimName = moving ? 'move' : 'idle';
    if (want !== this.anim) {
      this.anim = want;
      this.start = now;
    }
  }

  /**
   * Start the bite so that its contact frame begins exactly at `contactMs`
   * (the step on which the simulation knocks the armadillo). It may start a
   * little in the past if the contact was seen late.
   */
  bite(contactMs: number): void {
    if (this.removed || this.anim === 'defeat' || this.anim === 'hurt') return;
    const spec = this.spec('attack');
    this.anim = 'attack';
    this.start = contactMs - frameStart(spec, spec.contactFrameIndex ?? 0);
  }

  /** The armadillo damaged it and it survived: the red recoil, from its first frame. */
  hurt(now: number): void {
    if (this.removed || this.anim === 'defeat') return;
    this.anim = 'hurt';
    this.start = now;
  }

  /** A lethal hit: defeat, once, from its first frame. */
  defeat(now: number): void {
    if (this.removed || this.anim === 'defeat') return;
    this.anim = 'defeat';
    this.start = now;
  }

  /** What to draw at `now`, or null once the scout has been removed. */
  frame(now: number): AnimFrame | null {
    if (this.removed) return null;
    const spec = this.spec();
    const f = frameAt(spec, now - this.start) ?? spec.frames - 1;
    return { anim: this.anim, frame: Math.max(0, f), facing: this.facing, art: spec.art[this.facing] };
  }
}

/**
 * How many simulation steps until a patrolling enemy runs into the resting
 * ball, or null if it will not within `max` steps. This is the step on which
 * the simulation knocks the ball (knockRestingBall in src/sim/play.ts), worked
 * out the same way: the enemy's next spots along its path, its footprint
 * against the ball, and the ball inside its height. Display only: it reads
 * the game and changes nothing. tests/enemy-anim.test.ts checks it against
 * the real simulation.
 */
export function stepsToKnock(play: PlayState, e: EnemyState, max: number): number | null {
  const b = play.ball;
  const beh = e.def.behaviour;
  if (play.shot || play.status !== 'playing' || e.defeated || !e.path || beh.kind !== 'patrol' || beh.knock <= 0) return null;
  if (e.def.shape.kind !== 'round') return null;
  if (e.statuses.some((st) => st.id === 'stunned' || STATUSES.get(st.id)?.enemyCannotMove)) return null;
  const r = play.tuning.ballRadius;
  const reach = r + e.def.shape.r;
  const step = beh.speed * e.speedMul * DT;
  for (let k = 1; k <= max; k++) {
    const p = pathAt(e.path, e.pathDist + step * k);
    const base = (groundAt(play.course, p.x, p.y)?.h ?? e.z) + floatOf(e);
    if (b.z >= base + e.def.height || b.z + 2 * r <= base) continue;
    if (Math.hypot(b.x - p.x, b.y - p.y) < reach) return k;
  }
  return null;
}
