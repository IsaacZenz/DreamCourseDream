# Trees design sheet: the weathered willow

**Status: signed off by the owner 2026-11-28, with changes:** willows grow in **regions 1 and 2** ("for now"); **region 2 (bog) keeps dead trees as well**; the art is **the owner's own render**, so the licence question is settled. Everything else uses the defaults below. Section 3 shows the as-agreed version; section 7 records the answers. **Built 2026-11-28**; as-built notes in section 8.

## 0. Where this fits

The owner asked on 2026-11-28 to bring the T01 V3 weathered willow into the game. It was tested first in a
Claude Artifact, outside the repository (review packs `willow-t01-v2-review.zip` and `willow-t01-v3-review.zip`).

This is Milestone 9 work (round 9b, the art: "props and scenery"). The Milestone 9 sheet isn't signed off yet,
so, like the organic wall textures (2026-11-26), this is **pulled ahead as its own small sheet at the owner's
request**. It needs its own sign-off, and signing it off does not sign off the Milestone 9 sheet.

**The game already has trees.** Round 2a (2026-11-21) added the **dead tree** (`dead-tree`): a solid blocker
with placeholder art, placed in two ways:

- **Groves:** a set piece of 3 to 5 trees on a 4 × 4 patch of rough, in regions 2 and 3
  (`src/gen/journey.ts`, sizes in `src/content/landforms.ts`).
- **Extra obstacles:** a weighted pick with rocks, stumps and low walls, in regions 2 and 3
  (`src/content/run.ts`, `DETAIL`). Crossroads use it too (`src/gen/crossroads.ts`).

The Artifact test showed that a willow can use exactly the same path. Drawing, depth sorting (hiding the
player behind trunks and canopies), collision and the course check all worked with no changes to the
physics or the renderer. So this sheet is mostly **decisions and data**, plus two small code changes
(section 4).

**What does not change:** the physics, the bot, the course check, the save format, the ground, the walls, and
the dead tree itself.

**Done when:** willows appear in generated courses where section 3 says, every course with them passes the
course check, the same seed always gives the same trees and the same variants, the supplied art is drawn
pixel for pixel, and the owner has played a few region 2 courses with them.

---

## 1. The willow: template (FEATURES.md section 6)

| Field | Value |
|---|---|
| id | `willow` (one object, three looks; section 2) |
| name | **Weathered willow** (Default) |
| sprite ids | `willow-t01-a`, `willow-t01-b`, `willow-t01-c` (the T01 V3 delivery, as supplied) |
| sprite size and anchor | 24 × 48 pixels, anchor (12, 45): the root base sits on the tile's centre. Unchanged from the delivery |
| size in tiles | one tile; the trunk stands in the tile's centre, like every course object |
| blocks the ball | yes: a round trunk |
| shape | **round, radius 0.12** (Default: the same as the dead tree. The V3 trunk is about 5 pixels wide at the base, which is close to that) |
| height | **2.5 tiles** (Default. The dead tree is 2. The willow is drawn about 2.75 tiles tall, so 2.5 keeps a lofted ball from visibly flying through the canopy without blocking shots that clearly clear it) |
| bounce | **0.7** (Default: the same as the dead tree) |
| contact effect | none: it is a plain blocker |
| movement | none |
| destroyed by | nothing |
| drops | nothing |
| linked to | nothing |
| difficulty cost | **1** (Default: the same as the dead tree) |
| cast shadow | none for now. The game has no lighting yet; shadows from lights are Milestone 9 round 9c |

**Why the same numbers as the dead tree:** the groves and the extra obstacle rates were tuned on 2026-11-21 with
dead-tree numbers ("target about 2 obstacles per 100 tiles"). Matching them means swapping a dead tree for a
willow changes the look, not the difficulty. The only exception is the height (2.5 instead of 2), which only
matters for high lofted shots.

---

## 2. Three looks, one object (Default)

