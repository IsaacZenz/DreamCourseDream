/** Course rules: the centipede: its body round the arena edge, spikes, leg sweep and head. */
import { type BossDef, BOSSES, type BossPhase, type CoilRules } from '../../../content/bosses.ts';
import { type ContactResult, DT, groundAt, type Obstacle } from '../../ball.ts';
import type { Course } from '../../course.ts';
import { bossDefOf, summon } from './index.ts';
import { damageBall, defeat, ensureBallMoving, obstaclesOf } from '../combat.ts';
import { rollSpeedFor } from '../enemies.ts';
import { ballNow, type CoilLine, type CoilState, enemyRadius, type EnemyState, heightAt, hidden, type PlayState } from '../state.ts';

// ---------------------------------------------------------------------------
// The centipede (round 4; sheet docs/plans/milestone-8-round-4.md)

/**
 * The rectangle the body runs round: the map edge, or (owner, 2026-11-24)
 * `inset` tiles in from it once the coil tightens in phase 3.
 */
export interface CoilRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export function coilRect(course: Course, inset = 0): CoilRect {
  return { x0: inset, y0: inset, x1: course.width - inset, y1: course.height - inset };
}

/** The rectangle of this centipede's body now. */
export function coilRectOf(course: Course, coil: CoilState): CoilRect {
  return coilRect(course, coil.inset);
}

/** The length of the edge the body runs along, in tiles. */
export function coilEdgeLength(r: CoilRect): number {
  return 2 * (r.x1 - r.x0 + (r.y1 - r.y0));
}

/** The corners as distances along the edge (0, then each turn), ending with the full length. */
export function coilCorners(r: CoilRect): number[] {
  const W = r.x1 - r.x0;
  const H = r.y1 - r.y0;
  return [0, W, W + H, 2 * W + H, 2 * (W + H)];
}

/**
 * A point on the edge, `u` tiles along it (going along y = y0 first, then
 * x = x1, then y = y1 backwards, then x = x0), with the outward normal.
 */
export function coilEdgePoint(r: CoilRect, u: number): { x: number; y: number; nx: number; ny: number } {
  const W = r.x1 - r.x0;
  const H = r.y1 - r.y0;
  const P = 2 * (W + H);
  const m = ((u % P) + P) % P;
  if (m < W) return { x: r.x0 + m, y: r.y0, nx: 0, ny: -1 };
  if (m < W + H) return { x: r.x1, y: r.y0 + m - W, nx: 1, ny: 0 };
  if (m < 2 * W + H) return { x: r.x1 - (m - W - H), y: r.y1, nx: 0, ny: 1 };
  return { x: r.x0, y: r.y1 - (m - 2 * W - H), nx: -1, ny: 0 };
}

/** How far along the edge the nearest edge point to (x, y) is. */
export function coilEdgeCoord(r: CoilRect, x: number, y: number): number {
  const W = r.x1 - r.x0;
  const H = r.y1 - r.y0;
  const cx = Math.min(r.x1, Math.max(r.x0, x)) - r.x0;
  const cy = Math.min(r.y1, Math.max(r.y0, y)) - r.y0;
  const d = [y - r.y0, r.x1 - x, r.y1 - y, x - r.x0];
  const i = d.indexOf(Math.min(...d));
  return i === 0 ? cx : i === 1 ? W + cy : i === 2 ? W + H + (W - cx) : 2 * W + H + (H - cy);
}

/** Each segment's length along the edge (the edge divided evenly; shorter once the coil tightens). */
export function coilSegmentLength(course: Course, coil: CoilState): number {
  return coilEdgeLength(coilRectOf(course, coil)) / coil.segments;
}

/** Which segment covers the edge at `u` now. */
export function coilSegmentAt(course: Course, coil: CoilState, u: number): number {
  const P = coilEdgeLength(coilRectOf(course, coil));
  const len = P / coil.segments;
  const m = (((u - coil.offset) % P) + P) % P;
  return Math.min(coil.segments - 1, Math.floor(m / len));
}

/** Where segment k starts on the edge now (tiles along it). */
export function coilSegmentStart(course: Course, coil: CoilState, k: number): number {
  return coil.offset + k * coilSegmentLength(course, coil);
}

