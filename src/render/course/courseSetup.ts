/**
 * What a course starts from: the seed, the address-line testing aids, the practice
 * green's loadout, and the choices kept from one course to the next.
 */
import { GEN } from '../../content/gen';
import type { GenOptions, GenResult } from '../../gen/validate';
import { Rng } from '../../sim/rng';
import type { ShotType } from '../../sim/ball';
import { COURSE_MODS, type CourseMod } from '../../content/modifiers';
import type { Direction } from '../../content/surfaces';
import { botShotsFor } from '../../content/run';
import { mixFor, regionDefFor, loadoutOf } from '../../sim/run';
import { session } from '../runSession';
import { biomeForRegion } from '../../content/biomes';
import type { Loadout } from '../../sim/play';

/** The practice green's loadout: the run's gear, ability and upgrades, full health, no course modifier. */
export function practiceLoadout(): Loadout {
  const run = session.run!;
  const out: Loadout & { health?: number } = { ...loadoutOf(run), courseMod: null };
  delete out.health;
  return out;
}

/** Generated courses (Milestone 5): the budget in use, and the last course made (kept so R does not regenerate). */
export const gen: { budget: number | null; last: { result: GenResult; ms: number } | null } = { budget: null, last: null };

/** Testing aid (round 2b): ?mod=wind|lowGravity|darkness (and &dir=ne|se|sw|nw for wind) gives a test course that modifier. */
export function testCourseMod(): CourseMod | null {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('mod');
  if (!id || !COURSE_MODS.has(id)) return null;
  const dir = params.get('dir') as Direction | null;
  const st = Number(params.get('strength'));
  const strength = st === 1 || st === 2 || st === 3 ? st : 2;
  return id === 'wind' ? { id: 'wind', dir: dir && ['ne', 'se', 'sw', 'nw'].includes(dir) ? dir : 'ne', strength } : { id: id as CourseMod['id'] };
}

export function testRegionOpts(): GenOptions {
  return { ...testRegionSize(), ...testEdges() };
}

/** Testing aid (natural edges, 2026-12-07): ?edges=0 gives the test course the old rectangular areas, to compare. */
function testEdges(): GenOptions {
  return new URLSearchParams(window.location.search).get('edges') === '0' ? { outline: { ...GEN.outline, enabled: false } } : {};
}

/**
 * Testing aid (round 2a): ?region=N makes the generated test course the size,
 * mix and detail of a late course in region N (after 6 counted nodes), so the
 * detail dial and scenery can be seen without playing a run there.
 */
function testRegionSize(): GenOptions {
  const n = Number(new URLSearchParams(window.location.search).get('region'));
  const mod = testCourseMod();
  if (!n) return mod ? { loadout: { courseMod: mod } } : {};
  const r = regionDefFor(n);
  const areas = Math.min(r.areas.max, r.areas.start + Math.floor(6 / r.areas.every));
  const lfScale = biomeForRegion(n).landformScale;
  return {
    size: { areas: [areas, areas], areaSize: r.areaSize, maxEnemies: r.maxEnemies, botShots: botShotsFor(areas), mix: mixFor(n), detail: r.detail, ...(Object.keys(lfScale).length && { landformScale: lfScale }) },
    ...(mod && { loadout: { courseMod: mod } }),
  };
}

/** Shot settings the player has chosen. Kept across course switches. */
export const settings = { type: 'ground' as ShotType, top: 0, side: 0, quickShot: false, help: true };

/** Six letters and digits from a random stream, for the next generated course's seed. */
export function seedFrom(rng: Rng): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 6; i++) out += chars[rng.int(0, 35)];
  return out;
}

/** A short random seed for a new course. The display may use Math.random; the simulation never does. */
export function newSeed(): string {
  return Math.floor(Math.random() * 36 ** 6)
    .toString(36)
    .toUpperCase()
    .padStart(6, '0');
}
