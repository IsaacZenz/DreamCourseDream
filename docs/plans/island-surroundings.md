# Island surroundings: design sheet

**Status: waiting for the owner's sign-off. Nothing is built yet.**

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

## 4. How it works (plain language)

- **The surface is a repeating tile picture** (one isometric diamond-shaped pattern that joins up seamlessly on all sides) laid under the whole view at height −2, drawn behind everything else. It is drawn in the same isometric grid as the course, so it lines up with the island and moves with the camera.
- **The edge ring** (foam, mud, vines, wisps) is drawn along the bottom of every outer cliff, so the island looks like it actually sits in the surface rather than being pasted on top.
- **Animation** is display only: it runs off the display clock, never the simulation, so it cannot change any result or break determinism.
- **Off switch:** a U-panel switch "Animated surroundings" now, moved into the settings menu when Milestone 9 adds it. Off shows a still frame.
- **Balls and enemies that fall off the edge** behave exactly as now. The picture just shows them falling into the surface. (A splash or puff effect is not part of this sheet; it can be added later as its own request.)
- **What does not change:** physics, the generator, the validator, the bot, course layouts, camera, HUD, the sky drop-in at the start of a course, the hatch at the end. The theme's `sky` colour stays as a fallback while art loads.

## 5. Questions for the owner (each has a default)

1. **Endless themes** (night, underground, spooky): use the defaults in the table above? **Default: yes.**
2. **How far it reaches:** the surface fills the whole screen with no horizon line, since the camera looks down. **Default: no horizon.** (A horizon with sky at the top is possible but the camera would need to show it.)
3. **Inner gaps:** some courses have holes or pits inside the island (water or void tiles in the middle). Should those also show the surface far below? **Default: yes**, void tiles show the surface; water tiles stay water as today.
4. **Walkable places** (towns, crossroads, cache) are seen zoomed in, so less surface is on screen. **Default:** same surfaces, same rules.

## 6. Build order once signed off

1. Manifest entries and the placeholder art script for the seven surfaces and edges (day first).
2. Draw the surface and edge ring on courses and boss arenas; check day in a browser.
3. The other six themes; a screenshot of each.
4. Towns, crossroads, cache.
5. Animation and the U-panel off switch.
6. Tests: the surface uses only manifest ids; `src/sim/` and `src/gen/` untouched; a course looks the same to the simulation with it on or off.

## 7. Things the owner will be asked to playtest

- Does each region's island read clearly against its surface (is the course still easy to see)?
- Does the foam / mud / vine edge make the island feel like it sits *in* the surface?
- Is the animation calm enough not to distract from aiming?
- Does the game stay smooth with it on (and is the off switch noticeably faster on a slow machine)?
