/**
 * Ember Scout art test bench (2026-11-29): the real game simulation, unchanged,
 * on a small meadow course with one patroller and the armadillo. This file
 * only watches the simulation and tells the animator what to show. It has no
 * browser code, so the tests drive it in Node.
 *
 * The scout art is for the Skitter Ant (owner, 2026-11-29). Its rules are read
 * from src/content/objects.ts and not changed: speed 2.8 tiles/s, round
 * footprint (radius 0.22, height 0.4), 1 health, knock-back 3 and no damage
 * (it knocks the armadillo about but never hurts it). With 1 health a hit
 * always defeats it, so the bench can also place a Veteran (an existing rank:
 * +1 health), the only way a hit leaves it alive to show the red recoil.
 */
import { DEFAULT_TUNING } from '../../src/content/tuning.ts';
import { parseCourse, type Course } from '../../src/sim/course.ts';
import { canShoot, clonePlay, createPlay, drainLog, pathAt, takeShot, tick, applyEnemyStatus, type EnemyState, type PlayEvent, type PlayState } from '../../src/sim/play.ts';
import { STEPS_PER_SECOND } from '../../src/content/tuning.ts';
import { EnemyAnimator, type AnimName, type AnimSheet, type AnimSpec } from '../../src/render/enemyAnim.ts';

/** The art delivery's animations.json (each strip names a file per facing). */
export interface DeliverySheet {
  readonly frameWidth: number;
  readonly frameHeight: number;
  readonly animations: Readonly<Record<AnimName, Omit<AnimSpec, 'art'> & { readonly files: { readonly right: string; readonly left: string } }>>;
}

/** The delivery's animations.json as the animator reads it: the files are the art. */
export function sheetFromDelivery(d: DeliverySheet): AnimSheet & { readonly animations: Readonly<Record<AnimName, AnimSpec>> } {
  const out = {} as Record<AnimName, AnimSpec>;
  for (const [name, a] of Object.entries(d.animations) as [AnimName, DeliverySheet['animations'][AnimName]][]) {
    const { files, ...rest } = a;
    out[name] = { ...rest, art: files };
  }
  return { animations: out };
}

export const SCOUT_ENEMY = 'skitter-ant';

/** 0: a plain Skitter Ant (1 health). 1: a Veteran (2 health). */
export type ScoutRank = 0 | 1;
const MS_PER_STEP = 1000 / STEPS_PER_SECOND;
/** How far ahead (in steps) to look for the scout running into the armadillo: a bit more than the bite's wind-up. */
const LOOKAHEAD_STEPS = 18;
/** The inner field runs from 1 to 10 across and 1 to 6 down; keep the armadillo this far inside. */
const MAX_X = 9.6;
const MAX_Y = 5.6;

/**
 * The meadow: 9 x 5 flat grass (height 1) inside a one-step grass rim so a
 * knocked armadillo stays on the course. The patrol goes south-east along the
 * bottom row, then north-east up the right side, and back the same way: all
 * four screen directions.
 */
export function meadowCourse(rank: ScoutRank = 0): Course {
  const w = 9;
  const h = 5;
  const rows: string[] = [];
  for (let y = 0; y < h + 2; y++) {
    const row: string[] = [];
    for (let x = 0; x < w + 2; x++) row.push(x === 0 || y === 0 || x === w + 1 || y === h + 1 ? 'g2' : 'g1');
    rows.push(row.join(' '));
  }
  const r = parseCourse({
    format: 2,
    name: 'Ember Scout bench (meadow)',
    legend: { g: 'grass' },
    tiles: rows,
    start: [2, 1],
    exit: [1, 5],
    // The exit stays shut until the scout is beaten, so a knocked armadillo cannot end the test early.
    quota: 1,
    objects: [{ id: SCOUT_ENEMY, at: [2, 4], path: [[8, 4], [8, 1]], ...(rank ? { rank } : {}) }],
  });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.course;
}

/** A line for the bench's event list. */
export interface BenchNote {
  readonly ms: number;
  readonly text: string;
  /** true: a check passed; false: a check failed; undefined: information. */
  readonly ok?: boolean;
}

