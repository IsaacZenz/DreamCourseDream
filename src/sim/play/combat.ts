/**
 * Course rules: contact and damage. What is solid, what happens when the ball
 * touches it, damage to the ball and to enemies, breakables, and defeat.
 */
import { ABILITIES, type AbilityDef } from '../../content/abilities.ts';
import { BOSSES } from '../../content/bosses.ts';
import { ACORN_LIST, acornWeights } from '../../content/consumables.ts';
import { GEAR } from '../../content/gear.ts';
import { ELEMENT_RULES, type FlagDef, OBJECTS, RAIL } from '../../content/objects.ts';
import { RULES } from '../../content/rules.ts';
import { STATUSES } from '../../content/statuses.ts';
import { type ContactResult, type Obstacle, type ShotState, startBody } from '../ball.ts';
import type { Course } from '../course.ts';
import { computeHit, wedgeOf } from '../damage.ts';
import { coilObstacles, coilSoft, hitQuill, scab } from './bosses/coil.ts';
import { bossDefeated, bossDefOf, bossPhaseCheck } from './bosses/index.ts';
import { launchEnemy, puff, respond, rollSpeedFor, traitsOnDefeat } from './enemies.ts';
import { addStars, dropPickup, gearFx, gearFxItems, gearWith, giveAbility, shieldsLeft, successRoll, unequipItem } from './gear.ts';
import {
  type BreakableState,
  enemyByUid,
  type EnemyState,
  hasStatus,
  heightAt,
  hidden,
  type PlayEvent,
  type PlayState,
  shellIsOpen,
  standing,
  steps,
} from './state.ts';
import { applyBallStatus, applyEnemyStatus, ballIceRoll, endEnemyStatus } from './statuses.ts';

/** Owner, 2026-11-18: Burner burns what it hits for this many turns. */
const BURNER_BURN_TURNS = 1;

// ---------------------------------------------------------------------------
// Looking things up

const FLAG_DEF = OBJECTS.get('flag-pole') as FlagDef;

/**
 * Obstacles that never move or change: blockers and guard rails. Built once
 * per course (and again only if the rail tuning numbers change), because the
 * obstacle list is rebuilt every step.
 */
const staticCache = new WeakMap<Course, { bounce: number; boost: number; list: Obstacle[] }>();
function staticObstacles(play: PlayState): Obstacle[] {
  const c = staticCache.get(play.course);
  if (c && c.bounce === play.tuning.railBounce && c.boost === play.tuning.railBoost) return c.list;
  const list: Obstacle[] = [];
  for (const b of play.blockers) list.push({ id: b.uid, kind: 'blocker', x: b.x, y: b.y, base: b.z, height: b.def.height, shape: b.def.shape, bounce: b.def.bounce });
  for (const p of play.railPieces) {
    list.push({
      id: p.id,
      kind: 'blocker',
      x: p.x,
      y: p.y,
      base: p.base,
      height: RAIL.height + p.rise,
      shape: { kind: 'seg', ax: 0, ay: 0, bx: p.dx, by: p.dy, r: RAIL.halfThickness },
      bounce: play.tuning.railBounce,
      boost: play.tuning.railBoost,
    });
  }
  staticCache.set(play.course, { bounce: play.tuning.railBounce, boost: play.tuning.railBoost, list });
  return list;
}

