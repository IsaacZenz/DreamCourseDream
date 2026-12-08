/**
 * Trapjaw v1 art (owner, 2026-12-07; art/source/trapjaw-v1/): eight screen
 * directions, because its guarded front, its bite and its weak rear are rules.
 * These check the data matches the delivery, that the picture faces where the
 * game says it faces in all eight directions, that a turn steps through the
 * directions in between, and that the jaws snap on the very step the game
 * bites, driving the real simulation the way the course scene does. They also
 * check the look-ahead never changes the game.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import manifestJson from '../assets/manifest.json';
import { DIR_ANIMS, DIRECTIONS_8, type Dir8 } from '../src/content/enemyAnims';
import { OBJECTS } from '../src/content/objects';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { BiteWatch, biterOf, DirAnimator, dirRow, frameStart, stripLength, type DirFrame } from '../src/render/enemyAnim';
import { project } from '../src/render/iso';
import { DT } from '../src/sim/ball';
import { parseCourse } from '../src/sim/course';
import { wedgeOf } from '../src/sim/damage';
import { createPlay, drainLog, takeShot, tick, type PlayEvent, type PlayState } from '../src/sim/play';

const manifest = manifestJson as unknown as { sprites: Record<string, { frameWidth: number; frameHeight: number; frames: string[]; anchor: [number, number] }> };
const SHEET = DIR_ANIMS.get('trapjaw')!;
const ATTACK = SHEET.animations.attack;
const SNAP = ATTACK.contactFrameIndex!;
const row = (d: Dir8) => DIRECTIONS_8.indexOf(d);

/** A game-space offset that points to each screen direction (screen x = x - y, screen y = x + y). */
const SCREEN_DIRS: Record<Dir8, [number, number]> = {
  n: [-1, -1],
  ne: [0, -1],
  e: [1, -1],
  se: [1, 0],
  s: [1, 1],
  sw: [0, 1],
  w: [-1, 1],
  nw: [-1, 0],
};

/** A flat meadow with a Trapjaw in the middle (6.5, 6.5) and the ball at `ball`. */
function meadow(ball: [number, number] = [6, 10]): PlayState {
  const rows: string[] = [];
  for (let y = 0; y < 13; y++) {
    const r: string[] = [];
    for (let x = 0; x < 13; x++) r.push(x === 0 || y === 0 || x === 12 || y === 12 ? 'g2' : 'g1');
    rows.push(r.join(' '));
  }
  const r = parseCourse({ format: 2, name: 'jaw', legend: { g: 'grass' }, tiles: rows, start: ball, exit: [11, 1], quota: 1, objects: [{ id: 'trapjaw', at: [6, 6] }] });
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return createPlay(r.course, DEFAULT_TUNING, { seed: 'jaw' });
}

interface Seen {
  step: number;
  frame: DirFrame | null;
  bite: boolean;
  hurt: boolean;
}

/** Run the game for `max` steps, animating the Trapjaw as the course scene does. */
function watch(p: PlayState, a: DirAnimator, max: number): Seen[] {
  const e = p.enemies[0]!;
  const w = new BiteWatch();
  const seen: Seen[] = [];
  const ms = () => p.clock * DT * 1000;
  for (let i = 0; i < max && p.status === 'playing'; i++) {
    tick(p);
    let bite = false;
    let hurt = false;
    for (const ev of drainLog(p) as PlayEvent[]) {
      if (biterOf(p, ev) === e.uid) {
        bite = true;
        w.forget(e.uid);
        a.bitten(ms());
      }
      if (ev.kind === 'hit' && ev.damage > 0 && !e.defeated) {
        hurt = true;
        a.hurt(ms());
      }
      if (ev.kind === 'defeat') a.defeat(ms());
    }
    a.update(ms(), dirRow(e.fx, e.fy));
    w.look(p, DIR_ANIMS);
    if (!e.defeated) w.due(e, a, ms());
    seen.push({ step: p.clock, frame: a.frame(ms()), bite, hurt });
  }
  return seen;
}

/** Turn the Trapjaw to face (fx, fy) in the game, as its enemy turn does. */
function face(p: PlayState, fx: number, fy: number): void {
  const e = p.enemies[0]!;
  const d = Math.hypot(fx, fy);
  e.fx = fx / d;
  e.fy = fy / d;
}