export class ScoutBench {
  play: PlayState;
  anim: EnemyAnimator;
  notes: BenchNote[] = [];
  /** Simulation steps run since the bench started. */
  steps = 0;
  private course: Course;
  rank: ScoutRank;
  private readonly sheet: AnimSheet;
  private healthBefore = 0;
  private lastX = 0;
  private lastY = 0;

  constructor(sheet: AnimSheet, rank: ScoutRank = 0, seed = 'ember-scout') {
    this.sheet = sheet;
    this.rank = rank;
    this.course = meadowCourse(rank);
    this.play = createPlay(this.course, DEFAULT_TUNING, { seed });
    this.anim = new EnemyAnimator(sheet);
    const s = this.scout;
    this.lastX = s.x;
    this.lastY = s.y;
  }

  get scout(): EnemyState {
    return this.play.enemies[0]!;
  }

  get now(): number {
    return this.steps * MS_PER_STEP;
  }

  /** Start again, optionally with the other rank. */
  reset(rank: ScoutRank = this.rank): void {
    if (rank !== this.rank) {
      this.rank = rank;
      this.course = meadowCourse(rank);
    }
    this.play = createPlay(this.course, DEFAULT_TUNING, { seed: 'ember-scout' });
    this.anim = new EnemyAnimator(this.sheet);
    this.notes = [];
    this.steps = 0;
    this.lastX = this.scout.x;
    this.lastY = this.scout.y;
  }

  private note(text: string, ok?: boolean): void {
    this.notes.push(ok === undefined ? { ms: this.now, text } : { ms: this.now, text, ok });
    if (this.notes.length > 40) this.notes.shift();
  }

  /** One simulation step (1/120 s), then the animation follows what happened. */
  step(): void {
    if (this.play.status !== 'playing') return;
    this.healthBefore = this.play.health;
    tick(this.play);
    this.steps++;
    this.react(drainLog(this.play));
    const s = this.scout;
    const dx = s.x - this.lastX;
    const dy = s.y - this.lastY;
    this.lastX = s.x;
    this.lastY = s.y;
    // On screen, x runs (gx - gy): positive is screen-right (south-east or north-east).
    if (!s.defeated) this.anim.update(this.now, dx - dy, Math.hypot(dx, dy) > 1e-9);
    else this.anim.update(this.now, 0, false);
    if (!s.defeated && !this.anim.busy) this.lookAhead();
  }

  /**
   * The simulation knocks the armadillo on the very step the scout touches it.
   * The bite must already be on its second frame then, so look ahead on a
   * copy of the game and start the bite 120 ms early. The copy never changes
   * the real game.
   */
  private lookAhead(): void {
    const s = this.scout;
    const b = this.play.shot?.ball ?? this.play.ball;
    if (Math.hypot(b.x - s.x, b.y - s.y) > 2.5) return;
    const copy = clonePlay(this.play);
    drainLog(copy);
    for (let i = 1; i <= LOOKAHEAD_STEPS && copy.status === 'playing'; i++) {
      tick(copy);
      const kind = contactKind(drainLog(copy));
      if (kind === 'hit') return;
      if (kind === 'bite') {
        const contactMs = (this.steps + i) * MS_PER_STEP;
        const spec = this.anim.spec('attack');
        const lead = spec.durationsMs?.[0] ?? 0;
        if (contactMs - lead <= this.now + 1e-6) this.anim.bite(contactMs);
        return;
      }
    }
  }

  private react(log: PlayEvent[]): void {
    const kind = contactKind(log);
    for (const e of log) {
      if (e.kind === 'defeat') {
        this.anim.defeat(this.now);
        this.note('Final hit: defeat strip from frame 0; the scout is removed after its last hold');
      }
    }
    if (kind === 'hit') {
      if (!this.scout.defeated) {
        this.anim.hurt(this.now);
        this.note(`Armadillo hit the scout: red recoil (scout health ${this.scout.health})`);
        this.note('Existing rule: a Skitter Ant that survives a hit knocks the armadillo back (it never does damage)');
      }
    } else if (kind === 'bite') {
      const f = this.anim.frame(this.now);
      if (!f || f.anim !== 'attack') {
        // Seen too late to wind up (the look-ahead missed it): jump straight to the contact frame.
        this.anim.bite(this.now);
        this.note('Bite seen late: started on the contact frame', false);
      } else {
        const target = this.anim.spec('attack').contactFrameIndex ?? 1;
        this.note(`Scout bit the armadillo: knock-back on bite frame ${f.frame}`, f.frame === target);
        if (this.play.health === this.healthBefore) this.note('No damage: the Skitter Ant only knocks');
      }
    }
  }

