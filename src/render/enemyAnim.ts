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
 * - idle holds one frame or loops (the Pouncehopper's breathes); move loops.
 * - attack, hurt and defeat play once from their first frame. The facing is
 *   locked while they play, so a strip never flips halfway.
 * - After attack or hurt the scout goes back to move or idle (its usual
 *   colours). After defeat it is removed.
 *
 * Launch attacks (owner, 2026-12-02: the Pouncehopper, art/source/pouncehopper-v1/):
 * - The wind-up (attack frames 0-1) starts early, from a look-ahead on a copy
 *   of the game (LaunchWatch), so the kick frame (2) starts on the very step
 *   the game launches it. A launch nobody foresaw starts on the kick frame.
 * - While the game rolls it, the move loop plays, facing the way it rolls.
 * - When it stops, attack frames 7-9 (unfold, recover) play, then idle. The
 *   curl frames 3-6 are only for playing the strip on its own.
 * - Hurt while rolling waits for the stop (the art is a standing pose) and
 *   plays instead of the recovery.
 *
 * Spit attacks (owner, 2026-12-02: the Spittlebug, art/source/spittlebug-v1/):
 * - The same look-ahead sees the spit (the game's `lob` event) coming and
 *   starts the attack early, so its release frame starts on the very step the
 *   projectile leaves; it turns to face where it spits. The rest of the strip
 *   plays once, then idle. A spit nobody foresaw starts on the release frame.
 */

import type { AnimName, AnimSheet, AnimSpec, Facing } from '../content/enemyAnims.ts';
import { DT, groundAt } from '../sim/ball.ts';
import { STATUSES } from '../content/statuses.ts';
import { canShoot, clonePlay, drainLog, floatOf, pathAt, tick, type EnemyState, type PlayState } from '../sim/play.ts';
import { ENEMY_ANIMS, type BurrowAnimName, type BurrowAnimSheet } from '../content/enemyAnims.ts';

export type { AnimName, AnimSheet, AnimSpec, Facing };

/** What to draw this moment. */
export interface AnimFrame {
  readonly anim: AnimName;
  readonly frame: number;
  readonly facing: Facing;
  /** The strip to draw (from `art`). */
  readonly art: string;
  /** A launch attack: which part (the roll draws the move strip). */
  readonly part?: LaunchPart;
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

/**
 * The parts of a launch attack (AnimSpec.launch, the Pouncehopper): the
 * wind-up and kick before and on the launch step, the roll, and the recovery
 * after it stops.
 */
export type LaunchPart = 'windup' | 'travel' | 'recover';

/**
 * A wind-up the look-ahead foresaw but the game never launched (the ball moved
 * away, an ability changed the shot): after the kick frame has shown this long
 * with no launch, the enemy stands back down.
 */
const LAUNCH_GRACE_MS = 60;

export class EnemyAnimator {
  anim: AnimName = 'idle';
  /** When the current strip started (ms). */
  start = 0;
  facing: Facing;
  removed = false;
  /** A launch attack: which part is playing (null for every other strip). */
  part: LaunchPart | null = null;
  private readonly sheet: AnimSheet;
  /** A launch attack: the game has launched the enemy (the wind-up was not a false alarm). */
  private launchedYet = false;
  /** Hurt while rolling: the hurt strip (a standing pose) plays once it stops. */
  private hurtWhenStopped = false;

  constructor(sheet: AnimSheet, facing: Facing = 'right') {
    this.sheet = sheet;
    this.facing = facing;
  }

  /**
   * A strip of this sheet. A sheet without `move` plays idle for it; one
   * without `attack` never starts it (bite, launch and spit check `attacks`),
   * so asking for it gives idle too.
   */
  spec(name: AnimName = this.anim): AnimSpec {
    return this.sheet.animations[name] ?? this.sheet.animations.idle;
  }

  /** It has an attack strip (the ability grubs and the Glowmoth do not). */
  get attacks(): boolean {
    return !!this.sheet.animations.attack;
  }

  /** attack, hurt or defeat is playing. */
  get busy(): boolean {
    return ONE_SHOT.has(this.anim);
  }

  /**
   * A launch attack may start its wind-up at `now`: standing, or recovering
   * from the last launch once its first recovery frame (the unfold) has shown,
   * so a quick second launch never snaps from the curl straight to a crouch.
   */
  canWindUp(now: number): boolean {
    const spec = this.spec('attack');
    const l = this.attacks ? spec.launch : undefined;
    if (this.removed || !l) return false;
    if (this.part === 'recover') return now - this.start >= (spec.durationsMs?.[l.recoverFrameIndex] ?? 0) - EPS;
    return !this.busy;
  }

  /**
   * Called every simulation step with the scout's movement on screen.
   * `screenDx`: sideways movement on screen this step (positive = right).
   * `moving`: it moved at all this step.
   */
  update(now: number, screenDx: number, moving: boolean): void {
    if (this.removed) return;
    if (this.part) {
      if (this.updateLaunch(now, screenDx, moving)) return;
    } else if (this.busy) {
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
      // Owner, 2026-12-05 (the Glowmoth): idle and move share their poses, so the frame showing carries on.
      const from = this.anim;
      const frame = this.sheet.sharedPhase && (from === 'idle' || from === 'move') ? (frameAt(this.spec(from), now - this.start) ?? 0) : null;
      this.anim = want;
      this.start = frame === null ? now : now - frameStart(this.spec(want), frame);
    }
  }

  /** A launch attack, one step on. True while it still decides what is drawn. */
  private updateLaunch(now: number, screenDx: number, moving: boolean): boolean {
    const spec = this.spec('attack');
    const l = spec.launch!;
    if (this.part === 'windup') {
      const kickEnd = this.start + frameStart(spec, l.kickFrameIndex + 1);
      if (!this.launchedYet) {
        if (now < kickEnd + LAUNCH_GRACE_MS - EPS) return true;
        // Foreseen, but it never came: stand back down.
        this.part = null;
        this.anim = 'idle';
        this.start = now;
        return false;
      }
      // The kick frame shows in full, however short the roll.
      if (now < kickEnd - EPS) return true;
      if (!moving) return this.stopped(now);
      this.part = 'travel';
      this.start = kickEnd;
    }
    if (this.part === 'travel') {
      if (!moving) return this.stopped(now);
      // Rolling: the curl faces the way it rolls on screen (it can bounce back).
      if (Math.abs(screenDx) > EPS) this.facing = screenDx > 0 ? 'right' : 'left';
      return true;
    }
    // Recovering: frames recoverFrameIndex to the end, once.
    if (now - this.start < stripLength(spec) - frameStart(spec, l.recoverFrameIndex) - EPS) return true;
    this.part = null;
    this.anim = 'idle';
    this.start = now;
    return false;
  }

  /** The roll is over: recover, or show the hurt it took while rolling. */
  private stopped(now: number): boolean {
    this.start = now;
    if (this.hurtWhenStopped) {
      this.hurtWhenStopped = false;
      this.part = null;
      this.anim = 'hurt';
    } else this.part = 'recover';
    return true;
  }

  /**
   * Start the bite so that its contact frame begins exactly at `contactMs`
   * (the step on which the simulation knocks the armadillo). It may start a
   * little in the past if the contact was seen late.
   */
  bite(contactMs: number): void {
    if (!this.attacks || this.removed || this.anim === 'defeat' || this.anim === 'hurt') return;
    const spec = this.spec('attack');
    // A launch or spit attack is never a bite: it follows the game's launch or spit.
    if (spec.launch || spec.releaseFrameIndex !== undefined) return;
    this.anim = 'attack';
    this.start = contactMs - frameStart(spec, spec.contactFrameIndex ?? 0);
  }

  /**
   * A launch attack, foreseen: wind up so that the kick frame starts exactly
   * at `launchMs` (the step the game will launch it). `facing`: the way it
   * will launch, on screen.
   */
  windUp(launchMs: number, facing?: Facing): void {
    const l = this.attacks ? this.spec('attack').launch : undefined;
    if (!l || this.removed || (this.busy && this.part !== 'recover')) return;
    this.anim = 'attack';
    this.part = 'windup';
    this.launchedYet = false;
    this.hurtWhenStopped = false;
    this.start = launchMs - frameStart(this.spec('attack'), l.kickFrameIndex);
    if (facing) this.facing = facing;
  }

  /**
   * The game launched it (its `launch` event). After a wind-up this confirms
   * it; unforeseen (it was hurt, or the launch came too soon to see), the
   * strip starts on the kick frame now.
   */
  launched(now: number, facing?: Facing): void {
    const l = this.attacks ? this.spec('attack').launch : undefined;
    if (!l || this.removed || this.anim === 'defeat') return;
    if (facing) this.facing = facing;
    if (this.part === 'windup' && !this.launchedYet) {
      this.launchedYet = true;
      return;
    }
    // Launched again mid-roll (an existing rule: the ball it bumped sets it off): a hurt still owed stays owed.
    if (this.part !== 'travel' && this.part !== 'windup') this.hurtWhenStopped = false;
    this.anim = 'attack';
    this.part = 'windup';
    this.launchedYet = true;
    this.start = now - frameStart(this.spec('attack'), l.kickFrameIndex);
  }

  /**
   * A spit attack: play the strip so that its release frame starts exactly at
   * `releaseMs` (the step the game fires the projectile), facing `facing`.
   */
  spit(releaseMs: number, facing?: Facing): void {
    const release = this.attacks ? this.spec('attack').releaseFrameIndex : undefined;
    if (release === undefined || this.removed || this.busy) return;
    this.anim = 'attack';
    this.start = releaseMs - frameStart(this.spec('attack'), release);
    if (facing) this.facing = facing;
  }

  /**
   * The game fired the projectile (its `lob` event). Foreseen, the strip is
   * already on its release frame; otherwise it starts on that frame now.
   */
  spat(now: number, facing?: Facing): void {
    const spec = this.spec('attack');
    const release = this.attacks ? spec.releaseFrameIndex : undefined;
    if (release === undefined || this.removed || this.anim === 'defeat') return;
    if (this.anim === 'attack' && Math.abs(this.start + frameStart(spec, release) - now) <= DT * 1000 + EPS) return;
    if (this.anim === 'hurt') return;
    this.anim = 'attack';
    this.start = now - frameStart(spec, release);
    if (facing) this.facing = facing;
  }

  /** The armadillo damaged it and it survived: the red recoil, from its first frame. */
  hurt(now: number): void {
    if (this.removed || this.anim === 'defeat') return;
    // Rolling (or kicking off): the hurt art is a standing pose, so it plays when the roll ends.
    if (this.part === 'travel' || (this.part === 'windup' && this.launchedYet)) {
      this.hurtWhenStopped = true;
      return;
    }
    this.part = null;
    this.anim = 'hurt';
    this.start = now;
  }

  /** A lethal hit: defeat, once, from its first frame. */
  defeat(now: number): void {
    if (this.removed || this.anim === 'defeat') return;
    this.part = null;
    this.anim = 'defeat';
    this.start = now;
  }

  /** What to draw at `now`, or null once the scout has been removed. */
  frame(now: number): AnimFrame | null {
    if (this.removed) return null;
    if (this.part) return this.launchFrame(now, this.part);
    const spec = this.spec();
    const f = frameAt(spec, now - this.start) ?? spec.frames - 1;
    return { anim: this.anim, frame: Math.max(0, f), facing: this.facing, art: spec.art[this.facing] };
  }

  private launchFrame(now: number, part: LaunchPart): AnimFrame {
    const spec = this.spec('attack');
    const l = spec.launch!;
    let frame: number;
    let art = spec.art[this.facing];
    if (part === 'windup') {
      const f = frameAt(spec, now - this.start);
      frame = f === null || f > l.kickFrameIndex ? l.kickFrameIndex : f;
    } else if (part === 'travel') {
      const move = this.spec('move');
      frame = frameAt(move, now - this.start) ?? 0;
      art = move.art[this.facing];
    } else frame = frameAt(spec, now - this.start + frameStart(spec, l.recoverFrameIndex)) ?? spec.frames - 1;
    return { anim: 'attack', frame: Math.max(0, frame), facing: this.facing, art, part };
  }
}

/**
 * Owner, 2026-12-02 (the Pouncehopper art): which of `uids` the game will
 * launch within `max` steps, found by running a copy of the game forward with
 * no input. For each: the clock step of the launch and the way it launches on
 * screen. Display only: the real game is never touched. If the player does
 * something meanwhile (an ability mid-roll), the guess can be wrong; the
 * animator then stands back down (LAUNCH_GRACE_MS).
 */
export function launchesAhead(play: PlayState, uids: ReadonlySet<string>, max: number): Map<string, { step: number; facing: Facing }> {
  const out = new Map<string, { step: number; facing: Facing }>();
  if (play.status !== 'playing' || uids.size === 0) return out;
  const copy = clonePlay(play);
  drainLog(copy);
  for (let k = 1; k <= max && copy.status === 'playing' && out.size < uids.size; k++) {
    tick(copy);
    for (const ev of drainLog(copy)) {
      // A launch (the Pouncehopper) or a spit (the Spittlebug's `lob`).
      if ((ev.kind !== 'launch' && ev.kind !== 'lob') || !uids.has(ev.enemy) || out.has(ev.enemy)) continue;
      const e = copy.enemies.find((x) => x.uid === ev.enemy);
      out.set(ev.enemy, { step: copy.clock, facing: screenFacing(e ? e.fx - e.fy : 0) ?? 'right' });
    }
  }
  return out;
}

/** Look ahead for launches every this many steps. */
const LAUNCH_PROBE_EVERY = 6;
/** A foreseen launch that has not come this many steps after its time is forgotten. */
const LAUNCH_FORGET_STEPS = 30;

/**
 * Owner, 2026-12-02 (the Pouncehopper art): keeps the launches seen coming
 * for every animated launcher on a course, so each wind-up starts in time
 * and its kick frame lands on the launch step. The course scene calls
 * `look` once a frame, `due` for each enemy, and `forget` on a launch event.
 * Display only.
 */
export class LaunchWatch {
  /** Launches seen coming, by enemy uid: the clock step and the facing. */
  readonly ahead = new Map<string, { step: number; facing: Facing }>();
  private probeAt = -Infinity;

  /**
   * Look ahead on a copy of the game, every few steps, while something can
   * happen without the player (a shot rolling, or the enemies' turn); never
   * while aiming.
   */
  look(play: PlayState): void {
    if (play.status !== 'playing' || canShoot(play)) return;
    for (const [uid, l] of this.ahead) if (play.clock > l.step + LAUNCH_FORGET_STEPS) this.ahead.delete(uid);
    if (play.clock - this.probeAt < LAUNCH_PROBE_EVERY) return;
    let lead = 0;
    const watch = new Set<string>();
    for (const e of play.enemies) {
      const attack = ENEMY_ANIMS.get(e.def.id)?.animations.attack;
      const at = attack?.launch?.kickFrameIndex ?? attack?.releaseFrameIndex;
      if (e.defeated || !attack || at === undefined || this.ahead.has(e.uid)) continue;
      watch.add(e.uid);
      lead = Math.max(lead, frameStart(attack, at));
    }
    if (watch.size === 0) return;
    this.probeAt = play.clock;
    for (const [uid, l] of launchesAhead(play, watch, Math.ceil(lead / (DT * 1000)) + LAUNCH_PROBE_EVERY + 1)) this.ahead.set(uid, l);
  }

  /** Start `a`'s wind-up if its foreseen launch is close enough (`now` in ms). */
  due(e: EnemyState, a: EnemyAnimator, now: number): void {
    const l = this.ahead.get(e.uid);
    if (!l) return;
    const attack = a.spec('attack');
    const ms = l.step * DT * 1000;
    // A spitter: start the strip so its release frame lands on the spit.
    if (attack.releaseFrameIndex !== undefined) {
      if (!a.busy && ms - frameStart(attack, attack.releaseFrameIndex) <= now + EPS) a.spit(ms, l.facing);
      return;
    }
    const kick = attack.launch?.kickFrameIndex;
    if (kick === undefined || !a.canWindUp(now)) return;
    if (ms - frameStart(attack, kick) <= now + EPS) a.windUp(ms, l.facing);
  }

  /** The launch came (or the course restarted). */
  forget(uid?: string): void {
    if (uid === undefined) {
      this.ahead.clear();
      this.probeAt = -Infinity;
    } else this.ahead.delete(uid);
  }
}

/** Sideways on screen (x - y in the game) as a facing, or null when there is none. */
export function screenFacing(screenDx: number): Facing | null {
  return Math.abs(screenDx) > EPS ? (screenDx > 0 ? 'right' : 'left') : null;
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

/**
 * Owner, 2026-12-02 (the Mole Cricket v2 art): what a burrowing enemy is doing
 * this step, read from the game. Display only.
 */
export interface BurrowView {
  readonly burrowed: boolean;
  /** Buried and set off: it pops out when the wait ends (popAt is pending). */
  readonly settingOff: boolean;
  /**
   * Its body while the game rolls it: height, upward speed, rolling on the
   * ground, and whether it has touched the ground since takeoff (a landing
   * bounce counts, though it leaves the ground again at once).
   */
  readonly body: { readonly z: number; readonly vz: number; readonly grounded: boolean; readonly touched: boolean } | null;
  /** The ground height under it. */
  readonly ground: number;
}

export function burrowView(play: PlayState, e: EnemyState): BurrowView {
  const b = e.body?.ball;
  return {
    burrowed: e.burrowed,
    settingOff: e.burrowed && e.popAt !== null,
    // A new body is made for each launch, so its events are all since takeoff.
    body: b ? { z: b.z, vz: b.vz, grounded: b.grounded, touched: e.body!.events.some((ev) => ev.kind === 'bounce' || ev.kind === 'land' || ev.kind === 'rest' || ev.kind === 'splash') } : null,
    ground: groundAt(play.course, e.x, e.y)?.h ?? e.z,
  };
}

/** What to draw for a burrowing enemy this moment. */
export interface BurrowFrame {
  readonly anim: BurrowAnimName;
  readonly frame: number;
  readonly facing: Facing;
  readonly art: string;
}

type BurrowState = 'buried' | 'warning' | 'air' | 'surfaced';

/**
 * Owner, 2026-12-02: the picture for a burrowing enemy (the Mole Cricket),
 * following the delivery's handoff note (art/source/mole-cricket-v2/CLAUDE-HANDOFF.md):
 * - buried: idle; set off (about to pop): move, the warning;
 * - from the `surface` event until its first touch of the ground: attack,
 *   frames 0-3 while rising (by how much of its upward speed is spent) and
 *   4-6 while falling (by how far it has dropped from its peak); the launch
 *   hole stays at the takeoff spot until then;
 * - from the first touch of the ground (rolling and resting too): surfaced,
 *   until the game buries it again;
 * - facing comes from its sideways speed on screen at takeoff and is kept
 *   until the next launch;
 * - hurt plays once and the current state resumes; defeat plays once and the
 *   enemy is removed after its last (empty) frame.
 * It only reads the game: it never moves the enemy or changes its path.
 */
export class BurrowAnimator {
  facing: Facing = 'right';
  removed = false;
  /** The takeoff spot, while the launch hole shows. */
  hole: { readonly x: number; readonly y: number; readonly z: number } | null = null;
  state: BurrowState = 'buried';
  private stateStart = 0;
  private readonly sheet: BurrowAnimSheet;
  private flight: { vz0: number; apex: number; wasUp: boolean } | null = null;
  private once: { anim: 'hurt' | 'defeat'; start: number } | null = null;
  private view: BurrowView | null = null;

  constructor(sheet: BurrowAnimSheet) {
    this.sheet = sheet;
  }

  spec(name: BurrowAnimName): AnimSpec {
    return this.sheet.animations[name];
  }

  /** The game's `surface` event: it shoots up out of the ground from (x, y, z) with speed (vx, vy, vz). */
  surface(x: number, y: number, z: number, vx: number, vy: number, vz: number): void {
    if (this.removed) return;
    this.facing = screenFacing(vx - vy) ?? this.facing;
    this.hole = { x, y, z };
    this.flight = { vz0: Math.max(vz, EPS), apex: z, wasUp: false };
  }

  /** Called every step with the game's state for it. */
  update(now: number, v: BurrowView): void {
    if (this.removed) return;
    this.view = v;
    if (this.once && frameAt(this.spec(this.once.anim), now - this.once.start) === null) {
      if (this.once.anim === 'defeat') {
        this.removed = true;
        return;
      }
      this.once = null;
    }
    let next: BurrowState;
    if (v.burrowed) {
      this.flight = null;
      this.hole = null;
      next = v.settingOff ? 'warning' : 'buried';
    } else if (v.body && this.flight) {
      if (!v.body.grounded) this.flight.wasUp = true;
      if (v.body.touched || (v.body.grounded && this.flight.wasUp)) {
        // First touch of the ground: surfaced from now on, and the hole goes.
        this.flight = null;
        this.hole = null;
        next = 'surfaced';
      } else {
        this.flight.apex = Math.max(this.flight.apex, v.body.z);
        next = 'air';
      }
    } else {
      this.flight = null;
      this.hole = null;
      next = 'surfaced';
    }
    if (next !== this.state) {
      this.state = next;
      this.stateStart = now;
    }
  }

  /** A hit it survives: hurt once, then back to its state. */
  hurt(now: number): void {
    if (this.removed || this.once?.anim === 'defeat') return;
    this.once = { anim: 'hurt', start: now };
  }

  /** A lethal hit: defeat once, then it is removed. */
  defeat(now: number): void {
    if (this.removed || this.once?.anim === 'defeat') return;
    this.once = { anim: 'defeat', start: now };
    this.hole = null;
  }

  /** What to draw at `now`, or null once it has been removed. */
  frame(now: number): BurrowFrame | null {
    if (this.removed) return null;
    if (this.once) {
      const spec = this.spec(this.once.anim);
      const f = frameAt(spec, now - this.once.start) ?? spec.frames - 1;
      return this.pick(this.once.anim, f);
    }
    if (this.state === 'buried') return this.pick('idle', frameAt(this.spec('idle'), now - this.stateStart) ?? 0);
    if (this.state === 'warning') return this.pick('move', frameAt(this.spec('move'), now - this.stateStart) ?? 0);
    if (this.state === 'surfaced') return this.pick('surfaced', 0);
    return this.pick('attack', this.flightFrame());
  }

  /** The attack frame for how far through the flight it is: rising, then falling. */
  private flightFrame(): number {
    const total = this.spec('attack').frames;
    const up = this.sheet.ascentFrames;
    const v = this.view;
    const fl = this.flight;
    if (!v?.body || !fl) return 0;
    if (v.body.vz > 0) {
      const p = 1 - v.body.vz / fl.vz0;
      return Math.min(up - 1, Math.max(0, Math.floor(p * up)));
    }
    const drop = fl.apex - v.ground;
    const p = drop > EPS ? (fl.apex - v.body.z) / drop : 1;
    return Math.min(total - 1, up + Math.max(0, Math.floor(p * (total - up))));
  }

  private pick(anim: BurrowAnimName, frame: number): BurrowFrame {
    return { anim, frame: Math.max(0, frame), facing: this.facing, art: this.spec(anim).art[this.facing] };
  }
}

