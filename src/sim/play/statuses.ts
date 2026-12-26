/** Course rules: statuses on enemies and on the ball: starting, wearing off and cancelling. */
import { STATUSES } from '../../content/statuses.ts';
import { SURFACES } from '../../content/surfaces.ts';
import { groundAt, surfaceOf } from '../ball.ts';
import { ballNow, type EnemyState, hasStatus, type PlayState } from './state.ts';

// ---------------------------------------------------------------------------
// Statuses (FEATURES.md section 12)

/** Put a status on an enemy. `turns` overrides the status's own length (the fire gear sets how long Burning lasts). */
export function applyEnemyStatus(play: PlayState, e: EnemyState, id: string, turns?: number): void {
  const def = STATUSES.get(id);
  if (!def || e.defeated) return;
  // Owner, 2026-11-18: fire and ice cancel. Putting one on a thing that has the other removes both.
  const cancelled = def.cancels.filter((c) => hasStatus(e.statuses, c));
  if (cancelled.length) {
    for (const c of cancelled) endEnemyStatus(play, e, c);
    return;
  }
  const n = turns ?? def.turns;
  const have = e.statuses.find((s) => s.id === id);
  if (have) {
    if (def.reapply === 'add') have.turnsLeft += n;
    else if (def.reapply === 'reset') have.turnsLeft = Math.max(have.turnsLeft, n);
    return;
  }
  e.statuses.push({ id, turnsLeft: n });
  // Status modifiers last until the status ends (removed by source), so a reset keeps them going too.
  for (const m of def.enemyModifiers) e.stats.add({ ...m, source: { kind: 'status', id }, duration: { kind: 'forever' } });
  play.log.push(id === 'stunned' ? { kind: 'stunned', target: e.uid } : { kind: 'status', target: e.uid, status: id });
  if (def.enemyCannotMove) {
    // A chilled patroller stops where it is; a rolling one keeps rolling until it stops.
    e.vx = 0;
    e.vy = 0;
  }
}

export function endEnemyStatus(play: PlayState, e: EnemyState, id: string): void {
  if (!hasStatus(e.statuses, id)) return;
  e.statuses = e.statuses.filter((s) => s.id !== id);
  e.stats.removeSource({ kind: 'status', id });
  play.log.push({ kind: 'statusEnd', target: e.uid, status: id });
}

/**
 * Put a status on the ball. For the ball one turn is one shot: a status
 * counts down each time a shot is taken while it is on (Milestone 8, as
 * built: Burning hurts as each of those shots is taken). One that lands
 * during a shot works at once and still counts its full turns from the next shot.
 */
export function applyBallStatus(play: PlayState, id: string, turns?: number): void {
  const def = STATUSES.get(id);
  if (!def || play.status !== 'playing') return;
  const cancelled = def.cancels.filter((c) => hasStatus(play.ballStatuses, c));
  if (cancelled.length) {
    for (const c of cancelled) endBallStatus(play, c);
    return;
  }
  const n = turns ?? def.turns;
  const have = play.ballStatuses.find((s) => s.id === id);
  if (have) {
    if (def.reapply === 'add') have.turnsLeft += n;
    else if (def.reapply === 'reset') have.turnsLeft = Math.max(have.turnsLeft, n);
    return;
  }
  play.ballStatuses.push({ id, turnsLeft: n });
  for (const m of def.ballModifiers) play.stats.add({ ...m, source: { kind: 'status', id }, duration: { kind: 'forever' } });
  if (def.ballLosesShots > 0) play.shots = Math.max(0, play.shots - def.ballLosesShots);
  if (def.ballIceRoll && play.shot) play.shot.iceRoll = true;
  play.log.push(id === 'stunned' ? { kind: 'stunned', target: 'ball' } : { kind: 'status', target: 'ball', status: id });
}

function endBallStatus(play: PlayState, id: string): void {
  if (!hasStatus(play.ballStatuses, id)) return;
  play.ballStatuses = play.ballStatuses.filter((s) => s.id !== id);
  play.stats.removeSource({ kind: 'status', id });
  if (play.shot && STATUSES.get(id)?.ballIceRoll) play.shot.iceRoll = ballIceRoll(play);
  play.log.push({ kind: 'statusEnd', target: 'ball', status: id });
}

/** The ball slides as if on ice (Chilled). */
export function ballIceRoll(play: PlayState): boolean {
  return play.ballStatuses.some((s) => STATUSES.get(s.id)?.ballIceRoll);
}

/** After a shot: end the statuses whose last turn it was. */
export function tickBallStatuses(play: PlayState): void {
  for (const st of play.ballStatuses.filter((x) => x.turnsLeft <= 0)) endBallStatus(play, st.id);
}

/** One turn passed for an enemy (an enemy turn ended). */
export function tickEnemyStatuses(e: EnemyState): void {
  for (const st of e.statuses) st.turnsLeft--;
  for (const st of e.statuses.filter((x) => x.turnsLeft <= 0)) {
    e.statuses = e.statuses.filter((x) => x !== st);
    e.stats.removeSource({ kind: 'status', id: st.id });
  }
}

/** Owner, 2026-11-18: water puts out a burning ball (rolling through it or stopping in it). */
export function waterPutsOut(play: PlayState): void {
  if (!play.ballStatuses.some((s) => STATUSES.get(s.id)?.waterEnds)) return;
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  if (!g || b.z > g.h + 0.05 || !SURFACES.get(surfaceOf({ frozen: play.frozen }, g.tile))?.sinks) return;
  for (const st of play.ballStatuses.filter((x) => STATUSES.get(x.id)?.waterEnds)) endBallStatus(play, st.id);
}

/** Cannot move: chilled (Milestone 8). Stunned is separate (it skips the whole action). */
export function cannotMove(e: EnemyState): boolean {
  return e.statuses.some((s) => STATUSES.get(s.id)?.enemyCannotMove);
}
