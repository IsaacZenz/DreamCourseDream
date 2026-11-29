/**
 * Loop guard (2026-11-29, owner report): a ball lined up between a booster and
 * a wall could be thrown back and forth until the 30-second shot limit, and was
 * then left inside the loop, so every later shot got caught again.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING, STEPS_PER_SECOND } from '../src/content/tuning';
import { parseCourse, type Course } from '../src/sim/course';
import { ballAtTile, simulateShot, type ShotCommand } from '../src/sim/ball';
import { createPlay, drainLog, runShot, takeShot } from '../src/sim/play';

const T = DEFAULT_TUNING;
const shot = (over: Partial<ShotCommand> = {}): ShotCommand => ({ angle: 0, power: 1, type: 'ground', topSpin: 0, sideSpin: 0, ...over });

/** Two rows of floor in a walled box (walls two steps high); the top row is `row`. */
function box(row: string[]): Course {
  const n = row.length + 2;
  const wall = Array(n).fill('g2').join(' ');
  const r = parseCourse({
    format: 1,
    name: 'loop',
    legend: { g: 'grass', '>': { surface: 'booster', dir: 'se' } },
    tiles: [wall, ['g2', ...row, 'g2'].join(' '), ['g2', ...row.map(() => 'g0'), 'g2'].join(' '), wall],
    start: [1, 2],
    exit: [2, 2],
    quota: 0,
  });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r.course;
}

describe('loop guard', () => {
  it('a ball bouncing between a booster and a wall is stopped as stuck long before the time limit', () => {
    const c = box(['g0', 'g0', '>0', 'g0']);
    const s = simulateShot(c, T, ballAtTile(c, 2, 1), shot());
    expect(s.outcome).toBe('stuck');
    expect(s.step).toBeLessThanOrEqual((T.loopTime + 0.1) * STEPS_PER_SECOND);
    expect(s.events.some((e) => e.kind === 'stuck')).toBe(true);
  });

  it('a ball pinned on a booster against a wall is stuck, not resting there', () => {
    const c = box(['g0', 'g0', 'g0', '>0']);
    const s = simulateShot(c, T, ballAtTile(c, 1, 1), shot({ power: 0.4 }));
    expect(s.outcome).toBe('stuck');
  });

  it('a normal booster shot is not affected', () => {
    const c = box(['g0', '>0', ...Array(20).fill('g0')]);
    const s = simulateShot(c, T, ballAtTile(c, 1, 1), shot({ power: 0.2 }));
    expect(s.outcome).toBe('rest');
  });

  it('a stuck ball goes back to its last resting spot, with no damage', () => {
    const c = box(['g0', 'g0', '>0', 'g0']);
    const p = createPlay(c, T, { seed: 'loop' });
    const start = { ...p.ball };
    const health = p.health;
    takeShot(p, shot({ angle: -Math.PI / 2, power: 0.15 })); // roll up into the top row, onto the grass before the booster
    runShot(p);
    drainLog(p);
    const rest = { ...p.ball };
    expect(rest.y).toBeLessThan(start.y);
    takeShot(p, shot());
    runShot(p);
    const log = drainLog(p);
    expect(log).toContainEqual({ kind: 'returned', cause: 'stuck' });
    expect(p.ball.x).toBeCloseTo(rest.x, 5);
    expect(p.ball.y).toBeCloseTo(rest.y, 5);
    expect(p.health).toBe(health);
  });

  it('the same shot always gets stuck at the same step (deterministic)', () => {
    const c = box(['g0', 'g0', '>0', 'g0']);
    const a = simulateShot(c, T, ballAtTile(c, 2, 1), shot());
    const b = simulateShot(c, T, ballAtTile(c, 2, 1), shot());
    expect(a.step).toBe(b.step);
  });
});
