/**
 * Course rules (Milestones 3 and 4). Plain TypeScript, deterministic: the same
 * course, seed and inputs (at the same world-clock steps) always give the same
 * result.
 *
 * This owns everything about playing one course that is not ball physics:
 * the ball's stat sheet and its shots and health pools; enemies, obstacles,
 * pickups and flags; the star meter and the exit; abilities and statuses; and
 * the turn order.
 *
 * World clock (Milestone 4 design sheet, section 1.1): `tick` advances the
 * whole course by one fixed step of 1/120 s. The display calls it all the time,
 * also while the player aims, so patrollers, moving obstacles and drifting
 * Snatchwings keep moving. Every moving thing's position comes from the clock and the
 * seed alone, so replaying the same shots at the same steps gives the same game.
 *
 * Turn order (DESIGN.md section 8): aim, shot (until the ball and anything it
 * set rolling have stopped), rest check, enemy turn (activated sentinels act one
 * after another); when the shots run out, a recover turn ("nap": enemies act
 * once more) refills them. Owner, 2026-11-15: two naps per course; running out
 * a third time fails the course. Each damaging hit on an enemy gives a shot back.
 *
 * The display reads this state and drains `log` for messages and effects.
 */
import { ABILITIES } from '../../content/abilities.ts';
import { CHARACTERS, DEFAULT_CHARACTER } from '../../content/characters.ts';
import { ACORNS, FOOD } from '../../content/consumables.ts';
import { GEAR, NO_GEAR, RARITY_ODDS } from '../../content/gear.ts';
import { COURSE_MODS, type CourseMod, windAccel } from '../../content/modifiers.ts';
import { OBJECTS, type ObjectShape } from '../../content/objects.ts';
import { RULES } from '../../content/rules.ts';
import { STATUSES } from '../../content/statuses.ts';
import { DIRECTION_VECTORS, SURFACES } from '../../content/surfaces.ts';
import type { Tuning } from '../../content/tuning.ts';
import {
  ballAtTile,
  type BallState,
  DT,
  endHover,
  endShot,
  groundAt,
  nearestOnShape,
  setHeading,
  type ShotState,
  stepShot,
  surfaceOf,
} from '../ball.ts';
import type { Course } from '../course.ts';
import { heldItems, sourceId } from '../pockets.ts';
import { Rng } from '../rng.ts';
import { type Modifier, StatSheet } from '../stats.ts';
import { anchorEffects, endSteering, steerBall, stepAura, useAbility } from './abilities.ts';
import { moveCoil } from './bosses/coil.ts';
import { stepCharges } from './bosses/index.ts';
import { damageBall, ensureBallMoving, obstaclesOf, onBallContact } from './combat.ts';
import { meetBodies, newEnemy, passByTriggers, popMoles, stepBlasts, stepBodies } from './enemies.ts';
import { addStars, collectGear, collectPickups, gearFx } from './gear.ts';
import {
  ballNow,
  floatOf,
  hasBoss,
  hasStatus,
  heightAt,
  hidden,
  makePath,
  type MoverState,
  pathAt,
  placeOnPath,
  type PlayOptions,
  type PlayState,
  railPiecesOf,
  settled,
  type SnatcherState,
  steps,
  type TickInput,
  tileKeyOf,
} from './state.ts';
import { cannotMove, waterPutsOut } from './statuses.ts';
import { advance } from './turns.ts';

// ---------------------------------------------------------------------------
// Setting up