/** Owner, 2026-11-24: a weak spot can be hurt unless it has just scabbed over. */
export function coilSoft(coil: CoilState, k: number): boolean {
  return coil.weak.includes(k) && !((coil.scabs[k] ?? 0) > 0);
}

/** The next enemy turn of the centipede: an off turn (marks spikes, may sweep) or a fire turn. */
export function coilNextTurn(e: EnemyState): 'sweep' | 'spikes' {
  return (e.bossTurns + 1) % 2 === 1 ? 'sweep' : 'spikes';
}

/** Is (x, y) in the leg ring (within `reach` inside the body's edge)? */
export function inLegRing(r: CoilRect, x: number, y: number, reach: number): boolean {
  return x < r.x0 + reach || y < r.y0 + reach || x > r.x1 - reach || y > r.y1 - reach;
}

function coilRulesOf(e: EnemyState): CoilRules | undefined {
  const g = e.def.behaviour.kind === 'boss' ? BOSSES.get(e.def.behaviour.boss)?.gimmick : undefined;
  return g?.kind === 'coil' ? g : undefined;
}

/** Add weak spots until there are `target`: each new one as far as it can be from the others (so they stay spread out). */
function growWeak(weak: number[], target: number, n: number, start: number): number[] {
  const out = [...weak];
  if (!out.length && target > 0) for (let i = 0; i < target; i++) out.push((start + Math.round((i * n) / target)) % n);
  while (out.length < Math.min(target, n)) {
    let best = -1;
    let bestD = -1;
    for (let k = 0; k < n; k++) {
      if (out.includes(k)) continue;
      const d = Math.min(...out.map((w) => Math.min(Math.abs(w - k), n - Math.abs(w - k))));
      if (d > bestD) {
        bestD = d;
        best = k;
      }
    }
    out.push(best);
  }
  return [...new Set(out)];
}

/** Shooter segments: spread evenly between, never on a weak spot. */
function placeShooters(n: number, count: number, weak: readonly number[], start: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    let k = (start + Math.round(((i + 0.5) * n) / count)) % n;
    for (let tries = 0; tries < n && (weak.includes(k) || out.includes(k)); tries++) k = (k + 1) % n;
    out.push(k);
  }
  return out;
}

export function newCoil(play: PlayState, def: BossDef, rules: CoilRules): CoilState {
  const first = def.phases[0]!.coil ?? { weak: 3, shooters: 2, speed: 1, head: false, inset: 0, sweepAlways: false };
  const segments = Math.max(4, Math.round(coilEdgeLength(coilRect(play.course, first.inset)) / rules.segmentLength));
  const start = Math.min(segments - 1, Math.floor(play.rng.float(0, segments)));
  const weak = growWeak([], first.weak, segments, start);
  return {
    segments,
    offset: 0,
    dir: 1,
    inset: first.inset,
    weak,
    scabs: {},
    shooters: placeShooters(segments, first.shooters, weak, start),
    spikeMarks: [],
    quills: [],
    quillCount: 0,
    head: 'down',
    headMark: null,
  };
}

/** The body never stops (owner): it slides along the edge at its phase's speed, also while the player aims. */
export function moveCoil(play: PlayState, e: EnemyState, coil: CoilState): void {
  const def = bossDefOf(play, e);
  const speed = def?.phases[e.phase]?.coil?.speed ?? 0;
  const P = coilEdgeLength(coilRectOf(play.course, coil));
  coil.offset = (((coil.offset + coil.dir * speed * DT) % P) + P) % P;
}

