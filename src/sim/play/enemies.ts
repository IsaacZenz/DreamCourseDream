/**
 * Course rules: ordinary enemies. Creating them, their triggers and actions,
 * their rolling bodies and seeds, traits, and burrowing. Bosses are in bosses/.
 */
import { BOSSES } from '../../content/bosses.ts';
import { ENEMY_GEAR, NO_EXTRAS, rankDef, SPOTS, TRAIT_RULES } from '../../content/enemyMods.ts';
import { GEAR } from '../../content/gear.ts';
import { type Element, ELEMENT_RULES, type EnemyDef, OBJECTS } from '../../content/objects.ts';
import { RULES } from '../../content/rules.ts';
import { SURFACES } from '../../content/surfaces.ts';
import { surfacePhysics, type Tuning } from '../../content/tuning.ts';
import { type BallState, DT, groundAt, type ShotState, type ShotWorld, startBody, stepShot, surfaceOf } from '../ball.ts';
import { type CourseObject, enemyStarValue, tileAt } from '../course.ts';
import { StatSheet } from '../stats.ts';
import { newCoil } from './bosses/coil.ts';
import { bossAction, bossDefOf } from './bosses/index.ts';
import { breakIt, damageBall, defeat, ensureBallMoving, hitEnemy, hurtEnemy, obstaclesOf } from './combat.ts';
import { dropPickup } from './gear.ts';
import {
  ballNow,
  type BlastState,
  enemyByUid,
  enemyRadius,
  type EnemyState,
  facingVec,
  hasStatus,
  heightAt,
  hidden,
  isBoss,
  makePath,
  placeOnPath,
  type PlayOptions,
  type PlayState,
  railTileSet,
  type SeedState,
  standing,
  steps,
  tileKeyOf,
} from './state.ts';
import { applyBallStatus, cannotMove } from './statuses.ts';

// ---------------------------------------------------------------------------
// Gear (Milestone 6)

/**
 * An enemy as placed on the course or summoned by a boss. Region toughness is
 * added to its stats; a boss takes the region's boss health instead of the
 * toughness on health.
 */
export function newEnemy(play: PlayState, opts: PlayOptions, def: EnemyDef, o: CourseObject, uid: string, cx: number, cy: number, z: number, minion = false): EnemyState {
  const boss = def.behaviour.kind === 'boss';
  const es = new StatSheet(def.stats);
  for (const m of opts.enemyModifiers ?? []) if (!(boss && m.stat === 'health')) es.add(m);
  // Milestone 8: rank, traits and carried gear, as modifiers (FEATURES.md section 1).
  const x = o.extras;
  const rank = rankDef(x.rank);
  const forever = { kind: 'forever' } as const;
  if (rank) es.add({ stat: 'health', op: 'add', amount: rank.extraHealth, source: { kind: 'rank', id: rank.name }, duration: forever });
  if (x.traits.includes('armoured')) es.add({ stat: 'health', op: 'add', amount: TRAIT_RULES.armouredHealth, source: { kind: 'trait', id: 'armoured' }, duration: forever });
  const carried = x.gear ? GEAR.get(x.gear) : undefined;
  if (carried) {
    const bonus = ENEMY_GEAR.bonus[carried.category];
    for (const stat of ['attackDamage', 'health'] as const) if (bonus[stat]) es.add({ stat, op: 'add', amount: bonus[stat], source: { kind: 'gear', id: carried.id }, duration: forever });
  }
  if (boss && opts.bossHealth !== undefined) es.add({ stat: 'health', op: 'add', amount: opts.bossHealth - es.get('health'), source: { kind: 'region', id: 'boss' }, duration: { kind: 'forever' } });
  const [fx, fy] = facingVec(o.facing);
  const path = def.behaviour.kind === 'patrol' ? makePath(o.path) : null;
  const e: EnemyState = {
    uid,
    def,
    place: o,
    x: cx,
    y: cy,
    z,
    fx,
    fy,
    stats: es,
    health: es.get('health'),
    defeated: false,
    // A boss acts from the start of the fight (Milestone 7 sheet section 2.2).
    activated: boss,
    statuses: [],
    lastHitClock: -Infinity,
    shieldMotion: -1,
    passByShot: -1,
    insideInner: false,
    body: null,
    bodySpiked: false,
    bodyZapped: [],
    path,
    pathDist: path ? o.phase * path.total * 2 : 0,
    vx: 0,
    vy: 0,
    lobTarget: null,
    burrowed: def.behaviour.kind === 'burrow',
    popAt: null,
    launchedAt: -Infinity,
    surfacedShot: 0,
    tileKey: tileKeyOf(cx, cy),
    minion,
    slamMark: null,
    phase: 0,
    hitShot: -1,
    hitsInShot: 0,
    element: null,
    weakTo: [...def.weakTo],
    resists: [...def.resists],
    weakSpots: [...def.weakSpots],
    guardedSides: [...def.guardedSides],
    shield: def.shield || x.traits.includes('shielded'),
    rank: x.rank,
    traits: x.traits,
    gear: x.gear,
    stars: def.kind === 'enemy' && (x.rank || x.gear) ? enemyStarValue(o) : def.starValue,
    speedMul: x.traits.includes('swift') ? TRAIT_RULES.swiftSpeed : 1,
    scorched: false,
    bossTurns: 0,
    windup: null,
    chargeAt: null,
    shellOpenShot: -1,
    globMarks: [],
    ringMark: null,
    coil: null,
  };
  const coilDef = boss ? BOSSES.get((def.behaviour as { boss: string }).boss) : undefined;
  if (coilDef?.gimmick?.kind === 'coil') e.coil = newCoil(play, coilDef, coilDef.gimmick);
  setElement(e, x.element ?? def.element);
  if (x.spot) {
    const sp = SPOTS[x.spot];
    if (sp.weak && !e.weakSpots.includes(sp.weak)) e.weakSpots.push(sp.weak);
    if (sp.guarded && !e.guardedSides.includes(sp.guarded)) e.guardedSides.push(sp.guarded);
  }
  if (path) placeOnPath(play, e);
  return e;
}

