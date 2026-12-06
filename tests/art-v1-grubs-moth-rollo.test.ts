/**
 * Owner, 2026-12-05: five art deliveries put into the game (art/source/
 * embergrub-v1, hopgrub-v1, whirlgrub-v1, glowmoth-v1, rollo-v1). These check
 * the data matches the deliveries, the sprites are in the manifest with the
 * right sizes and anchors, and the animators follow the handoff notes.
 */
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import manifestJson from '../assets/manifest.json';
import { ENEMY_ANIMS } from '../src/content/enemyAnims';
import { HERO_ANIMS } from '../src/content/heroAnims';
import { EnemyAnimator, frameStart, stripLength } from '../src/render/enemyAnim';
import { HeroAnimator } from '../src/render/heroAnim';
import { decodePng } from '../tools/png';

const manifest = manifestJson as unknown as { sprites: Record<string, { frameWidth: number; frameHeight: number; frames: string[]; anchor: [number, number] }> };

describe('ability grubs (Embergrub, Hopgrub, Whirlgrub v1)', () => {
  for (const id of ['embergrub', 'hopgrub', 'whirlgrub']) {
    const sheet = ENEMY_ANIMS.get(id)!;
    const delivered = JSON.parse(readFileSync(`art/source/${id}-v1/animations.json`, 'utf8')) as { animations: Record<string, { frameDurationsMs: number[] }> };

    it(`${id}: timings and strips as delivered, with no move or attack`, () => {
      for (const name of ['idle', 'hurt', 'defeat'] as const) {
        const spec = sheet.animations[name];
        expect(spec.durationsMs).toEqual(delivered.animations[name]!.frameDurationsMs);
        const sprite = manifest.sprites[spec.art.left]!;
        expect(spec.art.right).toBe(spec.art.left);
        expect(sprite.frames.length).toBe(spec.frames);
        expect([sprite.frameWidth, sprite.frameHeight]).toEqual([18, 16]);
        expect(sprite.anchor).toEqual([9, 14]);
      }
      expect(sheet.animations.move).toBeUndefined();
      expect(sheet.animations.attack).toBeUndefined();
      expect(manifest.sprites[id]!.anchor).toEqual([9, 14]);
    });

    it(`${id}: idle loops, hurt plays once and returns to idle, defeat removes it; it never bites`, () => {
      const a = new EnemyAnimator(sheet);
      a.update(0, 0, false);
      expect(a.frame(0)!.anim).toBe('idle');
      expect(a.frame(1700)!.frame).toBe(0); // the loop is 1680 ms long
      a.bite(100);
      expect(a.anim).toBe('idle');
      a.hurt(2000);
      expect(a.frame(2100)!.anim).toBe('hurt');
      a.update(2000 + stripLength(sheet.animations.hurt), 0, false);
      expect(a.anim).toBe('idle');
      a.defeat(3000);
      a.update(3000 + stripLength(sheet.animations.defeat) - 1, 0, false);
      expect(a.frame(3000 + stripLength(sheet.animations.defeat) - 1)!.frame).toBe(4);
      a.update(3000 + stripLength(sheet.animations.defeat), 0, false);
      expect(a.removed).toBe(true);
    });
  }
});

describe('Glowmoth v1', () => {
  const sheet = ENEMY_ANIMS.get('glowmoth')!;

  it('every strip uses the hover anchor; hurt and defeat are taller below it', () => {
    const heights: Record<string, number> = { idle: 14, move: 14, hurt: 18, defeat: 24 };
    for (const name of ['idle', 'move', 'hurt', 'defeat'] as const) {
      for (const side of ['left', 'right'] as const) {
        const sprite = manifest.sprites[sheet.animations[name]!.art[side]]!;
        expect(sprite.anchor).toEqual([10, 12]);
        expect([sprite.frameWidth, sprite.frameHeight]).toEqual([20, heights[name]]);
      }
    }
    expect(sheet.animations.attack).toBeUndefined();
  });

  it('keeps the flap going when it stops or turns round (idle and move share poses)', () => {
    const a = new EnemyAnimator(sheet, 'right');
    const move = sheet.animations.move!;
    a.update(0, 1, true);
    const t = frameStart(move, 2) + 10; // move frame 2
    a.update(t, 1, true);
    expect(a.frame(t)!.frame).toBe(2);
    // A pause at the turn: idle, still on frame 2.
    a.update(t + 8, 0, false);
    expect(a.anim).toBe('idle');
    expect(a.frame(t + 8)!.frame).toBe(2);
    // Off the other way: move again, frame 2, now facing left.
    a.update(t + 16, -1, true);
    expect(a.frame(t + 16)).toMatchObject({ anim: 'move', frame: 2, facing: 'left' });
  });

  it('holds its facing through hurt and defeat', () => {
    const a = new EnemyAnimator(sheet, 'left');
    a.update(0, -1, true);
    a.hurt(10);
    a.update(20, 1, true);
    expect(a.frame(20)).toMatchObject({ anim: 'hurt', facing: 'left', art: 'glowmoth-hurt-left' });
    a.defeat(30);
    a.update(40, 1, true);
    expect(a.frame(40)).toMatchObject({ anim: 'defeat', facing: 'left' });
  });
});

