/** Course rules: what every boss shares: phases, turns, slams, charges, globs, rings and minions. */
import { type BossDef, BOSSES, type BossPhase } from '../../../content/bosses.ts';
import { NO_EXTRAS } from '../../../content/enemyMods.ts';
import { OBJECTS } from '../../../content/objects.ts';
import { groundAt } from '../../ball.ts';
import type { CourseObject } from '../../course.ts';
import { coilAction, coilPhase } from './coil.ts';
import { damageBall, ensureBallMoving, obstaclesOf } from '../combat.ts';
import { launchEnemy, launchSeed, newEnemy } from '../enemies.ts';
import { dropPickup } from '../gear.ts';
import { ballNow, enemyRadius, type EnemyState, heightAt, type PlayState, steps } from '../state.ts';
import { applyBallStatus } from '../statuses.ts';

// ---------------------------------------------------------------------------
// Gear (Milestone 6)

/** Testing aid (the U panel): drop a boss's health and run its phase change (round 4: so the centipede's plates fall too). */
export function debugBossHealth(play: PlayState, e: EnemyState, n: number): void {
  if (e.defeated) return;
  e.health = Math.max(1, Math.min(n, e.health));
  e.slamMark = null;
  bossPhaseCheck(play, e);
}

// ---------------------------------------------------------------------------
// Bosses (Milestone 7 sheet section 2)

/** The boss entry (bosses.ts) for a boss, or for a minion the boss that summoned it. */
export function bossDefOf(play: PlayState, e: EnemyState): BossDef | undefined {
  if (e.def.behaviour.kind === 'boss') return BOSSES.get(e.def.behaviour.boss);
  if (!e.minion) return undefined;
  const b = play.enemies.find((x) => x.def.behaviour.kind === 'boss');
  return b && b.def.behaviour.kind === 'boss' ? BOSSES.get(b.def.behaviour.boss) : undefined;
}

/** The phase a boss is in from its health: the first phase whose threshold it is still above. */
export function bossPhaseIndex(e: EnemyState, def: BossDef): number {
  const full = e.stats.get('health');
  const i = def.phases.findIndex((p) => e.health > p.above * full);
  return i < 0 ? def.phases.length - 1 : i;
}

/** After damage: a boss that crossed into a new phase sheds a plate (a heart and a shot orb) and clears its slam ring. */
export function bossPhaseCheck(play: PlayState, e: EnemyState): void {
  const def = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss) : undefined;
  if (!def || e.defeated) return;
  const phase = bossPhaseIndex(e, def);
  if (phase <= e.phase) return;
  e.phase = phase;
  e.slamMark = null;
  e.ringMark = null;
  e.globMarks = [];
  e.windup = null;
  e.chargeAt = null;
  if (e.coil && def.gimmick?.kind === 'coil') coilPhase(play, e, e.coil, def, def.gimmick);
  play.log.push({ kind: 'phase', enemy: e.uid, phase });
  for (const id of def.shed) dropPickup(play, id, e.x, e.y, `${e.uid}:shed${phase}:${id}`);
}

/**
 * One boss action on an enemy turn, as its phase says: land what it marked
 * last turn, then slam, charge, lob globs or ring the ball, and summon.
 */
