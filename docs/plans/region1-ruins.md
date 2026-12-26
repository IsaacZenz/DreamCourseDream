# Region 1 ruins: design sheet

**Status: signed off by the owner (2026-12-09, "All defaults") with every default in section 7. Step 1 (the old road and the hatch plazas, sections 2 and 3) built the same day on branch `milestone-9-region1-ruins`; waiting for the owner's playtest. Steps 2 to 4 not started.**

## 1. The idea (owner, 2026-12-09)

Courses should be more interesting to look at. The world is post-apocalyptic: the old infrastructure was destroyed long ago and buried. **Nothing is freshly broken.** Everything is old, crumbled, mossy and overgrown. The owner's starting idea is a worn stone road running from the start to the exit hatch, plus more assets: old stone structures and remnants under moss and plants.

This fits the Starwell story: the land was built on long before the armadillos dug too deep. Lantern posts and star-crystal carvings can hint at that.

### The rule that decides where everything goes

**Nothing added may change how a course plays.** (Owner, 2026-12-09: code may change where it has to, but the gameplay at the end must be exactly the same.)

- **On ground the ball can roll over:** only flat things painted on the ground (decals). The ball always draws on top of them.
- **Tall things:** only off the island (shelves, sea, horizon), **or** as a new look for an obstacle that is already there, with the same shape and size.
- The ball, physics, enemies, the generator and the course checker never see any of it.
- **Fixed by the course seed** (same course, same look), from a hash, never the clock, like edge dressing.
- **Content is data:** chances, counts and sprite ids in `src/content/` (a new `RUINS` entry in `src/content/dressing.ts`).
- **Art is swappable:** placeholder art from `tools/make-placeholder-art.ts`, all original; a file in `art/drawn/` replaces any of it.
- **A switch to compare:** "Ruins" in the U panel, or `?ruins=0` in the address, turns all of it off.
- **Region 1 (day theme) first.** Other themes later, recoloured as a stand-in like the willow.
- **Courses only** (generated and run courses), the same places that get edge dressing.

## 2. The old road (step 1)

A road of separate, half-buried flagstones from the start to the exit hatch, with gaps where grass has grown over it.

### Where it goes

1. Find a route over the course's tiles from the start to the exit (a shortest-path search on the tile grid, done in render code, not in `src/sim/` or `src/gen/`).
   - Flat grass and rough tiles cost 1. Slopes cost 3 (the road may cross them but avoids them).
   - Never through sand, water, ice, hazards, blockers' tiles, walls, or anything that is not plain ground.
   - If no route exists, there is no road on that course. That is fine.
2. Smooth the route so it bends gently instead of making grid-shaped zigzags.
3. Lay stones along it, **on flat tiles only.** Where the route crosses a slope, the road stops and starts again past it, so it looks buried there. (Bending stones to fit every slope shape would need much more art, and the checkerboard stays clear on slopes.)
4. Leave gaps: each stretch of the road has a chance to be missing, so it reads as ruined, not built.

### How it looks

- 6 to 10 flagstone sprites: square-ish, cracked, chipped corners, some with moss in the cracks, one or two tipped at an angle (still drawn flat).
- 1 to 3 stones per tile, placed a little off the line, never evenly in a row.
- **Low contrast** against the grass checkerboard, so slopes still read clearly and the road never looks like a different surface (a player must not think it rolls differently).
- Extra bits sometimes beside the road: a lone brick, pebbles, clover.

### Height variance (owner, 2026-12-09)

