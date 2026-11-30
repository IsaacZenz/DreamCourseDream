# Island surroundings: design sheet

**Status: signed off by the owner (2026-11-29) and built the same day (section 8). Waiting for the owner's playtest.**

## 1. The idea (owner, 2026-11-29)

Today every course floats in an empty backdrop of one flat colour (the theme's `sky` colour in the asset manifest). From now on each course is an **island** sticking up out of a surface that fills the rest of the screen. Each theme has its own surface: waves for day, swamp for bog, and so on.

The island sticks out **exactly as much as is visible now**: the cliff walls are already drawn down to height −2 (`FLOOR_HEIGHT` in `src/render/iso.ts`). The surface sits at that level, so the cliffs keep their current height and shape, and the surface starts where the cliffs end.

## 2. Owner answers (2026-11-29)

| Question | Answer |
|---|---|
| Region 3 (Thornwood) surface | A **dark bramble sea**: thick thorny vines and leaves, as if the island pokes out of an overgrown forest floor |
| Region 4 (Starfall) surface | **Clouds** (the owner called this region "the moonglow one"; read as Starfall, the region 4 theme) |
| Does it change play? | **Looks only.** Going off the edge works exactly as it does today in every theme. Nothing under `src/sim/` or `src/gen/` changes |
| Does it move? | **Gently animated**: waves roll, swamp bubbles pop, clouds drift. It can be turned off (still picture) for performance |
| Where it appears | Courses, **boss arenas**, **towns**, the **crossroads** and the **cache** |
| Endless themes (night, underground, spooky) | **The defaults** in section 3 |
| Horizon | **Yes** (changed from the no-horizon default): a horizon line **fixed near the top of the screen** with a little parallax, see section 3b |
| Sky above the horizon | **Themed and gently animated**, see section 3b |
| Holes inside the island | **Yes**: void tiles show the surface far below; water tiles stay as today |
| Walkable places | **Same surfaces and rules** |

## 3. Every surface to build

All art is placeholder art drawn by code, in the game's own 16-bit style, swappable through the asset manifest like everything else (sprite ids below; a drawn file in `art/drawn/` with the same id replaces the placeholder, no code change).

| Theme | Where it is used | Surface | Animation | Where cliff meets surface | Sprite ids |
|---|---|---|---|---|---|
| day | region 1 | Blue ocean with rolling wave crests | Crests drift slowly diagonally; a soft swell brightens and darkens | A white foam line that laps in and out | `surround-day`, `surround-edge-day` |
| bog | region 2 | Murky green-brown water, lily pads, reeds in clumps | Bubbles rise and pop now and then; pads bob very slightly | Muddy ring with a few reeds | `surround-bog`, `surround-edge-bog` |
| thornwood | region 3 | Dark bramble sea: tangled vines, thorns, dark leaves | Leaves sway; thorn tips shift a pixel back and forth | Vines curling up the bottom of the cliff | `surround-thornwood`, `surround-edge-thornwood` |
| starfall | region 4 | A sea of clouds lit from above, a few faint stars glinting in the gaps | Clouds drift slowly in layers (near layer a little faster) | Soft cloud wisps hugging the cliff base | `surround-starfall`, `surround-edge-starfall` |
| night | endless | **Default:** the day ocean at night, dark blue with moonlight glints | As day, slower | Dim foam line | `surround-night`, `surround-edge-night` |
| underground | endless | **Default:** a still dark cave lake with glowing specks | Specks fade in and out | Dark wet rim | `surround-underground`, `surround-edge-underground` |
| spooky | endless | **Default:** a sea of low purple-grey fog | Fog drifts and swirls slowly | Fog wisps | `surround-spooky`, `surround-edge-spooky` |

Towns use their own biome's theme. Boss arenas, the crossroads and the cache use the current region's theme.

## 3b. The horizon and the skies (owner, 2026-11-29)

An isometric camera has no real perspective, so a true horizon never comes into view. It is faked:

- **The horizon line is fixed to the screen**, about a fifth of the way down (starting value `horizon.y = 0.2` of the screen height, a tuning number). The surface fills everything below it, the sky everything above.
- **Parallax:** when the camera moves, the sky and the horizon move at 10% of the camera's speed (`horizon.parallax = 0.1`), and the surface near the horizon moves slower than the surface near the island, so the horizon feels far away.
- **Haze:** the surface fades towards the sky colour over the last strip before the horizon (`horizon.haze = 0.08` of the screen height), so the line is soft, not a hard cut.
- **Tall islands and the zoom:** the island is always drawn in front, so a course that reaches the top of the screen simply covers the sky. During the opening zoom and in walkable places the horizon stays at the same place on screen.

| Theme | Sky | Animation | Sprite id |
|---|---|---|---|
| day | Clear blue, lighter at the horizon, a sun and fluffy clouds | Clouds drift | `sky-day` |
| bog | Hazy grey-green, a pale blurred sun | Haze shifts slowly | `sky-bog` |
| thornwood | Red-purple dusk, dark bird shapes far off | Birds glide now and then | `sky-thornwood` |
| starfall | Starry night (clouds below, stars above), a big moon | Stars twinkle, a shooting star now and then | `sky-starfall` |
| night | Dark blue with stars and a crescent moon | Stars twinkle | `sky-night` |
| underground | A cave roof: dark rock with hanging stalactites and glowing specks | Specks fade in and out | `sky-underground` |
| spooky | Sickly purple with a large pale moon behind thin clouds | Clouds slide across the moon | `sky-spooky` |

The theme's existing `sky` colour in the manifest stays as the fallback while art loads.

## 4. How it works (plain language)

- **The surface is a repeating tile picture** (one isometric diamond-shaped pattern that joins up seamlessly on all sides) laid under the whole view at height −2, drawn behind everything else. It is drawn in the same isometric grid as the course, so it lines up with the island and moves with the camera.
- **The edge ring** (foam, mud, vines, wisps) is drawn along the bottom of every outer cliff, so the island looks like it actually sits in the surface rather than being pasted on top.
- **Animation** is display only: it runs off the display clock, never the simulation, so it cannot change any result or break determinism.
- **Off switch:** a U-panel switch "Animated surroundings" now, moved into the settings menu when Milestone 9 adds it. Off shows a still frame.
- **Balls and enemies that fall off the edge** behave exactly as now. The picture just shows them falling into the surface. (A splash or puff effect is not part of this sheet; it can be added later as its own request.)
- **What does not change:** physics, the generator, the validator, the bot, course layouts, camera, HUD, the sky drop-in at the start of a course, the hatch at the end. The theme's `sky` colour stays as a fallback while art loads.

## 5. Questions for the owner

All answered by the owner on 2026-11-29 (see section 2): endless defaults yes; a horizon (not the default); void holes show the surface; walkable places the same. No questions remain.

## 6. Build order once signed off

1. Manifest entries and the placeholder art script for the seven surfaces and edges (day first).
2. Draw the surface and edge ring on courses and boss arenas; check day in a browser.
3. The horizon and the day sky; screenshot sent to the owner to approve the style before the other themes.
4. The other six surfaces and skies; a screenshot of each.
5. Towns, crossroads, cache.
6. Animation and the U-panel off switch.
7. Tests: the surface uses only manifest ids; `src/sim/` and `src/gen/` untouched; a course looks the same to the simulation with it on or off.

## 7. Things the owner will be asked to playtest

- Does each region's island read clearly against its surface (is the course still easy to see)?
- Does the foam / mud / vine edge make the island feel like it sits *in* the surface?
- Does the horizon feel far away, and does it ever look wrong (for example when a tall course covers it, or during the opening zoom)?
- Is the animation calm enough not to distract from aiming?
- Does the game stay smooth with it on (and is the off switch noticeably faster on a slow machine)?

## 8. As built (2026-11-29)

- **Sprite ids** (instead of the per-theme names in section 3): every theme uses the same ids, themed the usual way, so `surround-surface`, `surround-sky`, `surround-sky-drift`, `surround-haze` and `surround-edge` are the day art and `surround-surface@bog` and so on are the others. The shooting star is `surround-sky-extra@starfall`. A drawn file `art/drawn/<id>.png` (same size) replaces any of them.
- **Placeholder art** is drawn by `tools/surroundings-art.ts` (run by `npm run art`): a seamless 256 x 128 surface with 4 frames, a 384 x 48 sky, a drifting sky layer with 2 frames, an 18-row haze strip and 16 x 16 edge frames (`left`, `left~1`, `right`, `right~1`). The foam laps one pixel onto the bottom of the cliff, so no gap shows when the overview zooms out.
- **Numbers** are in `src/content/surroundings.ts`: the horizon at 0.2 of the screen, sky parallax 0.1, far strip parallax 0.35, haze 0.08 of the screen, and each theme's frame time and drift speeds.
- **Code:** `src/render/surroundings.ts` draws the sky, the drift layer, the surface, the far strip and the haze behind everything, placed just before each frame is drawn so nothing lags during the opening zoom. `islandEdges` in `src/render/iso.ts` finds every front edge with no tile in front (the outside of the island and the far side of holes). Used by `CourseScene` (courses and boss arenas) and `PlaceScene` (towns, crossroads, cache). The Burrow and shop rooms are flat pictures and are unchanged.
- **Off switch:** "Animated surroundings" in the U panel (still picture when off).
- **Changed while building:** the swamp was darkened so the bog's olive grass stands out against it; the bramble vines were made thinner and darker; the cloud wisps at the cliff base were thinned out.
- **Tests:** `tests/surroundings.test.ts` (8): edge placement (outside, holes, never the back), every theme has all its art and motion, the sky reaches the horizon, and nothing under `src/sim/` or `src/gen/` mentions the surroundings. 584 tests pass.

## 9. Changes after the build (owner, 2026-11-29)

1. **The island sticks up twice as far:** 4 height steps (16 pixels) below ground level instead of 2. `ISLAND_DEPTH` in `src/content/surroundings.ts`; `FLOOR_HEIGHT` in `src/render/iso.ts` follows it. Every outer cliff and hole goes down to the new surface level.
2. **An isometric horizon ("a giant diamond corner"),** replacing the flat line of section 3b. The whole surface is one huge isometric diamond, and the horizon is its far corner: two lines along the isometric diagonals (2 pixels across for 1 down) meeting in a peak at 0.04 of the screen height, in the middle of the screen. The peak sits over the island's middle and moves a tenth of the camera's movement away from it, never more than 48 pixels sideways (`HORIZON` in `src/content/surroundings.ts`). **Changed (owner, 2026-11-29):** the horizon is locked to the island: the peak is a point in the world 40 art pixels above the island's far edges, over its middle (`horizonPeak` in `src/render/iso.ts`, `HORIZON.gap`), and scrolls with the island. The sky and haze pictures are made longer along the diagonals by repeating their outer 64 columns (`HORIZON.strip`), so their outer strips hold only plain bands (tested); the cut below the horizon is drawn in code (the cutout picture is gone), and the underground cave roof moved from the sky picture into the drifting layer so it stays flat.
   - The sky picture (512 x 176, anchored at its peak) is see-through below the two lines; its colour runs from the horizon colour along the lines to the top colour 110 pixels away from them, so the sky is lightest right at the edge of the world in every direction.
   - The haze is a band along both lines (14 rows), the same shape.
   - The drifting clouds, birds and stars and Starfall's shooting star are drawn onto the sky and cut off at the lines with a new `surround-cutout` picture, so they never cover the surface. The sky is composed on one screen-sized picture every frame.
   - The slower far strip of section 3b is gone: with the diagonal edges it is not needed.

## 10. Surface climbs into the cliffs; deep bramble terrain (owner, 2026-11-29)

The owner, with a marked-up screenshot: the surface should interfere with the bottom of the island, not meet it in a clean line, and the surface should read as big, deep terrain rather than a flat pattern. Thornwood is the example: "giant brambles all tangled up with depth". Built for Thornwood first, for the owner to judge before the other surfaces get the same treatment.

- **The edge, every theme:** the surface now climbs the bottom of the cliffs unevenly. Each side has 4 looks (`EDGE_VARIANTS` in `src/content/surroundings.ts`), picked per tile (display only, always the same for the same course). Frames are 48 x 56, three tile edges wide: each edge's mounds and vines reach into its neighbours' stretch, so the base becomes one continuous, uneven mass. Day: foam mounds with spray; night: dim foam; bog: mud mounds and reeds; starfall: cloud puffs; underground: wet rock with glints; spooky: fog puffs. Mounds and foam breathe and reeds sway between the two frames.
- **Thornwood surface:** giant brambles drawn as thick shaded tubes (lit on top, dark underneath, outlined, bark flecks, thorns) in three layers, deep and dark to near and light, each casting a shadow on the layer under it; dark leaves; the near layer sways about a pixel. **Thornwood edge:** thick vines lying along the cliff base with arches and the odd loop climbing 6 to 16 pixels up the cliff.
- **Fixed:** the edge pictures had been placed by their top-left corner instead of by the start of the cliff line, so the foam sat a few pixels low; they now share one anchor.
- **Owner, 2026-11-29: "good for now".** Not started until the owner asks: the same "big terrain" treatment for the other six surfaces (for example rolling swells with depth for the sea, clumps and pools for the swamp, piled cloud banks for Starfall).
