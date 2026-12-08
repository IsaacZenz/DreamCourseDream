# Natural edges: design sheet

**Status: signed off by the owner (2026-12-08) with the changes in section 6. Part A built the same day (section 7) and put on the test build; the owner said "good, proceed". Part B built the same day (section 8); waiting for the owner's playtest.**

## 1. The idea (owner, 2026-12-07)

> "I do not want all the maps to be squares. I want it to look a little more natural."

Two ideas from the owner:

1. Make the courses' outlines more natural, with rounder areas.
2. Keep the layout as it is, but give the island's outer walls a rougher look, with rocky cliff sections stepping down towards the surface.

**Recommendation (agreed in the chat, 2026-12-07): do both, in this order.**

- **Part A (idea 1)** changes the generator and fixes what makes the courses look square.
- **Part B (idea 2)** is display only. It is added after Part A is playtested.

### Why the courses look square today

`src/gen/journey.ts` builds every course as a chain of rectangles, one per area, joined by passages (ramps, causeways, gaps...). Nothing changes the outline afterwards, so every edge of the island is a straight line.

### What must stay true

- **Walls stay on grid lines** (decided in `docs/DESIGN.md`, "Walls are always along grid lines"). So "rounder" means rounded in whole tiles, like a circle in pixel art. True smooth curves are not on the table: the ball's wall physics would have to be rewritten.
- **Going off the edge works exactly as today**: lose 1 health and your held ability, then go back to the last resting spot.
- **Every course is still checked by the validator** (rule 6) before the player sees it.
- **Same seed gives the same course** (rule 3). The new randomness comes from the course's seeded generator, in its own stream (`rng.fork('outline')`).

## 2. Part A: natural outlines (generator)

After an area's rectangle is built, its outline is **worn away**: corners are rounded, and the edges get gentle bays. Tiles are only ever **removed**, never added, so no new slopes or cliffs appear inside the area. The only new walls are the island's outer edge, which already exists.

### 2.1 What happens to each area

| Step | What it does | Starting number |
|---|---|---|
| Round the corners | Each corner of the area that faces open air loses a quarter-circle of tiles (pixel-art rounding). | radius 2 to 4 tiles, random per corner (`cornerRadius: [2, 4]`) |
| Wobble the edges | Each open side gets a smooth in-and-out pattern: a random depth is chosen every few tiles and smoothly blended between. The side is eaten in by that many tiles. | depth 0 to 2 tiles (`edgeDepth: [0, 2]`); a new depth every 3 to 5 tiles (`edgeWavelength: [3, 5]`) |
| Safety limit | If wearing would leave an area with less than this share of its tiles, the wobble is made shallower and tried again, and finally skipped. | keep at least 80% (`minKeep: 0.8`) |
| Some stay sharp (owner, 2026-12-08) | Not every edge is worn: a whole area can keep its rectangle, a side can stay straight, a corner can stay square. | whole area 10% (`plainAreaChance: 0.1`), straight side 20% (`straightSideChance: 0.2`), square corner 25% (`squareCornerChance: 0.25`) |

**A better method than random holes:** removing tiles at random looks moth-eaten, not natural. The smooth pattern gives bays and points like a real coastline. That is why the depth is chosen every few tiles and blended, not chosen per tile.

### 2.2 What is never worn away

A tile is kept if any of these is true:

- It is in a **passage** or a **side pocket**, or within 2 tiles of one. This keeps every ramp and causeway mouth full width, and the landing on both sides of a **gap** exactly as long as today, so the jumps stay as tuned.
- It is within `padRadius` (3) of the **start** or the **exit**.
- It is not plain grass: water, sand, spikes or anything a set piece put there. A tile next to a pond's water is also kept, so ponds never spill over the edge.
- The side it is on does not face open air, for example where two regions touch.

### 2.3 When it happens in the generator