Like the ground bumps, each stone gets its own small height change. Each stone is drawn **on its tile** (so it moves with the tile's own 0 to 2 px bump) and then shifted by **-1, 0 or +1 px** on its own.

**Why relative, not 0 to 2 px of its own (Claude's suggestion):** if a stone could add 2 px on top of a tile already raised 2 px, it would stand 4 px above the ground the ball is drawn on, and the ball would look as if it rolls through it. Keeping the stone within 1 px of its tile makes it look set into the ground; -1 px (slightly sunk) reads as buried, which suits the look. The stones are drawn in the ground layer, under the ball, enemies and objects.

### Starting numbers (`RUINS.road`)

| Name | Start | Meaning |
|---|---|---|
| `slopeCost` | 3 | How much the route avoids slopes |
| `stonesPerTile` | [1, 3] | Stones on each road tile |
| `gapChance` | 0.25 | Chance a stretch of road is missing |
| `gapLength` | [1, 3] | Tiles in a gap |
| `offset` | 0.25 | How far a stone may sit off the line, in tiles |
| `liftWeights` | [0.3, 0.5, 0.2] | Chance of -1, 0 and +1 px |
| `bitsChance` | 0.15 | Chance of a brick, pebbles or clover beside a road tile |

## 3. Hatch plazas (step 1, with the road)

A ring of cracked paving round the start and exit hatches, so they look like part of the old infrastructure.

- The paving covers the hatch's tile and some of the flat tiles round it (each with a chance, so the ring is broken and uneven).
- Same stone art and same -1 / 0 / +1 px rule as the road.
- Display only. The hatches' size, place and behaviour do not change.
- **Starting numbers** (`RUINS.plaza`): `radius: 1`, `tileChance: 0.6`.

## 4. Ruins in the cliff walls (step 2)

New kinds of detail for the wall detail layer (`pickWallDetail` in `src/render/dressing.ts`), next to roots, vines and moss.

| Detail | Where | Look |
|---|---|---|
| **Buried brick or masonry** | Any outer cliff, mid-height | A band of old brick courses showing through the soil, broken off at both ends |
| **Pipe end** | Outer cliffs at least 4 steps tall | A rusted pipe end sticking out; sometimes a thin trickle (reusing the waterfall dressing at a small size) |
| **Crumbled stairs** | Tall outer cliffs (6 steps or more), rare | A few worn steps cut into the face, broken partway |

- Still at most one detail per edge. **Default order:** roots, then stairs, then pipe, then vines, then brick, then moss.
- **Starting numbers:** brick 12% of edges, pipe 6% (a third of them with a trickle), stairs 3%.

## 5. Ruins off the island (step 3)

Tall things, only where the ball can never go.

- **On the shelves:** fallen columns, a broken arch, stone blocks, an unlit lantern post. (Shelf things already exist in `pickShelfThings`; these are new kinds.)
- **In the sea:** tops of sunken towers or bridge pillars, using the sea-rock rules (spires only off the far sides, so nothing hides the course).
- **On the horizon:** a faint silhouette of a broken aqueduct or bridge, drawn on the sky layer in `src/render/surroundings.ts`.
- **Story touch:** some stones and posts carry a carved star-crystal symbol.

## 6. New looks for existing obstacles (step 4)

Extra looks for obstacles that are already in the game, chosen from the tile like the willow's three looks. **The shape, size, height and bounce do not change**, so the art must match what the ball hits.

| Obstacle | Today | New ruin looks |
|---|---|---|
| `rock` (round, low) | A rock | A mossy stone block; a broken column base |
| `stump` (thin, tall) | A tree stump | A snapped stone post; an old lantern post, unlit |

**Default:** about a third of these obstacles on region 1 courses take a ruin look.

## 7. Decisions for the owner

Each has a default; sign off with "all defaults" or change any of them.

1. **Build order:** road and plazas, then walls, then off the island, then obstacle looks. **Default:** this order, one step per playtest.
2. **Road over slopes:** the road stops at slopes (default), or crosses them with bent stones (needs much more art).
3. **Stone height:** -1 / 0 / +1 px on top of the tile's own bump (default), or the owner's original idea of 0 / 1 / 2 px of its own.
4. **Road in other regions:** region 1 only for now (default), or every region recoloured.
5. **Obstacle looks** (section 6): included (default), or left out for now.

## 8. Things to playtest

- Does the road ever look like the best line to aim along when it is not? Does it pull your eye away from the real shot?
- Can you still read every slope clearly where the road is near?
- Does the ball ever look as if it sinks into or rolls through a stone?
- With the "Ruins" switch on and off, does anything about how the course plays feel different? (It should not.)
- Do the broken gaps look buried, or just missing?

## 9. As built: step 1 (2026-12-09)

- Placement: `src/render/ruins.ts` (`roadRoute`, `ruinStones`), no Phaser, tested in `tests/ruins.test.ts`. Numbers and sprite ids: `RUINS.road` in `src/content/dressing.ts`. Drawn in `WorldView.drawGround` (`src/render/course/`).
- **Changed while building:** some courses have stretches with no ground between areas (the ball flies over them), so no route existed. The route may now cross such a gap at a high cost (`voidCost: 12`) and simply has no stones there, like a road that fell away. It may also step up or down a cliff (`ledgeCost: 10`) and cross other surfaces such as bridges or sand (`otherCost: 6`), again with no stones there.
- The hatch tiles themselves stay bare (the hatch covers them); the plaza paving is on the tiles round them.
- The road is worked out once per course, so when a bridge comes down and the ground is redrawn, the road does not move.
- Art: 8 placeholder flagstones (`ruin-stone-1` to `-8`) and 3 bits (`ruin-brick`, `ruin-pebbles`, `ruin-clover`), 14 by 8 pixels, made by `npm run art`. A file in `art/drawn/` with the same name replaces any of them.
- Switch: "Ruins (old road)" in the U panel, or `?ruins=0` in the address.