describe('Rollo v1', () => {
  const sheet = HERO_ANIMS.get('rollo')!;
  const curlLen = stripLength(sheet.curl);
  const uncurlLen = stripLength(sheet.uncurl);

  it('uses the delivered playback timings and 32 x 32 sprites', () => {
    const playback = JSON.parse(readFileSync('art/source/rollo-v1/playback.json', 'utf8')) as Record<string, { durationMs: number[] }>;
    // The walking places' idle is the v1 strip; the course strips (gameplay v3) keep the same timings.
    expect(sheet.townIdle.art.right).toBe('rollo-idle');
    expect(sheet.townIdle.durationsMs).toEqual(playback['rollo-idle']!.durationMs);
    expect(sheet.idle.durationsMs).toEqual(playback['rollo-idle']!.durationMs);
    expect(sheet.curl.durationsMs).toEqual(playback['rollo-curl']!.durationMs);
    expect(sheet.uncurl.durationsMs).toEqual(playback['rollo-uncurl']!.durationMs);
    expect(sheet.roll.durationsMs).toEqual(playback['ball']!.durationMs);
    for (const id of ['armadillo', 'armadillo-left', 'ball', 'rollo-idle', 'rollo-curl', 'rollo-uncurl']) {
      expect([manifest.sprites[id]!.frameWidth, manifest.sprites[id]!.frameHeight]).toEqual([32, 32]);
    }
    expect(manifest.sprites['armadillo-left']!.anchor).toEqual([15, 30]);
    expect(manifest.sprites['ball']!.anchor).toEqual([16, 30]);
  });

  it('idle, then curl while charging (held curled), the roll, then uncurl back to idle', () => {
    const h = new HeroAnimator(sheet);
    h.update(0, 'stand', 'dr', false);
    expect(h.frame(0, 'dr')).toMatchObject({ state: 'idle', art: 'rollo-idle-gameplay' });
    h.update(1000, 'charge', 'dr', false);
    expect(h.frame(1000, 'dr')).toMatchObject({ state: 'curl', frame: 0 });
    h.update(1000 + curlLen + 500, 'charge', 'dr', false);
    expect(h.frame(1000 + curlLen + 500, 'dr')).toMatchObject({ state: 'curl', frame: 4 });
    h.update(3000, 'roll', 'dr', true);
    expect(h.frame(3000, 'dr')).toMatchObject({ state: 'ball', art: 'ball-gameplay', frame: 0 });
    h.update(3100, 'roll', 'dr', true);
    expect(h.frame(3100, 'dr')!.frame).toBe(1);
    // Knocked flat, not moving: the roll holds its frame.
    h.update(3500, 'roll', 'dr', false);
    expect(h.frame(3500, 'dr')!.frame).toBe(1);
    h.update(4000, 'stand', 'dr', false);
    expect(h.frame(4000, 'dr')).toMatchObject({ state: 'uncurl', frame: 0 });
    h.update(4000 + uncurlLen, 'stand', 'dr', false);
    expect(h.frame(4000 + uncurlLen, 'dr')!.state).toBe('idle');
  });

  it('a shot released early skips the rest of the curl', () => {
    const h = new HeroAnimator(sheet);
    h.update(0, 'charge', 'dr', false);
    h.update(200, 'roll', 'dr', true);
    expect(h.frame(200, 'dr')!.state).toBe('ball');
  });

  it('a dropped charge still on the standing frame goes straight back to idle; later it uncurls', () => {
    const h = new HeroAnimator(sheet);
    h.update(0, 'charge', 'dr', false);
    h.update(100, 'stand', 'dr', false);
    expect(h.frame(100, 'dr')!.state).toBe('idle');
    h.update(200, 'charge', 'dr', false);
    h.update(900, 'stand', 'dr', false);
    expect(h.frame(900, 'dr')!.state).toBe('uncurl');
  });

  it('in another facing: standing shows the plain frame, the curl skips the down-right pose, the uncurl ends before it', () => {
    const h = new HeroAnimator(sheet);
    h.update(0, 'stand', 'ul', false);
    expect(h.frame(0, 'ul')).toBeNull();
    h.update(10, 'charge', 'ul', false);
    expect(h.frame(10, 'ul')!.frame).toBe(1);
    h.update(500, 'roll', 'ul', true);
    h.update(1000, 'stand', 'ul', false);
    h.update(1000 + frameStart(sheet.uncurl, 3), 'stand', 'ul', false);
    expect(h.frame(1000 + frameStart(sheet.uncurl, 3), 'ul')).toBeNull();
  });
});

