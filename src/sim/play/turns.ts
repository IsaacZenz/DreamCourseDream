/**
 * Course rules: the turn order. Aiming (with the guide), taking a shot, then
 * the rest check, enemy turns and naps.
 */
import { TRAIT_RULES } from '../../content/enemyMods.ts';
import { RULES } from '../../content/rules.ts';
import { STATUSES } from '../../content/statuses.ts';
import { groundAt, type GuidePoint, predictPath, type ShotCommand, type ShotState, type ShotWorld, startShot } from '../ball.ts';
import { damageBall, hurtEnemy, newMotion, poleContact, unknownObstacle } from './combat.ts';
import { act, burrowMoles, restTriggers } from './enemies.ts';
import { enemyByUid, hasStatus, inWater, type PlayState, settled, steps } from './state.ts';
import { ballIceRoll, tickBallStatuses, tickEnemyStatuses } from './statuses.ts';

// ---------------------------------------------------------------------------
// Shots

export function canShoot(play: PlayState): boolean {
  return play.status === 'playing' && play.phase === 'aim' && settled(play) && play.shots > 0;
}

/** Shot power and bounce boost from the stat sheet. */
function scales(play: PlayState) {
  return {
    power: play.stats.get('shotPower') * (inWater(play) ? play.tuning.waterShotPower : 1),
    boost: play.stats.get('bounceBoost'),
    frozen: play.frozen,
    iceRoll: ballIceRoll(play),
    gravity: play.stats.get('gravity'),
    windX: play.stats.get('windX'),
    windY: play.stats.get('windY'),
  };
}

export function takeShot(play: PlayState, cmd: ShotCommand): ShotState {
  if (!canShoot(play)) throw new Error('Cannot take a shot now.');
  play.shots--;
  play.shotNumber++;
  play.abilityUsed = false;
  play.phase = 'shot';
  newMotion(play, startShot(play.tuning, play.ball, cmd, scales(play)));
  play.knocked = false;
  const s = play.shot!;
  ballTurnTaken(play);
  return s;
}

// ---------------------------------------------------------------------------
// Abilities

/**
 * After the ball's turn: frozen water ages (owner, 2026-11-18: 2 turns; the
 * turn it was frozen in does not count; a nap counts). Melted water under a
 * resting ball counts as stopping in water.
 */
function ageIce(play: PlayState): void {
  for (const key of Object.keys(play.frozen)) {
    if (play.frozenAt[key] === play.shotNumber && play.turn !== 'recover') continue;
    play.frozen[key]!--;
    if (play.frozen[key]! > 0) continue;
    delete play.frozen[key];
    delete play.frozenAt[key];
    const [x, y] = key.split(',').map(Number) as [number, number];
    play.log.push({ kind: 'melt', x, y });
    if (Math.floor(play.ball.x) === x && Math.floor(play.ball.y) === y && !play.shot) {
      damageBall(play, RULES.sinkDamage, 'sunk');
      play.log.push({ kind: 'underwater' });
    }
  }
}

// ---------------------------------------------------------------------------
// Statuses (FEATURES.md section 12)

/** A shot is taken: each status on the ball uses up one turn, and Burning hurts (Milestone 8). */
function ballTurnTaken(play: PlayState): void {
  for (const st of play.ballStatuses) {
    st.turnsLeft--;
    const dmg = STATUSES.get(st.id)?.ballDamagePerShot ?? 0;
    if (dmg > 0) {
      // A turn's burn is not stopped by the half second of immunity from an earlier hit.
      play.immuneUntil = 0;
      damageBall(play, dmg, 'burn');
    }
    if (play.status !== 'playing') return;
  }
}

// ---------------------------------------------------------------------------
// After a shot: rest check, enemy turns, recover

export function advance(play: PlayState): void {
  if (play.phase === 'shot' && settled(play)) {
    afterShot(play);
    return;
  }
  if (play.phase === 'enemy') runEnemyTurns(play);
}

function afterShot(play: PlayState): void {
  restTriggers(play);
  tickBallStatuses(play);
  ageIce(play);
  if (play.status !== 'playing') return;
  play.stats.tickTurn();
  play.turnQueue = ['normal'];
  if (play.shots <= 0) {
    if (play.napsUsed < play.stats.get('naps')) play.turnQueue.push('recover');
    else {
      // Owner, 2026-11-15: out of shots with no naps left: the course is failed.
      play.status = 'lost';
      play.lostBy = 'shots';
      play.log.push({ kind: 'lost' });
      return;
    }
  }
  play.turn = null;
  play.phase = 'enemy';
}