/** Everything solid on the course right now. */
export function obstaclesOf(play: PlayState): Obstacle[] {
  const out: Obstacle[] = staticObstacles(play).slice();
  for (const m of play.movers) {
    if ((m.def.motion.kind === 'gate' || m.def.motion.kind === 'linked') && m.open) continue;
    out.push({ id: m.uid, kind: 'mover', x: m.x, y: m.y, base: m.z, height: m.def.height, shape: m.shape, bounce: m.def.bounce, vx: m.vx, vy: m.vy, knock: m.def.knock });
  }
  for (const b of play.breakables) {
    if (!b.broken && b.def.shape) out.push({ id: b.uid, kind: 'breakable', x: b.x, y: b.y, base: b.z, height: b.def.height, shape: b.def.shape, bounce: b.def.bounce });
  }
  for (const e of play.enemies) {
    if (!standing(e)) continue;
    const knock = e.def.behaviour.kind === 'patrol' ? e.def.behaviour.knock : 0;
    const gim = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss)?.gimmick : null;
    const bounce = gim?.kind === 'shell' && !shellIsOpen(play, e) ? gim.closedBounce : e.def.bounce;
    out.push({ id: e.uid, kind: 'enemy', x: e.x, y: e.y, base: e.z, height: e.def.height, shape: e.def.shape, bounce, vx: e.vx, vy: e.vy, knock });
  }
  // The body stays as the wall after it is beaten, so the ball cannot roll off the edge.
  for (const e of play.enemies) if (e.coil) coilObstacles(play, e, e.coil, out);
  for (const f of play.flags) {
    if (f.raised && f.solid) out.push({ id: f.uid, kind: 'flag', x: f.x, y: f.y, base: f.z, height: f.def.height, shape: f.def.shape, bounce: f.def.bounce });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shots

export function newMotion(play: PlayState, s: ShotState): void {
  s.frozen = play.frozen;
  s.iceRoll = ballIceRoll(play);
  play.shot = s;
  play.motion++;
  play.grabbed = [];
}

/** A resting ball starts moving because something hit it (not a shot; costs nothing). */
export function ensureBallMoving(play: PlayState): ShotState {
  if (play.shot) return play.shot;
  newMotion(play, startBody(play.tuning, play.ball, { vx: 0, vy: 0, vz: 0 }));
  play.knocked = true;
  play.log.push({ kind: 'knocked' });
  return play.shot!;
}

// ---------------------------------------------------------------------------
// The ball

/** Shots back for a damaging hit, never above the shot allowance. */
export function gainShots(play: PlayState, n: number): void {
  const before = play.shots;
  play.shots = Math.min(play.stats.get('maxShots'), play.shots + n);
  if (play.shots > before) play.log.push({ kind: 'bonusShot' });
}

/**
 * The ball takes damage. Owner, 2026-11-14: then it is immune for half a
 * second. `attacker` is the enemy that did it (its contact, its attack or its
 * seed), for the Guard family and Mirror Plate.
 */
export function damageBall(play: PlayState, amount: number, cause: Extract<PlayEvent, { kind: 'damage' }>['cause'], attacker?: EnemyState): void {
  if (amount <= 0 || play.status !== 'playing' || play.clock < play.immuneUntil) return;
  // Storm Cloak, Cork Plate: some kinds of damage cannot hurt the ball at all.
  if (gearFx(play, 'immune').some((fx) => (fx.causes as readonly string[]).includes(cause))) {
    play.log.push({ kind: 'resisted', item: gearWith(play, 'immune'), cause });
    return;
  }
  if ((cause === 'sunk' || cause === 'out') && gearFx(play, 'safeFalls').length) {
    play.log.push({ kind: 'resisted', item: gearWith(play, 'safeFalls'), cause });
    return;
  }
  play.immuneUntil = play.clock + steps(RULES.damageImmunity);
  // Guard family and Mirror Plate: the enemy that did it is hurt back (even if the Lining then ignores the damage).
  if (attacker && !attacker.defeated) {
    let back = 0;
    let stun = false;
    for (const fx of gearFx(play, 'thorns')) {
      back += fx.damage;
      stun ||= fx.stun;
    }
    if (cause === 'seed' && gearFx(play, 'mirror').length) back += amount;
    if (back > 0) {
      play.log.push({ kind: 'thorns', enemy: attacker.uid, damage: back });
      hurtEnemy(play, attacker, back);
      if (stun && !attacker.defeated) applyEnemyStatus(play, attacker, 'stunned');
    }
  }
  if (shieldsLeft(play) > 0) {
    play.shieldsUsed++;
    play.log.push({ kind: 'shielded', item: gearWith(play, 'ignoreDamage') });
    return;
  }
  play.health = Math.max(0, play.health - amount);
  play.log.push({ kind: 'damage', amount, cause });
  // Milestone 8: an enemy with an element (or a contact status, the Bristlecrawler's poison) passes it on.
  if (attacker && play.health > 0) {
    if (attacker.element) applyBallStatus(play, ELEMENT_RULES[attacker.element].contactStatus);
    if (attacker.def.contactStatus) applyBallStatus(play, attacker.def.contactStatus);
  }
  const phoenix = gearFx(play, 'phoenix')[0];
  if (play.health <= 0 && phoenix) {
    // Phoenix Plate: stay alive, and the plate crumbles.
    const item = gearWith(play, 'phoenix');
    unequipItem(play, item);
    play.health = Math.min(play.stats.get('maxHealth'), phoenix.health);
    play.log.push({ kind: 'phoenix', item, health: play.health });
    return;
  }
  if (play.health <= 0) {
    play.status = 'lost';
    play.lostBy = 'health';
    play.shot = null;
    play.log.push({ kind: 'lost' });
  }
}

// ---------------------------------------------------------------------------
// Contact: the ball touching things

/** The rules for a kind of obstacle are missing. The type check catches this first: every kind must have a case. */
export function unknownObstacle(o: never): never {
  throw new Error(`No contact rule for obstacle kind "${(o as Obstacle).kind}".`);
}

export function onBallContact(play: PlayState, o: Obstacle, s: ShotState): ContactResult {
  const plain: ContactResult = (o.knock ?? 0) > 0 ? 'knock' : 'bounce';
  switch (o.kind) {
    case 'flag':
      if (s.burnSteps > 0) return 'passFree';
      return poleContact(play, s);
    case 'coil': {
      // Round 4: the centipede's body. Only an unarmoured segment can be hurt.
      const boss = play.enemies.find((x) => x.coil && !x.defeated);
      if (!boss?.coil) return 'bounce';
      const soft = coilSoft(boss.coil, o.segment);
      const before = boss.health;
      const res = hitEnemy(play, boss, s, soft ? 'weak' : 'armour');
      if (soft && boss.health < before && !boss.defeated) scab(play, boss, o.segment);
      return res;
    }
    case 'quill':
      return hitQuill(play);
    case 'enemy': {
      const e = enemyByUid(play, o.id);
      return e ? hitEnemy(play, e, s, e.coil ? 'head' : undefined) : plain;
    }
    case 'breakable': {
      const b = play.breakables.find((x) => x.uid === o.id);
      return b ? hitBreakable(play, b, s) : plain;
    }
    case 'mover': {
      // Owner, 2026-11-21: a closed gate is sharp on top. Clearing it is the risk: touch it in the air and it hurts.
      const m = play.movers.find((x) => x.uid === o.id);
      if (m?.def.spikedTop && !m.open && !s.ball.grounded) {
        play.log.push({ kind: 'gateSpikes' });
        damageBall(play, RULES.spikeDamage, 'spikes');
      }
      return plain;
    }
    case 'blocker':
      return plain;
    default:
      return unknownObstacle(o);
  }
}

/** A flag pole: a fast ball pushes past it, a slow one bounces off. */
export function poleContact(play: PlayState, s: ShotState): ContactResult {
  return Math.hypot(s.ball.vx, s.ball.vy) >= play.tuning.poleThroughSpeed ? 'passPole' : 'bounce';
}

/**
 * The hit's own damage and element: the Tornado deals its own number; Burner
 * hits are fire; otherwise the weapon's element, if it has one (Milestone 6).
 */
function hitStats(play: PlayState, s: ShotState): { base: number; element: AbilityDef['element'] } {
  // Round 3: with two weapons, the first one's element, else the second's.
  const weapon = [play.gear.weapon, play.gear2.weapon].map((id) => (id ? (GEAR.get(id)?.element ?? null) : null)).find((x) => x) ?? null;
  if (s.hover) {
    const fx = ABILITIES.get('tornado')!.effect;
    return { base: fx.kind === 'tornado' ? fx.damage : 1, element: weapon };
  }
  // Owner default (sheet section 3): an active ability's element wins over the weapon's.
  const aura = play.aura ? (ABILITIES.get(play.aura.kind)?.element ?? null) : null;
  const burning = s.burnSteps > 0 ? (ABILITIES.get('burner')?.element ?? null) : null;
  return { base: play.stats.get('hitDamage'), element: burning ?? aura ?? weapon };
}

/** The ball hits an enemy (FEATURES.md section 2). Returns what the ball does next. */
export function hitEnemy(play: PlayState, e: EnemyState, s: ShotState, part?: 'weak' | 'armour' | 'head'): ContactResult {
  if (e.defeated) return part ? 'bounce' : 'pass';
  // Owner, 2026-11-14: the ball only damages an enemy during the player's own action (a shot).
  // A ball that was knocked while standing still does no damage and sets off no hit trigger.
  let counted = !play.knocked && play.clock - e.lastHitClock >= steps(RULES.hitCooldown);
  // Round 4: the centipede's armoured segments block every hit (a clank).
  if (counted && part === 'armour') {
    counted = false;
    e.lastHitClock = play.clock;
    play.log.push({ kind: 'hit', enemy: e.uid, damage: 0, blocked: true });
  }
  // Milestone 7: a boss takes only so many hits per shot.
  const bossDef = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss) : undefined;
  // Gloamhorn (Milestone 8): its closed shell blocks every hit.
  const gim = bossDef?.gimmick ?? null;
  if (counted && gim?.kind === 'shell' && play.shotNumber > e.shellOpenShot) {
    counted = false;
    e.lastHitClock = play.clock;
    play.log.push({ kind: 'hit', enemy: e.uid, damage: 0, blocked: true });
  }
  if (counted && bossDef) {
    if (e.hitShot !== play.shotNumber) {
      e.hitShot = play.shotNumber;
      e.hitsInShot = 0;
    }
    const limit = gim?.kind === 'shell' ? gim.openHits : bossDef.hitsPerShot;
    if (e.hitsInShot >= limit) counted = false;
    else e.hitsInShot++;
  }
  // The Brood Queen (Milestone 8): her sides bite a ball that runs into them.
  if (gim?.kind === 'crown' && s.ball.grounded && !e.defeated) damageBall(play, gim.biteDamage, 'bite', e);
  if (counted) {
    e.lastHitClock = play.clock;
    const { base: plain, element } = hitStats(play, s);
    const wedge = wedgeOf(s.ball.x, s.ball.y, e.x, e.y, e.fx, e.fy);
    // Gong Knob: extra damage against a stunned enemy (part of step 1, hit damage).
    const base = plain + (hasStatus(e.statuses, 'stunned') ? gearFx(play, 'stunnedBonus').reduce((n, fx) => n + fx.damage, 0) : 0);
    const res = computeHit(
      {
        base,
        element,
        fromAbove: !s.ball.grounded,
        fromBehind: wedge === 'behind',
        fromFront: wedge === 'front',
      },
      { weakTo: e.weakTo, resists: e.resists, weakSpots: e.weakSpots, guardedSides: e.guardedSides, shieldUp: e.shield && e.shieldMotion !== play.motion },
    );
    if (res.shieldUsed) e.shieldMotion = play.motion;
    // Stinkpuff (Milestone 8): hit, it puffs at once, unless the ball came down on its back.
    if (e.def.behaviour.kind === 'pulse' && s.ball.grounded) puff(play, e, e.def.behaviour.hitRadius);
    // Echo Shell: the first hit each shot counts twice.
    // Owner, 2026-11-17: one success roll, on the first hit each shot.
    let echo = false;
    if (res.damage > 0 && gearFx(play, 'echo').length > 0 && play.echoShot !== play.shotNumber) {
      play.echoShot = play.shotNumber;
      echo = successRoll(play, e, 'echo', gearWith(play, 'echo'));
      if (echo) play.log.push({ kind: 'echo' });
    }
    let damage = res.damage * (echo ? 2 : 1);
    // Round 4: the centipede's head is its weak spot: a hit on it does double.
    if (part === 'head' && bossDef?.gimmick?.kind === 'coil') damage *= bossDef.gimmick.head.damageMul;
    // Chilled (Milestone 8): the next hit that does damage does double, and ends the chill.
    const chill = damage > 0 ? e.statuses.find((st) => STATUSES.get(st.id)?.nextHitDouble) : undefined;
    if (chill) {
      damage *= 2;
      endEnemyStatus(play, e, chill.id);
    }
    e.health = Math.max(0, e.health - damage);
    play.log.push({ kind: 'hit', enemy: e.uid, damage, blocked: res.blocked });
    // Owner, 2026-11-15: every hit that does damage gives a shot back, up to the shot allowance.
    if (damage > 0) gainShots(play, RULES.shotsPerHit * (echo ? 2 : 1));
    if (damage > 0) weaponEffects(play, e, s);
    // Owner, 2026-11-18 (question 9): the Burner burns what it hits for 1 turn, with no success roll.
    if (damage > 0 && s.burnSteps > 0 && e.health > 0) applyEnemyStatus(play, e, 'burning', BURNER_BURN_TURNS);
    if (damage > 0) abilityHitEffects(play, e);
    if (e.health <= 0) defeat(play, e);
    else if (!e.defeated) {
      bossPhaseCheck(play, e);
      respond(play, e, 'hit');
    }
  }
  if (e.defeated && part) return 'bounce';
  if (e.defeated) {
    // Wrecking Shell: defeats never slow the ball.
    if (gearFx(play, 'rollThrough').length) return 'passFree';
    const burn = ABILITIES.get('burner')!.effect;
    const passTier = burn.kind === 'burn' ? burn.passTier : 1;
    return s.burnSteps > 0 && e.def.tier <= passTier ? 'passFree' : 'pass';
  }
  if (e.def.contact === 'survives') {
    damageBall(play, e.stats.get('attackDamage'), 'enemy', e);
    return e.def.behaviour.kind === 'patrol' ? 'knock' : 'bounce';
  }
  // Trapjaw (Milestone 8): its front bites a ball that runs into it, unless the ball comes down from above.
  if (e.def.contact === 'front' && s.ball.grounded && wedgeOf(s.ball.x, s.ball.y, e.x, e.y, e.fx, e.fy) === 'front') damageBall(play, e.stats.get('attackDamage'), 'bite', e);
  return 'bounce';
}

