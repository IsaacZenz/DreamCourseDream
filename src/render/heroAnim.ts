/**
 * Hero animation controller (owner, 2026-12-05: the Rollo v1 art).
 *
 * Plain TypeScript with no Phaser, so it can be unit tested in Node. Display
 * only: it decides which strip and frame to draw from what the hero is doing,
 * and never changes the game. The strips are data (src/content/heroAnims.ts).
 *
 * What the hero is doing, each frame:
 * - `stand`: not rolling and not charging a shot;
 * - `charge`: holding to charge the shot (the curl plays, then holds curled);
 * - `roll`: a shot or a knock is moving it (the ball loop; it advances only
 *   while the ball actually moves, so a ball knocked flat holds still).
 */
import type { HeroAnimSheet } from '../content/heroAnims.ts';
import { frameAt, frameStart, stripLength } from './enemyAnim.ts';

export type HeroMode = 'stand' | 'charge' | 'roll';
export type HeroFacing = 'dr' | 'dl' | 'ur' | 'ul';
type HeroState = 'idle' | 'curl' | 'ball' | 'uncurl';

/** A strip and frame to draw; null means the plain standing frame for the facing. */
export interface HeroFrame {
  readonly state: HeroState;
  readonly art: string;
  readonly frame: number;
}

const EPS = 1e-6;

export class HeroAnimator {
  state: HeroState = 'idle';
  /** When the current strip started (ms). */
  private start = 0;
  /** Time spent actually moving while rolled up (ms): drives the ball loop. */
  private rolled = 0;
  private last: number | null = null;

  private readonly sheet: HeroAnimSheet;

  constructor(sheet: HeroAnimSheet) {
    this.sheet = sheet;
  }

  /** One frame on. `moving`: the ball moved since the last frame (only matters while rolling). */
  update(now: number, mode: HeroMode, facing: HeroFacing, moving: boolean): void {
    const dt = this.last === null ? 0 : Math.max(0, now - this.last);
    this.last = now;
    const s = this.sheet;
    if (mode === 'roll') {
      if (this.state !== 'ball') {
        this.state = 'ball';
        this.rolled = 0;
      } else if (moving) this.rolled += dt;
      return;
    }
    if (mode === 'charge') {
      if (this.state === 'idle' || this.state === 'uncurl') {
        this.state = 'curl';
        // Outside its own view the curl skips its first frame (the view's standing pose).
        this.start = now - (facing === s.view ? 0 : frameStart(s.curl, 1));
      }
      return;
    }
    // Standing.
    if (this.state === 'ball') this.go('uncurl', now);
    else if (this.state === 'curl') {
      // The charge was dropped: still standing in the first frame goes straight back to idle.
      if ((frameAt(s.curl, now - this.start) ?? s.curl.frames - 1) === 0) this.go('idle', now);
      else this.go('uncurl', now);
    } else if (this.state === 'uncurl') {
      const t = now - this.start;
      // Outside its own view it ends before its last frame (the view's standing pose).
      const end = facing === s.view ? stripLength(s.uncurl) : frameStart(s.uncurl, s.uncurl.frames - 1);
      if (t >= end - EPS) this.go('idle', now);
    }
  }

  private go(state: HeroState, now: number): void {
    this.state = state;
    this.start = now;
  }

  /** What to draw at `now`, or null for the plain standing frame of `facing`. */
  frame(now: number, facing: HeroFacing): HeroFrame | null {
    const s = this.sheet;
    const t = now - this.start;
    switch (this.state) {
      case 'idle':
        return facing === s.view ? { state: 'idle', art: s.idle.art.right, frame: frameAt(s.idle, t) ?? 0 } : null;
      case 'curl':
        return { state: 'curl', art: s.curl.art.right, frame: frameAt(s.curl, t) ?? s.curl.frames - 1 };
      case 'uncurl':
        return { state: 'uncurl', art: s.uncurl.art.right, frame: frameAt(s.uncurl, t) ?? s.uncurl.frames - 1 };
      case 'ball':
        return { state: 'ball', art: s.roll.art.right, frame: frameAt(s.roll, this.rolled) ?? 0 };
    }
  }
}
