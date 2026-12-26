/**
 * Course generator, part 2 (Milestone 5b design sheet, section 5.7): spend the
 * difficulty budget on enemies (in squads, busier towards the end of the
 * journey), obstacles and hazard pads, put loot in side pockets, set the
 * quota, and write an ordinary course file (format 3). The ground comes from
 * journey.ts. `generateAttempt` makes one try; validate.ts checks and retries.
 */
import { GEN, type OutlineDef } from '../content/gen.ts';
import { OBJECTS, type EnemyDef } from '../content/objects.ts';
import { DIRECTIONS, SURFACES, type Direction } from '../content/surfaces.ts';
import { heightChar, parseCourse, segmentsTouch, type Course } from '../sim/course.ts';
import { Rng } from '../sim/rng.ts';
import { shapeOf, type Corners } from '../sim/tileShape.ts';
import { buildTerrain, type Point, type Terrain, type TileSpec, type JourneySize } from './journey.ts';
import { TRAIT_RULES } from '../content/enemyMods.ts';
import { dressCost, fitDress, rollDress, rollRank, rollTheme, type Dress, type SquadTheme } from './dress.ts';
import { enemyHiddenStars, enemyStarValue, railTiles } from '../sim/course.ts';
import { SCENERY_SURFACES } from '../content/scenery.ts';

/** What the budget was spent on. */
export interface Spend {
  terrain: number;
  enemies: number;
  obstacles: number;
  hazards: number;
}

export interface GenMeta {
  readonly seed: string;
  readonly budget: number;
  readonly attempt: number;
  readonly terrain: Terrain;
  readonly spend: Spend;
  readonly enemies: number;
  readonly stars: number;
}

export type AttemptResult = { ok: true; raw: Record<string, unknown>; course: Course; meta: GenMeta } | { ok: false; reason: string };

interface PlacedObject {
  id: string;
  at: Point;
  path?: Point[];
  orient?: 'x' | 'y';
  drops?: string[];
  facing?: Direction;
  phase?: number;
  /** Milestone 8: a dressed enemy's rank, traits, element, spot and gear. */
  dress?: Dress;
  /** Round 2b: a switch, linked gate or drawbridge tile's link letter. */
  link?: string;
}

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const near = (a: Point, b: Point, r: number) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= r;
const key = (p: Point) => `${p[0]},${p[1]}`;

function weighted<T>(rng: Rng, items: readonly { item: T; weight: number }[]): T | null {
  const total = items.reduce((n, i) => n + i.weight, 0);
  if (total <= 0) return null;
  let r = rng.float(0, total);
  for (const i of items) if ((r -= i.weight) < 0) return i.item;
  return items[items.length - 1]!.item;
}

/** The stream of random numbers for one attempt. */
export function attemptRng(seed: string, budget: number, attempt: number, size?: JourneySize): Rng {
  // A size set by the run is part of the stream's name; without one, Milestone 5b seeds give the same courses.
  const s = size ? `/a${size.areas.join('-')}s${size.areaSize.join('-')}e${size.maxEnemies}` : '';
  return Rng.fromSeed(`gen/${seed}/${budget}/${attempt}${s}`);
}