/** The body as solid pieces along the edge, one or two per segment (a segment going round a corner is two), and the stuck spikes. */
export function coilObstacles(play: PlayState, e: EnemyState, coil: CoilState, out: Obstacle[]): void {
  const rules = coilRulesOf(e);
  if (!rules) return;
  const c = play.course;
  const rect = coilRectOf(c, coil);
  const P = coilEdgeLength(rect);
  const len = P / coil.segments;
  const corners = coilCorners(rect);
  const r = 0.25;
  for (let k = 0; k < coil.segments; k++) {
    const a = coil.offset + k * len;
    const b = a + len;
    let u0 = a;
    let piece = 0;
    while (u0 < b - 1e-9 && piece < 4) {
      const m = ((u0 % P) + P) % P;
      const next = u0 - m + corners.find((x) => x > m + 1e-9)!;
      const u1 = Math.min(b, next);
      const p0 = coilEdgePoint(rect, u0);
      const p1raw = coilEdgePoint(rect, u1 - 1e-9);
      const mid = coilEdgePoint(rect, (u0 + u1) / 2);
      // The piece ends exactly on the corner when it reaches it.
      const p1 = u1 === next ? { x: Math.round(p1raw.x), y: Math.round(p1raw.y) } : p1raw;
      const base = heightAt(c, Math.min(c.width - 0.01, Math.max(0.01, mid.x)), Math.min(c.height - 0.01, Math.max(0.01, mid.y)));
      out.push({
        id: `coil:${k}:${piece}`,
        kind: 'coil',
        segment: k,
        x: p0.x + mid.nx * r,
        y: p0.y + mid.ny * r,
        base: base - 1,
        height: rules.bodyHeight + 1,
        shape: { kind: 'seg', ax: 0, ay: 0, bx: p1.x - p0.x, by: p1.y - p0.y, r },
        bounce: coilSoft(coil, k) ? rules.weakBounce : rules.armourBounce,
      });
      u0 = u1;
      piece++;
    }
  }
  if (e.defeated) return;
  for (const q of coil.quills) {
    out.push({ id: q.uid, kind: 'quill', x: q.x, y: q.y, base: heightAt(c, q.x, q.y), height: rules.quill.height, shape: { kind: 'round', r: rules.quill.radius }, bounce: 0.5 });
  }
}

/**
 * A new phase: shell plates fall off more segments, the shooters move, and
 * (Default) the body turns round. Owner, 2026-11-24: in phase 3 the coil
 * tightens: the body moves a tile in, crushing what is in the way and
 * pushing the ball in.
 */
export function coilPhase(play: PlayState, e: EnemyState, coil: CoilState, def: BossDef, rules: CoilRules): void {
  const pc = def.phases[e.phase]?.coil;
  if (!pc) return;
  const before = coil.weak;
  coil.weak = growWeak(before, pc.weak, coil.segments, before[0] ?? 0);
  const fell = coil.weak.filter((k) => !before.includes(k));
  coil.shooters = placeShooters(coil.segments, pc.shooters, coil.weak, coil.weak[0] ?? 0);
  coil.spikeMarks = [];
  if (coil.head === 'marked') {
    coil.head = 'down';
    coil.headMark = null;
  }
  if (rules.reverseOnPhase) coil.dir = coil.dir === 1 ? -1 : 1;
  if (fell.length) play.log.push({ kind: 'plates', enemy: e.uid, segments: fell });
  if (pc.inset > coil.inset) tighten(play, e, coil, rules, pc.inset);
}

/** Owner, 2026-11-24: the coil tightens to `inset` tiles in. */
function tighten(play: PlayState, e: EnemyState, coil: CoilState, rules: CoilRules, inset: number): void {
  const c = play.course;
  // Keep the body's place along the edge in proportion.
  const P0 = coilEdgeLength(coilRectOf(c, coil));
  coil.inset = inset;
  const rect = coilRectOf(c, coil);
  coil.offset = (coil.offset / P0) * coilEdgeLength(rect);
  play.log.push({ kind: 'tighten', enemy: e.uid, inset });
  // Minions now under the body are crushed; stuck spikes there are buried.
  const inside = (x: number, y: number, m: number) => x >= rect.x0 + m && y >= rect.y0 + m && x <= rect.x1 - m && y <= rect.y1 - m;
  crush(play, e, (o) => !inside(o.x, o.y, 0), 'sweep');
  coil.quills = coil.quills.filter((q) => inside(q.x, q.y, rules.quill.radius));
  // The ball is pushed in, out of the body's way (moving or at rest).
  const r = play.tuning.ballRadius + 0.05;
  const clampIn = (p: { x: number; y: number }) => {
    p.x = Math.min(rect.x1 - r, Math.max(rect.x0 + r, p.x));
    p.y = Math.min(rect.y1 - r, Math.max(rect.y0 + r, p.y));
  };
  if (play.shot) clampIn(play.shot.ball);
  else if (!inside(play.ball.x, play.ball.y, r)) {
    const b = { ...play.ball };
    clampIn(b);
    play.ball = b;
  }
  if (!inside(play.restSpot.x, play.restSpot.y, r)) {
    const rs = { ...play.restSpot };
    clampIn(rs);
    play.restSpot = rs;
  }
  play.world.obstacles = obstaclesOf(play);
}