export function bossAction(play: PlayState, e: EnemyState): void {
  const def = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss) : undefined;
  if (!def) return;
  const phase = def.phases[e.phase]!;
  e.bossTurns++;
  if (e.coil && def.gimmick?.kind === 'coil') {
    coilAction(play, e, e.coil, def, def.gimmick, phase);
    return;
  }
  if (e.slamMark) landSlam(play, e, def);
  if (play.status !== 'playing') return;
  // The Brood Queen: last turn's globs and ring land first.
  if (e.globMarks.length) for (const m of e.globMarks.splice(0)) fireGlob(play, e, def, m);
  if (e.ringMark) landRing(play, e, phase);
  if (play.status !== 'playing') return;
  if (phase.slamRadius !== null) {
    const b = ballNow(play);
    e.slamMark = { x: b.x, y: b.y, r: phase.slamRadius };
    play.log.push({ kind: 'slamMark', enemy: e.uid, ...e.slamMark });
  }
  let summonNow = true;
  if (phase.charge && def.charge) {
    if (phase.charge === 'alternate' && e.windup) {
      charge(play, e, def);
      summonNow = false;
    } else {
      windUp(play, e);
      if (phase.charge === 'every') {
        e.chargeAt = play.clock + steps(def.charge.windupSeconds);
        summonNow = false;
      }
    }
  }
  const turnAbout = phase.alternate && phase.globs && phase.ring;
  const doGlobs = !!phase.globs && (!turnAbout || e.bossTurns % 2 === 1);
  const doRing = !!phase.ring && (!turnAbout || e.bossTurns % 2 === 0);
  const b = ballNow(play);
  if (doGlobs && phase.globs) {
    // At the ball's spot and to either side of it, across the line from the boss.
    const dx = b.x - e.x;
    const dy = b.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const px = -dy / d;
    const py = dx / d;
    for (let k = 0; k < phase.globs.count; k++) {
      const off = (k - (phase.globs.count - 1) / 2) * phase.globs.spread;
      e.globMarks.push({ x: b.x + px * off, y: b.y + py * off });
    }
    for (const m of e.globMarks) play.log.push({ kind: 'lobMark', enemy: e.uid, x: m.x, y: m.y });
  }
  if (doRing && phase.ring) {
    e.ringMark = { x: b.x, y: b.y, r: phase.ring.radius };
    play.log.push({ kind: 'ringMark', enemy: e.uid, ...e.ringMark });
  }
  const alive = play.enemies.filter((m) => m.minion && !m.defeated).length;
  if (summonNow && alive < phase.maxMinions && phase.pool.length) summon(play, e, def, phase);
}

/** Gloamhorn turns towards the ball and shows the way it will charge. */
function windUp(play: PlayState, e: EnemyState): void {
  const b = ballNow(play);
  const dx = b.x - e.x;
  const dy = b.y - e.y;
  const d = Math.hypot(dx, dy);
  e.windup = d > 1e-6 ? { dx: dx / d, dy: dy / d } : { dx: e.fx, dy: e.fy };
  e.fx = e.windup.dx;
  e.fy = e.windup.dy;
  play.log.push({ kind: 'windup', enemy: e.uid, dx: e.windup.dx, dy: e.windup.dy });
}

/** Gloamhorn charges along its wind-up line; when it stops, its shell opens for the player's next shot. */
function charge(play: PlayState, e: EnemyState, def: BossDef): void {
  const w = e.windup;
  e.windup = null;
  e.chargeAt = null;
  if (!w || !def.charge) return;
  launchEnemy(play, e, w.dx * def.charge.speed, w.dy * def.charge.speed);
  play.log.push({ kind: 'charge', enemy: e.uid });
}

/** Same-turn charges whose wind-up time is over. */
export function stepCharges(play: PlayState): void {
  for (const e of play.enemies) {
    if (e.chargeAt === null || play.clock < e.chargeAt || e.defeated) continue;
    const def = bossDefOf(play, e);
    if (def) charge(play, e, def);
    else e.chargeAt = null;
  }
}

/** An acid glob lobbed at a marked spot (the Brood Queen). */
function fireGlob(play: PlayState, e: EnemyState, def: BossDef, target: { x: number; y: number }): void {
  if (!def.glob) return;
  launchSeed(play, e, target, def.glob.loftAngle, def.glob.radius);
}

