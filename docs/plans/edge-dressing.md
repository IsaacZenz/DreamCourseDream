# Edge dressing: design sheet

**Status: signed off by the owner (2026-12-08) with every default in section 7. Step 1 (cliff details, section 12) and step 2 (shelf things, section 13) and step 3 (sea rocks, section 14) step 4 (waterfalls, section 15) and step 5 (theme versions, section 16) built the same day and put on the test build. All five steps are built; waiting for the owner's playtest.**

## 1. The idea (owner, 2026-12-08)

After the sloped rock shelves (`docs/plans/natural-edges.md` section 8.2), the owner asked what more could make the island's edges feel natural and interesting, and whether generated decoration should be added. Claude suggested six things. The owner chose all except animated wildlife and splashes ("Let's do all suggestions except for 3"):

1. **Cliff-face details:** moss, hanging roots, vines.
2. **Rocks out in the sea:** spires and half-sunk boulders off the coast.
3. ~~Life at the water's edge (splashes, seabirds, jumping fish)~~: **not now** (owner).
4. **Things on the shelves:** seaweed, tide pools, driftwood, pebbles.
5. **Waterfalls:** water spilling out of the cliff below a pond.
6. **Theme versions** of all of the above.

### The guiding rule

Decoration looks natural when it has a reason to be where it is. Every item below has a placement rule tied to its surroundings (roots under trees, moss low down where the spray reaches, waterfalls under ponds). None of them is sprinkled evenly at random.

### What must stay true (all items)

- **Display only.** Nothing here is part of the course. The ball, physics, enemies, the generator and the course checker never see any of it. Going off the edge plays exactly as today.
- **Never on the course,** never shaped or placed like an obstacle, an enemy or somewhere to land. Sea rocks are pointed or clearly sunk; nothing stands on the course's own tiles.
- **Fixed by the course seed** (same course, same look, every time), from a hash, never the clock, like the shelves.
- **Courses only:** generated courses and run courses, the same places that get shelves. Not boss arenas, not hand-built places (owner, 2026-12-08, for shelves: those will be redesigned by hand).
- **Content is data:** kinds, chances and limits live in `src/content/` (a new `src/content/dressing.ts`). Adding a new kind of decoration does not need logic changes.
- **Art is swappable:** placeholder art made by `tools/make-placeholder-art.ts`, all original, referred to by sprite id through the manifest. A drawn file in `art/drawn/` replaces any of it.
- **A switch to compare:** "Edge dressing" in the U panel, or `?dressing=0` in the address, turns all of it off.

## 2. Cliff-face details (item 1)

The organic wall system (`src/render/walls.ts`) already has a **details** layer, painted over the soil and rocks. It is supported but has no art. Today a layer is picked at random for each edge; this adds placement rules on top.

| Detail | Where it may go | Chance there | Look |
|---|---|---|---|
| **Hanging roots** | An outer cliff edge whose top tile has a tree on it, or a tree right next to it | 70% | Thin brown roots hanging from the top edge, 2 to 5 steps down, a few loose ends |
| **Moss streaks** | The lower part of any outer cliff: the bottom 3 steps above the surface (where the spray reaches), and shelf sides | 20% of edges | Dark green streaks and patches, densest near the bottom, thinning upwards |
| **Vines** | Tall outer cliffs only (6 steps or more from top to surface) | 15% of edges | 1 or 2 leafy vines hanging from the top edge, up to two-thirds of the way down |

- An edge gets at most one detail. Roots win over vines, and vines win over moss.
- Shelf sides get moss only (no roots or vines: nothing grows on top of them).
- **Starting numbers** (`DRESSING.walls` in `src/content/dressing.ts`): `rootsChance: 0.7`, `mossChance: 0.2`, `mossBand: 3`, `vineChance: 0.15`, `vineMinHeight: 6`.
- **Art:** 2 looks each of roots, moss and vines, as wall textures for the left and right faces (the same format as the rock layers).

## 3. Rocks in the sea (item 2)

Loose rocks in the surface around the island, a little way off the coast. They are **sprites** (like scenery), not tiles, so they can have pointed tops and need no tile shapes.

| Kind | Where | Look | Size on screen |
|---|---|---|---|
| **Spire** | 2 to 4 tiles out from the island or its shelves | A tall, jagged, pointed sea stack, darker at the waterline, with a foam ring at its foot | 12 to 16 px wide, 24 to 40 px tall |
| **Boulder** | 1 to 4 tiles out | A half-sunk rounded rock, just breaking the surface, foam round it | 10 to 16 px wide, 6 to 10 px tall |