export function generateAttempt(seed: string, budget: number, attempt: number, size?: JourneySize, outline?: OutlineDef): AttemptResult {
  const rng = attemptRng(seed, budget, attempt, size);
  const maxEnemies = size?.maxEnemies ?? GEN.maxEnemies;
  const tr = buildTerrain(rng.fork('terrain'), budget, size, outline);
  if (!tr.ok) return tr;
  const terrain = tr.terrain;
  const place = rng.fork('place');
  // Milestone 8: dressing enemies has its own stream, so layouts do not shift when the mix changes.
  const dressRng = rng.fork('dress');
  const mix = size?.mix;
  let oneLeaderLeft = !!(mix && size?.hard && mix.hardLeaders === 'one');
  const { width, height, start, exit } = terrain;
  const tiles = terrain.tiles.slice();
  const tileAt = (p: Point) => (p[0] < 0 || p[1] < 0 || p[0] >= width || p[1] >= height ? null : tiles[p[1] * width + p[0]]);
  const regionAt = (p: Point) => terrain.region[p[1] * width + p[0]] ?? -1;
  const used = new Set<string>(terrain.reserved);
  const objects: PlacedObject[] = [];
  const spend: Spend = { terrain: terrain.terrainCost, enemies: 0, obstacles: 0, hazards: 0 };

  // ---- Where things may go (sheet section 5.7) -------------------------------
  const islandKeys = new Set(terrain.islands.map(key));
  // Nothing within two tiles of a passage, so ramps, causeways and gap landings stay clear.
  const nearPassage = (p: Point) =>
    terrain.regions.some((r) => r.kind === 'passage' && p[0] >= r.rect.x - 2 && p[0] < r.rect.x + r.rect.w + 2 && p[1] >= r.rect.y - 2 && p[1] < r.rect.y + r.rect.h + 2);
  const ok = (p: Point) => {
    const t = tileAt(p);
    if (!t || used.has(key(p))) return false;
    if (dist(p, start) <= GEN.startClear || near(p, exit, 1)) return false;
    if (!SURFACES.get(t.surface)?.canHoldBall) return false;
    const sh = shapeOf(t.corners);
    if (!sh || sh.includes('2')) return false;
    const r = terrain.regions[regionAt(p)];
    if (!r || r.kind === 'passage' || nearPassage(p)) return false;
    if (islandKeys.has(key(p))) return true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!tileAt([p[0] + dx, p[1] + dy])) return false;
    return true;
  };
  const tilesOf = (ri: number): Point[] => {
    const r = terrain.regions[ri]!.rect;
    const out: Point[] = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (regionAt([x, y]) === ri) out.push([x, y]);
    return out;
  };
  const areaIdx = terrain.regions.map((r, i) => ({ r, i })).filter((a) => a.r.kind === 'area').map((a) => a.i);
  const pocketIdx = terrain.regions.map((r, i) => ({ r, i })).filter((a) => a.r.kind === 'pocket').map((a) => a.i);

  /** Straight runs of 3 to 5 free tiles inside one area, crossing no rail: lanes for Trundlers, sliding blocks and drifting Snatchwings. */
  const lanes = (ri: number): Point[][] => {
    const out: Point[][] = [];
    for (const p of tilesOf(ri)) {
      for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
        const len = place.int(3, 5);
        const run: Point[] = [];
        for (let k = 0; k < len; k++) run.push([p[0] + dx * k, p[1] + dy * k]);
        if (!run.every((q) => ok(q) && regionAt(q) === ri)) continue;
        // No cliff along the lane: neighbouring tiles at most half a tile apart.
        if (run.some((q, j) => j > 0 && Math.abs(Math.min(...tileAt(q)!.corners) - Math.min(...tileAt(run[j - 1]!)!.corners)) > 2)) continue;
        const a = { x: run[0]![0], y: run[0]![1] };
        const b = { x: run[len - 1]![0], y: run[len - 1]![1] };
        const crosses = terrain.rails.some((line) => line.slice(1).some((q, j) => segmentsTouch(a, b, { x: line[j]![0], y: line[j]![1] }, { x: q[0], y: q[1] })));
        if (!crosses) out.push(run);
      }
    }
    return out;
  };

  // ---- Enemies: squads, busier towards the end ------------------------------
  const afterTerrain = budget - spend.terrain;
  let enemyLeft = Math.min(afterTerrain, Math.max(Math.ceil(budget * GEN.enemyShare), Math.ceil(afterTerrain * GEN.enemyOfRest)));
  let enemyCount = 0;
  const enemySafe = (def: EnemyDef, p: Point) => {
    if (!ok(p)) return false;
    const outer = def.stats.outerRadius ?? 0;
    if (def.family === 'sentinel' && outer > 0 && dist(p, start) <= outer + 0.5) return false;
    if (def.behaviour.kind === 'burrow') {
      const t = tileAt(p)!;
      if (!['grass', 'rough'].includes(t.surface) || shapeOf(t.corners) !== '0000') return false;
    }
    return true;
  };
  const placeEnemy = (id: string, p: Point, path?: Point[]) => {
    const def = OBJECTS.get(id) as EnemyDef;
    if (path) {
      objects.push({ id, at: p, path: path.slice(1).length ? [path[path.length - 1]!] : [], phase: place.float(0, 1) });
      for (const q of path) used.add(key(q));
    } else objects.push({ id, at: p, facing: place.pick(DIRECTIONS) });
    used.add(key(p));
    enemyLeft -= def.cost;
    spend.enemies += def.cost;
    enemyCount++;
  };

  /** Dress the enemy just placed (Milestone 8), paying any extra cost from what is left. */
  const dressLast = (theme: SquadTheme, isLeader: boolean, room: number) => {
    const o = objects[objects.length - 1]!;
    const def = OBJECTS.get(o.id) as EnemyDef;
    let rank = rollRank(dressRng, mix!);
    if (isLeader) rank = Math.min(mix!.maxRank, rank + 1);
    const explosiveNear = objects.some((q) => q !== o && q.dress?.traits.includes('explosive') && dist(q.at, o.at) < TRAIT_RULES.explosiveSpacing);
    const d = fitDress(def, rollDress(dressRng, def, rank, theme, mix!, size?.oddsColumn ?? 0, explosiveNear), def.cost + room);
    if (!d) return;
    if (isLeader && d.rank > 0) oneLeaderLeft = false;
    const extra = dressCost(def, d) - def.cost;
    o.dress = d;
    enemyLeft -= extra;
    spend.enemies += extra;
  };
  const size_hard = !!size?.hard;

  // Ability carrier (60%) in the first or second area.
  let carrier: string | null = null;
  if (place.chance(GEN.carrierChance)) {
    const id = place.pick(GEN.carriers);
    const def = OBJECTS.get(id) as EnemyDef;
    const spots = areaIdx.slice(0, 2).flatMap(tilesOf).filter((p) => enemySafe(def, p));
    if (spots.length && def.cost <= enemyLeft) {
      placeEnemy(id, place.pick(spots));
      carrier = id;
    }
  }

  // Share the rest across areas, rising along the trail.
  const weights = areaIdx.map((_, k) => 1 + k * GEN.areaWeightRise);
  const total = weights.reduce((a, b) => a + b, 0);
  let carry = 0;
  // Fill from the end of the journey back, so later (busier) areas get their share before the enemy cap is reached.
  const budgetForAreas = enemyLeft;
  [...areaIdx.entries()].reverse().forEach(([k, ri], n) => {
    let share = Math.round((budgetForAreas * weights[k]!) / total) + carry;
    if (n === areaIdx.length - 1) share = enemyLeft;
    const startLeft = enemyLeft;
    const areaTiles = [...tilesOf(ri), ...terrain.islands.filter((p) => regionAt(p) === ri)];
    for (let guard = 0; guard < 8 && share > 0 && enemyCount < maxEnemies; guard++) {
      // A squad round an anchor tile.
      const free = areaTiles.filter((p) => ok(p));
      if (!free.length) break;
      const anchor = place.pick(free);
      const size = place.int(GEN.squadMin, GEN.squadMax);
      let added = 0;
      // Milestone 8: the squad's theme, and whether its first member leads it (one rank up).
      const theme: SquadTheme = mix ? rollTheme(dressRng, mix) : { kind: 'none' };
      let leader = false;
      if (mix) {
        if (size_hard && mix.hardLeaders === 'all') leader = true;
        // Region one's single hard-course leader: offered to each squad until one can afford it.
        else if (oneLeaderLeft) leader = true;
        else leader = dressRng.chance(mix.leader);
      }
      for (let m = 0; m < size && share > 0 && enemyCount < maxEnemies; m++) {
        const reserve = Math.max(0, GEN.minEnemies - enemyCount - 1);
        const choices: { item: () => void; weight: number }[] = [];
        for (const [id, weight] of Object.entries(GEN.enemyWeights)) {
          const def = OBJECTS.get(id) as EnemyDef | undefined;
          if (!def || def.cost > Math.min(share, enemyLeft - reserve)) continue;
          if (def.behaviour.kind === 'patrol') {
            const ls = lanes(ri).filter((l) => dist(l[0]!, anchor) <= 5);
            if (ls.length) {
              const lane = place.pick(ls);
              choices.push({ weight, item: () => placeEnemy(id, lane[0]!, lane) });
            }
          } else {
            const spots = areaTiles.filter((p) => dist(p, anchor) <= 4 && enemySafe(def, p));
            if (spots.length) {
              const p = place.pick(spots);
              choices.push({ weight, item: () => placeEnemy(id, p) });
            }
          }
        }
        const pick = weighted(place, choices);
        if (!pick) break;
        const before = enemyLeft;
        pick();
        if (mix) dressLast(theme, leader && added === 0, Math.max(0, Math.min(share - (before - enemyLeft), enemyLeft - reserve)));
        share -= before - enemyLeft;
        added++;
      }
      if (!added) break;
    }
    carry = Math.max(0, share);
    void startLeft;
  });
  if (enemyCount < GEN.minEnemies) return { ok: false, reason: 'too few enemies' };

  // ---- Obstacles and hazard pads -------------------------------------------
  let left = budget - spend.terrain - spend.enemies;
  const costOf = (id: string) => {
    const d = OBJECTS.get(id);
    return d && 'cost' in d ? d.cost : 99;
  };
  const snatcher = OBJECTS.get('snatchwing');
  const snatchCost = snatcher?.kind === 'snatcher' ? snatcher.cost : 2;
  const driftCost = snatcher?.kind === 'snatcher' ? snatcher.driftCost : 3;
  const allArea = areaIdx.flatMap(tilesOf);
  for (let guard = 0; guard < 40 && left > 0; guard++) {
    const free = allArea.filter((p) => ok(p));
    if (!free.length) break;
    const p = place.pick(free);
    const W = GEN.obstacleWeights;
    const options: { item: () => void; weight: number }[] = [];
    const blocker = place.pick(GEN.blockers);
    if (costOf(blocker) <= left) options.push({ weight: W.blocker!, item: () => { objects.push({ id: blocker, at: p }); spend.obstacles += costOf(blocker); used.add(key(p)); } });
    const crate = place.chance(0.3) ? 'secured-crate' : 'crate';
    if (costOf(crate) <= left) {
      options.push({
        weight: W.crate!,
        item: () => {
          const o: PlacedObject = { id: crate, at: p };
          if (crate === 'crate' && place.chance(GEN.crateHeartChance)) o.drops = ['heart'];
          objects.push(o);
          spend.obstacles += costOf(crate);
          used.add(key(p));
        },
      });
    }
    if (snatchCost <= left) options.push({ weight: W.snatcher!, item: () => { objects.push({ id: 'snatchwing', at: p }); spend.obstacles += snatchCost; used.add(key(p)); } });
    const ri = regionAt(p);
    const ls = lanes(ri).filter((l) => key(l[0]!) === key(p));
    if (ls.length) {
      const lane = ls[0]!;
      if (driftCost <= left) options.push({ weight: W.snatcher!, item: () => { objects.push({ id: 'snatchwing', at: p, path: [lane[lane.length - 1]!], phase: place.float(0, 1) }); spend.obstacles += driftCost; for (const q of lane) used.add(key(q)); } });
      if (costOf('sliding-block') <= left) options.push({ weight: W.slider!, item: () => { objects.push({ id: 'sliding-block', at: p, path: [lane[lane.length - 1]!], phase: place.float(0, 1) }); spend.obstacles += costOf('sliding-block'); for (const q of lane) used.add(key(q)); } });
    }
    if (carrier === 'leadgrub' && costOf('cracked-tile') <= left) options.push({ weight: W.crack!, item: () => { objects.push({ id: 'cracked-tile', at: p }); spend.obstacles += costOf('cracked-tile'); used.add(key(p)); } });
    // Hazard pads on flat tiles, never next to the start.
    const t = tileAt(p)!;
    if (shapeOf(t.corners) === '0000' && !near(p, start, 1)) {
      const hz = [...SURFACES.values()].filter((s) => s.cost !== undefined && s.cost <= left && s.id !== 'warp');
      if (hz.length) {
        const s = place.pick(hz);
        options.push({
          weight: W.hazard!,
          item: () => {
            const nt: TileSpec = { surface: s.id, corners: t.corners.map((c) => c + (s.raise ?? 0)) as unknown as Corners, ...(s.needsDir && { dir: place.pick(DIRECTIONS) }) };
            tiles[p[1] * width + p[0]] = nt;
            spend.hazards += s.cost!;
            used.add(key(p));
          },
        });
      }
    }
    const pick = weighted(place, options);
    if (!pick) break;
    pick();
    left = budget - spend.terrain - spend.enemies - spend.obstacles - spend.hazards;
  }

  // ---- Loot in side pockets (free), and a free shot orb ---------------------
  for (const pi of pocketIdx) {
    const spots = tilesOf(pi).filter((p) => ok(p) || (!used.has(key(p)) && tileAt(p) && dist(p, start) > GEN.startClear));
    if (!spots.length) continue;
    const p = spots[Math.floor(spots.length / 2)]!;
    const loot = place.pick(['crate', 'secured-crate', 'shot-orb']);
    objects.push({ id: loot, at: p });
    used.add(key(p));
  }
  if (place.chance(GEN.shotOrbChance)) {
    const free = allArea.filter((p) => ok(p));
    if (free.length) {
      const p = place.pick(free);
      objects.push({ id: 'shot-orb', at: p });
      used.add(key(p));
    }
  }

  // ---- Round 2a: the detail dial (sheet sections 1, 2.2 and 2.6) ---------------
  // Its own random stream, run after everything else, so a region-one course keeps its ground, set pieces
  // and enemies and only gains a few rocks and stumps.
  const detail = size?.detail;
  const detailRng = rng.fork('detail');
  // Owner, 2026-11-28 (trees sheet section 3): each grove picks one tree kind from the region's data, on its own
  // stream so nothing else about the course changes. Without a list (never in practice), dead trees as before.
  const groveRng = rng.fork('groves');
  const groveTrees = Object.entries(detail?.setPieces?.groveTrees ?? { 'dead-tree': 1 }).map(([item, weight]) => ({ item, weight }));
  for (const grove of terrain.trees) {
    const id = weighted(groveRng, groveTrees) ?? 'dead-tree';
    for (const p of grove) objects.push({ id, at: p });
  }
  const courseTiles = tiles.filter((t) => t).length;
  if (detail) {
    const wantObstacles = Math.round((detail.extraObstacles.per100 * courseTiles) / 100);
    const blockerWeights = Object.entries(detail.extraObstacles.weights).map(([item, weight]) => ({ item, weight }));
    for (let n = 0; n < wantObstacles; n++) {
      const free = allArea.filter((p) => ok(p));
      if (!free.length) break;
      const p = detailRng.pick(free);
      const id = weighted(detailRng, blockerWeights);
      if (!id) break;
      objects.push({ id, at: p });
      used.add(key(p));
    }
  }
  // Round 2b (sheet section 2): drawbridges and their switches, then maybe a linked gate across a passage.
  const links = 'abcdefghijklmnopqrstuvwxyz';
  let nextLink = 0;
  for (const d of terrain.drawbridges) {
    const link = links[nextLink++ % links.length]!;
    objects.push({ id: 'switch', at: d.switchAt, link });
    used.add(key(d.switchAt));
    for (const t of d.tiles) objects.push({ id: 'drawbridge', at: t, link });
  }
  if (detail?.linkedGateChance && detailRng.chance(detail.linkedGateChance)) {
    const passages = terrain.regions
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r.kind === 'passage' && r.name !== 'gap' && r.dir && r.rect.w > 0 && r.rect.h > 0);
    for (const { r } of detailRng.shuffle(passages)) {
      const acrossX = r.dir === 'ne' || r.dir === 'sw';
      const mid = acrossX ? r.rect.y + Math.floor(r.rect.h / 2) : r.rect.x + Math.floor(r.rect.w / 2);
      const gates: Point[] = [];
      const n = acrossX ? r.rect.w : r.rect.h;
      for (let k = 0; k < n; k++) {
        const p: Point = acrossX ? [r.rect.x + k, mid] : [mid, r.rect.y + k];
        if (tileAt(p) && !objects.some((o) => o.at[0] === p[0] && o.at[1] === p[1])) gates.push(p);
      }
      // Its switch in the area before the passage, at least 4 tiles from every part of the gate.
      const before = areaIdx.find((ai) => terrain.regions[ai]!.order === r.order);
      if (!gates.length || before === undefined) continue;
      const spots = tilesOf(before).filter((p) => ok(p) && gates.every((g) => dist(p, g) >= 4));
      if (!spots.length) continue;
      const link = links[nextLink % links.length]!;
      const sw = detailRng.pick(spots);
      objects.push({ id: 'switch', at: sw, link });
      used.add(key(sw));
      for (const g of gates) objects.push({ id: 'linked-gate', at: g, link, orient: acrossX ? 'x' : 'y' });
      break;
    }
  }
  const scenery = detail ? placeScenery(detailRng.fork('scenery'), detail.scenery, tiles, width, height, start, exit, objects, terrain.rails, courseTiles) : [];

  // ---- Quota: cracked-tile stars are a bonus ---------------------------------
  // Owner, 2026-11-18: the quota must not get easier when some enemies are worth more. Take 60% of the
  // star sources (each enemy, each star in a crate) and set the quota to what the richest that many give
  // (Milestone 8 sheet section 4.0). With every source worth 1 this is the old 60% of the stars.
  const sources: number[] = [];
  for (const o of objects) {
    const def = OBJECTS.get(o.id);
    if (def?.kind === 'enemy') {
      const extras = { rank: o.dress?.rank ?? 0, traits: o.dress?.traits ?? [], element: o.dress?.element ?? null, spot: o.dress?.spot ?? null, gear: o.dress?.gear ?? null };
      sources.push(enemyStarValue({ id: o.id, extras }) + enemyHiddenStars({ id: o.id, extras }));
    } else if (def?.kind === 'breakable' && def.breakBy === 'hit') for (const d of o.drops ?? def.drops) if (d === 'yellow-star') sources.push(1);
  }
  const stars = sources.reduce((a, b) => a + b, 0);
  if (stars < GEN.minQuota) return { ok: false, reason: 'too few stars' };
  const quota = Math.min(stars, Math.max(GEN.minQuota, quotaFor(sources)));

  const raw = writeCourse(`Generated #${seed} B${budget}`, width, height, tiles, start, exit, quota, objects, terrain.rails, scenery);
  const parsed = parseCourse(raw);
  if (!parsed.ok) return { ok: false, reason: `bad course: ${parsed.errors[0]}` };
  return { ok: true, raw, course: parsed.course, meta: { seed, budget, attempt, terrain, spend, enemies: enemyCount, stars } };
}

