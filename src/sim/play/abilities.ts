/** Course rules: using the held ability, and its effect while it lasts. */
import { ABILITIES } from '../../content/abilities.ts';
import { BOSSES } from '../../content/bosses.ts';
import type { Element } from '../../content/objects.ts';
import { RULES } from '../../content/rules.ts';
import { STATUSES } from '../../content/statuses.ts';
import { SURFACES } from '../../content/surfaces.ts';
import { DT, endHover, groundAt, type ShotState, stick } from '../ball.ts';
import { computeHit } from '../damage.ts';
import { bossPhaseCheck } from './bosses/index.ts';
import { breakIt, defeat, gainShots } from './combat.ts';
import { respond } from './enemies.ts';
import { enemyRadius, type EnemyState, hidden, type PlayState, steps, type TickInput } from './state.ts';
import { applyEnemyStatus, endEnemyStatus } from './statuses.ts';

// ---------------------------------------------------------------------------
// The ball

/**
 * Gyre turns the ball's heading with Left/Right; Drift moves the floating ball
 * in screen directions (round 2b sheet sections 1.3 and 1.4).
 */
export function steerBall(play: PlayState, s: ShotState, input: TickInput): void {
  const st = play.steering;
  if (!st) return;
  const b = s.ball;
  const fx = ABILITIES.get(st.kind)!.effect;
  if (fx.kind === 'gyre') {
    const turn = ((input.steer ?? 0) * fx.turnRate * Math.PI * DT) / 180;
    if (turn) {
      const c = Math.cos(turn);
      const sn = Math.sin(turn);
      const vx = b.vx * c - b.vy * sn;
      b.vy = b.vx * sn + b.vy * c;
      b.vx = vx;
    }
  } else if (fx.kind === 'drift' && s.hover) {
    // Screen right is grid (+1, -1); screen down is grid (+1, +1) (iso.ts).
    const mx = input.move?.x ?? 0;
    const my = input.move?.y ?? 0;
    let gx = mx + my;
    let gy = -mx + my;
    const len = Math.hypot(gx, gy);
    if (len > 0) {
      gx /= len;
      gy /= len;
    }
    b.vx = gx * fx.speed;
    b.vy = gy * fx.speed;
  }
}

/** Gyre and Drift count down; Drift then drops straight down with no speed. */
export function endSteering(play: PlayState, s: ShotState): void {
  const st = play.steering;
  if (!st || --st.stepsLeft > 0) return;
  if (st.kind === 'drift' && s.hover) endHover(play.course, s, 0);
  play.steering = null;
}

// ---------------------------------------------------------------------------
// Abilities

/** Can the held ability be used right now? Once per shot, while the ball moves. */
export function canUseAbility(play: PlayState): boolean {
  if (!play.ability || play.abilityUsed || !play.shot || play.shot.outcome || play.status !== 'playing') return false;
  // Kite only works in the air (round 2b sheet 1.2); on the ground it is not used up.
  if (play.ability === 'kite' && play.shot.ball.grounded && !play.shot.hover) return false;
  return true;
}

export function useAbility(play: PlayState): boolean {
  if (!canUseAbility(play)) return false;
  const def = ABILITIES.get(play.ability!)!;
  const s = play.shot!;
  const b = s.ball;
  play.abilityUsed = true;
  play.log.push({ kind: 'abilityUsed', ability: def.id });
  const fx = def.effect;
  if (fx.kind === 'anchor') {
    if (s.hover) {
      endHover(play.course, s, 0);
      play.tornado = null;
    }
    b.vx = 0;
    b.vy = 0;
    if (!b.grounded) b.vz = -fx.dropSpeed;
    s.anchor = true;
  } else if (fx.kind === 'burn') {
    s.burnSteps = steps(fx.time);
    s.burnMin = fx.minSpeed;
  } else if (fx.kind === 'hop') {
    if (s.hover) {
      endHover(play.course, s, 1);
      play.tornado = null;
    }
    b.vz = Math.max(b.vz, fx.upSpeed);
    b.grounded = false;
    b.z += 0.001;
    s.restSteps = 0;
  } else if (fx.kind === 'frost' || fx.kind === 'static') {
    play.aura = { kind: fx.kind, stepsLeft: steps(fx.time), zapped: [] };
  } else if (fx.kind === 'burr') {
    // Rolling: the ground is what it touches, so it sticks at once. In the air: the first thing it touches.
    if (s.hover) {
      endHover(play.course, s, 0);
      play.tornado = null;
    }
    const g = groundAt(play.course, b.x, b.y);
    if (b.grounded && g) stick(s, g);
    else s.sticky = steps(fx.time);
  } else if (fx.kind === 'kite') {
    s.glide = steps(fx.time);
    s.glideGravity = fx.gravityScale;
    s.glideMaxFall = fx.maxFall;
  } else if (fx.kind === 'gyre') {
    play.steering = { kind: 'gyre', stepsLeft: steps(fx.time) };
  } else if (fx.kind === 'drift') {
    const g = groundAt(play.course, b.x, b.y);
    b.vx = 0;
    b.vy = 0;
    b.vz = 0;
    s.hover = { floor: (g ? Math.max(b.z, g.h) : b.z) + (b.grounded ? fx.lift : 0) };
    b.grounded = false;
    play.steering = { kind: 'drift', stepsLeft: steps(fx.time) };
  } else if (fx.kind === 'tornado') {
    const sp = Math.hypot(b.vx, b.vy);
    const heading = sp > 1e-6 ? Math.atan2(b.vy, b.vx) : Math.atan2(s.dirY, s.dirX);
    s.hover = { floor: b.z };
    play.tornado = { stepsLeft: steps(fx.time), heading, speed: fx.speed, wanderIn: steps(fx.wanderEvery) };
  }
  return true;
}