1. Areas, passages and the trail are laid out (as today).
2. Side pockets are added (as today).
3. Set pieces and trees are placed (as today).
4. **New: outlines are worn away**, keeping everything in 2.2 and the set pieces, trees and drawbridge switches with a tile of plain ground round them. *(Changed while building, 2026-12-08: the sheet first had this before the set pieces, but a moat spans its whole area almost to the edges, so wearing first would have blocked nearly every moat.)*
5. **Changed: edge treatment** (rails, low rims, bare drops) follows the **real outline**, not the rectangle's side:
   - **Rails** follow the outline tile by tile, turning a rounded corner with a diagonal piece. Rails are already lines through tile centres, and diagonal pieces are already allowed (interior rails use them).
   - **Low rims** raise the edge tiles along the outline, as today.
   - **Bare drops** cost the same per tile as today (`bareTilesPerCost`).
6. Enemies, stars and gear are placed, then the validator checks the course (as today).

### 2.4 Numbers

All in `src/content/gen.ts`, as a new `GEN.outline` block, so they can be tuned without touching logic:

```
outline: {
  enabled: true,
  cornerRadius: [2, 4],
  edgeDepth: [0, 2],
  edgeWavelength: [3, 5],
  minKeep: 0.8,
}
```

`enabled: false` turns it all off and gives today's rectangles again. This is useful for comparing.

### 2.5 Side effects to know about

- **Every seed gives a different course than before.** Set pieces and enemies land in different spots because the ground has changed. A run saved mid-way before this update would regenerate different courses when continued.
- **Areas get about 10% smaller** on average (at most 20%). If courses then feel cramped, raise `areaSize` in `src/content/run.ts` by 1. **Owner, 2026-12-08: playtest first, then decide.**
- **Out of scope (owner, 2026-12-08):** courses only. Towns, the crossroads, the cache and boss arenas will be redesigned by hand later.

### 2.6 Tests to add

- The same seed gives the same outline twice (determinism).
- With `enabled: false`, every area is a full rectangle. *(Also checked once by hand while building: with `enabled: false`, 120 courses, including late-region ones with moats, came out byte-for-byte identical to the generator before this change.)*
- Over many seeds: no start, exit, passage, pocket, set piece or tree tile is ever removed; every area keeps at least 80%; every course still passes the validator; the rejection rate does not rise noticeably. The rate is reported in the test output.
- Rails along a worn edge lie only on edge tiles, and every rail piece is straight or diagonal.

## 3. Part B: stepped cliff shelves (display only)

Built **after** Part A has been playtested.

Below the outer edge, a few **rocky shelves** step down from the cliff towards the surface (sea, swamp, brambles, clouds), so the island looks like a rough rock that is wider at the bottom, not a cut-out block.

### 3.1 What the player sees

- **What a shelf is:** a 1-tile-wide strip just outside the island's edge. Its flat top is **bare rock** (never the checkered grass), with its own short cliff face down to the surface. Occasionally a second, lower shelf sits outside the first, so the cliff steps down twice.
- **Where they go:** only where the cliff above is tall enough for a shelf to be clearly below the playing ground: at least 2 height steps from the shelf top up to the ground (`minDrop: 2`). Shelves run along the edge in pieces 2 to 5 tiles long (`run: [2, 5]`), with plain cliff between them.
- **How much:** about 40% of the outer edge has a shelf (`coverage: 0.4`), and about a third of those get a second step (`secondStep: 0.35`).
- **Height:** a shelf top sits 1 or 2 steps above the surface (`height: [1, 2]`, measured up from height −4, where the cliffs end today).
- **Which edge looks how** is fixed by the course seed and the tile, the same way the wall textures pick their look. It never changes between frames, camera moves or reloads.
- The foam, mud, vines or wisps where the cliff meets the surface move to the bottom of the shelf.

### 3.2 Why it cannot change play

- Shelves are drawn by the display code (`src/render/`), like the sea around the island. They are not tiles: the simulation, the generator and the validator never see them.
- A ball that goes off the edge is out of bounds exactly as today, even if it flies over a shelf.
- **To avoid misleading the player:** shelves are bare rock and always at least 2 steps below the edge, so they read as cliff, not ground. A falling ball is drawn **behind** the shelves (it drops past the rocks), never sitting on top of one.

### 3.3 Art

Placeholder art drawn by code in the game's own style. It is swappable through the asset manifest like everything else: a drawn file in `art/drawn/` with the same id replaces it with no code change.