/** What the active ability does to an enemy it hits (Milestone 8: Frost chills). Filled in with the new abilities. */
function abilityHitEffects(play: PlayState, e: EnemyState): void {
  if (play.aura?.kind !== 'frost' || e.health <= 0) return;
  const fx = ABILITIES.get('frost')!.effect;
  if (fx.kind === 'frost') applyEnemyStatus(play, e, 'chilled', fx.chillTurns);
}

/** What the weapon does on a damaging hit (Milestone 6), before the enemy is checked for defeat. */
function weaponEffects(play: PlayState, e: EnemyState, s: ShotState): void {
  const alive = e.health > 0;
  // Owner, 2026-11-17: each special effect works only on a successful roll (Milestone 7 sheet section 4b).
  for (const { fx, item } of gearFxItems(play, 'burn')) if (alive && successRoll(play, e, 'burn', item)) applyEnemyStatus(play, e, 'burning', fx.turns);
  // Round 3 (owner, 2026-11-22): the Needle family.
  for (const { fx, item } of gearFxItems(play, 'poison')) if (alive && successRoll(play, e, 'poison', item)) applyEnemyStatus(play, e, 'poisoned', fx.turns);
  // Round 3: two stun weapons each spin; the first success stuns.
  for (const { item } of gearFxItems(play, 'stun')) {
    if (!alive || !successRoll(play, e, 'stun', item)) continue;
    applyEnemyStatus(play, e, 'stunned');
    break;
  }
  for (const { fx, item } of gearFxItems(play, 'leech')) {
    if (play.leechShot === play.shotNumber) break;
    play.leechShot = play.shotNumber;
    if (!successRoll(play, e, 'heal', item)) break;
    const before = play.health;
    play.health = Math.min(play.stats.get('maxHealth'), play.health + fx.heal);
    if (play.health > before) play.log.push({ kind: 'healed', amount: play.health - before, item: gearWith(play, 'leech') });
  }
  for (const { fx, item } of gearFxItems(play, 'chainZap')) {
    if (!successRoll(play, e, 'zap', item)) continue;
    let best: EnemyState | null = null;
    let bestD = fx.range;
    for (const o of play.enemies) {
      if (o === e || o.defeated || hidden(o)) continue;
      const d = Math.hypot(o.x - e.x, o.y - e.y);
      if (d <= bestD) {
        best = o;
        bestD = d;
      }
    }
    if (best) {
      play.log.push({ kind: 'chainZap', enemy: best.uid });
      hurtEnemy(play, best, fx.damage);
    }
  }
  for (const { fx, item } of gearFxItems(play, 'knockBack')) {
    // Patrollers keep to their path, and a Mole underground cannot be moved.
    if (!alive || e.def.behaviour.kind === 'patrol' || !standing(e)) continue;
    if (!successRoll(play, e, 'knock', item)) continue;
    const b = s.ball;
    const dx = e.x - b.x;
    const dy = e.y - b.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-6) continue;
    const speed = rollSpeedFor(play.tuning, fx.distance);
    launchEnemy(play, e, (dx / d) * speed, (dy / d) * speed);
  }
}