/**
 * The quota from the star sources (owner, 2026-11-18; sheet section 4.0):
 * the stars from the richest 60% of them. You must still beat as many things
 * as before, and the tough ones among them.
 */
export function quotaFor(sources: readonly number[]): number {
  const n = Math.round(sources.length * GEN.quotaShare);
  return [...sources].sort((a, b) => b - a).slice(0, n).reduce((a, b) => a + b, 0);
}

const LEGEND_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Write tiles, objects and rails as an ordinary course file (format 3). */
export function writeCourse(
  name: string,
  width: number,
  height: number,
  tiles: readonly (TileSpec | null)[],
  start: Point,
  exit: Point,
  quota: number,
  objects: readonly PlacedObject[],
  rails: readonly (readonly Point[])[] = [],
  scenery: readonly (readonly [string, number, number])[] = [],
): Record<string, unknown> {
  const legend: Record<string, unknown> = {};
  const keys = new Map<string, string>();
  const letter = (t: TileSpec) => {
    const k = `${t.surface}|${t.dir ?? ''}`;
    let c = keys.get(k);
    if (!c) {
      c = LEGEND_CHARS[keys.size]!;
      keys.set(k, c);
      legend[c] = t.dir ? { surface: t.surface, dir: t.dir } : t.surface;
    }
    return c;
  };
  const rows: string[] = [];
  for (let y = 0; y < height; y++) {
    const row: string[] = [];
    for (let x = 0; x < width; x++) {
      const t = tiles[y * width + x];
      if (!t) row.push('.');
      else {
        const [a, b, c, d] = t.corners;
        row.push(letter(t) + (a === b && b === c && c === d ? heightChar(a) : [a, b, c, d].map(heightChar).join('')));
      }
    }
    rows.push(row.join(' '));
  }
  return {
    format: 3,
    name,
    legend,
    tiles: rows,
    start: [start[0], start[1]],
    exit: [exit[0], exit[1]],
    quota,
    objects: objects.map((o) => ({
      id: o.id,
      at: [o.at[0], o.at[1]],
      ...(o.path && o.path.length && { path: o.path.map((p) => [p[0], p[1]]) }),
      ...(o.facing && { facing: o.facing }),
      ...(o.phase !== undefined && { phase: Math.round(o.phase * 100) / 100 }),
      ...(o.orient && { orient: o.orient }),
      ...(o.drops && { drops: o.drops }),
      ...(o.dress?.rank && { rank: o.dress.rank }),
      ...(o.dress?.traits.length && { traits: o.dress.traits }),
      ...(o.dress?.element && { element: o.dress.element }),
      ...(o.dress?.spot && { spot: o.dress.spot }),
      ...(o.dress?.gear && { gear: o.dress.gear }),
      ...(o.link && { link: o.link }),
    })),
    ...(rails.length && { rails: rails.map((l) => l.map((p) => [p[0], p[1]])) }),
    ...(scenery.length && { scenery: scenery.map((s) => [s[0], s[1], s[2]]) }),
  };
}