/** Give an enemy an element (its entry's, or a squad theme's): its weakness and resistance come with it (owner, 2026-11-19: a circle). */
function setElement(e: EnemyState, el: Element | null): void {
  e.element = el;
  if (!el) return;
  const r = ELEMENT_RULES[el];
  if (!e.weakTo.includes(r.weakTo)) e.weakTo.push(r.weakTo);
  if (!e.resists.includes(r.resists)) e.resists.push(r.resists);
}

// ---------------------------------------------------------------------------
// Looking things up

/** Obstacles for a rolling enemy or a seed: everything but itself and flag poles; moving things knock it. */
function bodyWorld(play: PlayState, self: string): ShotWorld {
  const obstacles = play.world.obstacles.filter((o) => o.id !== self && !o.id.startsWith('flag:'));
  return { obstacles, contact: (o) => ((o.knock ?? 0) > 0 ? 'knock' : 'bounce') };
}

// ---------------------------------------------------------------------------
// Traits, rank and carried gear on defeat (Milestone 8 sheet sections 4 and 5)

export function traitsOnDefeat(play: PlayState, e: EnemyState): void {
  if (e.traits.includes('explosive')) {
    play.blasts.push({ uid: `blast:${e.uid}`, x: e.x, y: e.y, z: e.z, at: play.clock + steps(TRAIT_RULES.blast.fuse) });
    play.log.push({ kind: 'fuse', enemy: e.uid, x: e.x, y: e.y, r: TRAIT_RULES.blast.radius });
  }
  if (e.traits.includes('splitting')) split(play, e);
  const luck = play.stats.get('dropLuck');
  if (e.gear && play.rng.chance(ENEMY_GEAR.dropChance * luck)) {
    play.gearItems.push({ uid: `gear-enemy:${e.uid}`, item: e.gear, x: e.x, y: e.y, z: heightAt(play.course, e.x, e.y), taken: false, lockUntil: 0 });
    play.log.push({ kind: 'gearDrop', enemy: e.uid, item: e.gear });
  }
  const rank = rankDef(e.rank);
  if (rank && rank.blueStarChance > 0 && play.rng.chance(rank.blueStarChance * luck)) dropPickup(play, 'blue-star', e.x, e.y, `${e.uid}:blue`);
}