/** A line from a point on (or in) the body's rectangle in a direction, to where it leaves it. */
function lineAcross(r: CoilRect, x: number, y: number, dx: number, dy: number): CoilLine {
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  const tx = ux > 1e-9 ? (r.x1 - x) / ux : ux < -1e-9 ? (r.x0 - x) / ux : Infinity;
  const ty = uy > 1e-9 ? (r.y1 - y) / uy : uy < -1e-9 ? (r.y0 - y) / uy : Infinity;
  const t = Math.min(tx, ty);
  return { x0: x, y0: y, x1: x + ux * t, y1: y + uy * t };
}

/** Distance from a point to a line piece. */
function distToLine(px: number, py: number, l: CoilLine): number {
  const dx = l.x1 - l.x0;
  const dy = l.y1 - l.y0;
  const len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - l.x0) * dx + (py - l.y0) * dy) / len2));
  return Math.hypot(px - (l.x0 + dx * t), py - (l.y0 + dy * t));
}

/** Owner: the centipede's attacks kill its own minions (and any other bug) outright. */
function crush(play: PlayState, boss: EnemyState, test: (o: EnemyState) => boolean, by: 'spike' | 'sweep' | 'head'): void {
  for (const o of play.enemies) {
    if (o === boss || o.defeated || hidden(o) || !test(o)) continue;
    play.log.push({ kind: 'crushed', enemy: o.uid, by });
    o.health = 0;
    defeat(play, o);
  }
}

/** Throw the resting ball (a knock, not a shot). */
function throwBall(play: PlayState, vx: number, vy: number, vz: number): void {
  const s = ensureBallMoving(play);
  const k = play.stats.get('knockBack');
  s.ball.vx = vx * k;
  s.ball.vy = vy * k;
  if (vz > 0) {
    s.ball.vz = vz;
    s.ball.grounded = false;
    s.ball.z += 0.001;
  }
  s.restSteps = 0;
}

/**
 * A spike flies along a line: it hurts the ball on it and kills every minion
 * on it. Owner, 2026-11-24: then it sticks in the ground near the far end,
 * just inside the leg ring, for a few turns.
 */
function fireSpike(play: PlayState, e: EnemyState, coil: CoilState, rules: CoilRules, line: CoilLine, marked: boolean): void {
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  const hit = !!g && b.z <= g.h + 0.6 && distToLine(b.x, b.y, line) <= rules.spike.hitWidth;
  const len = Math.hypot(line.x1 - line.x0, line.y1 - line.y0) || 1;
  const ux = (line.x1 - line.x0) / len;
  const uy = (line.y1 - line.y0) / len;
  // Where it sticks: back along the line from the far end, until it is `inFromEdge` inside the body's edge.
  const rect = coilRectOf(play.course, coil);
  const m = rules.quill.inFromEdge;
  let qx = line.x1;
  let qy = line.y1;
  for (let i = 0; i < 400 && (qx < rect.x0 + m || qy < rect.y0 + m || qx > rect.x1 - m || qy > rect.y1 - m); i++) {
    qx -= ux * 0.05;
    qy -= uy * 0.05;
  }
  const stuck = Math.hypot(qx - line.x0, qy - line.y0) > 0.5;
  const uid = `quill:${coil.quillCount++}`;
  play.log.push({ kind: 'spike', enemy: e.uid, line, hit, marked, ...(stuck && { stuck: { x: qx, y: qy } }) });
  crush(play, e, (o) => distToLine(o.x, o.y, line) <= rules.spike.hitWidth + enemyRadius(o), 'spike');
  if (stuck) {
    coil.quills.push({ uid, x: qx, y: qy, turnsLeft: rules.quill.turns });
    play.world.obstacles = obstaclesOf(play);
  }
  if (!hit) return;
  damageBall(play, rules.spike.damage, 'quill', e);
  if (play.status !== 'playing') return;
  throwBall(play, ux * rules.spike.knockSpeed, uy * rules.spike.knockSpeed, 0);
}

