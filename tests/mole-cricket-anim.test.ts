/**
 * Mole Cricket v2 art (owner, 2026-12-02; art/source/mole-cricket-v2/): the
 * picture follows the game's burrow states. These tests drive the real
 * simulation and check each frame against what the game did.
 */
import { describe, expect, it } from 'vitest';
import manifest from '../assets/manifest.json';
import delivery from '../art/source/mole-cricket-v2/animations.json';
import { BURROW_ANIMS } from '../src/content/enemyAnims';
import { OBJECTS } from '../src/content/objects';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { BurrowAnimator, burrowView, type BurrowFrame } from '../src/render/enemyAnim';
import { DT } from '../src/sim/ball';
import { parseCourse } from '../src/sim/course';
import { canShoot, createPlay, drainLog, takeShot, tick, type PlayEvent, type PlayState } from '../src/sim/play';

const SHEET = BURROW_ANIMS.get('mole-cricket')!;
const SPRITES = (manifest as unknown as { sprites: Record<string, { frames: string[]; frameWidth: number; frameHeight: number; anchor: [number, number] }> }).sprites;

function meadow(rank = 0, seed = 'cricket'): PlayState {
  const rows: string[] = [];
  for (let y = 0; y < 7; y++) {
    const row: string[] = [];
    for (let x = 0; x < 11; x++) row.push(x === 0 || y === 0 || x === 10 || y === 6 ? 'g2' : 'g1');
    rows.push(row.join(' '));
  }
  const r = parseCourse({
    format: 2, name: 'cricket', legend: { g: 'grass' }, tiles: rows, start: [2, 3], exit: [9, 5], quota: 1,
    objects: [{ id: 'mole-cricket', at: [5, 3], ...(rank ? { rank } : {}) }],
  });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return createPlay(r.course, DEFAULT_TUNING, { seed });
}

interface Seen {
  frame: BurrowFrame;
  events: PlayEvent['kind'][];
  burrowed: boolean;
  popping: boolean;
  body: { z: number; vz: number; grounded: boolean; touched: boolean } | null;
  hole: boolean;
}

/** Step the game `n` times, drawing the cricket as the course scene does. */
function run(p: PlayState, a: BurrowAnimator, n: number, seen: Seen[], stop?: () => boolean): void {
  const e = p.enemies[0]!;
  for (let i = 0; i < n && p.status === 'playing'; i++) {
    tick(p);
    const now = p.clock * DT * 1000;
    const log = drainLog(p);
    for (const ev of log) {
      if (ev.kind === 'surface' && e.body) {
        const b = e.body.ball;
        a.surface(b.x - b.vx * DT, b.y - b.vy * DT, 1, b.vx, b.vy, b.vz);
      }
      if (ev.kind === 'hit' && ev.damage > 0 && !e.defeated) a.hurt(now);
      if (ev.kind === 'defeat') a.defeat(now);
    }
    a.update(now, burrowView(p, e));
    const f = a.frame(now);
    if (f) {
      seen.push({ frame: f, events: log.map((x) => x.kind), burrowed: e.burrowed, popping: e.burrowed && e.popAt !== null, body: burrowView(p, e).body, hole: !!a.hole });
    }
    if (stop?.()) return;
  }
}

describe('Mole Cricket animation data', () => {
  it('every strip is in the manifest with the delivery’s frame size, count and anchor', () => {
    const d = delivery as unknown as { frameWidth: number; frameHeight: number; anchor: [number, number]; animations: Record<string, { frames: number; frameWidth?: number; frameHeight?: number; anchor?: [number, number] }> };
    for (const [name, spec] of Object.entries(SHEET.animations)) {
      const want = d.animations[name]!;
      expect(spec.frames, name).toBe(want.frames);
      for (const id of [spec.art.right, spec.art.left]) {
        const s = SPRITES[id]!;
        expect(s, id).toBeDefined();
        expect(s.frames.length, id).toBe(want.frames);
        expect([s.frameWidth, s.frameHeight], id).toEqual([want.frameWidth ?? d.frameWidth, want.frameHeight ?? d.frameHeight]);
        expect(s.anchor, id).toEqual(want.anchor ?? d.anchor);
      }
    }
    expect(SPRITES[SHEET.launchHole]!.anchor).toEqual([8, 4]);
    // The enemy keeps its id and its own sprite (the surfaced picture, facing right).
    const def = OBJECTS.get('mole-cricket');
    expect(def?.kind === 'enemy' && def.sprite).toBe('mole-cricket');
    expect(SHEET.animations.surfaced.art.right).toBe('mole-cricket');
  });
});