| Sprite id | What it is |
|---|---|
| `shelf-top-<theme>` | A rock shelf's flat top, per theme (day: grey-brown rock with a few tufts; bog: wet dark rock with moss; thornwood: dark rock with thorn sprigs; starfall: pale rock with faint glints; endless themes reuse the nearest) |
| `shelf-face-<theme>` | The shelf's short cliff face, using the same organic wall texture approach as the main cliffs |

Numbers live in `src/content/surroundings.ts` as a `SHELVES` block, with an on/off switch next to the existing surroundings switch.

## 4. Playtest list (after each part is built)

**Part A**
- Play 5 to 10 courses. Do they still look square? Are the bays too shallow, too deep or about right?
- Do the rails along curved edges look and behave right? Does the ball ever slip through a diagonal rail corner?
- Do the ramps, causeways and gaps feel the same as before?
- Does any course feel cramped?

**Part B**
- Do the shelves ever make you think the ball would land on them?
- Do they look like rock stepping down, or like floating platforms?

## 5. Questions for the owner

Each has a default that will be used if the owner signs off without changing it.

| # | Question | Default |
|---|---|---|
| Q1 | How deep can the edges wobble? | 0 to 2 tiles in from the edge, corners rounded 2 to 4 tiles |
| Q2 | Towns, crossroads, cache and boss arenas too? | Not now: courses first |
| Q3 | Can the shelves ever catch the ball? | No, display only |
| Q4 | Should areas grow a little to make up for the lost tiles? | No: playtest first, then raise `areaSize` if needed |
| Q5 | Build Part B straight after Part A, or wait for a playtest of A? | Wait for a playtest of A |

## 6. Sign-off (owner, 2026-12-08)

| # | Owner's answer |
|---|---|
| Q1 | The default (0 to 2 tiles, corners 2 to 4), **and some edges and areas should stay sharp, just not all of them.** Added as `plainAreaChance`, `straightSideChance` and `squareCornerChance` (section 2.1). |
| Q2 | Courses only. The other places will be redesigned by hand in the future. |
| Q3 | Shelves catching the ball was fine with the owner "if it's not going to make it more complicated". It would: shelves would have to be real ground (validator and bot changes), and a ball on a shelf 2 or more steps below the edge could not climb back (climb limit 2 steps), so it would need a rescue rule. **So shelves stay display only.** |
| Q4 | Yes to growing areas if needed, but playtest first. |
| Q5 | Wait for a playtest of Part A before building Part B. |

## 7. Built (2026-12-08): Part A

- `src/gen/outline.ts`: wears one area (corner rounding, smooth bays, tidy-up of one-tile slots and spurs, the 80% and one-piece checks).
- `src/gen/journey.ts`: calls it after the set pieces; the edge pass (rails, rims, bare drops) now follows the real outline, joining a run diagonally where the outline steps one tile in or out. On a plain rectangle it gives exactly the old runs.
- `src/content/gen.ts`: the numbers, in `GEN.outline`.
- Testing aid: add `&edges=0` to a generated test course's address to get the old rectangular areas, to compare. (The two will usually be different courses, since the course checker may accept a different attempt.)
- Tests: `tests/outline.test.ts`. Also, the "busier towards the end" test in `tests/gen.test.ts` now uses its own sample of 480 courses: its margin is a few percent and the old 160-course sample tied (244 to 244) after this change, though over 800 courses the rule holds as well as before (1,260 to 1,156 enemies).
- Measured: areas keep 89% of their tiles on average. The share of generator attempts accepted is unchanged (40 courses needed 90 attempts with and without worn edges, none fell back to the safe course).
- Fixed on the way: a generated test course (`?course=generated`) crashed on its loading screen, because it drew the hero before the course's play existed. This crash was already in the game before this change.

## 8. Built (2026-12-08): Part B