- **Never in front of the course.** A tall spire could hide the ball or the course edge. **Default:** spires only off the two far sides of the island (up the screen: the -x and -y sides, where the island is in front of them); boulders, which are low, anywhere.
- **In groups:** 1 to 3 rocks together, a spire usually with a boulder or two beside it.
- **How many:** about 3 groups per 100 tiles of coastline (`groupsPer100: 3`), at most 8 groups per course. **Owner, 2026-12-08: doubled to 6 and 16** (section 14.1).
- **Not** in channels narrower than 4 tiles between parts of the island (`minChannel`, the same rule as the shelves), so they never look like stepping stones across a gap.
- **Not** within 1 tile of another rock group, or of the island or its shelves.
- The foam ring moves gently (2 frames, the same breathing as the foam at the cliff base).
- **Starting numbers** (`DRESSING.seaRocks`): `distance: [1, 4]`, `spireDistance: [2, 4]`, `groupsPer100: 3`, `maxGroups: 8`, `groupSize: [1, 3]`, `spireShare: 0.4`.
- **Art:** 2 spire looks, 3 boulder looks.

## 4. Things on the shelves (item 4)

Small sprites on the sloped shelf tops, drawn at the shelf's surface (like scenery on a slope).

| Kind | Where | Weight | Look |
|---|---|---|---|
| **Seaweed** | Shelves whose low edge is within 1 step of the surface (wet) | 4 | Dark green-brown fronds draped down the slope towards the water |
| **Tide pool** | Wet shelves (as seaweed), and only on shelves that lean straight out (2 high corners), so the pool looks level | 2 | A small dark pool with a bright rim and a pebble or two |
| **Pebbles** | Any shelf | 3 | A few grey and pale stones |
| **Driftwood** | Any shelf | 1 | A short grey-white branch lying across the slope |

- **How many:** 25% of shelf tiles get one (`shelfChance: 0.25`), picked by the weights among the kinds allowed there. At most one per shelf tile.
- Never on a shelf right under a waterfall (section 5): that one gets the splash instead.
- **Art:** 1 look each to start (pebbles can reuse the existing `scenery-pebbles` look, recoloured to grey).
- **Starting numbers** (`DRESSING.shelves`): `shelfChance: 0.25`, `weights: { seaweed: 4, pool: 2, pebbles: 3, driftwood: 1 }`, `wetWithin: 1`.

## 5. Waterfalls (item 5)

**A catch first:** generated ponds never touch the island's edge (Part A keeps a tile of ground round them), and moving the water to the edge would change the course. So the waterfall does not pour over the top. It **springs out of the cliff face** partway down, below a pond that is close to the edge, as if the water seeps through the rock. That keeps it display only, and it still has an obvious reason to be there.

- **Where:** an outer cliff edge with a pond tile within 2 tiles of its top tile, in a straight line inland.
- **What:** a narrow stream (6 to 8 px wide) coming out of the cliff 1 to 2 steps below the top, falling to the surface with foam and mist at the bottom. If a shelf is below, it lands on the shelf, and a smaller trickle runs off the shelf's low edge.
- **Animation:** 4 frames of falling water, looping; the foam at the bottom breathes like the cliff-base foam.
- **How many:** at most 2 per course (`maxPerCourse: 2`), never on neighbouring edges. Picked among the allowed edges by the seed.
- **Starting numbers** (`DRESSING.waterfalls`): `pondWithin: 2`, `startBelowTop: [1, 2]`, `maxPerCourse: 2`.
- **Art:** the stream (left and right face versions, as a tall repeating texture so it fits any cliff height), the foam at its foot, the trickle off a shelf.

## 6. Theme versions (item 6)

Every theme gets every item. To keep the art work sensible, the four main themes get their own shapes; the rest use recolours (the way every sprite is themed today).

| Theme | Cliff details | Sea rocks | Shelf things | Waterfalls |
|---|---|---|---|---|
| day | roots, moss, vines (as above) | grey rock spires and boulders, white foam | seaweed, tide pools, pebbles, driftwood | clear blue-white water |
| bog | roots, **hanging moss strands** in place of vines, slime-green moss | **dead tree snags** and **reed clumps** in place of spires; mossy boulders; mud ring | **reeds** in place of seaweed, **mud pools**, pebbles, rotten logs | murky green-brown water |
| thornwood | roots, dark moss, **thorny creepers** in place of vines | **giant thorn spikes** in place of spires; boulders wrapped in bramble | **thorny twigs**, dead leaves, pebbles, dark wood | dark, almost black water |
| starfall | **glowing lichen** in place of moss, roots, **star-flower vines** | **floating crystal shards** in place of spires (no foam: a cloud wisp ring); cloud-wreathed boulders | **crystal shards**, stardust pools, pebbles | **falling stardust** pouring into the clouds |
| night | day art (night is the day art darkened by the light, as today) | | | |
| underground, spooky | recolours of the day art (as every sprite is themed today) | | | |