/** Splitting: two small bugs pop out to either side (they do not split again). */
function split(play: PlayState, e: EnemyState): void {
  const def = OBJECTS.get(TRAIT_RULES.splitInto);
  if (def?.kind !== 'enemy') return;
  for (let k = 0; k < TRAIT_RULES.splitCount; k++) {
    const side = k % 2 === 0 ? -1 : 1;
    // To either side of the way it faced.
    let cx = e.x - e.fy * side * TRAIT_RULES.splitOffset;
    let cy = e.y + e.fx * side * TRAIT_RULES.splitOffset;
    const t = tileAt(play.course, Math.floor(cx), Math.floor(cy));
    if (!t || !SURFACES.get(surfaceOf({ frozen: play.frozen }, t))?.canHoldBall) {
      cx = e.x + side * 0.35;
      cy = e.y;
    }
    const o: CourseObject = { id: def.id, x: Math.floor(cx), y: Math.floor(cy), path: [], facing: e.place.facing, phase: 0, orient: 'x', drops: null, extras: NO_EXTRAS, link: null };
    const uid = `split:${e.uid}:${k}`;
    play.enemies.push(newEnemy(play, { seed: play.seed, enemyModifiers: play.enemyModifiers }, def, o, uid, cx, cy, heightAt(play.course, cx, cy)));
    play.log.push({ kind: 'split', enemy: e.uid, into: uid });
  }
}

/**
 * An Explosive blast goes off (owner, 2026-11-19, option A): it hurts the ball
 * and pushes it away; it hurts other enemies but never defeats one (they stop
 * at 1 health), so blasts cannot chain; it wakes sentinels; it cracks crates.
 * Bosses are not hurt. No shots back.
 */
function goOff(play: PlayState, bl: BlastState): void {
  const R = TRAIT_RULES.blast;
  play.log.push({ kind: 'blast', uid: bl.uid, x: bl.x, y: bl.y, r: R.radius });
  const b = ballNow(play);
  const d = Math.hypot(b.x - bl.x, b.y - bl.y);
  if (d <= R.radius && b.z <= bl.z + R.radius) {
    damageBall(play, R.damage, 'blast');
    if (play.status !== 'playing') return;
    const s = ensureBallMoving(play);
    const a = d > 1e-3 ? Math.atan2(b.y - bl.y, b.x - bl.x) : play.rng.float(0, Math.PI * 2);
    s.ball.vx = Math.cos(a) * R.knockSpeed * play.stats.get('knockBack');
    s.ball.vy = Math.sin(a) * R.knockSpeed * play.stats.get('knockBack');
    s.ball.vz = R.knockHop;
    s.ball.grounded = false;
    s.ball.z += 0.001;
    s.restSteps = 0;
  }
  for (const o of play.enemies) {
    if (o.defeated || hidden(o) || isBoss(o) || Math.hypot(o.x - bl.x, o.y - bl.y) > R.radius) continue;
    if (o.health > 1) {
      const dmg = Math.min(R.damage, o.health - 1);
      o.health -= dmg;
      o.scorched = true;
      play.log.push({ kind: 'hit', enemy: o.uid, damage: dmg, blocked: false });
    }
    wake(play, o);
  }
  for (const c of play.breakables) {
    if (c.broken || c.def.breakBy !== 'hit' || Math.hypot(c.x - bl.x, c.y - bl.y) > R.radius) continue;
    c.health = Math.max(0, c.health - R.damage);
    if (c.health <= 0) breakIt(play, c);
    else play.log.push({ kind: 'crateHit', uid: c.uid });
  }
}

/** Blasts whose fuse has burnt down go off. */
export function stepBlasts(play: PlayState): void {
  if (!play.blasts.length) return;
  const due = play.blasts.filter((b) => play.clock >= b.at);
  if (!due.length) return;
  play.blasts = play.blasts.filter((b) => play.clock < b.at);
  for (const bl of due) {
    goOff(play, bl);
    if (play.status !== 'playing') return;
  }
}

/** A sentinel that something woke (a blast): it starts acting on enemy turns, as if hit, without acting at once. */
function wake(play: PlayState, e: EnemyState): void {
  if (e.defeated || e.activated || e.def.triggers.hit === 'none' || !actsOnTurns(e)) return;
  e.activated = true;
  play.log.push({ kind: 'activated', enemy: e.uid });
}

// ---------------------------------------------------------------------------
// Triggers and enemy actions (DESIGN.md section 8)

