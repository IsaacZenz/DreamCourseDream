# Trees design sheet: the weathered willow

**Status: waiting for the owner's review. Nothing on this sheet is built yet.**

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

## 3. Where willows grow (Default)

| Region (theme) | Groves | Extra obstacles | Crossroads |
|---|---|---|---|
| 1 (day) | none (unchanged: region 1 has no set pieces) | none (unchanged: owner, 2026-11-21, round 2a question 10: region 1 keeps only a few low-risk obstacles) | unchanged |
| 2 (bog) | **willow groves** (were dead trees) | **willow** takes the dead tree's weight of 3 | unchanged (rock, stump, dead tree) |
| 3 (thornwood) and later | dead trees, unchanged | dead trees, unchanged | unchanged |

**Why region 2:** willows grow by water, and region 2 is the bog. Dead trees still suit thornwood and the dark
themes. This gives each region its own kind of tree with no change to how many there are.

**The one code change this needs (rule 4, "content is data"):** today the generator writes `'dead-tree'`
straight into its code (`src/gen/generate.ts`, line 342). That moves into data: each region's detail
settings (`DetailDef`, defined in `src/content/gen.ts`, values in `DETAIL` in `src/content/run.ts`) get a **`groveTree`** field, the object id the groves use.
Region 2 says `willow`; region 3 says `dead-tree`. After this, a future tree is a data edit only.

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
   Region 2 switches its grove and extra-obstacle tree to `willow`.
6. **Test course.** `willows.json` in `src/content/courses/`.
7. **Checks** (section 5), then screenshots of a region 2 course, then the owner's playtest.

**Not in this sheet:** tree shadows (round 9c), theme versions of the willow (Question 3), off-centre placement
(Question 4), new dead-tree art, and willows anywhere other than region 2.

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

Waiting for the owner. Record the date, any changes and the answers to section 6 here and in FEATURES.md
section 6.