function runEnemyTurns(play: PlayState): void {
  if (!settled(play)) return;
  if (play.actionWait > 0) {
    play.actionWait--;
    return;
  }
  if (play.turn === null) {
    const next = play.turnQueue.shift();
    if (!next) {
      play.phase = 'aim';
      return;
    }
    startTurn(play, next);
    return;
  }
  const uid = play.turnActions.shift();
  if (uid === undefined) {
    endTurn(play);
    return;
  }
  const e = enemyByUid(play, uid);
  if (!e || e.defeated || !e.activated) return;
  if (hasStatus(e.statuses, 'stunned')) {
    play.log.push({ kind: 'skip', enemy: e.uid });
    return;
  }
  act(play, e);
  play.actionWait = steps(RULES.enemyActionTime);
}

function startTurn(play: PlayState, kind: 'normal' | 'recover'): void {
  play.turn = kind;
  play.log.push({ kind: 'enemyTurn' });
  // Burning (Milestone 6): damage at the start of each enemy turn.
  for (const e of play.enemies) {
    if (e.defeated) continue;
    for (const st of e.statuses) {
      const dmg = STATUSES.get(st.id)?.enemyDamagePerTurn ?? 0;
      if (dmg <= 0 || e.defeated) continue;
      play.log.push({ kind: 'statusDamage', enemy: e.uid, status: st.id, damage: dmg });
      hurtEnemy(play, e, dmg);
    }
  }
  // Regenerating (Milestone 8): 1 health back at the start of each enemy turn, not while burning.
  for (const e of play.enemies) {
    if (e.defeated || !e.traits.includes('regenerating') || hasStatus(e.statuses, 'burning')) continue;
    const full = e.stats.get('health');
    if (e.health >= full) continue;
    e.health = Math.min(full, e.health + TRAIT_RULES.regenerate);
    play.log.push({ kind: 'regen', enemy: e.uid });
  }
  if (kind === 'normal') burrowMoles(play);
  // Swift launchers act twice per enemy turn.
  play.turnActions = play.enemies
    .filter((e) => !e.defeated && e.activated && !e.burrowed)
    .flatMap((e) => (e.traits.includes('swift') && e.def.behaviour.kind === 'launch' ? Array<string>(TRAIT_RULES.swiftActions).fill(e.uid) : [e.uid]));
}

function endTurn(play: PlayState): void {
  for (const e of play.enemies) {
    tickEnemyStatuses(e);
    e.stats.tickTurn();
  }
  if (play.turn === 'recover') {
    // A nap counts as a turn for frozen water (Milestone 8).
    ageIce(play);
    if (play.status !== 'playing') return;
    // DESIGN.md section 6, open question 3: recovering refills all the shots.
    play.shots = play.stats.get('maxShots');
    play.napsUsed++;
    play.log.push({ kind: 'recover' });
  }
  play.turn = null;
}

// ---------------------------------------------------------------------------
// The aim guide

export interface Preview {
  readonly points: GuidePoint[];
  /** The guide stopped at a stationary Snatchwing. */
  readonly snatcher: boolean;
}

/**
 * The aim guide for the current state: same physics, the obstacles that stand
 * still, no side effects. Moving things are left out (the guide cannot know
 * where they will be). It stops at a stationary Snatchwing, because the
 * direction it flings the ball is meant to be a surprise.
 */
export function previewShot(play: PlayState, cmd: ShotCommand): Preview {
  const hit = play.stats.get('hitDamage');
  const world: ShotWorld = {
    obstacles: play.world.obstacles.filter((o) => !o.vx && !o.vy && !o.knock),
    contact: (o, s) => {
      switch (o.kind) {
        case 'flag':
          return poleContact(play, s);
        case 'enemy': {
          const e = enemyByUid(play, o.id);
          return e && e.health <= hit ? 'pass' : 'bounce';
        }
        case 'breakable': {
          const b = play.breakables.find((x) => x.uid === o.id);
          return b && b.health <= hit ? 'pass' : 'bounce';
        }
        case 'coil':
        case 'quill':
        case 'mover':
        case 'blocker':
          return 'bounce';
        default:
          return unknownObstacle(o);
      }
    },
  };
  const pts = predictPath(play.course, play.tuning, play.ball, cmd, play.stats.get('guideLength'), world, scales(play));
  const still = play.snatchers.filter((c) => !c.path);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]!;
    for (const c of still) {
      if (Math.abs(p.x - c.x) >= c.def.half || Math.abs(p.y - c.y) >= c.def.half) continue;
      const g = groundAt(play.course, p.x, p.y);
      if (g && p.z < g.h + c.def.grabHeight) return { points: pts.slice(0, i + 1), snatcher: true };
    }
  }
  return { points: pts, snatcher: false };
}
