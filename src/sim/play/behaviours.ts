/**
 * Course rules: what each kind of enemy behaviour does. One entry per
 * Behaviour['kind'] in src/content/objects.ts. The code that runs a course asks
 * this table instead of checking kinds itself.
 *
 * Adding a kind to `Behaviour` without an entry here is a type error.
 * Boss gimmicks have their own table: bosses/gimmicks.ts.
 *
 * Write handlers as functions in the table, not as references to imported ones:
 * the files in this folder import each other, so an import may not be ready yet
 * while the table is being built.
 */
import { TRAIT_RULES } from '../../content/enemyMods.ts';
import type { Behaviour } from '../../content/objects.ts';
import { type ContactResult, DT, groundAt, type ShotState } from '../ball.ts';
import { gimmickOf } from './bosses/gimmicks.ts';
import { bossAction } from './bosses/index.ts';
import { launchEnemy, launchSeed, rollSpeedFor } from './enemies.ts';
import { ballNow, type EnemyState, hasStatus, placeOnPath, type PlayState, steps } from './state.ts';
import { applyBallStatus, cannotMove } from './statuses.ts';

type Kind = Behaviour['kind'];

/** An enemy whose behaviour is known to be of kind K, so its handler can read that kind's numbers. */
type EnemyOf<K extends Kind> = EnemyState & { readonly def: { readonly behaviour: Extract<Behaviour, { kind: K }> } };

export interface BehaviourRules<K extends Kind = Kind> {
  /** Takes an action on every enemy turn once activated. */
  readonly actsOnTurns: boolean;
  /** One action: on an enemy turn, or as an immediate response mid-shot. */
  act?(play: PlayState, e: EnemyOf<K>): void;
  /** The ball's hit counted; called before its damage is taken off. */
  onHit?(play: PlayState, e: EnemyOf<K>, s: ShotState): void;
  /** Every world step while not defeated, before gates and sliding blocks move. */
  move?(play: PlayState, e: EnemyOf<K>): void;
  /** What the ball does after hurting itself on an enemy that survived the hit. Default: bounce. */
  readonly survivedContact?: ContactResult;
}

export const BEHAVIOURS: { readonly [K in Kind]: BehaviourRules<K> } = {
  none: { actsOnTurns: false },

  patrol: {
    actsOnTurns: false,
    survivedContact: 'knock',
    move(play, e) {
      if (!e.path) return;
      const px = e.x;
      const py = e.y;
      if (!hasStatus(e.statuses, 'stunned') && !cannotMove(e)) e.pathDist += e.def.behaviour.speed * e.speedMul * DT;
      placeOnPath(play, e);
      e.vx = (e.x - px) / DT;
      e.vy = (e.y - py) / DT;
    },
  },

  /** Trapjaw: turns to face the ball (not while chilled). */
  face: {
    actsOnTurns: true,
    act(play, e) {
      if (cannotMove(e)) return;
      const b = ballNow(play);
      const d = Math.hypot(b.x - e.x, b.y - e.y);
      if (d < 1e-6) return;
      e.fx = (b.x - e.x) / d;
      e.fy = (b.y - e.y) / d;
      play.log.push({ kind: 'turn', enemy: e.uid });
    },
  },

  /** Stinkpuff: puffs the ring marked last turn, then marks the next one. */
  pulse: {
    actsOnTurns: true,
    act(play, e) {
      const bh = e.def.behaviour;
      if (e.slamMark) puff(play, e, e.slamMark.r);
      e.slamMark = { x: e.x, y: e.y, r: bh.radius };
      play.log.push({ kind: 'puffMark', enemy: e.uid, x: e.x, y: e.y, r: bh.radius });
    },
    // Milestone 8: hit, it puffs at once, unless the ball came down on its back.
    onHit(play, e, s) {
      if (s.ball.grounded) puff(play, e, e.def.behaviour.hitRadius);
    },
  },

  /** Lobs a seed at the spot marked last turn, then marks the ball's spot if it is in range. */
  lob: {
    actsOnTurns: true,
    act(play, e) {
      const bh = e.def.behaviour;
      if (e.lobTarget) launchSeed(play, e, e.lobTarget, bh.loftAngle, bh.seedRadius);
      const b = ballNow(play);
      if (Math.hypot(b.x - e.x, b.y - e.y) <= bh.range) {
        e.lobTarget = { x: b.x, y: b.y };
        play.log.push({ kind: 'lobMark', enemy: e.uid, x: b.x, y: b.y });
      } else e.lobTarget = null;
    },
  },

  /** Rolls itself at the ball. */
  launch: {
    actsOnTurns: true,
    act(play, e) {
      if (cannotMove(e)) {
        play.log.push({ kind: 'skip', enemy: e.uid });
        return;
      }
      const b = ballNow(play);
      const dx = b.x - e.x;
      const dy = b.y - e.y;
      const d = Math.hypot(dx, dy);
      if (d < 1e-6) return;
      const speed = Math.min(e.def.behaviour.maxSpeed, rollSpeedFor(play.tuning, d));
      e.fx = dx / d;
      e.fy = dy / d;
      launchEnemy(play, e, (dx / d) * speed, (dy / d) * speed);
      play.log.push({ kind: 'launch', enemy: e.uid });
    },
  },

  /**
   * The Mole. Popping out and burrowing again happen at their own moments in
   * the step and the turn: popMoles and burrowMoles in enemies.ts.
   */
  burrow: {
    actsOnTurns: false,
    // Owner, 2026-11-14: it waits a moment (the hill rumbles), then shoots up out of the ground.
    act(play, e) {
      if (!e.burrowed || e.popAt !== null || cannotMove(e)) return;
      e.popAt = play.clock + steps(e.traits.includes('swift') ? TRAIT_RULES.swiftPopDelay : e.def.behaviour.delay);
      play.log.push({ kind: 'rumble', enemy: e.uid });
    },
  },

  /** Phases, slams and summons are in bosses/index.ts; the gimmicks in bosses/gimmicks.ts. */
  boss: {
    actsOnTurns: true,
    act(play, e) {
      bossAction(play, e);
    },
    move(play, e) {
      gimmickOf(e)?.rules.move?.(play, e);
    },
  },
};

/**
 * The rules for this enemy's behaviour. The cast is safe because the entry is
 * looked up by the enemy's own kind; the type check cannot see that link.
 */
export function behaviourOf(e: EnemyState): BehaviourRules {
  return BEHAVIOURS[e.def.behaviour.kind] as BehaviourRules;
}

/** A Stinkpuff puffs: a ball on the ground within `r` gets its status (no damage). */
function puff(play: PlayState, e: EnemyOf<'pulse'>, r: number): void {
  e.slamMark = null;
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  const hit = !!g && b.z <= g.h + 0.3 && Math.hypot(b.x - e.x, b.y - e.y) <= r;
  play.log.push({ kind: 'puff', enemy: e.uid, x: e.x, y: e.y, r, hit });
  if (hit) applyBallStatus(play, e.def.behaviour.status);
}