/** The soldier ring lands: damage and a status to a ball on the ground inside it (no knock). */
function landRing(play: PlayState, e: EnemyState, phase: BossPhase): void {
  const m = e.ringMark!;
  e.ringMark = null;
  const ring = phase.ring;
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  const hit = !!g && b.z <= g.h + 0.05 && Math.hypot(b.x - m.x, b.y - m.y) <= m.r;
  play.log.push({ kind: 'ring', enemy: e.uid, x: m.x, y: m.y, r: m.r, hit });
  if (!hit || !ring) return;
  damageBall(play, ring.damage, 'ring', e);
  if (play.status === 'playing') applyBallStatus(play, ring.status);
}

/** The slam lands on its ring: a ball on the ground inside it takes damage and is thrown out of the ring. */
function landSlam(play: PlayState, e: EnemyState, def: BossDef): void {
  const m = e.slamMark!;
  e.slamMark = null;
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  const onGround = !!g && b.z <= g.h + 0.05;
  const d = Math.hypot(b.x - m.x, b.y - m.y);
  const hit = onGround && d <= m.r;
  play.log.push({ kind: 'slam', enemy: e.uid, x: m.x, y: m.y, r: m.r, hit });
  if (!hit) return;
  damageBall(play, def.slam.damage, 'slam', e);
  if (play.status !== 'playing') return;
  const s = ensureBallMoving(play);
  // Away from the ring's centre (a random way if the ball is right on it).
  const a = d > 1e-3 ? Math.atan2(b.y - m.y, b.x - m.x) : play.rng.float(0, Math.PI * 2);
  s.ball.vx = Math.cos(a) * def.slam.knockSpeed * play.stats.get('knockBack');
  s.ball.vy = Math.sin(a) * def.slam.knockSpeed * play.stats.get('knockBack');
  s.ball.vz = def.slam.knockHop;
  s.ball.grounded = false;
  s.ball.z += 0.001;
  s.restSteps = 0;
}

/** Summon one minion at a free spawn spot (none if every spot is taken). */
export function summon(play: PlayState, boss: EnemyState, def: BossDef, phase: BossPhase): void {
  const b = ballNow(play);
  const free = play.course.spawns.filter((p) => {
    const x = p.x + 0.5;
    const y = p.y + 0.5;
    if (Math.hypot(b.x - x, b.y - y) < def.spawnClear + 0.5) return false;
    return !play.enemies.some((o) => !o.defeated && Math.hypot(o.x - x, o.y - y) < def.spawnClear + enemyRadius(o));
  });
  if (!free.length) return;
  const spot = play.rng.pick(free);
  const id = phase.pool[play.rng.weighted(phase.pool.map((p) => p.weight))]!.id;
  const edef = OBJECTS.get(id);
  if (edef?.kind !== 'enemy') return;
  const o: CourseObject = { id, x: spot.x, y: spot.y, path: [], facing: 'se', phase: 0, orient: 'x', drops: null, extras: NO_EXTRAS, link: null };
  const cx = spot.x + 0.5;
  const cy = spot.y + 0.5;
  const uid = `summon:${id}#${play.summoned++}`;
  play.enemies.push(newEnemy(play, { seed: play.seed, enemyModifiers: play.enemyModifiers }, edef, o, uid, cx, cy, heightAt(play.course, cx, cy), true));
  play.log.push({ kind: 'summon', boss: boss.uid, enemy: uid, x: cx, y: cy });
  play.world.obstacles = obstaclesOf(play);
}

// ---------------------------------------------------------------------------
// The centipede (round 4; sheet docs/plans/milestone-8-round-4.md)

/** The boss is beaten: its minions vanish and the exit opens. */
export function bossDefeated(play: PlayState, e: EnemyState): void {
  for (const m of play.enemies) {
    if (!m.minion || m.defeated) continue;
    m.defeated = true;
    m.body = null;
    m.activated = false;
    play.log.push({ kind: 'vanish', enemy: m.uid });
  }
  if (!play.exitOpen) {
    play.exitOpen = true;
    play.log.push({ kind: 'exitOpen' });
  }
  void e;
}
