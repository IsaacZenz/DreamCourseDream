/**
 * Course rules: what the ball picks up and holds. Gear and its effects, the
 * success wheels, pickups and dropped items, food, stars, and being given an
 * ability.
 */
import { ABILITIES, ABILITY_IDS } from '../../content/abilities.ts';
import { ACORNS, FOOD, FOODS } from '../../content/consumables.ts';
import { GEAR, type GearEffect } from '../../content/gear.ts';
import { OBJECTS } from '../../content/objects.ts';
import { RULES } from '../../content/rules.ts';
import { UPGRADES } from '../../content/run.ts';
import { SURFACES } from '../../content/surfaces.ts';
import { tileAt } from '../course.ts';
import { heldItems, pickUp, sourceId, takeOut } from '../pockets.ts';
import { ballNow, type EnemyState, heightAt, isBoss, type PlayState, type RollEffect, steps } from './state.ts';

// ---------------------------------------------------------------------------
// Gear (Milestone 6)

/** The effects of a kind from the gear the ball holds. */
export function gearFx<K extends GearEffect['kind']>(play: PlayState, kind: K): Extract<GearEffect, { kind: K }>[] {
  return gearFxItems(play, kind).map((x) => x.fx);
}

/** Round 3: each effect of this kind with the item that has it (both pockets), so two weapons each spin their own wheel. */
export function gearFxItems<K extends GearEffect['kind']>(play: PlayState, kind: K): { fx: Extract<GearEffect, { kind: K }>; item: string }[] {
  const out: { fx: Extract<GearEffect, { kind: K }>; item: string }[] = [];
  for (const h of heldItems(play.gear, play.gear2)) {
    for (const fx of GEAR.get(h.id)?.effects ?? []) if (fx.kind === kind) out.push({ fx: fx as Extract<GearEffect, { kind: K }>, item: h.id });
  }
  return out;
}

/** The item held that has an effect of this kind (for messages). */
export function gearWith(play: PlayState, kind: GearEffect['kind']): string {
  return gearFxItems(play, kind)[0]?.item ?? '';
}

/**
 * Change what is held (round 3: both pockets), with the gear modifiers taken
 * off before and put back after. Health and shots stay inside the new limits.
 */
function changeGear(play: PlayState, change: () => void): void {
  for (const h of heldItems(play.gear, play.gear2)) play.stats.removeSource({ kind: 'gear', id: sourceId(h.id, h.pocket) });
  change();
  for (const h of heldItems(play.gear, play.gear2)) {
    for (const m of GEAR.get(h.id)?.modifiers ?? []) play.stats.add({ ...m, source: { kind: 'gear', id: sourceId(h.id, h.pocket) }, duration: { kind: 'equipped' } });
  }
  play.health = Math.min(play.health, play.stats.get('maxHealth'));
  play.shots = Math.min(play.shots, play.stats.get('maxShots'));
}

/** Take one item off (the Phoenix Plate crumbling): the pocket that holds it. */
export function unequipItem(play: PlayState, id: string): void {
  const c = GEAR.get(id)!.category;
  changeGear(play, () => void takeOut(play.gear, play.gear2, c, play.gear[c] === id ? 1 : 2));
}

/**
 * Put an item on, as a course pickup: a free pocket, or (round 3) replacing
 * the lower rarity of two. Returns the id it replaced, or null.
 */
export function equipGear(play: PlayState, id: string): string | null {
  if (!GEAR.get(id)) return null;
  let old: string | null = null;
  changeGear(play, () => (old = pickUp(play.gear, play.gear2, play.pockets, id)));
  return old;
}

/** How many damages the held armour still ignores on this course. */
export function shieldsLeft(play: PlayState): number {
  return Math.max(0, gearFx(play, 'ignoreDamage').reduce((n, fx) => n + fx.count, 0) - play.shieldsUsed);
}

