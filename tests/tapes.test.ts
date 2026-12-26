/**
 * Golden tapes: recorded wins played again, shot for shot. Each must end in
 * exactly the state saved with it. A failure means the game now plays
 * differently. If that was the aim (new tuning numbers, a changed rule), record
 * the tapes again with `npm run tapes`; if not, it is a bug.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARENA_LIST, arenaData } from '../src/content/arenas';
import { DEFAULT_TUNING } from '../src/content/tuning';
import { playTape, stateHash, type Tape } from '../src/sim/tape';

interface TapeFile {
  readonly name: string;
  readonly expected: { readonly hash: string; readonly result: Record<string, string | number> };
  readonly tape: Tape;
}

const dir = new URL('./tapes/', import.meta.url);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as TapeFile);

const HELP = 'The game plays differently from when this tape was recorded. On purpose? Run "npm run tapes". Otherwise it is a bug.';

describe('golden tapes', () => {
  it('cover a normal and a hard course, and every boss arena', () => {
    expect(files.length).toBeGreaterThanOrEqual(20);
    for (const region of [1, 2, 3, 4]) expect(files.some((f) => f.name.startsWith(`r${region}-`)), `region ${region}`).toBe(true);
    for (const hard of [false, true]) expect(files.some((f) => f.tape.size?.hard === hard), `hard: ${hard}`).toBe(true);
    for (const a of ARENA_LIST) expect(files.some((f) => f.tape.boss?.arena === a.id), a.id).toBe(true);
  });

  for (const f of files) {
    it(`${f.name} ends exactly as recorded`, () => {
      let play;
      try {
        play = playTape(f.tape, { arenaData });
      } catch (e) {
        throw new Error(`${HELP}\n${(e as Error).message}`, { cause: e });
      }
      const result = { status: play.status, shotsTaken: play.shotNumber, shotsLeft: play.shots, health: play.health, stars: play.meter, clock: play.clock };
      // The plain numbers first: they say more than two different hashes.
      expect(result, HELP).toEqual(f.expected.result);
      expect(stateHash(play), HELP).toBe(f.expected.hash);
    }, 30_000);
  }

  it('notice a tiny change in the tuning', () => {
    const f = files.find((x) => x.name === 'r1-course')!;
    const tuning = { ...DEFAULT_TUNING, gravity: DEFAULT_TUNING.gravity * 1.001 };
    let hash = 'the tape could not be finished';
    try {
      hash = stateHash(playTape(f.tape, { arenaData, tuning }));
    } catch {
      // A shot that no longer fits is noticed too.
    }
    expect(hash).not.toBe(f.expected.hash);
  });
});