Theme versions are built alongside each item: day first, then the other three main themes.

## 7. Questions for the owner (each has a default)

1. **Tall sea spires only behind the island** (never between the camera and the course), with low boulders anywhere? **Default: yes.**
2. **How busy:** about 3 rock groups per 100 coastline tiles (max 8), 25% of shelves dressed, at most 2 waterfalls per course? **Default: yes, then tune after playtesting.**
3. **Waterfalls springing out of the cliff below ponds** (section 5), since the water cannot reach the edge without changing the course? **Default: yes.**
4. **Hand-built courses and places** get none of this (as with the shelves)? **Default: yes, courses only.**
5. **Underground and spooky** get recolours only, not their own shapes? **Default: yes.**

## 8. Build order once signed off

Each step goes on the test bench for a playtest before the next one, unless the owner says to carry on.

1. **Cliff details** (section 2), day theme. Fewest new parts: the wall details layer already exists.
2. **Shelf things** (section 4), day theme.
3. **Sea rocks** (section 3), day theme.
4. **Waterfalls** (section 5), day theme.
5. **Theme versions** (section 6) for bog, thornwood and starfall, then the recolours.

## 9. Tests (planned)

- Same course and seed give the same dressing; the course object the game plays is unchanged (as `tests/shelves.test.ts` does for shelves).
- Roots only under or beside trees; moss only in the bottom band or on shelf sides; vines only on tall cliffs; at most one detail per edge.
- Sea rocks: never on or within 1 tile of the island or a shelf, never in a narrow channel, spires only off the far sides, group and course limits kept.
- Shelf things only on shelves, wet kinds only on wet shelves, tide pools only on straight-leaning shelves, at most one per tile.
- Waterfalls only below a pond within 2 tiles, at most 2 per course, never on neighbouring edges.
- With the switch off, the drawing is exactly as today.

## 10. Things the owner will be asked to playtest

- Does anything look like an obstacle, an enemy or somewhere to land?
- Is it too busy, or too sparse, at play zoom?
- Does any of it pull your eye while aiming?
- Does each theme's set feel like it belongs in that theme?

## 11. Sign-off (owner, 2026-12-08)

The owner signed the sheet off as written ("Proceed"), so every default in section 7 stands: tall spires only off the far sides, the starting numbers, waterfalls springing from the cliff, courses only, recolours for underground and spooky.

## 12. Built (2026-12-08): step 1, cliff details

- `src/content/dressing.ts`: `DRESSING.walls`, the numbers and texture ids of section 2 (roots under `willow`, `dead-tree` and `stump`).
- `src/render/dressing.ts`: `pickWallDetail`, the placing rules (outside walls only; roots near a tree win, then vines on tall cliffs, then moss; shelf sides moss only). Fixed by the course seed, the tile and the side.
- `src/render/iso.ts`: each face band now knows its edge's full height and whether it is an **outside wall** (nothing in front of it but the surface or a rock shelf). Cliffs between two parts of the course get no details.
- `src/render/walls.ts`: two new wall layers. A **hang** layer (roots, vines) lines its first row up with each column's top line, like the grass overhang; a **foot** layer (moss) lines its last row up with the wall's foot. Both are painted once, never repeated down the wall.
- `src/render/wallAtlas.ts` and `src/render/CourseScene.ts`: the wall painter gets the tree positions and the switch. **Trees:** generated trees usually stand a tile in from the edge, so "right next to it" means any of the 8 tiles round the edge's tile.
- **Art:** placeholder textures made by the art script, packed into the existing wall sheets: `wall-earth-roots-1/2` (16 x 20), `wall-earth-vines-1/2` (16 x 40), `wall-earth-moss-1/2` (16 x 12). A drawn file `art/drawn/<id>-left.png` / `-right.png` replaces any of them. Theme versions are the usual recolours for now (step 5 gives bog, thornwood and starfall their own).
- **Changed while building:** the first art was too dark and thin to see under the light; the roots, vines (2 pixels thick, 3-pixel leaves) and moss were made brighter and bolder.
- **Switch:** "Edge dressing" in the U panel, or `?dressing=0` in the address.
- **Testing aid:** test courses only get trees with `&region=2` (or 3) in the address, e.g. `?course=generated&seed=T12&budget=30&region=2`, which has a willow by the front edge.
- Tests: `tests/dressing.test.ts`. The two wall-art tests in `tests/walls.test.ts` now check only the textures that come from drawn files.