  /** Put the resting armadillo on the scout's path, 1.5 tiles further along it. */
  armadilloAhead(): boolean {
    if (this.play.shot || this.scout.defeated) return false;
    const s = this.scout;
    if (!s.path) return false;
    // A point on the scout's own path (round corners and turnarounds), about half a second ahead.
    const p = pathAt(s.path, s.pathDist + 1.5);
    const x = p.x;
    const y = p.y;
    this.play.ball = { ...this.play.ball, x, y, vx: 0, vy: 0, vz: 0 };
    this.note('Armadillo placed in the scout’s path');
    return true;
  }

  /** Put the armadillo about two tiles to the side of the scout's path, ready to shoot. */
  armadilloBeside(): boolean {
    if (this.play.shot || this.scout.defeated) return false;
    const s = this.scout;
    // To the side of the path (its left, looking along it), kept on the field.
    let x = s.x + s.fy * 2;
    let y = s.y - s.fx * 2;
    if (x < 1.4 || x > MAX_X || y < 1.4 || y > MAX_Y) {
      x = s.x - s.fy * 2;
      y = s.y + s.fx * 2;
    }
    x = Math.min(MAX_X, Math.max(1.4, x));
    y = Math.min(MAX_Y, Math.max(1.4, y));
    this.play.ball = { ...this.play.ball, x, y, vx: 0, vy: 0, vz: 0 };
    return true;
  }

  canShoot(): boolean {
    return canShoot(this.play) && !this.scout.defeated;
  }

  /**
   * Shoot the armadillo at the moving scout with an ordinary ground shot.
   * Tries directions on a copy of the game and picks the one that hits the
   * scout soonest; the real shot then plays out under the normal rules.
   */
  shootAtScout(): boolean {
    if (!this.canShoot()) return false;
    let best: { angle: number; power: number; at: number } | null = null;
    for (const power of [0.45, 0.6, 0.75]) {
      for (let a = 0; a < 360; a += 3) {
        const angle = (a * Math.PI) / 180;
        const at = firstHit(this.play, angle, power, best?.at ?? 240);
        if (at !== null && (!best || at < best.at)) best = { angle, power, at };
      }
      if (best) break;
    }
    if (!best) {
      this.note('No shot reaches the scout from here', false);
      return false;
    }
    takeShot(this.play, { angle: best.angle, power: best.power, type: 'ground', topSpin: 0, sideSpin: 0 });
    return true;
  }

  /** Stun the scout (an existing rule): it stops on its path, so the held idle frame shows. */
  stunScout(): void {
    if (this.scout.defeated) return;
    applyEnemyStatus(this.play, this.scout, 'stunned');
    this.note('Scout stunned: it stops until after the next enemy turn (idle, facing held)');
  }
}

/** Steps until a ground shot at `angle` hits the scout with damage, or null within `limit` steps. */
function firstHit(play: PlayState, angle: number, power: number, limit: number): number | null {
  const copy = clonePlay(play);
  drainLog(copy);
  takeShot(copy, { angle, power, type: 'ground', topSpin: 0, sideSpin: 0 });
  for (let i = 1; i <= limit && copy.status === 'playing' && copy.shot; i++) {
    tick(copy);
    if (contactKind(drainLog(copy)) === 'hit') return i;
  }
  return null;
}

/**
 * What a step's events say about the scout touching the armadillo:
 * - "hit": the armadillo's own shot damaged the scout.
 * - "bite": the scout ran into the resting armadillo and knocked it (the
 *   Skitter Ant does no damage, so the knock is the only sign), or hurt it.
 */
export function contactKind(log: readonly PlayEvent[]): 'hit' | 'bite' | null {
  if (log.some((e) => (e.kind === 'hit' && e.damage > 0) || e.kind === 'defeat')) return 'hit';
  if (log.some((e) => e.kind === 'knocked' || (e.kind === 'damage' && e.cause === 'enemy'))) return 'bite';
  return null;
}