/** Shoot the ball straight at the Trapjaw's middle. */
function shootAt(p: PlayState, power = 0.35): void {
  const e = p.enemies[0]!;
  takeShot(p, { angle: Math.atan2(e.y - p.ball.y, e.x - p.ball.x), power, type: 'ground', topSpin: 0, sideSpin: 0 });
}

describe('Trapjaw animation data', () => {
  const delivered = JSON.parse(readFileSync('art/source/trapjaw-v1/art/drawn/trapjaw-animation-manifest.json', 'utf8')) as {
    frameWidth: number;
    frameHeight: number;
    anchor: [number, number];
    directionOrder: string[];
    animations: Record<string, { file: string; framesPerDirection: number; frameDurationsMs: number[]; loop: boolean }>;
    turn: { stepMs: number };
  };

  it('plays the delivered timings, in the delivered direction order', () => {
    expect(delivered.directionOrder.map((d) => d.toLowerCase())).toEqual([...DIRECTIONS_8]);
    expect(SHEET.turnStepMs).toBe(delivered.turn.stepMs);
    for (const name of ['idle', 'attack', 'hurt', 'defeat'] as const) {
      const d = delivered.animations[name]!;
      const spec = SHEET.animations[name];
      expect(spec.durationsMs).toEqual(d.frameDurationsMs);
      expect(spec.frames).toBe(d.framesPerDirection);
      expect(spec.playback).toBe(d.loop ? 'loop' : 'once');
      expect(`${spec.art}.png`).toBe(d.file);
    }
    // The jaws snap shut on the short 70 ms frame.
    expect(SNAP).toBe(2);
    expect(ATTACK.durationsMs[SNAP]).toBe(70);
  });

  it('has every sheet in the manifest: 20 x 16 frames, anchor (10, 14), eight rows', () => {
    for (const name of ['idle', 'attack', 'hurt', 'defeat'] as const) {
      const spec = SHEET.animations[name];
      const s = manifest.sprites[spec.art]!;
      expect(s, spec.art).toBeDefined();
      expect([s.frameWidth, s.frameHeight]).toEqual([delivered.frameWidth, delivered.frameHeight]);
      expect(s.anchor).toEqual(delivered.anchor);
      expect(s.frames.length).toBe(8 * spec.frames);
      // Frame index = row * frames + column, rows in direction order.
      expect(s.frames[row('sw') * spec.frames + 1]).toBe('sw-1');
    }
    expect(manifest.sprites.trapjaw!.anchor).toEqual([10, 14]);
  });

  it('keeps its rules: stands still, guarded front, weak rear, bites with its front', () => {
    const def = OBJECTS.get('trapjaw');
    expect(def?.kind).toBe('enemy');
    if (def?.kind !== 'enemy') return;
    expect(def.behaviour.kind).toBe('face');
    expect(def.contact).toBe('front');
    expect(def.guardedSides).toEqual(['front']);
    expect(def.weakSpots).toEqual(['behind']);
    expect(def.stats.health).toBe(2);
  });
});