/** Rolling over a gear item swaps it in; the old item drops on the same spot, briefly locked (sheet section 5.1). */
export function collectGear(play: PlayState): void {
  const b = ballNow(play);
  const r = play.tuning.ballRadius;
  for (const it of play.gearItems) {
    if (it.taken || play.clock < it.lockUntil) continue;
    if (Math.hypot(b.x - it.x, b.y - it.y, b.z + r - (it.z + r)) > RULES.touchReach) continue;
    it.taken = true;
    const dropped = equipGear(play, it.item);
    if (dropped) {
      const n = play.gearItems.length;
      play.gearItems.push({ uid: `gear-drop:${n}`, item: dropped, x: it.x, y: it.y, z: it.z, taken: false, lockUntil: play.clock + steps(RULES.gearRelock) });
    }
    play.log.push({ kind: 'gearEquipped', item: it.item, dropped });
    return;
  }
}

// ---------------------------------------------------------------------------
// Contact: the ball touching things

/**
 * How a success roll on this enemy would go: filled slices and wheel size
 * (owner, 2026-11-17; Milestone 7 sheet section 4b). Filled = the weapon's
 * slices + every-wheel slices (Knack, Spinners) + boss-wheel slices on a boss
 * + acorns this course + Hot Streak this shot, at most the wheel's size.
 */
export function wheelFor(play: PlayState, e: EnemyState, weaponId?: string): { filled: number; size: number } {
  // Round 3: each weapon spins its own wheel with its own slices.
  const wid = weaponId ?? play.gear.weapon;
  const weapon = wid ? GEAR.get(wid) : undefined;
  const boss = isBoss(e);
  const bossSize = Math.min(RULES.bossWheelSlices, ...gearFx(play, 'bossWheel').map((fx) => fx.slices));
  const size = boss ? bossSize : RULES.wheelSlices;
  const streak = play.streakShot === play.shotNumber ? play.streak : 0;
  const filled = (weapon?.slices ?? 0) + play.stats.get('rollSlices') + (boss ? play.stats.get('bossSlices') : 0) + play.acornSlices + streak;
  return { filled: Math.max(0, Math.min(size, filled)), size };
}

/** Spin the wheel for one weapon effect. Fortune's Mail spins a failed roll again; Hot Streak Charm adds a slice per success this shot. */
export function successRoll(play: PlayState, e: EnemyState, effect: RollEffect, weaponId?: string): boolean {
  const spin = (respun: boolean): boolean => {
    const { filled, size } = wheelFor(play, e, weaponId);
    const success = play.rng.int(0, size - 1) < filled;
    play.log.push({ kind: 'roll', enemy: e.uid, effect, filled, size, success, respun });
    return success;
  };
  let ok = spin(false);
  const respins = gearFx(play, 'respin').reduce((n, fx) => n + fx.count, 0);
  if (!ok && play.respinsUsed < respins) {
    play.respinsUsed++;
    ok = spin(true);
  }
  if (ok && gearFx(play, 'hotStreak').length) {
    if (play.streakShot !== play.shotNumber) {
      play.streakShot = play.shotNumber;
      play.streak = 0;
    }
    play.streak++;
  }
  return ok;
}

/** Dropped pickups land a little way off, on ground that can hold the ball. */
export function dropPickup(play: PlayState, id: string, fromX: number, fromY: number, key: string): void {
  const def = OBJECTS.get(id);
  if (def?.kind !== 'pickup') return;
  let x = fromX;
  let y = fromY;
  for (let tries = 0; tries < 12; tries++) {
    const a = play.rng.float(0, Math.PI * 2);
    const d = play.rng.float(RULES.starDropMin, RULES.starDropMax);
    const cx = fromX + Math.cos(a) * d;
    const cy = fromY + Math.sin(a) * d;
    const t = tileAt(play.course, Math.floor(cx), Math.floor(cy));
    if (t && SURFACES.get(t.surface)?.canHoldBall) {
      x = cx;
      y = cy;
      break;
    }
  }
  const n = play.pickups.filter((p) => p.uid.startsWith(`drop:${key}`)).length;
  play.pickups.push({ uid: `drop:${key}:${n}`, def, x, y, z: heightAt(play.course, x, y), taken: false });
}

// ---------------------------------------------------------------------------
// Traits, rank and carried gear on defeat (Milestone 8 sheet sections 4 and 5)

/**
 * Food eaten on the course (round 2a; owner, 2026-11-21): it works at once for
 * the rest of this course, which counts as its first. What lasts longer is
 * kept by the run afterwards (play.foods). Garlic's countdown raise is done by
 * the run.
 */