export function createPlay(course: Course, tuning: Tuning, opts: PlayOptions): PlayState {
  const character = CHARACTERS.get(opts.character ?? DEFAULT_CHARACTER);
  if (!character) throw new Error(`Unknown character "${opts.character}".`);
  const stats = new StatSheet(character.stats);
  const lo = opts.loadout ?? {};
  for (const m of lo.modifiers ?? []) stats.add(m);
  for (const m of courseModModifiers(lo.courseMod ?? null)) stats.add(m);
  const startGear = lo.gear ?? NO_GEAR;
  const startGear2 = lo.gear2 ?? NO_GEAR;
  for (const h of heldItems(startGear, startGear2)) {
    for (const m of GEAR.get(h.id)?.modifiers ?? []) stats.add({ ...m, source: { kind: 'gear', id: sourceId(h.id, h.pocket) }, duration: { kind: 'equipped' } });
  }
  const play: PlayState = {
    course,
    tuning,
    seed: String(opts.seed),
    character,
    stats,
    health: Math.min(stats.get('maxHealth'), lo.health ?? stats.get('maxHealth')),
    shots: stats.get('maxShots'),
    wallet: lo.wallet ?? 0,
    meter: 0,
    quota: course.quota,
    exitOpen: course.quota <= 0 && !hasBoss(course),
    bossExit: hasBoss(course),
    ball: ballAtTile(course, course.start.x, course.start.y),
    restSpot: ballAtTile(course, course.start.x, course.start.y),
    enemies: [],
    pickups: [],
    blockers: [],
    movers: [],
    switches: [],
    drawbridges: [],
    linksOn: {},
    breakables: [],
    snatchers: [],
    flags: [],
    seeds: [],
    blasts: [],
    status: 'playing',
    lostBy: null,
    napsUsed: 0,
    phase: 'aim',
    shot: null,
    motion: 0,
    knocked: false,
    shotNumber: 0,
    clock: 0,
    immuneUntil: 0,
    ability: lo.ability !== undefined ? lo.ability : character.startingAbility,
    abilityUsed: false,
    tornado: null,
    steering: null,
    aura: null,
    frozenAt: {},
    ballStatuses: [],
    frozen: {},
    gear: { weapon: startGear.weapon, armour: startGear.armour, bauble: startGear.bauble },
    gear2: { weapon: startGear2.weapon, armour: startGear2.armour, bauble: startGear2.bauble },
    pockets: [...(lo.pockets ?? [])],
    gearItems: [],
    shieldsUsed: 0,
    echoShot: -1,
    leechShot: -1,
    acornSlices: 0,
    foodPending: [],
    foods: [],
    bagRoom: lo.bagRoom ?? FOOD.bagSlots,
    courseMod: lo.courseMod ?? null,
    respinsUsed: 0,
    streakShot: -1,
    streak: 0,
    blueStars: 0,
    rarityWeights: lo.rarityWeights ?? RARITY_ODDS[0]!.weights,
    enemyModifiers: opts.enemyModifiers ?? [],
    summoned: 0,
    grabbed: [],
    touching: [],
    turnQueue: [],
    turn: null,
    turnActions: [],
    actionWait: 0,
    world: { obstacles: [] },
    railPieces: railPiecesOf(course),
    rng: Rng.fromSeed(opts.seed).fork(`course:${course.name}`),
    log: [],
  };

  course.objects.forEach((o, i) => {
    const def = OBJECTS.get(o.id);
    const cx = o.x + 0.5;
    const cy = o.y + 0.5;
    const z = heightAt(course, cx, cy);
    const uid = `${o.id}#${i}`;
    if (!def) return;
    if (def.kind === 'enemy') play.enemies.push(newEnemy(play, opts, def, o, uid, cx, cy, z));
    else if (def.kind === 'pickup') play.pickups.push({ uid, def, x: cx, y: cy, z, taken: false });
    else if (def.kind === 'switch') play.switches.push({ uid, def, x: cx, y: cy, link: o.link ?? 'a', on: false });
    else if (def.kind === 'drawbridge') play.drawbridges.push({ uid, def, tx: o.x, ty: o.y, link: o.link ?? 'a', down: false });
    else if (def.kind === 'blocker') play.blockers.push({ uid, def, x: cx, y: cy, z });
    else if (def.kind === 'mover') {
      const shape: ObjectShape = def.shape.kind === 'box' && o.orient === 'y' ? { kind: 'box', hx: def.shape.hy, hy: def.shape.hx } : def.shape;
      const path = def.motion.kind === 'path' ? makePath(o.path) : null;
      const m: MoverState = { uid, def, x: cx, y: cy, z, vx: 0, vy: 0, shape, path, pathDist: path ? o.phase * path.total * 2 : 0, open: false, timer: 0, link: o.link };
      if (def.motion.kind === 'gate') {
        const cycle = def.motion.open + def.motion.closed;
        m.timer = o.phase * cycle;
        m.open = m.timer < def.motion.open;
      }
      if (path) {
        const p = pathAt(path, m.pathDist);
        m.x = p.x;
        m.y = p.y;
        m.z = heightAt(course, p.x, p.y);
      }
      play.movers.push(m);
    } else if (def.kind === 'breakable') {
      play.breakables.push({ uid, def, x: cx, y: cy, z, tx: o.x, ty: o.y, health: def.health, broken: false, drops: o.drops ?? def.drops, lastHitClock: -Infinity });
    } else if (def.kind === 'gear') {
      play.gearItems.push({ uid, item: def.item, x: cx, y: cy, z, taken: false, lockUntil: 0 });
    } else if (def.kind === 'snatcher') {
      const path = makePath(o.path);
      const c: SnatcherState = { uid, def, x: cx, y: cy, path, pathDist: path ? o.phase * path.total * 2 : 0 };
      if (path) {
        const p = pathAt(path, c.pathDist);
        c.x = p.x;
        c.y = p.y;
      }
      play.snatchers.push(c);
    }
  });
  play.world.obstacles = obstaclesOf(play);
  play.world.contact = (o, s) => onBallContact(play, o, s);
  // Moss Plate: heal at the start of each course.
  for (const fx of gearFx(play, 'healAtStart')) play.health = Math.min(play.stats.get('maxHealth'), play.health + fx.amount);
  // Round 2a: acorns eaten from the bag work on every course they last.
  for (const id of lo.acorns ?? []) {
    const a = ACORNS.get(id);
    if (!a) continue;
    play.acornSlices += a.slices;
    play.log.push({ kind: 'acorn', item: a.id, slices: a.slices });
  }
  return play;
}