describe('Trapjaw facing', () => {
  it('picks the screen direction from the game facing through the isometric projection', () => {
    for (const d of DIRECTIONS_8) {
      const [x, y] = SCREEN_DIRS[d];
      expect(dirRow(x, y), d).toBe(row(d));
      // And it agrees with the projection the renderer uses.
      const p = project(x, y, 0);
      const angle = (((Math.atan2(p.y, p.x) * 180) / Math.PI) + 360) % 360;
      expect((Math.round(angle / 45) * 45) % 360, d).toBe({ e: 0, se: 45, s: 90, sw: 135, w: 180, nw: 225, n: 270, ne: 315 }[d]);
    }
    // The game's own facings (ne, se, sw, nw on the map) are screen diagonals too.
    expect(dirRow(1, 0)).toBe(row('se'));
    expect(dirRow(0, 1)).toBe(row('sw'));
    expect(dirRow(-1, 0)).toBe(row('nw'));
    expect(dirRow(0, -1)).toBe(row('ne'));
  });

  it.each([...DIRECTIONS_8])('turns to face a ball to the %s on its enemy turn, and the picture follows', (d) => {
    const [ox, oy] = SCREEN_DIRS[d];
    // The ball sits 2.5 tiles away in that screen direction, then a short tap moves it on the same way.
    const k = 2.5 / Math.hypot(ox, oy);
    const p = meadow();
    const e = p.enemies[0]!;
    p.ball.x = e.x + ox * k;
    p.ball.y = e.y + oy * k;
    e.activated = true;
    // Start facing the opposite way, so every turn is a real one.
    face(p, -ox, -oy);
    const a = new DirAnimator(SHEET, dirRow(e.fx, e.fy));
    takeShot(p, { angle: Math.atan2(oy, ox), power: 0.05, type: 'ground', topSpin: 0, sideSpin: 0 });
    let turned = false;
    for (let i = 0; i < 1500 && !turned; i++) {
      tick(p);
      turned = drainLog(p).some((ev) => ev.kind === 'turn');
    }
    expect(turned).toBe(true);
    // The game now faces the ball; its front wedge holds the ball.
    expect(wedgeOf(p.ball.x, p.ball.y, e.x, e.y, e.fx, e.fy)).toBe('front');
    expect(dirRow(e.fx, e.fy)).toBe(row(d));
    // The picture walks round to it: four 80 ms steps for a half turn, then holds.
    const t0 = p.clock * DT * 1000;
    const rows: number[] = [];
    for (let t = t0; t <= t0 + 500; t += 10) {
      a.update(t, dirRow(e.fx, e.fy));
      rows.push(a.row);
    }
    expect(a.frame(t0 + 500)!.dir).toBe(d);
    // A half turn is four steps; the first shows at once, so four directions are seen, the last being the ball's.
    expect(new Set(rows).size).toBe(4);
    expect(rows.filter((r) => r === row(d)).length).toBeGreaterThan(rows.length - 4 * 8 - 1);
  });
});

describe('Trapjaw turning', () => {
  it('steps through each direction in between, the shortest way round, 80 ms a step', () => {
    const a = new DirAnimator(SHEET, row('n'));
    a.update(0, row('n'));
    a.update(1000, row('e'));
    expect(a.frame(1000)!.dir).toBe('ne');
    a.update(1079, row('e'));
    expect(a.frame(1079)!.dir).toBe('ne');
    a.update(1080, row('e'));
    expect(a.frame(1080)!.dir).toBe('e');
    // North to north-west is one step anticlockwise, not seven clockwise.
    a.update(2000, row('n'));
    a.update(2080, row('n'));
    a.update(2160, row('nw'));
    expect(a.frame(2160)!.dir).toBe('nw');
  });

  it('a new turn mid-way carries on from the direction showing', () => {
    const a = new DirAnimator(SHEET, row('n'));
    a.update(0, row('s'));
    expect(a.frame(0)!.dir).toBe('ne');
    a.update(80, row('s'));
    expect(a.frame(80)!.dir).toBe('e');
    // Now the ball is to the north-west: back the short way.
    a.update(160, row('nw'));
    expect(a.frame(160)!.dir).toBe('ne');
    a.update(240, row('nw'));
    a.update(320, row('nw'));
    expect(a.frame(320)!.dir).toBe('nw');
  });

  it('only idle poses are used while turning', () => {
    const a = new DirAnimator(SHEET, row('n'));
    for (let t = 0; t < 400; t += 20) {
      a.update(t, row('s'));
      expect(a.frame(t)!.art).toBe('trapjaw-idle-8dir');
    }
  });

  it('attack, hurt and defeat snap to the game facing and keep it while they play', () => {
    const a = new DirAnimator(SHEET, row('n'));
    a.update(0, row('s'));
    a.hurt(10);
    expect(a.frame(10)).toMatchObject({ anim: 'hurt', dir: 's' });
    // Red from the hit itself: the strip starts on its first red frame.
    expect(a.frame(10)!.column).toBe(1);
    a.update(100, row('e'));
    expect(a.frame(100)!.dir).toBe('s');
    const hurtLeft = stripLength(SHEET.animations.hurt) - frameStart(SHEET.animations.hurt, 1);
    a.update(10 + hurtLeft, row('e'));
    expect(a.anim).toBe('idle');
    a.defeat(5000);
    a.update(5100, row('w'));
    expect(a.frame(5100)).toMatchObject({ anim: 'defeat', dir: 'e' });
    a.update(5000 + stripLength(SHEET.animations.defeat) - 1, row('w'));
    expect(a.frame(5000 + stripLength(SHEET.animations.defeat) - 1)!.column).toBe(5);
    a.update(5000 + stripLength(SHEET.animations.defeat), row('w'));
    expect(a.removed).toBe(true);
    expect(a.frame(6000)).toBeNull();
  });
});