/**
 * The leg sweep (owner): when the ball rests in the leg ring, on an off turn.
 * Owner, 2026-11-24: in phase 3 it sweeps every off turn, ball or not. It
 * kills minions in the ring.
 */
function sweep(play: PlayState, e: EnemyState, coil: CoilState, rules: CoilRules, always: boolean): void {
  const rect = coilRectOf(play.course, coil);
  const b = ballNow(play);
  const reach = rules.legReach;
  const hit = inLegRing(rect, b.x, b.y, reach);
  if (!hit && !always) return;
  play.log.push({ kind: 'sweep', enemy: e.uid, hit });
  crush(play, e, (o) => inLegRing(rect, o.x, o.y, reach), 'sweep');
  if (!hit) return;
  damageBall(play, rules.sweep.damage, 'sweep', e);
  if (play.status !== 'playing') return;
  // Pushed in, out of the ring.
  let nx = b.x < rect.x0 + reach ? 1 : b.x > rect.x1 - reach ? -1 : 0;
  let ny = b.y < rect.y0 + reach ? 1 : b.y > rect.y1 - reach ? -1 : 0;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l;
  ny /= l;
  const v = rollSpeedFor(play.tuning, rules.sweep.push);
  throwBall(play, nx * v, ny * v, 0);
}

/** Phase 3: the head bursts up in its marked circle. */
function burstHead(play: PlayState, e: EnemyState, coil: CoilState, rules: CoilRules): void {
  const m = coil.headMark;
  if (!m) return;
  coil.head = 'up';
  e.x = m.x;
  e.y = m.y;
  e.z = heightAt(play.course, m.x, m.y);
  const b = ballNow(play);
  const g = groundAt(play.course, b.x, b.y);
  const d = Math.hypot(b.x - m.x, b.y - m.y);
  const hit = !!g && b.z <= g.h + 0.6 && d <= m.r;
  play.log.push({ kind: 'headUp', enemy: e.uid, x: m.x, y: m.y, r: m.r, hit });
  crush(play, e, (o) => Math.hypot(o.x - m.x, o.y - m.y) <= m.r, 'head');
  // Stuck spikes where the head comes up are thrown aside.
  coil.quills = coil.quills.filter((q) => Math.hypot(q.x - m.x, q.y - m.y) > enemyRadius(e) + rules.quill.radius);
  if (hit) {
    // Out of the head's way first, then thrown away from the middle.
    const a = d > 1e-3 ? Math.atan2(b.y - m.y, b.x - m.x) : play.rng.float(0, Math.PI * 2);
    const clear = enemyRadius(e) + play.tuning.ballRadius + 0.05;
    if (!play.shot && d < clear) {
      play.ball = { ...play.ball, x: m.x + Math.cos(a) * clear, y: m.y + Math.sin(a) * clear };
    }
    damageBall(play, rules.head.damage, 'burst', e);
    if (play.status === 'playing') throwBall(play, Math.cos(a) * rules.head.knockSpeed, Math.sin(a) * rules.head.knockSpeed, rules.head.knockHop);
  }
  play.world.obstacles = obstaclesOf(play);
}

/** Owner, 2026-11-24: rolling into a stuck spike hurts. */
export function hitQuill(play: PlayState): ContactResult {
  const boss = play.enemies.find((x) => x.coil && !x.defeated);
  const rules = boss ? coilRulesOf(boss) : undefined;
  if (boss && rules) {
    play.log.push({ kind: 'quillHit' });
    damageBall(play, rules.quill.damage, 'quill', boss);
  }
  return 'bounce';
}