export function respond(play: PlayState, e: EnemyState, trigger: 'hit' | 'rest' | 'passBy'): void {
  const r = e.def.triggers[trigger];
  if (r === 'none' || e.defeated) return;
  play.log.push({ kind: 'trigger', enemy: e.uid, trigger });
  if (r === 'immediate') act(play, e, true);
  if ((r === 'activated' || r === 'immediate') && actsOnTurns(e) && !e.activated) {
    e.activated = true;
    play.log.push({ kind: 'activated', enemy: e.uid });
  }
}

/** Behaviours that take actions on enemy turns once activated. */
function actsOnTurns(e: EnemyState): boolean {
  const k = e.def.behaviour.kind;
  return k === 'lob' || k === 'launch' || k === 'boss' || k === 'face' || k === 'pulse';
}

/** One action. `now` means an immediate response mid-shot rather than an enemy turn. */
export function act(play: PlayState, e: EnemyState, now: boolean): void {
  const bh = e.def.behaviour;
  if (bh.kind === 'lob') {
    if (e.lobTarget) fireSeed(play, e, e.lobTarget);
    const b = ballNow(play);
    if (Math.hypot(b.x - e.x, b.y - e.y) <= bh.range) {
      e.lobTarget = { x: b.x, y: b.y };
      play.log.push({ kind: 'lobMark', enemy: e.uid, x: b.x, y: b.y });
    } else e.lobTarget = null;
  } else if (bh.kind === 'launch') {
    if (cannotMove(e)) {
      play.log.push({ kind: 'skip', enemy: e.uid });
      return;
    }
    const b = ballNow(play);
    const dx = b.x - e.x;
    const dy = b.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) return;
    const speed = Math.min(bh.maxSpeed, rollSpeedFor(play.tuning, d));
    e.fx = dx / d;
    e.fy = dy / d;
    launchEnemy(play, e, (dx / d) * speed, (dy / d) * speed);
    play.log.push({ kind: 'launch', enemy: e.uid });
  } else if (bh.kind === 'face') {
    // Trapjaw: turns to face the ball (not while chilled).
    if (cannotMove(e)) return;
    const b = ballNow(play);
    const d = Math.hypot(b.x - e.x, b.y - e.y);
    if (d < 1e-6) return;
    e.fx = (b.x - e.x) / d;
    e.fy = (b.y - e.y) / d;
    play.log.push({ kind: 'turn', enemy: e.uid });
  } else if (bh.kind === 'pulse') {
    // Stinkpuff: puff the ring marked last turn, then mark the next one.
    if (e.slamMark) puff(play, e, e.slamMark.r);
    e.slamMark = { x: e.x, y: e.y, r: bh.radius };
    play.log.push({ kind: 'puffMark', enemy: e.uid, x: e.x, y: e.y, r: bh.radius });
  } else if (bh.kind === 'boss') {
    bossAction(play, e);
  } else if (bh.kind === 'burrow') {
    // Owner, 2026-11-14: it waits a moment (the hill rumbles), then shoots up out of the ground.
    if (!e.burrowed || e.popAt !== null || cannotMove(e)) return;
    e.popAt = play.clock + steps(e.traits.includes('swift') ? TRAIT_RULES.swiftPopDelay : bh.delay);
    play.log.push({ kind: 'rumble', enemy: e.uid });
  }
  void now;
}

/** A Stinkpuff puffs: a ball on the ground within `r` gets its status (no damage). */
export function puff(play: PlayState, e: EnemyState, r: number): void {
  const bh = e.def.behaviour;
  if (bh.kind !== 'pulse') return;
  e.slamMark = null;
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  const hit = !!g && b.z <= g.h + 0.3 && Math.hypot(b.x - e.x, b.y - e.y) <= r;
  play.log.push({ kind: 'puff', enemy: e.uid, x: e.x, y: e.y, r, hit });
  if (hit) applyBallStatus(play, bh.status);
}

/** Moles whose wait is over shoot out of the ground: up in the air and off in a random direction. */
export function popMoles(play: PlayState): void {
  for (const e of play.enemies) {
    const bh = e.def.behaviour;
    if (bh.kind !== 'burrow' || e.popAt === null || play.clock < e.popAt || e.defeated) continue;
    e.popAt = null;
    const a = play.rng.float(0, Math.PI * 2);
    e.burrowed = false;
    e.surfacedShot = play.shotNumber;
    e.tileKey = '';
    launchEnemy(play, e, Math.cos(a) * bh.launchSpeed, Math.sin(a) * bh.launchSpeed, bh.launchUp);
    play.log.push({ kind: 'surface', enemy: e.uid });
  }
}

