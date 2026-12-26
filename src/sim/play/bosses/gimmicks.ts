/**
 * Course rules: what makes each boss's gimmick special. One entry per
 * BossGimmick kind in src/content/bosses.ts; a boss with no gimmick has none.
 * What all bosses share is in index.ts.
 *
 * Adding a kind to `BossGimmick` without an entry here is a type error.
 * As in ../behaviours.ts, write handlers in the table, not as references to imports.
 */
import { type BossDef, BOSSES, type BossGimmick, type BossPhase } from '../../../content/bosses.ts';
import type { ShotState } from '../../ball.ts';
import { damageBall } from '../combat.ts';
import { type EnemyState, type PlayState, shellIsOpen } from '../state.ts';
import { coilAction, coilPhase, moveCoil, newCoil } from './coil.ts';

type Gimmick = NonNullable<BossGimmick>;
type Kind = Gimmick['kind'];

/** A boss entry whose gimmick is known to be of kind K, so its handler can read that kind's numbers. */
type BossWith<K extends Kind> = BossDef & { readonly gimmick: Extract<Gimmick, { kind: K }> };

/** Where a ball hit the centipede: a soft segment, an armoured one, or its head. */
export type HitPart = 'weak' | 'armour' | 'head';

export interface GimmickRules<K extends Kind = Kind> {
  /** The boss is being put on the course. */
  create?(play: PlayState, e: EnemyState, boss: BossWith<K>): void;
  /** Its action on an enemy turn, in place of the usual slams, charges and summons. */
  act?(play: PlayState, e: EnemyState, boss: BossWith<K>, phase: BossPhase): void;
  /** Every world step while not defeated. */
  move?(play: PlayState, e: EnemyState): void;
  /** It has just crossed into a new phase. */
  onPhase?(play: PlayState, e: EnemyState, boss: BossWith<K>): void;
  /** It was rolling (a charge) and has stopped. */
  onRollEnd?(play: PlayState, e: EnemyState): void;
  /** True if this hit does nothing at all (a clank). */
  blocksHit?(play: PlayState, e: EnemyState): boolean;
  /** The ball touched it, whether or not the hit counts. */
  onHit?(play: PlayState, e: EnemyState, s: ShotState, boss: BossWith<K>): void;
  /** Hits that count per shot, in place of the boss's own `hitsPerShot`. */
  hitsPerShot?(boss: BossWith<K>): number;
  /** The hit's damage is multiplied by this. */
  damageMul?(boss: BossWith<K>, part: HitPart | undefined): number;
  /** Fraction of speed the ball keeps when it bounces off, in place of the enemy's own `bounce`. */
  bounce?(play: PlayState, e: EnemyState, boss: BossWith<K>): number;
}

export const GIMMICKS: { readonly [K in Kind]: GimmickRules<K> } = {
  /** Gloamhorn (Milestone 8): its closed shell blocks every hit. After a charge it opens for the player's next shot. */
  shell: {
    blocksHit: (play, e) => play.shotNumber > e.shellOpenShot,
    hitsPerShot: (boss) => boss.gimmick.openHits,
    bounce: (play, e, boss) => (shellIsOpen(play, e) ? e.def.bounce : boss.gimmick.closedBounce),
    onRollEnd(play, e) {
      e.shellOpenShot = play.shotNumber + 1;
      play.log.push({ kind: 'shellOpen', enemy: e.uid });
    },
  },

  /** The Brood Queen (Milestone 8): her sides bite a ball that runs into them. */
  crown: {
    onHit(play, e, s, boss) {
      if (s.ball.grounded && !e.defeated) damageBall(play, boss.gimmick.biteDamage, 'bite', e);
    },
  },

  /** The centipede (round 4): its body runs round the arena edge. The rules are in coil.ts. */
  coil: {
    create(play, e, boss) {
      e.coil = newCoil(play, boss, boss.gimmick);
    },
    act(play, e, boss, phase) {
      if (e.coil) coilAction(play, e, e.coil, boss, boss.gimmick, phase);
    },
    move(play, e) {
      if (e.coil) moveCoil(play, e, e.coil);
    },
    onPhase(play, e, boss) {
      if (e.coil) coilPhase(play, e, e.coil, boss, boss.gimmick);
    },
    // Its head is its weak spot: a hit on it does double.
    damageMul: (boss, part) => (part === 'head' ? boss.gimmick.head.damageMul : 1),
  },
};

/**
 * This boss's gimmick rules and its entry in bosses.ts, or null (not a boss, or
 * a boss with no gimmick). The casts are safe because the rules are looked up
 * by the gimmick's own kind; the type check cannot see that link.
 */
export function gimmickOf(e: EnemyState): { readonly rules: GimmickRules; readonly boss: BossWith<Kind> } | null {
  const boss = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss) : undefined;
  if (!boss?.gimmick) return null;
  return { rules: GIMMICKS[boss.gimmick.kind] as GimmickRules, boss: boss as BossWith<Kind> };
}