## 13. Built (2026-12-08): step 2, things on the shelves

The owner said "Proceed" after step 1 went on the test build.

- `DRESSING.shelves` in `src/content/dressing.ts`: the numbers of section 4 (a quarter of shelves, wet within 1 step of the surface, kinds and weights), plus `jitter: 0.15`, how far from the tile's centre a thing may sit.
- `shelfThings` in `src/render/dressing.ts`: picks at most one thing per shelf by the rules (wet kinds near the surface, tide pools only on straight-leaning shelves), and places it on the rock's sloped surface. Its `skip` rule is ready for step 4 (no things where a waterfall lands).
- `src/render/CourseScene.ts`: draws them with the ground, lying on the shelf like scenery, only when the switch is on and the course has shelves.
- **Art:** `shelf-seaweed`, `shelf-pool`, `shelf-pebbles`, `shelf-driftwood` (14 x 10), recoloured per theme. **Changed while building:** the first versions were dark and blended into the shaded rock; they are now lighter, with a dark outline (pale pebbles and bleached driftwood, olive seaweed with lit tips, a bright pool). Pebbles were drawn fresh rather than reusing `scenery-pebbles`, which was too small and dark here.
- Measured over 72 courses: about 25% of shelves get a thing. Pebbles turn up most, because only about a quarter of shelves are wet enough for seaweed or a pool.
- Tests: in `tests/dressing.test.ts`.

## 14. Built (2026-12-08): step 3, rocks in the sea

The owner said "Proceed" after step 2 went on the test build.

- `DRESSING.seaRocks` in `src/content/dressing.ts`: the numbers of section 3. **Distance** counts the open surface between a rock and the drawn ground (island and shelves): boulders 1 to 4 tiles, spires 2 to 4.
- `seaRocks` in `src/render/dressing.ts`: finds the open surface round the drawn ground (not holes inside the island), keeps out of channels narrower than 4 tiles, and counts the coastline (open spots right against the ground) for the number of groups: 3 per 100 coastline tiles, at most 8.
- **Spires only behind the island (owner Q1):** a spot counts as behind when the island is straight down the screen from it within 8 tiles (`behindReach`), so a spire can never stand between the camera and the course. **Changed while building:** picking spots at random almost never found one, so each group now first decides whether a spire leads it (40%), then takes the next free spot where that rock may stand. About a third of groups end up with a spire.
- **Changed while building:** right behind the island, a boulder peeked over its top edge and looked like it sat on the grass. Behind the island, rocks now keep at least 2 tiles of open surface between them and it (`behindGap: 2`).
- Groups: 1 to 3 rocks, the leader plus boulders right beside it; no rock touches another group's.
- `src/render/CourseScene.ts`: draws them standing in the surface at the waterline, sorted with the tiles, and breathes their foam with the cliff-base foam (only when animated surroundings are on).
- **Art:** `sea-spire-1` and `-2` (16 x 40, a craggy stack with a broken top, rock ledges, wet dark foot) and `sea-boulder-1` to `-3` (16 x 12, only the top half above the water), each with two foam frames (`idle`, `idle~1`), recoloured per theme. **Changed while building:** the first spires were plain and ended in a thin needle, and the boulders were only 3 pixels tall; both were redrawn bolder, with an outline and rock ledges.
- Tests: in `tests/dressing.test.ts`.

### 14.1 Owner, 2026-12-08: more rocks

After playing step 3: "Could probably be more rocks." Doubled: 6 groups per 100 tiles of coastline (`groupsPer100`, was 3), at most 16 per course (`maxGroups`, was 8). A large course now gets about 15 groups (25 to 30 rocks, 5 to 8 of them spires). Everything else is unchanged.

## 15. Built (2026-12-08): step 4, waterfalls

The owner said "Proceed" after the extra rocks went on the test build.

![Three waterfalls: on a left cliff, on a right cliff, and on a short one](waterfalls.png)

