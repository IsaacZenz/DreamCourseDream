/**
 * Golden tapes: a recorded game that can be played again. A tape holds the
 * seed, what the ball brought with it, and every shot with the exact world
 * clock step it was taken on. The simulation is deterministic (CLAUDE.md rule
 * 3), so playing a tape must always end in the same state. `stateHash` boils
 * that state down to a short text, and tests/tapes.test.ts compares it with
 * the one saved when the tape was recorded (tools/record-tapes.ts).
 */
import { DEFAULT_TUNING, type Tuning } from '../content/tuning.ts';
import type { JourneySize } from '../gen/journey.ts';
import { generateCourse } from '../gen/validate.ts';
import type { ShotCommand } from './ball.ts';
import { parseCourse, type Course } from './course.ts';
import { ballNow, canShoot, createPlay, runShot, takeShot, tick, type Loadout, type PlayState } from './play.ts';
import type { Modifier } from './stats.ts';

/** Raise this when the tape format changes; old tapes then have to be recorded again. */
export const TAPE_VERSION = 1;

export interface TapeMove {
  /** World clock step the shot is taken on. */
  readonly clock: number;
  readonly cmd: ShotCommand;
}

export interface Tape {
  readonly version: number;
  readonly seed: string;
  /** The generator's threat budget (0 for a boss arena, which is not generated). */
  readonly budget: number;
  /** The journey's size, from the region. */
  readonly size?: JourneySize;
  readonly loadout: Loadout;
  /** Region toughness on every enemy (regions two and up). */
  readonly enemyModifiers?: readonly Modifier[];
  /**
   * Which of the generator's attempts was accepted when the tape was recorded.
   * With it the course is rebuilt directly; without it the generator's bot has
   * to play every attempt again to find the same one, which takes seconds.
   */
  readonly attempt?: number;
  /** A boss fight: a hand-made arena instead of a generated course. */
  readonly boss?: { readonly id: string; readonly arena: string; readonly health: number };
  readonly moves: readonly TapeMove[];
}

export interface TapeOptions {
  /** The tuning numbers to play with. The game's own if left out. */
  readonly tuning?: Tuning;
  /**
   * Gives an arena's course file with a boss in it; needed for boss tapes. It
   * is passed in because plain Node (the recording tool) cannot import the
   * arena list, which imports JSON.
   */
  readonly arenaData?: (arena: string, boss: string) => Record<string, unknown>;
}

/** The course a tape was recorded on. */
export function tapeCourse(tape: Tape, opts: TapeOptions = {}): Course {
  if (tape.boss) {
    if (!opts.arenaData) throw new Error('A boss tape needs arenaData to load its arena.');
    const parsed = parseCourse(opts.arenaData(tape.boss.arena, tape.boss.id));
    if (!parsed.ok) throw new Error(`Arena "${tape.boss.arena}" is broken: ${parsed.errors.join('; ')}`);
    return parsed.course;
  }
  const { attempt } = tape;
  const g = generateCourse(tape.seed, tape.budget, opts.tuning ?? DEFAULT_TUNING, {
    loadout: tape.loadout,
    ...(tape.size && { size: tape.size }),
    ...(tape.enemyModifiers && { enemyModifiers: tape.enemyModifiers }),
    ...(attempt !== undefined && { noBot: true, extraCheck: (_course: Course, n: number) => (n === attempt ? null : 'not the recorded attempt') }),
  });
  if (g.fallback) throw new Error(`The generator no longer makes this tape's course${attempt === undefined ? '' : ` (attempt ${attempt})`}.`);
  return g.course;
}

/**
 * Play a tape from the start and return the state it ends in. Throws if a shot
 * cannot be taken on its recorded step: the game has already gone another way.
 */
export function playTape(tape: Tape, opts: TapeOptions = {}): PlayState {
  if (tape.version !== TAPE_VERSION) throw new Error(`Tape version ${tape.version}, but this game plays version ${TAPE_VERSION}.`);
  const play = createPlay(tapeCourse(tape, opts), opts.tuning ?? DEFAULT_TUNING, {
    seed: tape.seed,
    loadout: tape.loadout,
    ...(tape.enemyModifiers && { enemyModifiers: tape.enemyModifiers }),
    ...(tape.boss && { bossHealth: tape.boss.health }),
  });
  tape.moves.forEach((move, i) => {
    while (play.clock < move.clock && play.status === 'playing') tick(play);
    if (play.clock !== move.clock || !canShoot(play)) {
      throw new Error(`Shot ${i + 1} of ${tape.moves.length} was recorded on step ${move.clock}, but on step ${play.clock} the game is "${play.status}" in phase "${play.phase}" and cannot take it.`);
    }
    takeShot(play, move.cmd);
  });
  // Let the last shot and the enemy turns after it finish.
  runShot(play);
  return play;
}

/** Round to 1e-6, as text. Never "-0". */
function num(v: number): string {
  const r = Math.round(v * 1e6) / 1e6;
  return String(r === 0 ? 0 : r);
}

/** 64-bit hash of a text (two 32-bit FNV-1a hashes with different starts), as 16 hex digits. */
function hashText(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x01000193);
  }
  return [a, b].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('');
}

/** A short fingerprint of the state: ball position, shots, health, stars, every enemy, and won or lost. */
export function stateHash(play: PlayState): string {
  const b = ballNow(play);
  return hashText(
    JSON.stringify({
      ball: [b.x, b.y, b.z].map(num),
      // Shots left, and shots taken: a nap refills the first but not the second.
      shots: [play.shots, play.shotNumber].map(num),
      health: num(play.health),
      // Stars towards this course's quota, and stars held.
      stars: [play.meter, play.wallet].map(num),
      enemies: play.enemies.map((e) => [e.uid, num(e.health), e.defeated]),
      status: play.status,
    }),
  );
}