export function launchEnemy(play: PlayState, e: EnemyState, vx: number, vy: number, vz = 0): void {
  const from: BallState = { x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, grounded: true };
  e.body = startBody(play.tuning, from, { vx, vy, vz }, { radius: enemyRadius(e), edgeWalls: true, waterWalls: true });
  e.body.frozen = play.frozen;
  e.launchedAt = play.clock;
  e.bodySpiked = false;
  e.bodyZapped = [];
  play.world.obstacles = obstaclesOf(play);
}

/**
 * The launch speed that rolls a ball `d` tiles on flat grass, worked out with
 * the same friction and drag as the physics.
 */
export function rollSpeedFor(t: Tuning, d: number): number {
  const fr = surfacePhysics(t, 'grass').friction * t.gravity;
  const dist = (v0: number) => {
    let v = v0;
    let x = 0;
    for (let i = 0; i < 4000 && v > 0; i++) {
      v *= 1 - t.drag * DT;
      v -= fr * DT;
      if (v > 0) x += v * DT;
    }
    return x;
  };
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (dist(mid) < d) lo = mid;
    else hi = mid;
  }
  return hi;
}

/** A lofted launch speed whose first landing is `d` tiles away on flat ground, from `h` tiles up. */
export function lobSpeedFor(t: Tuning, d: number, angleDeg: number, h: number): number {
  const a = (angleDeg * Math.PI) / 180;
  const range = (v0: number) => {
    let vx = v0 * Math.cos(a);
    let vz = v0 * Math.sin(a);
    let x = 0;
    let z = h;
    for (let i = 0; i < 4000; i++) {
      vz -= t.gravity * DT;
      const k = Math.max(0, 1 - t.drag * DT);
      vx *= k;
      vz *= k;
      x += vx * DT;
      z += vz * DT;
      if (z <= 0) return x;
    }
    return x;
  };
  let lo = 0;
  let hi = 40;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (range(mid) < d) lo = mid;
    else hi = mid;
  }
  return hi;
}

function fireSeed(play: PlayState, e: EnemyState, target: { x: number; y: number }): void {
  const bh = e.def.behaviour;
  if (bh.kind !== 'lob') return;
  launchSeed(play, e, target, bh.loftAngle, bh.seedRadius);
}

/** Lob a seed (or a boss's glob) at a spot: it has ball physics and hurts the ball it hits. */
export function launchSeed(play: PlayState, e: EnemyState, target: { x: number; y: number }, loftAngle: number, seedRadius: number): void {
  const bh = { loftAngle, seedRadius };
  const dx = target.x - e.x;
  const dy = target.y - e.y;
  const d = Math.hypot(dx, dy);
  const ux = d > 1e-6 ? dx / d : e.fx;
  const uy = d > 1e-6 ? dy / d : e.fy;
  const startZ = e.z + RULES.seedLaunchHeight;
  const targetZ = heightAt(play.course, target.x, target.y);
  const v = lobSpeedFor(play.tuning, d, bh.loftAngle, Math.max(0, startZ - targetZ));
  const a = (bh.loftAngle * Math.PI) / 180;
  const from: BallState = { x: e.x, y: e.y, z: startZ, vx: 0, vy: 0, vz: 0, grounded: false };
  const shot = startBody(play.tuning, from, { vx: ux * v * Math.cos(a), vy: uy * v * Math.cos(a), vz: v * Math.sin(a) }, { radius: bh.seedRadius });
  const n = play.seeds.length + play.clock;
  play.seeds.push({ uid: `seed:${e.uid}:${n}`, spitter: e.uid, shot });
  e.fx = ux;
  e.fy = uy;
  play.log.push({ kind: 'lob', enemy: e.uid });
  play.world.obstacles = obstaclesOf(play);
}