function hitBreakable(play: PlayState, b: BreakableState, s: ShotState): ContactResult {
  if (b.broken) return 'pass';
  if (b.def.breakBy !== 'hit') return 'bounce';
  if (play.clock - b.lastHitClock >= steps(RULES.hitCooldown)) {
    b.lastHitClock = play.clock;
    const { base, element } = hitStats(play, s);
    const res = computeHit({ base, element, fromAbove: false, fromBehind: false }, { weakTo: [], resists: [], weakSpots: [], guardedSides: [], shieldUp: false });
    b.health = Math.max(0, b.health - res.damage);
    if (b.health <= 0) breakIt(play, b);
    else play.log.push({ kind: 'crateHit', uid: b.uid });
  }
  return b.broken ? 'pass' : 'bounce';
}

export function breakIt(play: PlayState, b: BreakableState): void {
  b.broken = true;
  for (const id of b.drops) dropPickup(play, id, b.x, b.y, `${b.uid}:${id}`);
  const wild = b.def.wildChance > 0 && play.rng.chance(b.def.wildChance * play.stats.get('dropLuck'));
  if (wild) dropPickup(play, 'wild', b.x, b.y, `${b.uid}:wild`);
  // Owner, 2026-11-17: rare blue stars and acorns.
  const luck = play.stats.get('dropLuck');
  if (b.def.blueStarChance > 0 && play.rng.chance(b.def.blueStarChance * luck)) dropPickup(play, 'blue-star', b.x, b.y, `${b.uid}:blue`);
  if (b.def.acornChance > 0 && play.rng.chance(b.def.acornChance * luck)) {
    const w = acornWeights(play.rarityWeights);
    dropPickup(play, ACORN_LIST[play.rng.weighted(w)]!.id, b.x, b.y, `${b.uid}:acorn`);
  }
  play.log.push({ kind: 'break', uid: b.uid, wild });
  play.world.obstacles = obstaclesOf(play);
}