/**
 * Scenery (round 2a sheet section 2.6): props in small clusters on grass,
 * rough and sand, not on steep ground, the start, the exit, an object's tile,
 * a lane or a rail. For looks only; nothing else reads it.
 */
function placeScenery(
  rng: Rng,
  def: NonNullable<JourneySize['detail']>['scenery'],
  tiles: readonly (TileSpec | null)[],
  width: number,
  height: number,
  start: Point,
  exit: Point,
  objects: readonly PlacedObject[],
  rails: readonly (readonly Point[])[],
  courseTiles: number,
): [string, number, number][] {
  const blocked = new Set<string>([key(start), key(exit)]);
  for (const o of objects) {
    blocked.add(key(o.at));
    for (const q of o.path ?? []) blocked.add(key(q));
  }
  for (const k of railTiles(rails.map((l) => l.map((p) => ({ x: p[0], y: p[1] }))))) blocked.add(k);
  const fits = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height || blocked.has(`${x},${y}`)) return false;
    const t = tiles[y * width + x];
    if (!t || !SCENERY_SURFACES.has(t.surface)) return false;
    const sh = shapeOf(t.corners);
    return !!sh && !sh.includes('2');
  };
  const spots: Point[] = [];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (fits(x, y)) spots.push([x, y]);
  const weights = Object.entries(def.weights).map(([item, weight]) => ({ item, weight }));
  const want = Math.round((def.per100 * courseTiles) / 100);
  const taken = new Set<string>();
  const out: [string, number, number][] = [];
  const put = (p: Point) => {
    const id = weighted(rng, weights);
    if (!id) return;
    taken.add(key(p));
    const r2 = (v: number) => Math.round(v * 100) / 100;
    out.push([id, r2(p[0] + rng.float(0.2, 0.8)), r2(p[1] + rng.float(0.2, 0.8))]);
  };
  for (let guard = 0; out.length < want && guard < want * 4 && spots.length; guard++) {
    const anchor = rng.pick(spots);
    if (taken.has(key(anchor))) continue;
    put(anchor);
    // The rest of the cluster on neighbouring tiles.
    const extra = rng.int(def.cluster[0], def.cluster[1]) - 1;
    const around = rng.shuffle(
      [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]].map(([dx, dy]) => [anchor[0] + dx!, anchor[1] + dy!] as Point),
    );
    for (const q of around.slice(0, extra)) {
      if (out.length >= want) break;
      if (fits(q[0], q[1]) && !taken.has(key(q))) put(q);
    }
  }
  return out;
}
