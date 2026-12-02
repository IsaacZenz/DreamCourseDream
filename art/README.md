# Art sources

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
