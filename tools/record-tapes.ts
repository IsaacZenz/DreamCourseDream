/**
 * Records the golden tapes: whole games won by the headless bot, saved with
 * the state they end in. tests/tapes.test.ts plays them again and expects
 * exactly the same end. Record them again only after changing the game's
 * numbers or rules on purpose:
 *
 *   npm run tapes              every tape
 *   npm run tapes -- r2 moat   only tapes with "r2" or "moat" in their name
 *
 * For each tape it prints how the game went before and now, so a change that
 * should not have touched a tape stands out.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BOSSES, BOSS_IDS, bossHealthIn } from '../src/content/bosses.ts';
import type { CourseMod } from '../src/content/modifiers.ts';
import { DEFAULT_TUNING } from '../src/content/tuning.ts';
import { botBrain, playBot, watchBotConfig, type BotHints, type BotMove } from '../src/gen/bot.ts';
import { generateRunMap } from '../src/gen/runMap.ts';
import { generateCourse } from '../src/gen/validate.ts';
import type { ShotCommand } from '../src/sim/ball.ts';
import type { Course } from '../src/sim/course.ts';
import { canShoot, clonePlay, createPlay, runShot, takeShot, tick, type PlayState } from '../src/sim/play.ts';
import { botLoadoutOf, budgetFor, createRun, enemyModifiersFor, genOptionsFor, type RunState } from '../src/sim/run.ts';
import { playTape, stateHash, tapeCourse, TAPE_VERSION, type Tape } from '../src/sim/tape.ts';

interface CourseSpec {
  readonly name: string;
  readonly region: number;
  readonly type: 'course' | 'hard';
  /** Counted nodes so far in the region: later courses are bigger and harder. */
  readonly counted: number;
  readonly mod?: CourseMod;
}
interface BossSpec {
  readonly name: string;
  readonly region: number;
  readonly boss: string;
  readonly arena: string;
}

// Regions 1 to 4, and 5 for endless. Course modifiers start in region two, so three tapes have one.
const COURSES: readonly CourseSpec[] = [
  { name: 'r1-course', region: 1, type: 'course', counted: 0 },
  { name: 'r1-hard', region: 1, type: 'hard', counted: 3 },
  { name: 'r2-course', region: 2, type: 'course', counted: 0 },
  { name: 'r2-course-wind', region: 2, type: 'course', counted: 3, mod: { id: 'wind', dir: 'ne', strength: 2 } },
  { name: 'r2-hard', region: 2, type: 'hard', counted: 3 },
  { name: 'r3-course-low-gravity', region: 3, type: 'course', counted: 0, mod: { id: 'lowGravity' } },
  { name: 'r3-hard', region: 3, type: 'hard', counted: 3 },
  { name: 'r4-course', region: 4, type: 'course', counted: 0 },
  { name: 'r4-hard-darkness', region: 4, type: 'hard', counted: 3, mod: { id: 'darkness' } },
  { name: 'r5-endless-hard', region: 5, type: 'hard', counted: 0 },
];

/** The region each boss is first met in. */
const BOSS_REGION: Readonly<Record<string, number>> = { stagwarden: 1, gloamhorn: 2, 'brood-queen': 3, centipede: 4 };

/** Every boss in every arena it can be met in, so a new boss or arena gets a tape by itself. */
const BOSS_FIGHTS: readonly BossSpec[] = BOSS_IDS.flatMap((boss) => BOSSES.get(boss)!.arenas.map((arena) => ({ name: `boss-${boss}-${arena}`, region: BOSS_REGION[boss] ?? 1, boss, arena })));

/** Seeds to try before giving up on a tape. */
const TRIES = 20;
const OUT = new URL('../tests/tapes/', import.meta.url);

function runAt(seed: string, region: number, counted: number): RunState {
  const run = createRun(seed, generateRunMap(seed, region));
  run.region = region;
  run.counted = counted;
  return run;
}

// Node cannot import the arena list (it imports JSON), so the files are read here, with the boss put in as arenaData() does.
function arenaData(arena: string, boss: string): Record<string, unknown> {
  const data = JSON.parse(readFileSync(new URL(`../src/content/arenas/${arena}.json`, import.meta.url), 'utf8')) as Record<string, unknown>;
  return { ...data, objects: (data.objects as { id: string }[]).map((o) => (BOSS_IDS.includes(o.id) ? { ...o, id: boss } : o)) };
}

/**
 * The centipede is the arena's wall, and `playBot` aims at the middle, so it
 * never hits it. For a boss the bot cannot play (`handChecked`), try shots all
 * round and take the one that hurts the boss most and the ball least. Once
 * the boss is beaten the normal bot finds the exit.
 */
