# Art folder

The owner designs the game's art; this folder turns drawings into game sprites.
Design: `docs/plans/art-pipeline.md`. Rules: `STYLE.md`.

## The loop (from the phone)

1. Find the item's **code** in `ART-LIST.md` (or on a contact sheet in `list/`). For small sprites, work through the batches in `BATCHES.md` (small first, owner 2026-11-23); you can draw a whole batch on one page and send one photo.
2. Draw it in the sketchbook and write the code next to it.
   - **Marker colouring (owner, 2026-11-23):** colour in areas with a marker to show
     which parts belong together (the shell, a drip, a plate). The marker's colour does
     not matter: it shows the design, not the final colour. Say in words if you want a
     particular colour.
3. In the Claude app, open **Code**, start a session on this repository, attach the
   photo, and say the code plus anything to keep in mind ("E3, the mouth is the
   important part").
   - If there is no attach button: upload the photo to `art/inbox/` with the GitHub
     app (Add file → Upload files) and tell Claude its name.
4. Claude runs the converter (`npm run art:convert -- <photo> <code>`) for a first draft,
   then finishes it by hand. For small sprites you get two or three versions, A, B and C,
   side by side, to pick from or mix. Marker colouring makes the first draft much closer.
5. Claude sends a preview, then an in-game screenshot. Say yes or what to change.
6. On yes, the sprite file moves to `src/` with `status: approved` and goes into the game.

## What is in here

| Path | What |
|---|---|
| `ART-LIST.md` | Every sprite with its permanent code, size, frames and status. Made by `npm run art:list`. |
| `codes.json` | The permanent codes. Never renumber or reuse one. |
| `list/<letter>.png` | Contact sheets: every current sprite enlarged with its code. `list/palette.png` shows the palette and every theme. |
| `palette.json`, `themes.json` | The colours (STYLE.md). |
| `src/` | One sprite file per finished sprite (`<code>-<id>.sprite`). Approved ones go into the game. |
| `drafts/` | Render-down versions waiting for the owner to choose (`<code>-a.sprite`, `<code>-b.sprite`). |
| `mockups/` | Claude's style examples. Not the owner's designs; never pressed into the game. |
| `inbox/` | Photos uploaded through GitHub. |
| `previews/` | Preview pictures (not saved in git). |

## Commands

```bash
npm run art:list
```
Gives new sprites codes and remakes the Art List, the contact sheets and the palette picture.

```bash
npm run art:preview -- E3
```
Preview one sprite file, or several side by side: `npm run art:preview -- art/drafts/E3-a.sprite art/drafts/E3-b.sprite`.

```bash
npm run art:convert -- art/inbox/E1-drawing-2.jpg E1
```
Turn a photo into first-draft sprite files in `art/drafts/` (`<code>-convert-a.sprite`, and `-b` stretched to fill the box when the drawing's shape differs), with a part map and a picture of what was read. Options: `--colours coloured=green,plain=grey`, `--paint x,y=grey` (colour the part at a spot of the photo), `--keep x,y` (bring back a stroke left out as writing), `--ignore x0,y0,x1,y1`, `--size WxH`. Settings: `art/convert.json`.

```bash
npm run art:press
```
Put approved sprite files into the game. (`npm run art` does it too, after making the placeholders, so placeholders never overwrite approved art.)

## Sprite files

Plain text, one grid of letters per frame. The full format is at the top of
`tools/art/sprite.ts`. Example (12×12 gear icon):

```
code: G13
id: gear-pin-needle
status: draft
size: 12x12
outline: ink
key 2 grey 2
key 3 grey 3
key 4 grey 4
key r red 3
frame: idle
............
.........44.
...
```

## Finished art supplied as files (`drawn/` and `source/`)

- `drawn/`: finished art. `npm run art` copies these over the generated placeholders and never overwrites them. Rules are at the bottom of `tools/make-placeholder-art.ts`: same size to replace a sprite, or an `<id>.json` (frameWidth, frameHeight, frames, anchor) for a new one; `<id>@<theme>.png` replaces one theme's automatic recolour.
- `source/b1b/`: the B1B Meadow terrain set as delivered (grass, earth faces, eight face variants, preview). `npm run art:b1b` rebuilds the wall textures in `drawn/` from it.

Organic wall textures: see `docs/handoff-wall-textures.md`.
- `source/b1b-wall-v1/`, `source/b1b-wall-v2/`: the art director's B1B wall deliveries, kept as delivered. V2 is the approved structural baseline (owner, 2026-11-26).
- The wall textures in `drawn/` are currently **V3**, written by `npm run art:b1b-v3` (`tools/walls-b1b-v3.ts`, deterministic; change its seeds or tables to vary it). To go back to V2, copy `source/b1b-wall-v2/wall-earth-*.png` into `drawn/` and run `npm run art`.

Island surroundings (owner, 2026-11-29): `surround-surface`, `surround-sky`, `surround-sky-drift`, `surround-haze`, `surround-edge` (and `@<theme>` versions) are drawn by `tools/surroundings-art.ts`. A same-size file in `drawn/` replaces any of them; sizes and frames are in `docs/plans/island-surroundings.md` section 8.

Ember Scout v1 (owner, 2026-11-29): `source/ember-scout-v1/` holds the delivery as supplied (ten strips, `animations.json`, the brief as `BRIEF.txt`). In the game since 2026-11-29 as the Skitter Ant: `drawn/skitter-ant*.png` (+ `.json`), copied byte for byte; timings in `src/content/enemyAnims.ts`. `tools/scout-bench/` also shows it on the real simulation with the Skitter Ant's rules (`npm run bench:scout`).

Mudroller v1 (owner, 2026-12-02): `source/mudroller-v1/` holds the delivery as supplied (strips, layers, `timing/*.json`, the notes as `HANDOFF.md`). In the game as the Mudroller: `drawn/mudroller*.png` (+ `.json`), pixels unchanged; timings in `src/content/enemyAnims.ts`.
Pouncehopper v1 (owner, 2026-12-02): `source/pouncehopper-v1/` holds the delivery as supplied (ten strips, `animations.json`, the handoff note `CLAUDE-HANDOFF.md`). In the game as the Pouncehopper: `drawn/pouncehopper*.png` (+ `.json`), copied byte for byte (`pouncehopper.png` is the right-facing idle strip); timings and the attack split in `src/content/enemyAnims.ts`. Tested on the game's test bench (`?course=test-bench&bench=pouncehopper`).

Mole Cricket v2 (owner, 2026-12-02): `source/mole-cricket-v2/` holds the delivery as supplied (eleven strips, `animations.json`, the handoff note `CLAUDE-HANDOFF.md`, and a preview GIF of one launch; its file name says "centipede" but it shows the Mole Cricket). In the game as the Mole Cricket: `drawn/mole-cricket*.png` (+ `.json`), copied byte for byte (`mole-cricket.png` is the right-facing surfaced picture); timings in `src/content/enemyAnims.ts` (`BURROW_ANIMS`). Tested on the game's test bench (`?course=test-bench&bench=mole-cricket`).
Spittlebug v1 (owner, 2026-12-02): `source/spittlebug-v1/` holds the delivery as supplied (ten strips, `animations.json`, `CLAUDE-HANDOFF.md`). In the game as the Spittlebug: `drawn/spittlebug*.png` (+ `.json`), copied byte for byte (`spittlebug.png` is the idle strip facing right); timings in `src/content/enemyAnims.ts`.
Embergrub, Hopgrub, Whirlgrub v1 (owner, 2026-12-05): `source/<id>-v1/` hold the deliveries as supplied (three strips and a standing picture each, `animations.json`, the note `CLAUDE.md`). In the game as those grubs: `drawn/<id>.png` and `drawn/<id>-{idle,hurt,defeat}-sw.png` (+ `.json`), copied byte for byte (the Hopgrub files are 4-bit palette PNGs; `tools/png.ts` now reads those). Timings in `src/content/enemyAnims.ts`.
Glowmoth v1 (owner, 2026-12-05): `source/glowmoth-v1/` holds the delivery as supplied (eight strips, `animations.json`, `CLAUDE-HANDOFF.md`). In the game as the Glowmoth: `drawn/glowmoth*.png` (+ `.json`), byte for byte (`glowmoth.png` is the idle strip facing right). Timings in `src/content/enemyAnims.ts`.
Rollo v1 (owner, 2026-12-05): `source/rollo-v1/` holds the delivery as supplied (six 32 x 32 sheets, `manifest-fragment.json`, `playback.json`, `CLAUDE-HANDOFF.md`). In the game, on trial, as Rollo: `drawn/armadillo.png`, `drawn/armadillo-left.png`, `drawn/ball.png` and `drawn/rollo-{idle,curl,uncurl}.png` (+ `.json` from the manifest fragment), byte for byte. Timings in `src/content/heroAnims.ts`. Thud and Pip keep their placeholders.
Rollo gameplay v3 (owner, 2026-12-06): `source/rollo-gameplay-v3/` holds the delivery as supplied (six 20 x 20 sheets, `manifest-fragment.json`, `playback.json`, `CLAUDE-HANDOFF.md`, two previews). Used **on courses only**; walking places keep the v1 art. In the game as `drawn/{armadillo,armadillo-left,ball,rollo-idle,rollo-curl,rollo-uncurl}-gameplay.png` (+ `.json` from the manifest fragment), byte for byte. Which art is used where: `src/content/heroAnims.ts`.
Ability grubs v1 (owner, 2026-12-06): `source/sparkgrub-v1/`, `source/burrgrub-v1/`, `source/glidegrub-v1/`, `source/gyregrub-v1/`, `source/driftgrub-v1/` hold the five deliveries as supplied (idle, hurt and defeat strips facing south-west, the standing picture, `animations.json`, preview GIFs; each handoff note renamed `CLAUDE-HANDOFF.md`). In the game as those five grubs: `drawn/<id>.png` (the standing picture) and `drawn/<id>-{idle,hurt,defeat}-sw.png` (+ `.json`), copied byte for byte; timings in `src/content/enemyAnims.ts` (`grubAnims`). The other five grubs (Leadgrub, Embergrub, Hopgrub, Whirlgrub, Frostgrub) are still placeholders.
Trapjaw v1 (owner, 2026-12-07): `source/trapjaw-v1/` holds the delivery as supplied (`art/drawn/` with four eight-direction sheets, `trapjaw-directions.png` and `trapjaw-animation-manifest.json`; `preview/`; the README as `CLAUDE-HANDOFF.md`). In the game as the Trapjaw: `drawn/trapjaw-{idle,attack,hurt,defeat}-8dir.png` (+ `.json`), byte for byte; rows are N, NE, E, SE, S, SW, W, NW (the way the jaws point), frame names `<dir>-<column>`. `drawn/trapjaw.png` (its standing picture, used where it is drawn as one picture) is the south-west idle frame 0 cut from the idle sheet. Timings in `src/content/enemyAnims.ts` (`DIR_ANIMS`).
Snoozegrub and Leadgrub v1 (owner, 2026-12-07): `source/snoozegrub-v1/`, `source/leadgrub-v1/` hold the deliveries as supplied (strips and standing picture in `sprites/`, `animations.json`, the README as `CLAUDE-HANDOFF.md`). In the game as those grubs: `drawn/<id>.png` and `drawn/<id>-{idle,hurt,defeat}-sw.png` (+ `.json`), byte for byte. Timings in `src/content/enemyAnims.ts` (`grubSheet`).
Grublet v1 (owner, 2026-12-10): `source/grublet-v1/` holds the delivery as supplied (strips and standing picture in `sprites/`, `animations.json`, `manifest-entries.json`, preview GIFs for reference only in `previews/`, the note `HANDOFF.md` renamed `CLAUDE-HANDOFF.md`). In the game as the Grublet: `drawn/grublet.png` (replaces the placeholder; same size, its single-frame manifest entry kept) and `drawn/grublet-{idle,hurt,defeat}-sw.png` (+ `.json` from `manifest-entries.json`, frame names `idle-0` and so on), pixels unchanged. Timings in `src/content/enemyAnims.ts` (its own entry: 10 x 8, not `grubSheet` or `grubAnims`).
Stinkpuff v1 (owner, 2026-12-10): `source/stinkpuff-v1/` holds the delivery as supplied (`sprites/` with idle, attack, hurt, defeat strips facing south-west and south-east, `fx/` with the poison wisps and defeat wisps, `manifest.json`, `previews/`, the README as `CLAUDE-HANDOFF.md`). In the game as the Stinkpuff: `drawn/stinkpuff.png` (the south-west idle strip), `drawn/stinkpuff-{attack,hurt,defeat}-sw.png`, `drawn/stinkpuff-poison-wisps-fx.png` and `drawn/stinkpuff-defeat-wisp-fx.png` (+ `.json`), byte for byte. The south-east strips are not used (it has no facing). Effect sprites (`*-fx`) get no normal map. Timings in `src/content/enemyAnims.ts`.