/**
 * An enemy is defeated (owner, 2026-11-14): its star counts at once, a flag
 * pole goes up where it stood with the star shown above it, and an ability
 * carrier gives its ability.
 */
export function defeat(play: PlayState, e: EnemyState): void {
  e.defeated = true;
  e.body = null;
  e.activated = false;
  e.lobTarget = null;
  e.slamMark = null;
  play.log.push({ kind: 'defeat', enemy: e.uid, stars: e.stars });
  addStars(play, e.stars, e.x, e.y);
  traitsOnDefeat(play, e);
  // Golden Tooth: extra stars in the wallet only.
  for (const fx of gearFx(play, 'starPerDefeat')) play.wallet += fx.stars;
  // Sunfire Crown: a burning enemy bursts when defeated.
  if (hasStatus(e.statuses, 'burning')) {
    for (const fx of gearFx(play, 'burst')) {
      play.log.push({ kind: 'burst', enemy: e.uid });
      for (const o of play.enemies) if (o !== e && !o.defeated && !hidden(o) && Math.hypot(o.x - e.x, o.y - e.y) <= fx.radius) hurtEnemy(play, o, fx.damage);
    }
  }
  if (e.def.behaviour.kind === 'boss') bossDefeated(play, e);
  // Owner, 2026-11-17: a boss's minions leave no flag pole (and neither does the boss).
  const boss = bossDefOf(play, e);
  if (e.def.behaviour.kind === 'boss' || (e.minion && !(boss?.minionsLeaveFlag ?? false))) {
    if (e.def.grantsAbility) giveAbility(play, e.def.grantsAbility, false);
    play.world.obstacles = obstaclesOf(play);
    return;
  }
  play.flags.push({
    uid: `flag:${e.uid}`,
    def: FLAG_DEF,
    x: e.x,
    y: e.y,
    z: heightAt(play.course, e.x, e.y),
    tx: Math.floor(e.x),
    ty: Math.floor(e.y),
    raised: true,
    solid: false,
  });
  if (e.def.grantsAbility) giveAbility(play, e.def.grantsAbility, false);
  play.world.obstacles = obstaclesOf(play);
}

// ---------------------------------------------------------------------------
// Traits, rank and carried gear on defeat (Milestone 8 sheet sections 4 and 5)

/** An enemy (spikes) or a rolling ball takes damage outside a normal hit. */
export function hurtEnemy(play: PlayState, e: EnemyState, amount: number): void {
  if (e.defeated || amount <= 0) return;
  e.health = Math.max(0, e.health - amount);
  play.log.push({ kind: 'hit', enemy: e.uid, damage: amount, blocked: false });
  if (e.health <= 0) defeat(play, e);
  else bossPhaseCheck(play, e);
}