- `DRESSING.waterfalls` in `src/content/dressing.ts`: the numbers of section 5 (`pondWithin: 2`, `startBelowTop: [1, 2]`, `maxPerCourse: 2`), plus `minHeight: 4` (only cliffs at least 4 steps tall, so the stream has room to fall), which surfaces count as a pond, the sprite ids, and `glow` (below).
- `waterfalls` in `src/render/dressing.ts`: picks the edges. An edge qualifies when it is the island's outside wall (nothing in front but the surface or a shelf), its top is flat, it is tall enough, and a pond lies 1 or 2 tiles straight inland. At most 2 per course, never on neighbouring edges, picked by the seed. The water comes out 1 or 2 steps below the top.
- **Changed while building:** a waterfall in a narrow notch of the cliff was hidden by the ground beside the notch, which stands in front of it on screen. Now nothing but shelves may stand in the three diagonals straight in front of the stream.
- **Changed while building:** the foot of a cliff is usually in shade, and the light shaded the stream like the rock, so it came out grey. The stream and its splash are now lit as their own things, with a glow floor (`glow: 0.42`, where 0.5 means "as drawn", the same idea as the enemies' faint glow), so they always read as water.
- `src/render/CourseScene.ts`: draws one band of stream over each cliff band below the spout, with the splash at the edge's foot (on the surface or on the shelf). The stream's streaks move down and the splash breathes, only when animated surroundings are on. A shelf a waterfall lands on gets no shelf thing (step 2's `skip` rule).
- **Art:** `falls-left` and `falls-right` (16 x 16, the same size and anchors as the cliff bands, so the stream fits any cliff height): frames `full` and `start` (the band with the crack the water comes out of), each with 3 more frames of streaks moving down. `falls-foam` (16 x 10, two frames). Recoloured per theme. Drawn bright on purpose (see the light change above).
- **Not built (simplified):** the small trickle running off a shelf's low edge (section 5). The splash on the shelf reads well enough without it; it can be added if the owner misses it.
- How often: on big courses about half get at least one waterfall; across all sizes about 1 course in 4, because small courses have fewer ponds.
- Tests: in `tests/dressing.test.ts`.

## 16. Built (2026-12-08): step 5, theme versions

The owner said "Proceed" after the waterfalls went on the test build.

![Spires in day, bog, thornwood and starfall; waterfalls in bog, thornwood and starfall; then every dressing sprite, one row per theme: day, bog, thornwood, starfall, underground, spooky](theme-dressing.png)

As the table in section 6 says: bog, thornwood and starfall draw their own shapes; underground and spooky recolour the day art; night uses the day art as it is (the light darkens it).

- **How it works:** art only. A theme's own shape is saved as `<id>@<theme>` (for example `sea-spire-1@bog`), which the game already picks over the plain sprite when that theme is on. No game code changed, and the rules (where things go) are the same in every theme. The art tool draws the own shapes first; the usual recolour then fills in everything a theme did not draw itself.
- **Cliff details:** each theme's wall sheet keeps the day sheet's frames and sizes. Bog swaps vines for hanging moss strands and draws its moss slime-green; thornwood swaps vines for thorny creepers (pale thorns, the odd red berry); starfall swaps moss for glowing teal lichen and gives the vines small star-shaped flowers. Everything else on those sheets is the theme's recolour. A detail the owner has drawn is recoloured, never replaced.
- **Sea rocks:** bog: a dead tree snag and a clump of reeds, mossy boulders, in rings of mud. Thornwood: one great curved thorn and a crossed pair, boulders wrapped in bramble, in dark spray. Starfall: crystal shards floating over the clouds (they bob a pixel between the two frames), with a wisp ring under them and cloud puffs round the boulders.
- **Shelf things:** bog: reeds, a mud pool, a rotten log with moss spots (pebbles recoloured). Thornwood: thorny twigs, a heap of dead leaves, dark wood. Starfall: a cluster of crystal shards and a pool of stardust (pebbles and driftwood recoloured; the sheet named no starfall driftwood).
- **Waterfalls:** bog murky green-brown, thornwood very dark, starfall dark violet with golden sparks ("falling stardust"), each with its own splash colours. **Changed while building:** thornwood's first, almost black water vanished against its dark cliffs; it is now a little lighter, still the darkest of the four.
- **Each theme's surface is different** (a dark bog, a tangle of brambles, clouds over a starry sky), and the shapes were checked against each in the game.
- Tests: in `tests/dressing.test.ts` (every theme has every dressing sprite at the day size and frames; bog, thornwood and starfall change the outline, underground and spooky do not).