/** Lungers, Moles and seeds roll with their own physics. */
export function stepBodies(play: PlayState): void {
  const maxSteps = steps(RULES.bodyMaxTime);
  for (const e of play.enemies) {
    const body = e.body;
    if (!body) continue;
    const before = body.events.length;
    stepShot(play.course, play.tuning, body, {}, bodyWorld(play, e.uid));
    for (const ev of body.events.slice(before)) {
      if (ev.kind === 'hazard' && !e.bodySpiked) {
        e.bodySpiked = true;
        hurtEnemy(play, e, RULES.enemySpikeDamage);
      }
    }
    if (e.defeated) continue;
    e.x = body.ball.x;
    e.y = body.ball.y;
    e.z = body.ball.z;
    const ch = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss)?.charge : undefined;
    if (body.outcome || body.step >= maxSteps || (ch && body.step >= steps(ch.maxSeconds))) {
      e.body = null;
      e.z = heightAt(play.course, e.x, e.y);
      // Gloamhorn: after a charge its shell opens for the player's next shot.
      const g = bossDefOf(play, e)?.gimmick;
      if (g?.kind === 'shell' && e.def.behaviour.kind === 'boss') {
        e.shellOpenShot = play.shotNumber + 1;
        play.log.push({ kind: 'shellOpen', enemy: e.uid });
      }
      if (body.outcome === 'out' || body.outcome === 'sunk') {
        // Should not happen with walls at drops and water, but never leave an enemy off the course.
        const g = groundAt(play.course, e.x, e.y);
        if (!g) defeat(play, e);
      }
    }
  }
  play.seeds = play.seeds.filter((sd) => {
    const s = sd.shot;
    stepShot(play.course, play.tuning, s, {}, bodyWorld(play, sd.spitter));
    return !s.outcome && s.step < maxSteps;
  });
}

/**
 * The ball and rolling things (Lunger, Mole, seed) bounce off each other
 * (owner, 2026-11-14). A resting ball is set moving. A moving Lunger or Mole,
 * or any moving seed, hurts the ball; a ball that was moving also hits a Lunger.
 */
export function meetBodies(play: PlayState): void {
  const things: { id: string; s: ShotState; enemy?: EnemyState; seed?: SeedState }[] = [];
  for (const e of play.enemies) {
    if (!e.body) continue;
    // A Mole that has only just popped out cannot touch the ball yet (owner, 2026-11-14: no instant hit).
    const bh = e.def.behaviour;
    if (bh.kind === 'burrow' && play.clock - e.launchedAt < steps(bh.grace)) continue;
    things.push({ id: e.uid, s: e.body, enemy: e });
  }
  for (const sd of play.seeds) things.push({ id: sd.uid, s: sd.shot, seed: sd });
  const rb = play.tuning.ballRadius;
  const still: string[] = [];
  for (const t of things) {
    const ball = ballNow(play);
    const o = t.s.ball;
    const rr = t.s.radius;
    const dx = ball.x - o.x;
    const dy = ball.y - o.y;
    const d = Math.hypot(dx, dy);
    const zOverlap = ball.z < o.z + 2 * rr && o.z < ball.z + 2 * rb;
    if (d >= rb + rr || !zOverlap) continue;
    still.push(t.id);
    // Only the player's own shot hits back: a ball that was knocked does not.
    const ballWasMoving = !!play.shot && !play.knocked && Math.hypot(play.shot.ball.vx, play.shot.ball.vy) > play.tuning.restSpeed;
    const s = ensureBallMoving(play);
    const b = s.ball;
    const nx = d > 1e-6 ? dx / d : 1;
    const ny = d > 1e-6 ? dy / d : 0;
    // Push apart, half each.
    const push = (rb + rr - d) / 2 + 1e-4;
    b.x += nx * push;
    b.y += ny * push;
    o.x -= nx * push;
    o.y -= ny * push;
    const vrel = (b.vx - o.vx) * nx + (b.vy - o.vy) * ny;
    if (vrel < 0) {
      const j = (-(1 + RULES.bodyRestitution) * vrel) / 2;
      b.vx += j * nx;
      b.vy += j * ny;
      o.vx -= j * nx;
      o.vy -= j * ny;
      if (b.grounded && Math.hypot(b.vx, b.vy) > 0) s.restSteps = 0;
    }
    if (play.touching.includes(t.id)) continue;
    // First touch of this meeting.
    if (t.seed) {
      const sp = enemyByUid(play, t.seed.spitter);
      damageBall(play, sp ? sp.stats.get('attackDamage') : 1, 'seed', sp);
    } else if (t.enemy) {
      const e = t.enemy;
      const bh = e.def.behaviour;
      const ch = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss)?.charge : undefined;
      if (ch) {
        // A charging boss: 1 damage and the ball is knocked aside.
        damageBall(play, ch.damage, 'charge', e);
        if (play.status !== 'playing') return;
        const a = Math.atan2(b.y - o.y, b.x - o.x);
        b.vx = Math.cos(a) * ch.knockSpeed * play.stats.get('knockBack');
        b.vy = Math.sin(a) * ch.knockSpeed * play.stats.get('knockBack');
        b.vz = ch.knockHop;
        b.grounded = false;
        b.z += 0.001;
        s.restSteps = 0;
      } else if (e.def.contact === 'moving') damageBall(play, e.stats.get('attackDamage'), 'enemy', e);
      if ((bh.kind === 'launch' || bh.kind === 'burrow') && bh.hitWhileMoving && ballWasMoving) hitEnemy(play, e, s);
    }
    if (play.status !== 'playing') return;
  }
  play.touching = still;
}