describe('Trapjaw bite', () => {
  it.each([...DIRECTIONS_8])('facing %s: the jaws open early and snap on the very step the game bites', (d) => {
    const [ox, oy] = SCREEN_DIRS[d];
    const k = 3 / Math.hypot(ox, oy);
    const p = meadow();
    const e = p.enemies[0]!;
    p.ball.x = e.x + ox * k;
    p.ball.y = e.y + oy * k;
    face(p, ox, oy);
    const a = new DirAnimator(SHEET, dirRow(e.fx, e.fy));
    shootAt(p);
    const seen = watch(p, a, 600);
    const at = seen.findIndex((s) => s.bite);
    expect(at, 'the game bit').toBeGreaterThan(0);
    // The snap frame starts on the bite step, facing the ball, and the jaws were already open before.
    expect(seen[at]!.frame).toMatchObject({ anim: 'attack', column: SNAP, dir: d });
    expect(seen[at - 1]!.frame).toMatchObject({ anim: 'attack', column: SNAP - 1, dir: d });
    const opened = seen.findIndex((s) => s.frame?.anim === 'attack');
    expect(seen[at]!.step - seen[opened]!.step).toBe(Math.round(frameStart(ATTACK, SNAP) / (DT * 1000)));
    // A guarded front: no damage to the Trapjaw.
    expect(seen.some((s) => s.hurt)).toBe(false);
    // The rest of the strip plays, then idle again, still facing the same way.
    const back = seen.findIndex((s, i) => i > at && s.frame?.anim === 'idle');
    expect(back).toBeGreaterThan(at);
    expect(seen[back]!.frame!.dir).toBe(d);
  });

  it('the look-ahead never changes the game', () => {
    const run = (animate: boolean) => {
      const p = meadow([6, 9]);
      face(p, 0, 1);
      shootAt(p);
      if (animate) watch(p, new DirAnimator(SHEET, dirRow(0, 1)), 600);
      else for (let i = 0; i < 600 && p.status === 'playing'; i++) tick(p);
      return JSON.stringify({ clock: p.clock, ball: p.ball, health: p.health, e: p.enemies.map((x) => [x.health, x.fx, x.fy]), rng: p.rng });
    };
    expect(run(true)).toBe(run(false));
  });

  it('hit from behind: no bite, the red hurt strip or defeat, facing unchanged', () => {
    const p = meadow([6, 9]);
    const e = p.enemies[0]!;
    // Facing away from the ball (which is to the south on screen).
    face(p, -1, -1);
    const a = new DirAnimator(SHEET, dirRow(e.fx, e.fy));
    shootAt(p);
    const seen = watch(p, a, 600);
    expect(seen.some((s) => s.bite)).toBe(false);
    const hit = seen.find((s) => s.frame?.anim === 'hurt' || s.frame?.anim === 'defeat');
    expect(hit, 'it was hurt or defeated').toBeDefined();
    expect(hit!.frame!.dir).toBe('n');
  });

  it('hit from the side: no bite, it turns red', () => {
    const p = meadow([6, 9]);
    const e = p.enemies[0]!;
    // Facing screen-east; the ball comes from the south.
    face(p, 1, -1);
    const a = new DirAnimator(SHEET, dirRow(e.fx, e.fy));
    shootAt(p);
    const seen = watch(p, a, 600);
    expect(seen.some((s) => s.bite)).toBe(false);
    const hurt = seen.find((s) => s.hurt);
    expect(hurt).toBeDefined();
    expect(hurt!.frame).toMatchObject({ anim: 'hurt', column: 1, dir: 'e' });
  });

  it('a foreseen bite that never comes stands back down', () => {
    const a = new DirAnimator(SHEET, row('s'));
    a.update(0, row('s'));
    a.bite(1000, true);
    // The snap is due at 1000 ms, so the jaws opened at 500 ms; frame 1 shows from 720 ms.
    a.update(800, row('s'));
    expect(a.frame(800)).toMatchObject({ anim: 'attack', column: 1 });
    a.update(1000 + 2 * DT * 1000 + 1, row('s'));
    expect(a.anim).toBe('idle');
  });
});