describe('Mole Cricket on the real simulation', () => {
  it('asleep, warning, flight by phase, surfaced, and asleep again when it reburrows', () => {
    const p = meadow();
    const e = p.enemies[0]!;
    const a = new BurrowAnimator(SHEET);
    const seen: Seen[] = [];
    run(p, a, 60, seen);
    expect(seen.every((s) => s.frame.anim === 'idle' && s.burrowed)).toBe(true);
    // Roll the ball straight over the hill.
    takeShot(p, { angle: 0, power: 0.5, type: 'ground', topSpin: 0, sideSpin: 0 });
    run(p, a, 3000, seen, () => canShoot(p) && !e.burrowed && !e.body);

    // Set off: the warning loop for as long as the game holds it underground.
    for (const s of seen) if (s.popping) expect(s.frame.anim).toBe('move');
    expect(seen.some((s) => s.popping)).toBe(true);

    // The flight: from the surface event to the first touch of the ground.
    const up = seen.findIndex((s) => s.events.includes('surface'));
    expect(up).toBeGreaterThan(0);
    // First touch of the ground: its first landing bounce (the game reports it as a bounce event).
    const land = seen.findIndex((s, i) => i > up && s.body?.touched);
    expect(land).toBeGreaterThan(up);
    const flight = seen.slice(up, land);
    for (const s of flight) {
      expect(s.frame.anim).toBe('attack');
      expect(s.hole, 'the launch hole shows in flight').toBe(true);
      // Rising: frames 0-3. Falling: frames 4-6.
      if (s.body!.vz > 0) expect(s.frame.frame).toBeLessThanOrEqual(3);
      else expect(s.frame.frame).toBeGreaterThanOrEqual(4);
    }
    const frames = flight.map((s) => s.frame.frame);
    expect(frames).toEqual([...frames].sort((x, y) => x - y));
    expect(new Set(frames)).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
    // One facing for the whole flight and after it.
    const facing = seen[up]!.frame.facing;
    expect(seen[up]!.frame.art).toBe(`mole-cricket-attack-${facing}`);

    // From the first touch of the ground: surfaced, rolling and resting, and the hole is gone.
    const after = seen.slice(land);
    expect(after.length).toBeGreaterThan(10);
    for (const s of after) {
      expect(s.frame).toMatchObject({ anim: 'surfaced', facing });
      expect(s.hole).toBe(false);
    }
    expect(after.some((s) => s.body && !s.body.grounded), 'it bounces after landing and stays surfaced').toBe(true);

    // The next shot: the game buries it again on the enemy turn, and it sleeps.
    takeShot(p, { angle: Math.PI, power: 0.1, type: 'ground', topSpin: 0, sideSpin: 0 });
    const before = seen.length;
    run(p, a, 3000, seen, () => e.burrowed && canShoot(p));
    const back = seen.slice(before).findIndex((s) => s.events.includes('burrow'));
    expect(back).toBeGreaterThanOrEqual(0);
    expect(seen.at(-1)!.frame.anim).toBe('idle');
  });

  it('flies the way it launches on screen, from many directions', () => {
    let both = new Set<string>();
    for (const angle of [-0.25, -0.1, 0, 0.1, 0.25]) {
      for (const seed of ['a', 'b', 'c']) {
        const p = meadow(0, seed);
        const e = p.enemies[0]!;
        const a = new BurrowAnimator(SHEET);
        const seen: Seen[] = [];
        takeShot(p, { angle, power: 0.5, type: 'ground', topSpin: 0, sideSpin: 0 });
        run(p, a, 3000, seen, () => !!e.body);
        if (!e.body) continue;
        const b = e.body.ball;
        const dx = b.vx - b.vy;
        if (Math.abs(dx) < 0.01) continue;
        expect(seen.at(-1)!.frame.facing).toBe(dx > 0 ? 'right' : 'left');
        both = new Set([...both, seen.at(-1)!.frame.facing]);
      }
    }
    expect(both.size, 'saw it launch both ways').toBe(2);
  });
});

describe('Mole Cricket hurt and defeat', () => {
  it('hurt plays once over the current state, then that state comes back', () => {
    const a = new BurrowAnimator(SHEET);
    const rest = { burrowed: false, settingOff: false, body: null, ground: 1 };
    a.update(0, rest);
    a.hurt(100);
    a.update(150, rest);
    expect(a.frame(150)).toMatchObject({ anim: 'hurt', frame: 0 });
    a.update(479, rest);
    expect(a.frame(479)).toMatchObject({ anim: 'hurt', frame: 3 });
    a.update(481, rest);
    expect(a.frame(481)).toMatchObject({ anim: 'surfaced' });
  });

  it('defeat plays once, ending on its empty frame, then it is removed', () => {
    const a = new BurrowAnimator(SHEET);
    a.defeat(0);
    a.update(631, { burrowed: false, settingOff: false, body: null, ground: 1 });
    expect(a.frame(631)).toMatchObject({ anim: 'defeat', frame: 6 });
    a.update(751, { burrowed: false, settingOff: false, body: null, ground: 1 });
    expect(a.frame(751)).toBeNull();
    expect(a.removed).toBe(true);
  });
});