describe('Rollo gameplay v3 (owner, 2026-12-06: the smaller art on courses only)', () => {
  const sheet = HERO_ANIMS.get('rollo')!;
  const dir = 'art/source/rollo-gameplay-v3';
  const fragment = JSON.parse(readFileSync(`${dir}/manifest-fragment.json`, 'utf8')) as typeof manifest;
  const playback = JSON.parse(readFileSync(`${dir}/playback.json`, 'utf8')) as Record<string, { sprite: string; durationMs: number[] }>;

  it('every delivered sprite is in the manifest as delivered: 20 x 20 frames, same frame names and anchors, same pixels', () => {
    for (const [id, entry] of Object.entries(fragment.sprites)) {
      const m = manifest.sprites[id]!;
      expect([m.frameWidth, m.frameHeight]).toEqual([20, 20]);
      expect(m.frames).toEqual(entry.frames);
      expect(m.anchor).toEqual(entry.anchor);
      expect(readFileSync(`assets/sprites/${id}.png`).equals(readFileSync(`${dir}/sprites/${id}.png`))).toBe(true);
      expect(manifest.sprites[`${id}~n`]).toBeDefined();
    }
  });

  it('the course strips are the gameplay art, with the delivered timings', () => {
    for (const [name, key] of [['idle', 'rollo-idle-gameplay'], ['curl', 'rollo-curl-gameplay'], ['uncurl', 'rollo-uncurl-gameplay'], ['roll', 'ball-gameplay']] as const) {
      expect(sheet[name].art).toEqual({ right: playback[key]!.sprite, left: playback[key]!.sprite });
      expect(sheet[name].durationsMs).toEqual(playback[key]!.durationMs);
      expect(sheet[name].frames).toBe(manifest.sprites[playback[key]!.sprite]!.frames.length);
    }
    expect(sheet.courseWalk).toEqual({ right: 'armadillo-gameplay', left: 'armadillo-left-gameplay' });
    expect(manifest.sprites[sheet.courseWalk.right]!.frames).toContain('dr-stand');
    expect(manifest.sprites[sheet.courseWalk.left]!.frames).toContain('ul-stand');
    expect(sheet.courseBall).toBe('ball-gameplay');
  });

  it('the walking places keep the larger v1 art', () => {
    expect([manifest.sprites[sheet.townIdle.art.right]!.frameWidth, manifest.sprites['armadillo']!.frameWidth, manifest.sprites['ball']!.frameWidth]).toEqual([32, 32, 32]);
  });
});

describe('PNG reader: packed palette images (the Hopgrub v1 strips are 4-bit)', () => {
  function chunk(kind: string, body: Uint8Array): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    return Buffer.concat([len, Buffer.from(kind, 'ascii'), Buffer.from(body), Buffer.alloc(4)]);
  }

  it('reads a 3 x 1, 4-bit palette image with transparency', () => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(3, 0);
    ihdr.writeUInt32BE(1, 4);
    ihdr[8] = 4;
    ihdr[9] = 3;
    // One row: filter 0, then indexes 2, 0, 1 packed two to a byte.
    const raw = Uint8Array.from([0, 0x20, 0x10]);
    const png = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('PLTE', Uint8Array.from([0, 0, 0, 255, 0, 0, 0, 0, 255])),
      chunk('tRNS', Uint8Array.from([0])),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', new Uint8Array(0)),
    ]);
    const img = decodePng(png);
    expect(Array.from(img.data)).toEqual([0, 0, 255, 255, 0, 0, 0, 0, 255, 0, 0, 255]);
  });
});