function eatFoodNow(play: PlayState, id: string, auto: boolean): void {
  const f = FOODS.get(id);
  if (!f) return;
  if (f.kind === 'acorn') {
    const a = ACORNS.get(id);
    if (a) {
      play.acornSlices += a.slices;
      play.log.push({ kind: 'acorn', item: a.id, slices: a.slices });
    }
  } else if (f.kind === 'heal') {
    play.health = Math.min(play.stats.get('maxHealth'), play.health + FOOD.appleHeal);
  } else if (f.kind === 'stat') {
    const u = UPGRADES.get(id);
    if (u) {
      play.stats.add({ stat: u.stat, op: u.op, amount: u.amount, source: { kind: 'run', id: `food-now:${id}:${play.foods.length}` }, duration: { kind: 'run' } });
      play.health = Math.min(play.stats.get('maxHealth'), play.health + u.heal);
    }
  }
  play.foods.push({ id, eaten: true });
  play.log.push({ kind: 'foodEaten', item: id, auto });
}

/** The player's answer for the oldest food waiting: eat it now, or put it in the bag. */
export function decideFood(play: PlayState, eatIt: boolean): void {
  const id = play.foodPending.shift();
  if (!id) return;
  if (eatIt || play.bagRoom <= 0) eatFoodNow(play, id, !eatIt);
  else {
    play.bagRoom--;
    play.foods.push({ id, eaten: false });
    play.log.push({ kind: 'foodStashed', item: id });
  }
}

/** Food still waiting for an answer when the course ends goes in the bag if it fits, otherwise it is eaten. */
export function settleFood(play: PlayState): void {
  while (play.foodPending.length) decideFood(play, false);
}

/** Stars to the meter and the wallet. Crown of Plenty doubles the wallet's share, except for a raised flag (its star was already counted once). */
export function addStars(play: PlayState, n: number, x: number, y: number, fromFlag = false): void {
  const wallet = !fromFlag && gearFx(play, 'walletDouble').length ? 2 : 1;
  for (let i = 0; i < n; i++) {
    play.wallet += wallet;
    play.meter++;
    play.log.push({ kind: 'star', x, y });
  }
  if (!play.exitOpen && !play.bossExit && play.meter >= play.quota) {
    play.exitOpen = true;
    play.log.push({ kind: 'exitOpen' });
  }
}

// ---------------------------------------------------------------------------
// Pickups

export function collectPickups(play: PlayState): void {
  const b = ballNow(play);
  const r = play.tuning.ballRadius;
  for (const p of play.pickups) {
    if (p.taken) continue;
    const reach = p.def.usesStarReach ? play.stats.get('starReach') : RULES.touchReach;
    if (Math.hypot(b.x - p.x, b.y - p.y, b.z + r - (p.z + r)) > reach) continue;
    if (p.def.effect === 'heart') {
      // Left on the ground when health is full, so it is not wasted.
      if (play.health >= play.stats.get('maxHealth')) continue;
      play.health++;
      play.log.push({ kind: 'heart' });
    } else if (p.def.effect === 'shotOrb') {
      if (play.shots >= play.stats.get('maxShots')) continue;
      play.shots++;
      play.log.push({ kind: 'shotOrb' });
    } else if (p.def.effect === 'blueStar') {
      play.blueStars++;
      play.log.push({ kind: 'blueStar', x: p.x, y: p.y });
    } else if (p.def.effect === 'acorn') {
      // Owner, 2026-11-21: picked-up food asks "eat now or stash it?"; with the bag full it is eaten at once.
      if (play.bagRoom - play.foodPending.length <= 0) eatFoodNow(play, p.def.id, true);
      else {
        play.foodPending.push(p.def.id);
        play.log.push({ kind: 'foodFound', item: p.def.id });
      }
    } else if (p.def.effect === 'wild') {
      // Owner, 2026-11-14: a random ability, never the one already held.
      const options = ABILITY_IDS.filter((id) => id !== play.ability);
      giveAbility(play, play.rng.pick(options), true);
    } else {
      addStars(play, 1, p.x, p.y);
    }
    p.taken = true;
  }
}

// ---------------------------------------------------------------------------
// Abilities

export function giveAbility(play: PlayState, id: string, wild: boolean): void {
  if (!ABILITIES.has(id)) return;
  play.ability = id;
  play.log.push({ kind: 'abilityGained', ability: id, wild });
}