A willow is **one object** (`willow`) with **three sprites**. Which sprite a tree shows is picked **from its
tile's position**, the same way the ground bumps already pick a tile's lift (`groundBump` in
`src/render/iso.ts`).

- The course data only says "a willow here". It never says which look.
- The same tile always shows the same look, on every frame, every reload and every replay of a seed.
- **Even shares:** A, B and C each one third (Default).
- **Display only.** The pick lives in `src/render/`. The simulation and the generator never see which look a
  tree has, so they need no random numbers for it and stay deterministic.

**Why not three separate objects (`willow-a`, `willow-b`, `willow-c`), as in the Artifact test?** That would
make the generator pick looks, which is art leaking into course making (CLAUDE.md rules 4 and 5). It would
also mean three entries to keep in step whenever a number changes. One object with a list of looks is how
"several art variants" (PLAN.md Milestone 9) should work for every prop later, including the dead tree.

**In data:** a blocker gets an optional `variants` list of sprite ids in `src/content/objects.ts`. With no list,
it uses `sprite` as now. Nothing else in the object system changes.

---

## 3. Where willows grow (owner, 2026-11-28; numbers Default)

| Region (theme) | Groves | Extra obstacles (count unchanged) | Crossroads |
|---|---|---|---|
| 1 (day) | none (unchanged: region 1 has no set pieces) | **willow joins the pick:** rock 2, stump 2, low wall 1, **willow 2** | unchanged |
| 2 (bog) | **each grove is all willows or all dead trees, half and half** | **the dead tree's weight of 3 is shared:** dead tree 1.5, **willow 1.5** | unchanged (rock, stump, dead tree) |
| 3 (thornwood) and later | dead trees, unchanged | dead trees, unchanged | unchanged |

**Region 1 (owner, 2026-11-28):** this updates the round 2a answer (question 10, "no dead trees in region 1").
Region 1 still gets the same number of extra obstacles (1.3 per 100 tiles, about 4 to 8 a course); some of them
are now willows instead of rocks, stumps and low walls. A willow is a thin trunk, about as easy to get round
as a stump, so it stays "low risk".

**Region 2 (owner, 2026-11-28: "bog should still have dead trees as well"):** a grove picks one kind of tree
for the whole grove (Default), so a grove reads as one stand of trees rather than a mix. The tree weight in the
extra obstacles stays 3 in total, so the number of trees is unchanged.

**The one code change this needs (rule 4, "content is data"):** today the generator writes `'dead-tree'`
straight into its code (`src/gen/generate.ts`, line 342). That moves into data: each region's set piece settings
(`DetailDef.setPieces`, defined in `src/content/gen.ts`, values in `DETAIL` in `src/content/run.ts`) get a
**`groveTrees`** field, the weighted list of tree ids a grove may use. Region 2 says
`{ willow: 1, 'dead-tree': 1 }`; region 3 says `{ 'dead-tree': 1 }`. The pick uses its own seeded random stream
(`rng.fork('groves')`), so nothing else about the course changes. After this, a future tree is a data edit only.

**Placement stays as it is.** Trees stand in tile centres, at least 1.2 tiles apart in a grove. Off-centre
placement (so groves look less like a grid; noted in the review packs) would change the course format, so it
is left out here. Question 4.

**The hand-built willow test course comes into the game** as a test course (`?course=willows`), built the same as
the Artifact's: 35 willows on the B1B terrain with terraces, a plateau, a hill and a pond. It is for looking at
the art, not for play. (Default; Question 6.)

---

## 4. What gets built, in order

1. **Licence.** Add the willow art to `assets/LICENSES.md` (source, author, licence; Question 1).
2. **Art.** The six supplied files (3 PNG, 3 JSON) go into `art/drawn/`, then run `npm run art`. A test checks
   that the three PNGs are byte-identical to the delivery (SHA-256 in the test) and that the anchor is (12, 45).
   Note: `npm run art` re-saves PNGs with identical pixels but different bytes, so the build copies the
   drawn files over as they are.