function playByRing(course: Course, seed: string, hints: BotHints): { won: boolean; moves: BotMove[] } {
  const brain = botBrain(course, DEFAULT_TUNING, watchBotConfig());
  let play = createPlay(course, DEFAULT_TUNING, { seed, ...hints });
  const moves: BotMove[] = [];
  const bossHealth = (p: PlayState) => p.enemies.reduce((n, e) => n + (e.def.behaviour.kind === 'boss' ? e.health : 0), 0);
  const worth = (p: PlayState) => (p.status === 'lost' ? -1000 : 0) - bossHealth(p) * 3 + p.health * 2 + p.shots * 0.1;
  while (play.status === 'playing' && moves.length < 80) {
    for (let g = 0; !canShoot(play) && play.status === 'playing' && g < 20_000; g++) tick(play);
    if (!canShoot(play)) break;
    let best: { state: PlayState; cmd: ShotCommand } | null = null;
    if (play.exitOpen) best = brain.choose(play).chosen;
    else {
      for (let k = 0; k < 24; k++) {
        const cmd: ShotCommand = { angle: (k / 24) * Math.PI * 2, power: 1, type: 'ground', topSpin: 0, sideSpin: 0 };
        const state = clonePlay(play);
        takeShot(state, cmd);
        runShot(state);
        if (!best || worth(state) > worth(best.state)) best = { state, cmd };
      }
    }
    if (!best) break;
    moves.push({ clock: play.clock, cmd: best.cmd });
    play = best.state;
  }
  return { won: play.status === 'won', moves };
}

function recordCourse(spec: CourseSpec, seed: string): Tape | null {
  const run = runAt(seed, spec.region, spec.counted);
  // After the first course of a run the bot has its later kit, as in the game (see botLoadoutOf).
  run.totals.courses = (spec.region - 1) * 7 + spec.counted;
  const opts = genOptionsFor(run, spec.type, spec.mod ?? null);
  const budget = budgetFor(run, spec.type);
  // The generator only accepts a course its bot has won, so that game is the recording.
  const g = generateCourse(seed, budget, DEFAULT_TUNING, opts);
  if (g.fallback || !g.bot) return null;
  return { version: TAPE_VERSION, seed, budget, size: opts.size, loadout: opts.loadout, enemyModifiers: opts.enemyModifiers, attempt: g.attempts, moves: g.bot.moves };
}

function recordBoss(spec: BossSpec, seed: string): Tape | null {
  // The region's par kit only, as `npm run arenas` plays them. With the later kit the bot stalls in the Bumper Ring.
  const run = runAt(seed, spec.region, 7);
  const def = BOSSES.get(spec.boss)!;
  const setup = {
    version: TAPE_VERSION,
    seed,
    budget: 0,
    loadout: botLoadoutOf(run, null),
    enemyModifiers: enemyModifiersFor(run),
    boss: { id: spec.boss, arena: spec.arena, health: bossHealthIn(def, spec.region) },
  };
  const course = tapeCourse({ ...setup, moves: [] }, { arenaData });
  const hints: BotHints = { maxShots: 80, bossHealth: setup.boss.health, loadout: setup.loadout, enemyModifiers: setup.enemyModifiers };
  const game = def.handChecked ? playByRing(course, seed, hints) : playBot(course, DEFAULT_TUNING, seed, hints);
  return game.won ? { ...setup, moves: game.moves } : null;
}

/** The end of the game in plain numbers, so a changed tape can be read by a person. */
function resultOf(play: PlayState) {
  return { status: play.status, shotsTaken: play.shotNumber, shotsLeft: play.shots, health: play.health, stars: play.meter, clock: play.clock };
}

const filters = process.argv.slice(2);
const wanted = (name: string) => !filters.length || filters.some((f) => name.includes(f));
const specs: { name: string; record: (seed: string) => Tape | null }[] = [
  ...COURSES.map((s) => ({ name: s.name, record: (seed: string) => recordCourse(s, seed) })),
  ...BOSS_FIGHTS.map((s) => ({ name: s.name, record: (seed: string) => recordBoss(s, seed) })),
].filter((s) => wanted(s.name));
if (!specs.length) {
  console.log(`No tape has ${filters.join(' or ')} in its name.`);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
let failed = 0;
for (const { name, record } of specs) {
  let tape: Tape | null = null;
  for (let i = 1; i <= TRIES && !tape; i++) tape = record(`TAPE-${name.toUpperCase()}-${i}`);
  if (!tape) {
    console.log(`${name.padEnd(34)} FAILED: no win in ${TRIES} seeds; the old file is left as it was`);
    failed++;
    continue;
  }
  // Play back what the file will hold, so a tape that does not repeat is never saved.
  const saved = JSON.parse(JSON.stringify(tape)) as Tape;
  const play = playTape(saved, { arenaData });
  if (play.status !== 'won') throw new Error(`${name}: the bot won, but playing the tape back ended "${play.status}". The simulation is not deterministic.`);
  const next = { hash: stateHash(play), result: resultOf(play) };
  const file = new URL(`${name}.json`, OUT);
  const text = `${JSON.stringify({ name, expected: next, tape: saved }, null, 1)}\n`;
  const oldText = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const show = (r: ReturnType<typeof resultOf>) => `${r.status} in ${r.shotsTaken} shots, health ${r.health}, stars ${r.stars}`;
  let change = 'new';
  if (oldText === text) change = 'unchanged';
  else if (oldText) change = `CHANGED, was: ${show((JSON.parse(oldText) as { expected: typeof next }).expected.result)}`;
  writeFileSync(file, text);
  console.log(`${name.padEnd(34)} ${show(next.result)} (${change})`);
}
process.exit(failed ? 1 : 0);