/** Each of the centipede's turns: stuck spikes and scabs wear off. */
function ageCoil(play: PlayState, coil: CoilState): void {
  const before = coil.quills.length;
  for (const q of coil.quills) q.turnsLeft--;
  coil.quills = coil.quills.filter((q) => q.turnsLeft > 0);
  for (const k of Object.keys(coil.scabs)) {
    const n = Number(k);
    coil.scabs[n] = (coil.scabs[n] ?? 0) - 1;
    if (coil.scabs[n]! <= 0) delete coil.scabs[n];
  }
  if (coil.quills.length !== before) play.world.obstacles = obstaclesOf(play);
}

/** Owner, 2026-11-24: a weak spot that was just hurt grows its shell back for a few turns. */
export function scab(play: PlayState, e: EnemyState, k: number): void {
  const rules = coilRulesOf(e);
  if (!e.coil || !rules || rules.scabTurns <= 0) return;
  // The enemy turn right after this shot counts the first turn down, so it is still hard for the next shot.
  e.coil.scabs[k] = rules.scabTurns;
  play.log.push({ kind: 'scab', enemy: e.uid, segment: k });
}

/**
 * One centipede turn (owner's two-turn rhythm). Off turns: the head (if up)
 * fires one unwarned spike and sinks; the leg sweep; mark the next spike
 * paths; phase 3 marks the head's circle; summons. Fire turns: the marked
 * spikes fly; the head bursts up. Stuck spikes and scabs wear off each turn.
 */
export function coilAction(play: PlayState, e: EnemyState, coil: CoilState, def: BossDef, rules: CoilRules, phase: BossPhase): void {
  const c = play.course;
  const rect = coilRectOf(c, coil);
  const pc = phase.coil;
  const off = e.bossTurns % 2 === 1;
  ageCoil(play, coil);
  if (!off) {
    for (const line of coil.spikeMarks.splice(0)) {
      fireSpike(play, e, coil, rules, line, true);
      if (play.status !== 'playing') return;
    }
    if (coil.head === 'marked') burstHead(play, e, coil, rules);
    else if (coil.head === 'sunk') coil.head = 'down';
    return;
  }
  if (coil.head === 'up') {
    const a = play.rng.float(0, Math.PI * 2);
    fireSpike(play, e, coil, rules, lineAcross(rect, e.x, e.y, Math.cos(a), Math.sin(a)), false);
    coil.head = 'sunk';
    coil.headMark = null;
    play.log.push({ kind: 'headDown', enemy: e.uid });
    play.world.obstacles = obstaclesOf(play);
    if (play.status !== 'playing') return;
  }
  sweep(play, e, coil, rules, !!pc?.sweepAlways);
  if (play.status !== 'playing') return;
  // Mark the next spike paths from where the shooters are now. The first one goes through the ball's spot.
  const b = ballNow(play);
  const len = coilSegmentLength(c, coil);
  const mx = (rect.x0 + rect.x1) / 2;
  const my = (rect.y0 + rect.y1) / 2;
  coil.spikeMarks = coil.shooters.map((k, i) => {
    const p = coilEdgePoint(rect, coilSegmentStart(c, coil, k) + len / 2);
    let tx = i === 0 ? b.x : mx + play.rng.float(-4.5, 4.5);
    let ty = i === 0 ? b.y : my + play.rng.float(-4.5, 4.5);
    if (Math.hypot(tx - p.x, ty - p.y) < 0.5) {
      tx = p.x - p.nx;
      ty = p.y - p.ny;
    }
    return lineAcross(rect, p.x, p.y, tx - p.x, ty - p.y);
  });
  play.log.push({ kind: 'spikeMark', enemy: e.uid, lines: [...coil.spikeMarks] });
  if (pc?.head && coil.head === 'down') {
    const hr = enemyRadius(e);
    const lo = rules.legReach + hr;
    coil.headMark = {
      x: Math.min(rect.x1 - lo, Math.max(rect.x0 + lo, b.x)),
      y: Math.min(rect.y1 - lo, Math.max(rect.y0 + lo, b.y)),
      r: rules.head.markRadius,
    };
    coil.head = 'marked';
    play.log.push({ kind: 'headMark', enemy: e.uid, ...coil.headMark });
  }
  const alive = play.enemies.filter((m) => m.minion && !m.defeated).length;
  if (alive < phase.maxMinions && phase.pool.length) summon(play, e, def, phase);
}