/** Frost and Static while they last (Milestone 8 sheet section 6). */
export function stepAura(play: PlayState, s: ShotState): void {
  const a = play.aura;
  if (!a) return;
  if (a.stepsLeft-- <= 0) {
    play.aura = null;
    return;
  }
  const b = s.ball;
  if (a.kind === 'frost') {
    const fx = ABILITIES.get('frost')!.effect;
    if (fx.kind !== 'frost') return;
    // Water the ball touches turns to ice: under it, and a little ahead so a fast ball does not drop in first.
    const sp = Math.hypot(b.vx, b.vy);
    const ahead = sp > 1e-6 ? fx.lookAhead / sp : 0;
    for (const [x, y] of [
      [b.x, b.y],
      [b.x + b.vx * ahead, b.y + b.vy * ahead],
    ] as const) {
      const g = groundAt(play.course, x, y);
      if (!g || b.z > g.h + 0.15 || !SURFACES.get(g.tile.surface)?.sinks) continue;
      const key = `${g.tile.x},${g.tile.y}`;
      if (!play.frozen[key]) play.log.push({ kind: 'freeze', x: g.tile.x, y: g.tile.y });
      // Owner, 2026-11-18: frozen for 2 turns; freezing it again resets the 2 turns.
      play.frozen[key] = fx.freezeTurns;
      play.frozenAt[key] = play.shotNumber;
    }
    return;
  }
  const fx = ABILITIES.get('static')!.effect;
  if (fx.kind !== 'static') return;
  for (const e of play.enemies) {
    if (e.defeated || hidden(e) || a.zapped.includes(e.uid)) continue;
    if (Math.hypot(e.x - b.x, e.y - b.y) > fx.radius + enemyRadius(e) || Math.abs(e.z - b.z) > 1.2) continue;
    a.zapped.push(e.uid);
    play.log.push({ kind: 'staticZap', enemy: e.uid });
    fieldHit(play, e, fx.damage, 'shock');
    if (play.status !== 'playing') return;
  }
}

/**
 * A hit from an ability's field (Static): your own action, so it counts like a
 * hit (shots back, triggers, stars), with its element; position, guards and
 * shields do not matter. A boss still takes only so many hits per shot.
 */
function fieldHit(play: PlayState, e: EnemyState, base: number, element: Element): void {
  const bossDef = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss) : undefined;
  if (bossDef) {
    if (e.hitShot !== play.shotNumber) {
      e.hitShot = play.shotNumber;
      e.hitsInShot = 0;
    }
    if (e.hitsInShot >= bossDef.hitsPerShot) return;
    e.hitsInShot++;
  }
  const res = computeHit({ base, element, fromAbove: false, fromBehind: false }, { weakTo: e.weakTo, resists: e.resists, weakSpots: [], guardedSides: [], shieldUp: false });
  let damage = res.damage;
  const chill = damage > 0 ? e.statuses.find((st) => STATUSES.get(st.id)?.nextHitDouble) : undefined;
  if (chill) {
    damage *= 2;
    endEnemyStatus(play, e, chill.id);
  }
  e.health = Math.max(0, e.health - damage);
  play.log.push({ kind: 'hit', enemy: e.uid, damage, blocked: false });
  if (damage > 0) gainShots(play, RULES.shotsPerHit);
  if (e.health <= 0) defeat(play, e);
  else {
    bossPhaseCheck(play, e);
    respond(play, e, 'hit');
  }
}

/** Anchor stop: break a cracked tile under the ball; stun enemies nearby (ground pound). */
export function anchorEffects(play: PlayState, x: number, y: number): void {
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  for (const b of play.breakables) {
    if (!b.broken && b.def.breakBy === 'anchor' && b.tx === tx && b.ty === ty) breakIt(play, b);
  }
  const fx = ABILITIES.get('anchor')!.effect;
  const radius = fx.kind === 'anchor' ? fx.stunRadius : 1;
  for (const e of play.enemies) {
    if (e.defeated || hidden(e)) continue;
    if (Math.hypot(e.x - x, e.y - y) <= radius) applyEnemyStatus(play, e, 'stunned');
  }
}