// ---------------------------------------------------------------------------
// Gear (Milestone 6)

/** Testing aid (the U panel): finish the course at once, as if the ball had dropped into the exit. */
export function debugWin(play: PlayState): void {
  if (play.status !== 'playing') return;
  play.shot = null;
  play.status = 'won';
  play.stats.endScope('course');
  play.log.push({ kind: 'won' });
}

// ---------------------------------------------------------------------------
// Shots

/** A course modifier as stat modifiers on the ball (round 2b sheet section 3). Wind blows along its direction. */
export function courseModModifiers(mod: CourseMod | null): Modifier[] {
  const def = mod ? COURSE_MODS.get(mod.id) : undefined;
  if (!def) return [];
  const source = { kind: 'course' as const, id: def.id };
  const out: Modifier[] = def.stats.map((m) => ({ ...m, source, duration: { kind: 'course' } }));
  const accel = windAccel(mod!);
  if (accel && mod!.dir) {
    const [dx, dy] = DIRECTION_VECTORS[mod!.dir];
    if (dx) out.push({ stat: 'windX', op: 'add', amount: dx * accel, source, duration: { kind: 'course' } });
    if (dy) out.push({ stat: 'windY', op: 'add', amount: dy * accel, source, duration: { kind: 'course' } });
  }
  return out;
}

/**
 * Advance the whole course by one step (1/120 s). Call it all the time: while
 * the player aims, during shots and during enemy turns.
 */
export function tick(play: PlayState, input: TickInput = {}): void {
  if (play.status !== 'playing') return;
  play.clock++;
  moveThings(play);
  popMoles(play);
  stepBlasts(play);
  if (play.status !== 'playing') return;
  stepCharges(play);
  play.world.obstacles = obstaclesOf(play);
  knockRestingBall(play);
  if (play.shot) stepBall(play, input);
  if (play.status !== 'playing') return;
  pressSwitches(play);
  stepBodies(play);
  meetBodies(play);
  grabSnatchers(play);
  passByTriggers(play);
  updateFlags(play);
  collectPickups(play);
  collectGear(play);
  waterPutsOut(play);
  if (play.shot?.outcome) finishBallMotion(play);
  if (play.status !== 'playing') return;
  advance(play);
}

/** Run until the current shot, everything it set off and the enemy turns after it are over. */
export function runShot(play: PlayState, inputs: readonly TickInput[] = []): void {
  let guard = 0;
  while (play.status === 'playing' && !(play.phase === 'aim' && settled(play)) && guard++ < 200_000) {
    tick(play, play.shot && play.phase === 'shot' ? (inputs[play.shot.step] ?? {}) : {});
  }
}