3. **Object.** `willow` in `src/content/objects.ts`, with the numbers in section 1 and `variants`.
4. **Looks.** The renderer picks a variant from the tile position for any blocker that has `variants`.
5. **Data, not code.** `groveTree` in `DetailDef`; `src/gen/generate.ts` reads it instead of `'dead-tree'`.
   Regions 1 and 2 get the willow weights in section 3.
6. **Test course.** `willows.json` in `src/content/courses/`.
7. **Checks** (section 5), then screenshots of a region 2 course, then the owner's playtest.

**Not in this sheet:** tree shadows (round 9c), theme versions of the willow (Question 3), off-centre placement
(Question 4), new dead-tree art, and willows in region 3 and later.

---

## 5. Checks before calling it done

- Unit tests and the type check pass.
- **Same seed, same trees:** generating the same region 2 seed twice gives the same willows in the same places,
  with the same looks.
- **Looks are spread:** over many region 2 courses, each look is about a third of all willows.
- **Every course is beatable:** the generator's course check runs as normal (willows are blockers, so the bot
  already handles them). A batch run of the generator (`npm run gen:batch`) and the balance tool show no rise in failed or slow courses.
- **Balance unchanged:** `npm run balance`, region 2 compared with today's report (`docs/plans/balance-report.md`). Expected: no real change,
  since the numbers match the dead tree.
- **Art is exact:** a Playwright screenshot of the test course, with a pixel comparison against the source PNGs
  (as in the review packs: every solid pixel matches).
- **Seen in a browser:** a region 2 course with a willow grove, checked by eye for depth sorting at cliffs and
  around the player.

---

## 6. Questions for the owner

| # | Question | Default |
|---|---|---|
| Q1 | Where the willow art came from and its licence (for `assets/LICENSES.md`). Was it made with ChatGPT like B1B? Can it be used commercially? | **Recorded like B1B:** "made for this project by the owner with ChatGPT; commercial use to be confirmed before release". Please correct it if that's wrong |
| Q2 | Where willows grow (section 3) | **Region 2 (bog) only:** its groves and extra obstacles. Dead trees stay in region 3 and later |
| Q3 | Theme versions. The game can recolour sprites automatically per theme, but that changes the approved art. In region 2 the ground is bog-coloured | **No automatic recolour.** The willow is always drawn as supplied. If it looks out of place on bog ground, the art director supplies `willow-t01-a@bog.png` and so on |
| Q4 | Off-centre placement, so groves look less like a grid | **Not now.** It changes the course format; a later sheet if wanted |
| Q5 | Collision numbers (section 1) | **Same as the dead tree, except height 2.5** |
| Q6 | Keep the willow test course in the game (`?course=willows`) | **Yes**, as a test course for art reviews |
| Q7 | V3 review notes: should anything wait for new art (canopy touching the image edges, leaves close to the grass colour, the thick trunk hiding the player)? | **No.** Build with V3 as supplied. Later art replaces the PNGs with no code change |

---

## 7. Sign-off

**Owner, 2026-11-28:** "have the willow show up in region 1 and 2 for now. This is my render so we're good there.
Bog should still have dead trees as well."

| # | Answer |
|---|---|
| Q1 | **The owner's own render.** Recorded in `assets/LICENSES.md` as the owner's work for this project |
| Q2 | **Changed: regions 1 and 2**, and region 2 keeps dead trees too (section 3) |
| Q3 to Q7 | Defaults kept: no automatic recolour, tile-centred placement, dead-tree numbers with height 2.5, the test course kept, built with V3 as supplied |

---

## 8. As built (2026-11-28)

Built as in sections 1 to 4, with these notes:

- **Art.** The three PNGs and their JSON are in `art/drawn/`, and the delivery notes and preview are in
  `art/source/willow-t01-v3/`. `npm run art` now copies a **brand-new** drawn sprite byte for byte
  (`tools/make-placeholder-art.ts`, `emit`); sprites that replace a placeholder are still re-saved as before.
  `tests/trees.test.ts` checks the SHA-256 of both copies against the delivery.