/** Pass-by: the ball goes through a sentinel's inner radius (once per shot). */
export function passByTriggers(play: PlayState): void {
  if (!play.shot) return;
  const b = play.shot.ball;
  const g = groundAt(play.course, b.x, b.y);
  const onGround = !!g && b.z <= g.h + 0.05;
  for (const e of play.enemies) {
    if (e.defeated || e.body || e.def.triggers.passBy === 'none') continue;
    if (e.def.behaviour.kind === 'burrow' && !e.burrowed) continue;
    const r = e.stats.get('innerRadius');
    if (r <= 0) continue;
    const inside = Math.hypot(b.x - e.x, b.y - e.y) < r && (!e.def.passByGroundOnly || onGround);
    if (inside && !e.insideInner && (e.passByShot !== play.shotNumber || e.def.behaviour.kind === 'burrow')) {
      e.passByShot = play.shotNumber;
      respond(play, e, 'passBy');
    }
    e.insideInner = inside;
  }
}

/** Rest: the ball stops inside a sentinel's outer radius. */
export function restTriggers(play: PlayState): void {
  const b = play.ball;
  for (const e of play.enemies) {
    if (!standing(e) || e.def.triggers.rest === 'none') continue;
    const r = e.stats.get('outerRadius');
    if (r > 0 && Math.hypot(b.x - e.x, b.y - e.y) < r) respond(play, e, 'rest');
  }
}

// ---------------------------------------------------------------------------
// After a shot: rest check, enemy turns, recover

/** The nearest tile centre with no rail that can hold the ball, searched in growing rings. */
function moveOffRail(play: PlayState, e: EnemyState): void {
  const tx = Math.floor(e.x);
  const ty = Math.floor(e.y);
  const rails = railTileSet(play.course);
  for (let ring = 1; ring < 8; ring++) {
    let best: { x: number; y: number; d: number } | null = null;
    for (let y = ty - ring; y <= ty + ring; y++) {
      for (let x = tx - ring; x <= tx + ring; x++) {
        if (Math.max(Math.abs(x - tx), Math.abs(y - ty)) !== ring) continue;
        const t = tileAt(play.course, x, y);
        if (!t || rails.has(`${x},${y}`) || !SURFACES.get(t.surface)?.canHoldBall) continue;
        const d = Math.hypot(x + 0.5 - e.x, y + 0.5 - e.y);
        if (!best || d < best.d) best = { x, y, d };
      }
    }
    if (best) {
      e.x = best.x + 0.5;
      e.y = best.y + 0.5;
      e.z = heightAt(play.course, e.x, e.y);
      return;
    }
  }
}

/**
 * A surfaced Mole stays up for the player's next shot, then burrows where it
 * stopped, leaving a new hill there (owner, 2026-11-14). Stunned, it stays up a turn longer.
 */
export function burrowMoles(play: PlayState): void {
  for (const e of play.enemies) {
    const bh = e.def.behaviour;
    if (bh.kind !== 'burrow' || e.defeated || e.burrowed || e.body) continue;
    if (hasStatus(e.statuses, 'stunned')) continue;
    if (play.shotNumber - e.surfacedShot < bh.upShots) continue;
    // Owner, 2026-11-15: a Mole never burrows under a guard rail. It moves to the nearest tile without one.
    if (railTileSet(play.course).has(tileKeyOf(e.x, e.y))) moveOffRail(play, e);
    e.burrowed = true;
    e.insideInner = false;
    e.tileKey = tileKeyOf(e.x, e.y);
    play.log.push({ kind: 'burrow', enemy: e.uid });
  }
  play.world.obstacles = obstaclesOf(play);
}