/**
 * An independent copy of the whole course state, so a shot can be tried
 * without changing the real game (the course generator's bot, Milestone 5).
 * Definitions, the course and the tuning are shared; everything that changes
 * during play is copied.
 */
export function clonePlay(play: PlayState): PlayState {
  const shared = new Set<unknown>([play.course, play.tuning, play.character, ...play.course.objects, ...OBJECTS.values(), ...ABILITIES.values(), ...STATUSES.values()]);
  const memo = new Map<unknown, unknown>();
  const copy = (v: unknown): unknown => {
    if (typeof v !== 'object' || v === null || shared.has(v)) return v;
    const seen = memo.get(v);
    if (seen !== undefined) return seen;
    if (v instanceof Rng) return Rng.fromState(v.getState());
    if (v instanceof StatSheet) return v.clone();
    if (Array.isArray(v)) {
      const out: unknown[] = [];
      memo.set(v, out);
      for (const x of v) out.push(copy(x));
      return out;
    }
    const out: Record<string, unknown> = {};
    memo.set(v, out);
    for (const [k, x] of Object.entries(v)) out[k] = typeof x === 'function' ? x : copy(x);
    return out;
  };
  const out = copy(play) as PlayState;
  out.world.contact = (o, s) => onBallContact(out, o, s);
  return out;
}

/** Let the world run for a number of steps (tests and tools). */
export function wait(play: PlayState, n: number): void {
  for (let i = 0; i < n && play.status === 'playing'; i++) tick(play);
}

// ---------------------------------------------------------------------------
// Moving things: patrollers, sliding blocks, gates, drifting Snatchwings

function moveThings(play: PlayState): void {
  for (const e of play.enemies) {
    if (e.coil && !e.defeated) moveCoil(play, e, e.coil);
    if (e.defeated || !e.path || e.def.behaviour.kind !== 'patrol') continue;
    const px = e.x;
    const py = e.y;
    if (!hasStatus(e.statuses, 'stunned') && !cannotMove(e)) e.pathDist += e.def.behaviour.speed * e.speedMul * DT;
    placeOnPath(play, e);
    e.vx = (e.x - px) / DT;
    e.vy = (e.y - py) / DT;
  }
  for (const m of play.movers) {
    if (m.def.motion.kind === 'path' && m.path) {
      const px = m.x;
      const py = m.y;
      m.pathDist += m.def.motion.speed * DT;
      const p = pathAt(m.path, m.pathDist);
      m.x = p.x;
      m.y = p.y;
      m.z = heightAt(play.course, p.x, p.y);
      m.vx = (m.x - px) / DT;
      m.vy = (m.y - py) / DT;
    } else if (m.def.motion.kind === 'linked') {
      // Round 2b: closed until its switch is pressed, then open for good.
      m.open = !!(m.link && play.linksOn[m.link]);
    } else if (m.def.motion.kind === 'gate') {
      const { open, closed } = m.def.motion;
      m.timer += DT;
      if (m.open && m.timer >= open) {
        // A gate never closes on the ball (or a rolling thing): it waits until the tile is clear.
        if (somethingIn(play, m)) m.timer = open;
        else m.open = false;
      } else if (!m.open && m.timer >= open + closed) {
        m.open = true;
        m.timer -= open + closed;
      }
    }
  }
  for (const c of play.snatchers) {
    if (!c.path) continue;
    c.pathDist += c.def.driftSpeed * DT;
    const p = pathAt(c.path, c.pathDist);
    c.x = p.x;
    c.y = p.y;
  }
}

function overlaps(shape: ObjectShape, ox: number, oy: number, x: number, y: number, r: number): boolean {
  const n = nearestOnShape(shape, ox, oy, x, y);
  return Math.hypot(x - n.cx, y - n.cy) < r + n.thick;
}

function somethingIn(play: PlayState, m: MoverState): boolean {
  const b = ballNow(play);
  if (overlaps(m.shape, m.x, m.y, b.x, b.y, play.tuning.ballRadius + 0.02)) return true;
  for (const e of play.enemies) if (e.body && overlaps(m.shape, m.x, m.y, e.x, e.y, e.body.radius + 0.02)) return true;
  return false;
}