- **Looks.** `tileVariant` and `objectSprite` in `src/render/iso.ts`. They're used for blockers in the course
  (`CourseScene`) and at the crossroads (`PlaceScene`). The pick uses its own hash, different from the ground
  bumps, so the two don't line up.
- **Groves.** `Terrain.trees` is now one list per grove (`src/gen/journey.ts`). `generate.ts` picks each grove's
  tree from `setPieces.groveTrees` on its own stream (`rng.fork('groves')`), so ground, enemies and the other
  obstacles of every course are unchanged. The region-one detail test still holds, with willows allowed among
  the extras.
- **Test course.** `src/content/courses/willows.json`, `?course=willows` (the last test course).
- **Checks.** Typecheck, lint and all 568 tests pass (11 new in `tests/trees.test.ts`, one updated in
  `tests/round2a.test.ts`). In the browser (late region 1 seed `W1X0`, late region 2 seed `W2X0`, the test course),
  every solid willow pixel matched the supplied PNG, apart from 22 root-tip pixels hidden by a real half-tile step
  in front of one tree. The browser console showed no errors.
- **Balance.** `npm run balance 30` was run before (on `main`) and after, for regions 1 and 2:

  | Row | Par bot first-try win, before → after | Other columns |
  |---|---|---|
  | Region 1, course after 0 | 94% → 94% | unchanged |
  | Region 1, course after 3 | 88% → 86% | stars 4.5 → 4.6 |
  | Region 1, hard after 3 | **65% → 58%** | shots, health and stars unchanged |
  | Region 1, course after 6 | 58% → 60% | unchanged |
  | Region 1, hard after 6 | 33% → 33% | shots 17.2 → 17.4 |
  | Region 2, all five rows | unchanged | stars ±0.1 |
  | Boss fights | unchanged | |

  The one drop (hard courses after 3 nodes in region 1) is about 2 courses in 30, with the rows round it steady
  or up, so I read it as noise from different obstacle picks rather than a harder region. No fallback courses in
  either run. The committed `docs/plans/balance-report.md` is left as it was.
- **Seen in testing, for the owner:**
  1. **Matching looks can cluster.** A look is picked per tile, so neighbours can match by chance. In seed
     `W2X0` four of the grove's five willows show look C. An option (not built): make neighbouring willows
     always differ.
  2. **Willows are bright in the bog.** They aren't recoloured (question 3), so in region 2 they're lighter than
     the bog-tinted ground and the dead trees around them. The fix would be `@bog` versions of the art, not code.

## 9. Owner changes after the build (2026-11-28)

The owner approved the build and it was merged (pull request 17). Then:

1. **"Sure":** neighbouring willows always look different. `objectLooks` in `src/render/iso.ts` replaces
   `objectSprite`. Each willow starts from its tile's look. Going row by row, it takes the first look that no
   earlier willow within 2.25 tiles has; failing that, one that none within 1.5 tiles has. Trees stand at least
   1.2 tiles apart, so neighbours within 1.5 tiles always differ. It is still display only, and the same course
   always looks the same. Only willows count as each other's neighbours (a dead tree beside a willow doesn't).
   Used in the course and at the crossroads. In seed `W2X0` the bog grove went from looks C, C, C to A, C, C,
   with the two C trees no longer neighbours.
2. **"Add for now so it's in the game, I'll address the art later":** this answers question 3 differently. The
   willow's looks are now on the themes' recolour list (`themed` in `tools/make-placeholder-art.ts`), so the bog
   and the other themes tint them like the dead tree. **The day look is unchanged and still byte-exact.** When
   the owner's theme art arrives, `art/drawn/willow-t01-a@bog.png` (and so on) replaces that theme's recolour,
   with no code change.

Tests: 4 new in `tests/trees.test.ts` (572 in total), and the "never recoloured" test now checks that every
theme has a version and that the day look is still exact.