- `src/render/shelves.ts`: makes a **drawing copy** of the course, moved 2 tiles in from the corner to make room, with flat `shelf` tiles round the island. The ordinary drawing code draws them like any ground: tops, cliff faces (the organic earth wall texture, so they match the cliff above), foam at their foot, and the shader light. The course the game plays is never changed.
- Where they go, as signed off: open water next to the island (not holes inside it, and not channels narrower than 4 tiles, such as gaps between areas), at least 2 steps under any cliff they touch, 40% of the edge, runs only (a lone shelf is dropped), outside corners rounded, and 35% of the high shelves get a second step outside them. Fixed by the course seed and the tile.
- `src/content/surfaces.ts`: the `shelf` surface is marked **display only**, and the course reader refuses a course that uses it, so the game logic can never see one.
- `src/render/atmosphere/lightB.ts`: the shader light takes where the course's corner is in its height picture (`uOrigin`), so it lights the shelves too. Fog still lies on the course's own lowest ground.
- A ball falling off the edge disappears behind a shelf once it drops below the shelf's top.
- Boss arenas and hand-built courses get no shelves (courses only, owner Q2).
- Art: one new placeholder sprite, `tile-shelf` (grey-brown rock with cracks and a few tufts), recoloured per theme like every tile. Changed from section 3.3: no separate `shelf-face` sprite, the shelf sides use the existing cliff texture.
- Switch: "Cliff shelves" in the U panel, or `?shelves=0` in the address, to compare.
- Tests: `tests/shelves.test.ts`.

### 8.1 Owner, 2026-12-08: higher on tall cliffs, more varied

Asked after seeing the first shelves ("Make the shelves higher on tall cliffs. I want it more varied"). Replaces the heights in section 3.1:

- A first shelf's top is anywhere from 1 step above the surface (`lowest`) up to 2 steps (`minDrop`) below the cliff edge it touches, by smooth noise, so heights are similar along a run and differ between runs. Tall cliffs get high shelves; low cliffs still get low ones.
- Up to 3 steps outwards (`rings`), each 1 to 3 steps lower than the shelf behind it (`drop`), on about half the open spots (`nextStep: 0.5`; was one second step on 35%). Lone steps are dropped.
- The drawing copy is moved 3 tiles in (was 2), to make room for three steps.
- Playtest note: a high front shelf is partway up the cliff, so a ball falling past it disappears there once it is below the shelf's top (it is out of bounds exactly as before).

### 8.2 Owner, 2026-12-08: sloped, rough shelves

Asked so the shelves look even less like somewhere to land ("What if the decorative areas always have a slope on top at varying degrees rather than flat?"). Claude's advice, which the owner took ("Go for it"): slopes alone are a weak signal, because the course is full of slopes the ball lands on, so pair steep slopes with a rough, broken surface. Replaces the flat tops in sections 3 and 8.1:

- **Every shelf is a steep slope** (2 steps, the steepest a tile can be; `slope`), never flat or gentle. Its high side is against what it stands on (the island, or the shelf behind it), so it leans away towards the water. About 35% (`tipChance`) lean towards one corner instead of straight out, so neighbours tilt different ways.
- **Heights:** every point a shelf shares with the island (edges and diagonal corners) is at least 2 steps (`minDrop`) under the island there, measured at the shelf's high side. A shelf's low edge may now meet the water (`lowest: 0`, was 1 step above it). So shelves sit about 2 steps lower than the flat ones did, showing more cliff above them.
- **Further steps outwards:** each one's high edge is 1 or 2 steps (`drop`, was 1 to 3) under the low edge of the shelf behind it. With steep slopes there is room for these only on taller cliffs.
- **Art:** `tile-shelf` is now rough grey rock with jagged cracks (a dark line with a light lip) and loose chips, and no grass tufts. The near-side shelves always face away from the sun, so the light keeps them dark grey: they read as rock in shadow, not ground.
- **Sides:** shelf sides use a new face style, `face-shelf`, the island's earth wall without the grass hanging over its top edge (a grass fringe on a shelf made it look like turf). Tried and dropped: a separate grey stone side, which came out almost black and stripy under the light.
- The light's ground search now goes down to the surface (it stopped a quarter of a tile above it), so the lowest shelf corners are lit.
- A falling ball disappears behind a shelf where it is below the tilted surface at that point (was the flat top).
- Tests: `tests/shelves.test.ts` checks every shelf is a steep slope, leans away from the island, keeps 2 steps under it everywhere they touch, and that some tip to a corner.