/** A patroller or sliding block running into the resting ball sets it moving; the physics then knocks it. */
function knockRestingBall(play: PlayState): void {
  if (play.shot) return;
  const b = play.ball;
  const r = play.tuning.ballRadius;
  for (const o of play.world.obstacles) {
    if (!(o.knock && (o.vx || o.vy))) continue;
    if (b.z >= o.base + o.height || b.z + 2 * r <= o.base) continue;
    if (overlaps(o.shape, o.x, o.y, b.x, b.y, r)) {
      ensureBallMoving(play);
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// The ball

function stepBall(play: PlayState, input: TickInput): void {
  const s = play.shot!;
  if (input.ability) useAbility(play);
  const tor = play.tornado;
  if (tor && s.hover) {
    const fx = ABILITIES.get('tornado')!.effect;
    if (fx.kind === 'tornado') {
      if (--tor.wanderIn <= 0) {
        tor.wanderIn = steps(fx.wanderEvery);
        tor.heading += (play.rng.float(-fx.wanderMax, fx.wanderMax) * Math.PI) / 180;
      }
      tor.heading += ((input.steer ?? 0) * fx.steerRate * Math.PI * DT) / 180;
    }
    setHeading(s, tor.heading, tor.speed);
  }
  steerBall(play, s, input);
  const before = s.events.length;
  // Round 3: the knock-back stat (Thud's Steady trait) softens pushes from moving things.
  const kb = play.stats.get('knockBack');
  const world = kb === 1 ? play.world : { ...play.world, obstacles: play.world.obstacles.map((o) => (o.knock ? { ...o, knock: o.knock * kb } : o)) };
  stepShot(play.course, play.tuning, s, input.boost ? { boost: true } : {}, world);
  for (const e of s.events.slice(before)) {
    if (e.kind === 'hazard') damageBall(play, RULES.spikeDamage, 'spikes');
    else if (e.kind === 'anchorStop') anchorEffects(play, e.x, e.y);
  }
  if (play.status !== 'playing') return;
  stepAura(play, s);
  if (play.status !== 'playing') return;
  if (tor && s.hover) {
    if (Math.hypot(s.ball.vx, s.ball.vy) > 1e-6) tor.heading = Math.atan2(s.ball.vy, s.ball.vx);
    if (--tor.stepsLeft <= 0) {
      const fx = ABILITIES.get('tornado')!.effect;
      endHover(play.course, s, fx.kind === 'tornado' ? fx.endKeep : 0.5);
      play.tornado = null;
    }
  }
  endSteering(play, s);
  checkExit(play, s);
}

/**
 * Round 2b (sheet section 2): a ball on the ground over a switch presses it.
 * It stays on: linked gates open (moveThings) and drawbridges come down.
 */
function pressSwitches(play: PlayState): void {
  if (!play.switches.length) return;
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  if (!g || b.z > g.h + 0.05) return;
  for (const sw of play.switches) {
    if (sw.on || Math.hypot(b.x - sw.x, b.y - sw.y) > sw.def.reach) continue;
    sw.on = true;
    play.linksOn[sw.link] = true;
    play.log.push({ kind: 'switchOn', link: sw.link, x: sw.x, y: sw.y });
    lowerDrawbridges(play, sw.link);
  }
}

/** The drawbridge tiles with this link come down: each becomes plank bridge, raised to the bridge's height. */
function lowerDrawbridges(play: PlayState, link: string): void {
  const down = play.drawbridges.filter((d) => d.link === link && !d.down);
  if (!down.length) return;
  const tiles = play.course.tiles.slice();
  for (const d of down) {
    d.down = true;
    const k = d.ty * play.course.width + d.tx;
    const t = tiles[k];
    if (!t) continue;
    const corners = t.corners.map((h) => h + d.def.rise) as unknown as typeof t.corners;
    tiles[k] = { ...t, surface: d.def.surface, corners, base: t.base + d.def.rise };
  }
  play.course = { ...play.course, tiles };
  play.log.push({ kind: 'bridgeDown', link });
}

/** The ball's motion ended: rest, sink, fall out, or drop into the exit. */
function finishBallMotion(play: PlayState): void {
  const s = play.shot!;
  const outcome = s.outcome;
  play.shot = null;
  play.tornado = null;
  play.steering = null;
  play.aura = null;
  if (outcome === 'exit') {
    play.ball = { ...s.ball, vx: 0, vy: 0, vz: 0, grounded: true };
    play.status = 'won';
    play.stats.endScope('course');
    play.log.push({ kind: 'won' });
    return;
  }
  if (outcome === 'out') {
    // DESIGN.md section 6: costs 1 health and returns the ball to its last resting spot.
    damageBall(play, RULES.sinkDamage, outcome);
    // Owner, 2026-11-15: falling off the edge also loses the ability you hold.
    if (play.ability) {
      play.log.push({ kind: 'abilityLost', ability: play.ability });
      play.ability = null;
    }
    play.ball = { ...play.restSpot };
    play.log.push({ kind: 'returned', cause: outcome });
  } else if (outcome === 'stuck' || outcome === 'timeout') {
    // 2026-11-29: caught in a loop (or the shot ran out of time). Leaving the ball there would trap it
    // again on the next shot, so it goes back to its last resting spot. No damage: the course caused it.
    play.ball = { ...play.restSpot };
    play.log.push({ kind: 'returned', cause: 'stuck' });
  } else if (outcome === 'sunk') {
    // Owner, 2026-11-15: a ball that stops in water stays there, under the water, and takes 1 damage.
    const b = s.ball;
    const g = groundAt(play.course, b.x, b.y);
    play.ball = { x: b.x, y: b.y, z: g?.h ?? b.z, vx: 0, vy: 0, vz: 0, grounded: true };
    damageBall(play, RULES.sinkDamage, 'sunk');
    play.log.push({ kind: 'underwater' });
  } else {
    const b = s.ball;
    const g = groundAt(play.course, b.x, b.y);
    play.ball = { x: b.x, y: b.y, z: g?.h ?? b.z, vx: 0, vy: 0, vz: 0, grounded: true };
    if (g && SURFACES.get(surfaceOf({ frozen: play.frozen }, g.tile))?.canHoldBall) play.restSpot = { ...play.ball };
  }
}

/** An open exit catches a ball rolling slowly over the hole. */
function checkExit(play: PlayState, s: ShotState): void {
  if (!play.exitOpen || s.outcome || s.hover) return;
  const b = s.ball;
  const ex = play.course.exit.x + 0.5;
  const ey = play.course.exit.y + 0.5;
  const g = groundAt(play.course, b.x, b.y);
  if (!g || b.z > g.h + 0.05) return;
  if (Math.hypot(b.x - ex, b.y - ey) > play.tuning.exitRadius) return;
  if (Math.hypot(b.vx, b.vy) > play.tuning.exitMaxSpeed) return;
  b.x = ex;
  b.y = ey;
  b.vx = 0;
  b.vy = 0;
  endShot(s, 'exit');
}

// ---------------------------------------------------------------------------
// Triggers and enemy actions (DESIGN.md section 8)

/**
 * Snatchwings (owner, 2026-12-02; they replaced the thunder clouds of
 * 2026-11-14 and work the same way). A ball or rolling enemy that passes
 * under one is grabbed (the ball takes damage), lifted up to its legs over
 * `liftTime` while it follows a drifting Snatchwing, then flung in a random
 * direction with an upward arc. Each Snatchwing grabs the ball at most once
 * per motion, so it cannot be caught in a loop.
 */
function grabSnatchers(play: PlayState): void {
  for (const c of play.snatchers) {
    const under = (b: BallState) => {
      if (Math.abs(b.x - c.x) >= c.def.half || Math.abs(b.y - c.y) >= c.def.half) return false;
      const g = groundAt(play.course, b.x, b.y);
      return !!g && b.z < g.h + c.def.grabHeight;
    };
    const grab = (s: ShotState) => {
      const b = s.ball;
      s.held = { by: c.uid, fromX: b.x, fromY: b.y, fromZ: b.z, total: Math.max(1, steps(c.def.liftTime)), stepsLeft: Math.max(1, steps(c.def.liftTime)) };
      b.vx = 0;
      b.vy = 0;
      b.vz = 0;
      b.grounded = false;
      s.restSteps = 0;
    };
    // Static (Milestone 8): a charged ball is not grabbed (the Snatchwing would get a shock).
    if (!play.grabbed.includes(c.uid) && play.aura?.kind !== 'static' && under(ballNow(play))) {
      const s = ensureBallMoving(play);
      play.grabbed.push(c.uid);
      if (s.hover) {
        endHover(play.course, s, 1);
        play.tornado = null;
      }
      play.log.push({ kind: 'grab', target: 'ball' });
      damageBall(play, c.def.damage, 'grab');
      if (play.status !== 'playing') return;
      grab(s);
    }
    for (const e of play.enemies) {
      if (!e.body || e.body.held || e.bodyGrabbed.includes(c.uid) || !under(e.body.ball)) continue;
      e.bodyGrabbed.push(c.uid);
      play.log.push({ kind: 'grab', target: e.uid });
      grab(e.body);
    }
  }
  if (play.shot?.held) carry(play, play.shot, 'ball');
  for (const e of play.enemies) {
    if (!e.body?.held) continue;
    carry(play, e.body, e.uid);
    e.x = e.body.ball.x;
    e.y = e.body.ball.y;
    e.z = e.body.ball.z;
  }
}

/** One step of a Snatchwing's lift: rise towards its legs, then get flung. */
function carry(play: PlayState, s: ShotState, target: string): void {
  const h = s.held!;
  const c = play.snatchers.find((x) => x.uid === h.by);
  const b = s.ball;
  if (!c) {
    s.held = null;
    return;
  }
  h.stepsLeft--;
  // Ease out: quick at first, slowing as it reaches the legs.
  const t = 1 - h.stepsLeft / h.total;
  const k = 1 - (1 - t) * (1 - t);
  const top = (groundAt(play.course, c.x, c.y)?.h ?? h.fromZ) + c.def.liftHeight;
  b.x = h.fromX + (c.x - h.fromX) * k;
  b.y = h.fromY + (c.y - h.fromY) * k;
  b.z = h.fromZ + (top - h.fromZ) * k;
  if (h.stepsLeft > 0) return;
  s.held = null;
  const a = play.rng.float(0, Math.PI * 2);
  b.vx = Math.cos(a) * c.def.throwSpeed;
  b.vy = Math.sin(a) * c.def.throwSpeed;
  b.vz = c.def.throwUp;
  b.grounded = false;
  s.restSteps = 0;
  play.log.push({ kind: 'fling', target });
}

// ---------------------------------------------------------------------------
// Flags (owner, 2026-11-14)

function updateFlags(play: PlayState): void {
  let changed = false;
  // An enemy entering a raised flag's tile lowers it: the star is lost again.
  for (const e of play.enemies) {
    // A floating Glowmoth flies over flags without touching them.
    if (e.defeated || hidden(e) || floatOf(e) > 0) continue;
    const key = tileKeyOf(e.x, e.y);
    if (key === e.tileKey) continue;
    e.tileKey = key;
    for (const f of play.flags) {
      if (!f.raised || `${f.tx},${f.ty}` !== key) continue;
      f.raised = false;
      f.solid = false;
      play.meter = Math.max(0, play.meter - 1);
      play.wallet = Math.max(0, play.wallet - 1);
      play.log.push({ kind: 'flagDown', flag: f.uid });
      changed = true;
    }
  }
  // The ball touching a lowered flag raises it: the star comes back.
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  const onGround = !!g && b.z <= g.h + 0.05;
  const r = play.tuning.ballRadius;
  for (const f of play.flags) {
    if (!f.raised && onGround && Math.hypot(b.x - f.x, b.y - f.y) <= RULES.flagTouchReach) {
      f.raised = true;
      f.solid = false;
      play.log.push({ kind: 'flagUp', flag: f.uid });
      addStars(play, 1, f.x, f.y, true);
      changed = true;
    }
    // A raised pole turns solid once the ball is clear of it, so it never traps the ball.
    const poleR = f.def.shape.kind === 'round' ? f.def.shape.r : 0;
    // Clear means past it: far enough away and not heading back towards it.
    const away = (b.x - f.x) * b.vx + (b.y - f.y) * b.vy >= 0 || !play.shot;
    if (f.raised && !f.solid && away && Math.hypot(b.x - f.x, b.y - f.y) > poleR + r + RULES.poleClearance) {
      f.solid = true;
      changed = true;
    }
  }
  if (changed) play.world.obstacles = obstaclesOf(play);
}
