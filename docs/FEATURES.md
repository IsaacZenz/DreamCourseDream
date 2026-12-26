# Features

This file defines each content category: the **template** (the fields every entry has) and a **starter set** to build first. `docs/DESIGN.md` says how the game works; this file says what goes in it.

Status labels are the same as in DESIGN.md: **Decided** (owner chose it), **Default** (planner's choice, owner may change), or listed under [Open questions](#open-questions).

**How much to build:** only the starter sets, in the milestone named for each. The large rosters are Milestone 8, after the game has been played. All names here are original working names and may change.

**Every number in this file is a starting value.** Store each one in `src/content/` as a tuning number.

---

## 1. Stats and modifiers

This is the base for everything else. Build it in Milestone 3.

### The stat sheet (Default)

The ball and every enemy have a stat sheet. Not every stat applies to every creature.

| Stat | Ball starts at | Meaning |
|---|---|---|
| Max health | 5 | |
| Max shots | 4 | Shots before a recover turn is needed |
| Hit damage | 1 | Damage dealt on contact |
| Shot power | 100% | Top speed of a full-power shot |
| Guide length | 100% | How far the aim guide predicts |
| Bounce boost | 100% | Strength of the timed bounce on landing |
| Star reach | 1 tile | Distance at which stars are collected |
| Drop luck | 100% | Multiplier on drop chances |
| Shop prices | 100% | Multiplier on yellow star prices |
| Gear capacity | 1 per category | See section 8 |

Enemies also use: move range, attack damage, attack range, outer radius, inner radius.

### Modifiers (Default)

Nothing changes a stat directly. Everything applies a **modifier**:

- which stat,
- add or multiply,
- the amount,
- where it came from (permanent upgrade, run boost, gear, ability, status, trait, region),
- how long it lasts (forever, this run, this course, N turns, while equipped).

Final value = (base + all adds) × all multipliers, then rounded and limited to that stat's minimum and maximum.

One system serves permanent upgrades, run boosts, gear, abilities, statuses and enemy traits. Removing a source removes its modifiers. Do not write separate stat-changing code for each category.

---

## 2. Damage

**Decided:**

- A hit is an attack. The ball touching an enemy deals the ball's hit damage, which is 1 by default.
- Gear and the current ability can raise it. Negative effects, such as being poisoned, can lower it.
- Some enemies have a special rule that stops a hit from counting, such as a raised shield.
- Elements exist. Enemies can be weak to or resistant against an element.
- Some enemies have positional weak spots.

**Default:**

- Damage is in whole numbers.
- **Elements:** fire, ice, shock. A hit has an element if the ball's current ability or weapon gives it one. Weak: damage ×2. Resistant: damage halved, rounded down.
- **Positions:** "from above" means the ball was airborne just before contact. "From behind" uses the direction the enemy is facing. A weak spot doubles damage; a guarded side blocks the hit.
- **Order of calculation:** hit damage after modifiers → element → position → shield or block → subtract from enemy health.
- **Contact:** if the enemy survives, the ball bounces off it. If the enemy is defeated, the ball carries on with a small loss of speed. The same enemy cannot be hit again within half a second.
- **Damage to the ball:** enemy attacks and hazards remove health. ~~After taking damage the ball cannot be damaged again for the rest of that shot.~~ **Owner, 2026-11-14:** after taking any damage the ball is immune for 0.5 seconds, then can be hurt again. A ball knocked around can take several hits.
- **Owner, 2026-11-14 — only your own action deals damage:** the ball damages an enemy only while it is moving from the player's shot (including abilities used during it). A ball that was standing still and got run into or knocked (by a Trundler, a sliding block, a Lunger, a cloud) does no damage to any enemy it touches and sets off no hit trigger; the enemy's contact effect still applies to the ball. Crates are not enemies, so a knocked ball can still break them.
- **Owner, 2026-11-14 — moving things and the ball:** free-rolling things (Lunger, Mole, Spitter seed) and the ball deflect off each other. Things on a fixed route (Trundler, sliding block) keep going and knock the ball out of the way, even a resting ball. Details in `docs/plans/milestone-4.md` section 1.2a.

---

## 3. Playable character

**Decided:** one character now. The design must allow more later.

**Template (Default):** id, name, sprite id, starting stat sheet, starting ability (may be none), one passive trait, unlock cost in blue stars.

**Starter set:** one balanced character with the stats in section 1, no starting ability, no trait. Build in Milestone 3. Built as **Rollo** (working name) in `src/content/characters.ts`.

**Owner idea, 2026-11-15 (planning only, for the Milestone 9 skin):** the hero is an armadillo. It stands on two legs, curls into a ball when launched, and pops back out of ball form when it stops. A ball-to-standing animation on every launch and stop, through the asset manifest like all art. ~~Villains share a theme, still to choose: reptiles and amphibians led by an alligator, or insects.~~ (Owner, 2026-11-18: insects.) Nothing changes in the rules or the simulation.

**Decided (owner, 2026-11-19): the armadillo's poses.**

| When | Pose |
|---|---|
| Resting, aiming, charging | Standing on two legs |
| Launched by your own shot, rolling or flying | Curled into a ball |
| Comes to rest after your shot | Pops out and stands up |
| **Knocked or hurt when it is not your shot** (a Mudroller, a sliding block, a blast, a slam, a charge) | **Not** curled: a hurt pose, then **knocked onto its back like a tortoise**, sliding or tumbling with legs in the air |
| Comes to rest after being knocked | Lies on its back a moment, then flips over and stands up |

**Default:** the poses are display only and do not change any rule; the flip back up takes about 0.5 s and does not delay your turn. The simulation already tells a knocked ball from a ball moving under your own shot (`knocked` in `src/sim/play.ts`, used by the "only your own action deals damage" rule), so no simulation change is needed. Art and animation in Milestone 9; round 1 of Milestone 8 checks every knock-back sets that flag (slams, charges, blasts, soldier rings).

**Decided (owner, 2026-11-22; round 3 sheet section 2):** two more characters, each bought once in the Burrow for **21 blue stars**, then chosen per run. Names are working names.

| | Rollo | Thud (heavy) | Pip (light) |
|---|---|---|---|
| Max health | 5 | 6 | 4 |
| Max shots | 4 | 4 | 5 |
| Hit damage | 1 | 2 | 1 |
| Shot power | 100% | 90% | 105% |
| Bounce boost | 100% | 80% | 120% |
| Trait | none | Steady: knock-backs push it half as far | Nimble: star reach +0.5 |

---

## 4. Enemies

Families, triggers and turn order are in DESIGN.md section 8.

### Template (Default)

id, name, sprite id, family (patroller or sentinel), tier, health, star value, element (or none), weak and resistant elements, weak spots and guarded sides, outer radius, inner radius, response per trigger (immediate or activated), behaviour (movement and attack pattern), contact effect, ability granted on defeat (or none), allowed traits, allowed gear, squad themes it can belong to, difficulty cost.

### Tiers

**Decided:** enemies are ranked in tiers. Higher tiers carry more features.

**Default:**

| Tier | Name | Health | Traits | Element | Weak spot or guarded side | May carry gear | Stars |
|---|---|---|---|---|---|---|---|
| 1 | Minor | 1 | 0 | Rarely | No | No | 1 |
| 2 | Standard | 1–2 | 0–1 | Sometimes | No | No | 2 |
| 3 | Veteran | 2–3 | 1–2 | Usually | Sometimes | Sometimes | 3–4 |
| 4 | Elite | 3–5 | 2–3 | Yes | Usually | Usually | 6+, blue star chance |
| 5 | Boss | See section 5 | | | | | |

Early courses use mostly tiers 1 and 2. Later regions shift the mix upward (section 14).

### Traits

**Decided:** enemies can spawn with trait tags that are not tied to gear.

**Default starter traits:** each is a set of modifiers or one small rule, each raises the enemy's difficulty cost and star value.

| Trait | Effect |
|---|---|
| Shielded | Blocks the first hit of each shot |
| Armoured | +1 health |
| Swift | Moves twice per enemy turn, or patrols faster |
| Explosive | Explodes when defeated, damaging everything nearby, enemies included |
| Regenerating | Recovers 1 health each enemy turn |
| Splitting | Becomes two tier 1 enemies when defeated |

### Squads

**Decided:** enemies are generated in like-minded groups. If one member of a group has a trait or element, the others are more likely to share it.

**Default:**

- The generator places enemies in squads of two to five, not one at a time.
- Each squad rolls a theme: an element, a trait, or none.
- Each member has a 70% chance to take the squad's theme, if its definition allows it.
- A squad may include one member a tier higher than the rest as its leader.

### Enemy gear

**Decided:** enemies can have gear equipped. It does not drop by default; at most there is a small chance.

**Default:** equipped gear changes the enemy's stats and is visible on its sprite. Drop chance is 10%, multiplied by the ball's drop luck. A dropped item lands where the enemy stood.

### Starter set

| Working name | Family | Tier | Behaviour | Milestone |
|---|---|---|---|---|
| Mossback | Sentinel | 1 | Never acts. A plain target. | 3 |
| Trundler | Patroller | 2 | Rolls along its path. Contact: 1 damage and knock-back. Keeps to its path when it runs into the ball, even a resting one (owner, 2026-11-14). | 4 |
| Spitter | Sentinel | 2 | When activated, marks the ball's spot each turn and lobs a seed at it the next turn. The seed has ball physics and keeps bouncing along its line after landing (owner, 2026-11-14). | 4 |
| Lunger | Sentinel | 2 | Rest trigger activates it; pass-by trigger makes it launch at once. Each enemy turn it launches itself at the ball and rolls like the golf ball (owner, 2026-11-14): terrain affects it, it bounces back from edges and water, spikes hurt it, it hurts the ball only while moving. | 4 |
| Mole | Sentinel | 2 | Owner, 2026-11-14. Hidden under a molehill. Rolling directly over the hill sets it off: the hill rumbles for a moment (0.3 s), then it shoots up into the air, fast, in a random direction and rolls to a stop. The wait means rolling over it never guarantees a hit; for 0.15 s after popping out it cannot touch the ball. Hurts the ball only while moving. Stays up for one player turn, then burrows. | 4 |
| Ability carriers | Sentinel | 1 | One Mossback variant per starter ability; grants it on defeat. | 4 |

**Owner, 2026-11-29:** the "Ember Scout" art delivery (`art/source/ember-scout-v1/`: idle, scuttle, bite, red recoil and defeat strips) is the art for the **Skitter Ant** (Milestone 8 round 1 bug, `skitter-ant`). Its rules stay as they are. It is shown on the art test bench (`npm run bench:scout`). **Owner, 2026-11-29: put into the game** (ahead of the Milestone 9 sheet, at the owner's request): sprites `skitter-ant` (idle, facing right) and `skitter-ant-*` in `art/drawn/`, strips and timings in `src/content/enemyAnims.ts`. Facing: screen-right or screen-left, held otherwise; the art faces down-screen only, so on up-screen legs the head trails (owner: accepted for now). The bite's contact frame lands on the step the ant knocks the ball; hurt (red recoil) plays when it is damaged and survives (only a Veteran or Elite can, at 1 health); defeat plays once, then the gravestone rises. An element tint still colours it, as for every enemy.

**Owner, 2026-12-02:** the "Mudroller v1" art delivery (`art/source/mudroller-v1/`: idle, move, attack, hurt and defeat strips, 18 x 16, anchor [9, 14]) is the art for the **Mudroller**, put into the game the same way as the Skitter Ant: sprites `mudroller` (the standing picture, head down-left) and `mudroller-*` in `art/drawn/`, strips and timings in `src/content/enemyAnims.ts`. A strip's `se`/`sw` names where the beetle's **head** points; it pushes its spikeball backwards, so the ball leads: travelling screen-right shows the head-left (`sw`) strips, screen-left the head-right (`se`) strips. Attack plays on the existing shove (the knock-back) with contact on its second frame; hurt plays both red recoil frames when it is damaged and survives; defeat plays once and holds its last pose, then the gravestone rises. Its rules are unchanged.
**Owner, 2026-12-02:** the "Pouncehopper v1" art delivery (`art/source/pouncehopper-v1/`: idle, move, attack, hurt and defeat strips, 18 x 16, anchor 9,14) is in the game as the **Pouncehopper** (`pouncehopper`; sprites `pouncehopper` (idle, facing right) and `pouncehopper-*` in `art/drawn/`, strips and timings in `src/content/enemyAnims.ts`). Its rules are unchanged. Idle breathes in a 4-frame loop. The attack strip is split around the roll, as the delivery's note says: frames 0-1 wind up and frame 2 (the kick) starts on the step the game launches it (a look-ahead on a copy of the game starts the wind-up early; a launch it could not see starts on the kick); the move loop plays while it rolls, facing the way it rolls; frames 7-9 unfold and recover once it stops. Frames 3-6 (the curl in flight) are only for playing the strip on its own. Hurt plays when it is damaged and survives; if it is hit while rolling, hurt plays when it stops, instead of the recovery. Defeat plays once (its last frame is empty), then the gravestone rises. A launch can cut a hurt or a recovery short, except the first recovery frame (the unfold), which always shows.
**Owner, 2026-12-02:** the "Spittlebug v1" art delivery (`art/source/spittlebug-v1/`: idle, move, attack, hurt and defeat strips, 18 x 18, anchor [9, 16]) is the art for the **Spittlebug** (`spittlebug`; sprites `spittlebug` (idle, facing right) and `spittlebug-*` in `art/drawn/`, strips and timings in `src/content/enemyAnims.ts`). Its rules (sentinel triggers, targeting, damage, the seed) are unchanged and the game still draws the seed. `sw` faces screen-left, `se` screen-right. Idle is the antenna flick and leg wiggle, looping. Move is in the data for review only: the Spittlebug never moves, so it never plays. The attack's release frame (index 3) starts on the step the game fires the seed (its `lob` event): the look-ahead built for the Pouncehopper sees the spit coming and starts the wind-up (frames 0-2, 430 ms) early; a spit it could not see starts on the release frame. It turns to face the way it spits, and keeps that facing afterwards. Hurt plays once when it is damaged and survives; defeat plays once, ending on its empty frame, then the gravestone rises. **Owner approved, 2026-12-02** (after the preview and a video of both spit directions).

**Owner, 2026-12-06:** the ability grub v1 art (`art/source/<id>-v1/` for the **Sparkgrub, Burrgrub, Glidegrub, Gyregrub and Driftgrub**: idle (6 frames), hurt (3) and defeat (5) strips, 18 x 16, anchor [9, 14], facing south-west only) is in the game for those five grubs (sprites `<id>` (standing) and `<id>-idle-sw`, `<id>-hurt-sw`, `<id>-defeat-sw` in `art/drawn/`; strips and timings in `src/content/enemyAnims.ts`, `grubAnims`). All five share one drawing and one set of timings; only the body colour and the mark on the abdomen differ. Their rules and ability drops are unchanged. Idle loops while it stands; hurt (the red damage flash, ending on the standing pose) plays once on a hit it survives (an Armoured grub's first hit), then idle; defeat plays once, ending on its empty frame, then the gravestone rises. A grub never moves, so it always faces south-west (both facings use the same strip). **Art direction for later grubs** (from the Sparkgrub handoff): reuse the base drawing and body motion; body colours may vary; keep ability-specific art to the upper patch on the middle of the abdomen. The Leadgrub, Embergrub, Hopgrub, Whirlgrub and Frostgrub are still placeholders. **Owner approved, 2026-12-06** (after the test build).

**Owner, 2026-12-02:** the "Mole Cricket v2" art delivery (`art/source/mole-cricket-v2/`: idle and move strips facing the screen, 16 x 14, anchor 8,12; attack, surfaced, hurt and defeat strips facing left and right, 40 x 32, anchor 20,18; a launch hole) is in the game as the **Mole Cricket** (`mole-cricket`; sprites `mole-cricket` (surfaced, facing right) and `mole-cricket-*` in `art/drawn/`, strips and timings in `BURROW_ANIMS`, `src/content/enemyAnims.ts`). Its rules are unchanged. As the delivery's note says: buried and asleep shows idle; set off (the rumble) shows move as the warning (the old molehill shake is not used for it); from the surface event the launch hole marks the takeoff spot until it first touches the ground; in the air the attack frame follows the flight (frames 0-3 while rising, by how much upward speed is spent; 4-6 while falling, by how far it has dropped from its peak), never a preview timing or arc; from the first touch of the ground (its landing bounce counts) surfaced shows, rolling and resting, until it burrows again; facing comes from its sideways speed on screen at takeoff and is kept until the next launch. Hurt plays once on a hit it survives, then the current state resumes; defeat plays once, then the gravestone rises. Enemy badges (rank, traits, gear) are now placed from a sprite's anchor rather than its height, so they sit just above it (the Skitter Ant's move 2 px lower, the Grublet's 1 px higher).

**Owner, 2026-12-05:** the "Embergrub v1", "Hopgrub v1" and "Whirlgrub v1" art deliveries (`art/source/<id>-v1/`: idle, hurt and defeat strips facing down-left, 18 x 16, anchor [9, 14], and a standing picture) are in the game as those three ability grubs (strips and timings in `src/content/enemyAnims.ts`). Rules and ability drops unchanged. They never move or attack, so they have no move or attack strip (the enemy animation table now allows that). Idle loops; hurt plays once on a hit they survive (only a ranked grub has the health for it) and its last frame is the standing pose; defeat plays once, ends on an empty frame, then the gravestone rises. The deliveries ask that future ability grubs reuse the same body drawing and motion, with colours free and the ability's mark only on the upper patch of the middle segment.

**Owner, 2026-12-05:** the "Glowmoth v1" art delivery (`art/source/glowmoth-v1/`: idle, move, hurt and defeat strips facing left and right, 20 wide, anchor [10, 12]; hurt 18 and defeat 24 high, reaching below the anchor) is in the game as the **Glowmoth**. Rules, float height and collision unchanged; it still has no contact attack. It faces the way it moves on screen and keeps its facing through hurt and defeat. Idle and move are the same four wing poses at different speeds, so stopping or turning round keeps the frame showing (the flap never restarts). Hurt and defeat have the four-pixel drop painted in; the ground shadow stays put (and now stays while the defeat plays, until it is removed).

**Owner, 2026-12-07:** the "Trapjaw v1" art delivery (`art/source/trapjaw-v1/`: idle (5 frames), attack (6), hurt (5) and defeat (6) sheets, 20 x 16, anchor [10, 14], each with **eight rows, one per screen direction** N, NE, E, SE, S, SW, W, NW, the way the jaws point) is in the game as the **Trapjaw** (`DIR_ANIMS` in `src/content/enemyAnims.ts`, `DirAnimator` in `src/render/enemyAnim.ts`). Eight directions because its guarded front, bite and weak rear are rules. Its rules are unchanged. The picture faces the screen direction nearest the game's facing (turned to the screen with the isometric projection). When the game turns it (its enemy turn), the picture steps through the idle pose of each direction in between, 80 ms each, the shortest way round. Attack, hurt and defeat snap to the game's facing and keep it while they play. The bite: the jaws open early (a look-ahead on a copy of the game, as for the Pouncehopper) so the snap frame (attack frame 2) starts on the very step the ball runs into its jaws; a foreseen bite that does not come stands back down. Hurt starts on its frame 1 (frame 0 is the plain standing pose, 300 ms), so it turns red on the hit itself (**chosen by Claude, owner to confirm**; one data field, `startFrameIndex`). Defeat plays once, ending on its empty frame, then the gravestone rises. The white facing mark on the ground stays.
**Owner, 2026-12-10:** the "Stinkpuff v1" art delivery (`art/source/stinkpuff-v1/`: idle (5 frames), attack (6), hurt (5) and defeat (6) strips, 20 x 17, anchor [10, 15], south-west art with south-east mirrors; two separate 40 x 32 wisp effect strips, anchor [20, 23]) replaces the 18 x 15 placeholder as the **Stinkpuff** (sprites `stinkpuff` (the south-west idle strip), `stinkpuff-{attack,hurt,defeat}-sw`, `stinkpuff-poison-wisps-fx`, `stinkpuff-defeat-wisp-fx` in `art/drawn/`; strips and timings in `src/content/enemyAnims.ts`). Its rules (wake radius, the marked ring of 1.5, the hit puff of 1.2, poison, no puff when the ball lands on its back, collision) are unchanged. It never moves and its puff is a ring, so it always shows the approved south-west art; the south-east strips are kept in the delivery, unused. In play, the preview's leading idle hold (frame 0 of attack, hurt and defeat: the idle pose) is skipped and the trailing holds are shortened. **Attack** plays on the game's `puff` event, never on the ring telegraph: the swell (frame 1, 320 ms) starts early from the look-ahead used by the Spittlebug, so the burst (frame 2) lands on the puff step; a puff nobody foresaw starts on the burst, and a foreseen puff that never comes stands back down within 50 ms. The **poison wisps** are a separate strip drawn over it, frame for frame, from the puff step on their own clock, so a lethal side hit still shows the wisps of the puff it caused. **Hurt** plays only its red frames (1-3), so it is red from the hit until it returns to idle; the engine adds no red tint of its own. **Defeat** plays its red collapse with the cosmetic defeat wisps (they never poison), ends on its empty frame, then the gravestone rises. The wisps are gas: no normal map, no shadow; the Stinkpuff's own ground shadow is still the engine's. Feet sit on the anchor row (the placeholder reached one pixel below it).

**Owner, 2026-12-07:** the "Snoozegrub v1" and "Leadgrub v1" art deliveries (`art/source/<id>-v1/`: idle (6), hurt (3) and defeat (5) strips facing south-west, 18 x 16, anchor [9, 14], and a standing picture) are in the game for the **Snoozegrub** and the **Leadgrub** (`grubSheet` in `src/content/enemyAnims.ts`), the same way as the Embergrub, Hopgrub and Whirlgrub. Rules unchanged (the Leadgrub still grants Anchor). The Frostgrub is now the only grub still a placeholder.

**Owner, 2026-12-10:** the approved "Grublet v1" art delivery (`art/source/grublet-v1/`: idle (5 frames, loops), hurt (3) and defeat (5) strips facing south-west, 10 x 8, anchor [5, 7], and a standing picture) is in the game for the **Grublet** (its own entry in `ENEMY_ANIMS`, `src/content/enemyAnims.ts`; not the grub helpers, as its size and timings differ). Both facings use the south-west art. Hurt is red until its last frame, the standing pose; defeat ends on an empty frame, then the gravestone rises as usual. It has 1 health, so a hit normally defeats it and hurt is rarely seen. Rules unchanged, including Splitting: a Splitting enemy still lets out two Grublets, and they are drawn with the new strips.

**Owner, 2026-12-05 (on trial):** the "Rollo v1" art delivery (`art/source/rollo-v1/`: 32 x 32 walking sheets in four directions, idle, curl, a six-frame rolling ball, uncurl, and their timings) is Rollo's art. It is about twice the size of the old placeholder (the ball is drawn about 20 pixels across; the game's ball for collisions is unchanged), so **the owner judges the size on a course before it is adopted.** On a course: standing still facing down-right, idle breathes (other facings show their standing frame); holding to charge a shot, the curl plays and holds curled; the shot rolls with the ball loop (turning only while it moves; all directions the same loop); when the shot ends it uncurls, then idles. The curl and uncurl are drawn facing down-right; in another facing the curl skips its first frame and the uncurl stops before its last, so it never turns for a moment. In towns and at the crossroads the walk uses the new sheets (step frames now 0.17 s, was 0.16) and standing facing down-right idles. Thud and Pip keep their placeholder art. Timings in `src/content/heroAnims.ts`.

**Owner, 2026-12-06:** the Rollo v1 art is approved (no longer on trial) and merged, with the grubs and Glowmoth above.

**Owner, 2026-12-06 (decision):** Rollo has **two sizes of art**. On a course (in a round), Rollo uses the "Rollo gameplay v3" delivery (`art/source/rollo-gameplay-v3/`: the same 31 frames, order and timings as v1, redrawn at 20 x 20 with a 7-colour palette, anchor [10, 19]; sprite IDs end in `-gameplay`). Walking places (the town, the crossroads paths, the cache) keep the larger 32 x 32 v1 art. Every course use goes through the gameplay art: standing frames in all four facings, idle, curl, the roll loop, uncurl, the drop-in at the start, the jump into the exit hatch and the ball on the course loading screen. The town menu screen and the arrival through the town hatch keep the large art. Collision, shot paths, camera and shadow are unchanged. Which sprite is used where is data in `src/content/heroAnims.ts` (`courseWalk`, `courseBall`, `townIdle`).

**Owner, 2026-11-14:** for now every enemy is worth 1 star, whatever its tier (overrides the Stars column of the tier table until the Milestone 8 balance pass).

**Owner, 2026-11-18 (Milestone 8 round 1):**

- **Veterans (tier 3) and Elites (tier 4) are worth 2 stars**; other enemies stay at 1. Collecting the quota must not become easier than it is now (proposed quota rule in `docs/plans/milestone-8.md` section 4.0, waiting for confirmation).
- **Every enemy is an insect.** Existing enemies are renamed (Mossback → Snoozegrub, Trundler → Mudroller, Spitter → Spittlebug, Lunger → Pouncehopper, Mole → Mole Cricket, the carriers → grubs, the Warden → the Stagwarden); names under review in the sheet, section 7.0.
- Explosive must not clear the board by accident. **Owner, 2026-11-19:** a blast hurts the ball and nearby enemies but never defeats an enemy (it stops at 1 health), so blasts cannot chain (sheet section 5.1a).
- **Owner, 2026-11-19: the elements form a circle.** Fire is weak to ice, ice is weak to shock, shock is weak to fire; each resists its own element.
- **Built 2026-11-19 (Milestone 8 round 1):** everything above, plus Frost and Static, Gloamhorn, the Brood Queen, region three and endless mode. Differences from the sheet are in `docs/plans/milestone-8.md` section 15 (for example: ball statuses count down as each shot is taken, and Burning hurts then).
- **Owner, 2026-11-19: prices rise with the extra stars.** Gear by rarity 10, 15, 30, 45, 70, 100 (was 10, 15, 25, 35, 50, 70); stat boosts start at 12 in region 1, 16 in region 2, 20 in region 3, +4 per endless region (sheet section 10b).

Tiers 3 and 4, traits, elements, squads and enemy gear are Milestone 8, but the template fields must exist from Milestone 4.

---

## 5. Bosses

**Decided:** a boss is mainly a large health bar with phases. Some bosses, not all, also have a weak-point puzzle.

### Template (Default)

id, name, sprite id, health, phases (each with a health threshold, an attack pattern, and a list of enemies it summons), optional gimmick (a weak spot, a shield that must be broken a certain way, or none), arena layout set, element, rewards.

**Decided (owner, 2026-11-19): boss introductions.** Each of the three main bosses (the Stagwarden, Gloamhorn, the Brood Queen) gets a short **cutscene pop-up** before its fight, showing the boss and its name. In endless mode a shared cutscene pop-up shows the boss that was picked, with the region number. **Default:** it plays before every boss fight, lasts about 3 seconds, and any key skips it. Round 1 of Milestone 8 builds it as a placeholder card (name, sprite, region); the real art and animation come in Milestone 9.

**Default rules:**

- The boss summons small enemies during the fight. They drop stars and abilities, so the player's tools keep flowing.
- The boss course has no star quota. The exit opens when the boss is defeated.
- Rewards: blue stars, a full heal, and a choice of one from three gear items.

### Starter set

| Working name | Gimmick | Milestone |
|---|---|---|
| The Warden | None. Three phases: slow slams, then summons, then both faster. Placeholder boss for every region until Milestone 8 (owner, 2026-11-17). | 7 |
| Second boss | Shield that only drops after it attacks: **Gloamhorn**, a rhinoceros beetle whose wing cases open after it charges | 8 |
| Third boss (was the final boss until 2026-11-23) | **Owner, 2026-11-19: the Brood Queen**, a giant queen ant; only hits from above (on her back) count, her sides bite | 8 |
| Fourth and final boss | **Owner, 2026-11-23: a giant centipede** (name to pick; default Thousandfoot). Its body wraps the whole arena edge and never stops moving; only unarmoured segments can be hurt (3, then more as shell plates fall off each phase); marked spikes shot across the arena (2, 3, 4 by phase); a leg sweep if the ball rests next to the body, on the turns between spikes; summons from phase 2; its spikes, sweep and head hurt its own minions; in phase 3 the head bursts up in a marked circle, can be hit for one shot, fires one unmarked spike and sinks. Numbers and details in `docs/plans/milestone-8-round-4.md`. **Signed off and built 2026-11-23, all defaults;** stand-in name **Thousandfoot**; its map is always the same (the Coil Pit); the owner tests it by hand, not with the bot. **Owner, 2026-11-24 (too easy):** spikes in the Coil Pit's corners, one tile in (the outer ring stays a clear path); the body 3 tiles wide (was 2). **Owner, 2026-11-24 (harder):** fired spikes stick in the ground for 2 turns and hurt; a weak spot that was hit scabs over for 2 turns; in phase 3 the coil tightens a tile in and the legs sweep every off turn; corner spikes 2 tiles in | 8 round 4 |

**Decided (owner, 2026-11-17):**

- **Boss randomizer:** each region's boss is a seeded pick from that region's boss pool. New bosses are added to the pools as data. **Owner, 2026-11-19:** for now each pool holds one boss: region 1 the Stagwarden, region 2 Gloamhorn, region 3 the Brood Queen. **Owner, 2026-11-23:** region 4 holds the centipede; endless regions (5 and on) use every boss.
- **Arenas:** five hand-picked arenas, each with its own gimmick or theme (Milestone 7: Bumper Ring, Sinkhole Bowl, Ice Rink, The Moat, Storm Steps, shown as Snatchwing Steps since 2026-12-02). The same arena is never used twice in a row, also across runs.
- **Boss wheel:** success rolls (section 8) against a boss use a 20-slice wheel instead of 10, with the same number of slices filled, so bosses are always harder to affect.
- Summoned minions leave no flag pole (default kept).
- **As built (2026-11-18), owner may change:** a boss takes one hit per shot (`hitsPerShot`), so the ball cannot rattle a dozen hits into it in one shot.

---

## 6. Obstacles

Surface types are in DESIGN.md section 4. This section covers objects.

### Template (Default)

id, name, sprite id, size in tiles, whether it blocks the ball, contact effect, movement (none, path, or timed cycle), whether it can be destroyed and by what, what it drops, what it is linked to, difficulty cost.

### Kinds and starter set (Default)

| Kind | Starter examples | Milestone |
|---|---|---|
| Static blockers | Rock, tree stump (was the post; renamed by the owner 2026-11-14, built in Milestone 4), low wall | 3 |
| Trees (blockers) | Dead tree (round 2a). **The weathered willow (owner, 2026-11-28)**: T01 V3 art, one object with three looks picked from its tile, neighbours never alike; recoloured per theme as a stand-in until the owner's theme art; regions 1 and 2 (region 2 keeps dead trees as well); sheet `docs/plans/milestone-9-trees.md`, signed off 2026-11-28 | 8 (dead tree), 9 (willow) |
| Moving obstacles (not enemies; cannot be defeated) | Sliding block on a path, gate that opens and closes on a timer | 4 |
| Destructibles | Crate that drops a pickup; secured crate that takes 2 hits (owner, 2026-11-14); cracked tile that breaks under the Anchor ability | 4 |
| Guard rails (owner, 2026-11-15) | A thin, low, mostly see-through rail through the middle of a tile (straight, corner and 45° pieces) | 5b |
| Linked objects | Switch that lowers a gate or raises a bridge. **Built in round 2b:** a switch (pressed by rolling or landing on it; stays on), a linked gate across a passage, and a drawbridge on a moat; regions 2 and 3 only | 8 |

Moving obstacles run in real time like patrollers, including while the player aims.

### Gravestone (was: flag pole) left by a defeated enemy

**Decided (owner, 2026-11-29): the flag pole is shown as a gravestone.** Looks only; every rule below is unchanged (it is still called a "flag" in the code). Each stone is one of three looks, picked at random from where it stands (display only, so the seed is untouched): a classic rounded headstone, a stone cross and a small obelisk; stones close together get different looks. A defeat shows a puff and the stone rises out of a mound of earth, with the star floating above. "The flag slides down" now reads as **the gravestone crumbles** into a stub and rubble, with chips flying; the ball touching the rubble puts the stone back up the same way as a defeat. Sprites `grave-round`, `grave-cross`, `grave-obelisk` (frames `raised` and `lowered`) and `grave-chip`.

**Decided (owner, 2026-11-14):**

- When an enemy is defeated, a golf flag pole goes up where it died. ~~The enemy still drops its yellow stars as before.~~ Replaced below.
- **Owner, 2026-11-14:** a star hovers above the flag pole, showing the star secured by defeating that enemy. The star counts towards the meter and the wallet the moment the enemy dies; there is no dropped star to fetch.
- **Owner, 2026-11-14:** if any enemy passes over a raised flag, the flag slides down into its hole and its star disappears: that star is taken off the meter and the wallet. The ball running into the lowered flag raises it again and gives the star back. Once the exit has opened it stays open even if stars are lost, but a lost star is not carried out of the course to be spent. Details in `docs/plans/milestone-4.md` section 3.3.
- The pole is an obstacle. A ball hitting it below a speed threshold bounces off.
- A ball at or above the threshold pushes past the pole and loses most of its speed doing it.

**Default (owner may change):**

- The pole stays for the rest of the course and is still standing after a ball pushes past it.
- The speed threshold and the speed kept after pushing past are tuning numbers, so they can be set with the tuning panel. Starting values: push past at 8 tiles per second or more, keep 25% of the speed.
- A lofted ball flying higher than the pole passes over it.
- The pole is a thin round obstacle about as tall as the tree stump, with its own placeholder sprite.
- It replaces the current rule where the ball carries on through a defeated enemy with a small loss of speed. Contact with the enemy itself is unchanged: the hit that defeats it still counts, and the pole goes up once the ball has moved clear, so it never traps the ball.

Build in Milestone 4, alongside the other contact rules and obstacles.

### Guard rail

**Decided (owner, 2026-11-15):**

- A thin, low rail, mostly see-through, that runs through the middle of a tile. It lines course edges (not always: stacked blocks are no longer the only border) and can form shapes in the middle of the course.
- The ball bounces off it; a ball in the air above it hops over.
- Moving enemies bounce off it too.
- A Mole can never burrow underneath it.
- Pieces run along the grid and at 45°.
- Pressing the bounce-boost key at the moment the ball hits a rail gives a stronger bounce.
- **Owner, 2026-12-08 (natural edges, `docs/plans/natural-edges.md`):** edge rails follow the course's worn, rounded outline, turning its stepped corners with 45° pieces.

Numbers and the remaining details are in `docs/plans/milestone-5b.md`.

### Snatchwing (replaced the thunder cloud)

**Decided (owner, 2026-12-02):** the thunder cloud is replaced by the **Snatchwing**, a huge hovering bug (idea 1 of three: Snatchwing, updraft blossom, dust devil; the dust devil was ruled out because the Tornado ability is already a whirlwind). It works exactly as the cloud did, except that instead of knocking the ball in a random direction it **grabs it, lifts it up and flings it out in a random direction**. The owner took every Default below. The cloud's original rules (owner, 2026-11-14) carry over:

- A Snatchwing hovers above the course.
- A ball that rolls under it is grabbed: it takes damage, is lifted up to the Snatchwing's legs, and is flung in a random direction.
- A ball that hops over it is not damaged or affected.
- It cannot be beaten. It is an obstacle, not an enemy: no health, no stars, no gravestone. Its art must look clearly different from the enemy bugs (much bigger, no health bar) so players do not try to hit it.
- A Snatchwing can be stationary or drift. Each placement on a course chooses which.

**Default (owner took these, 2026-12-02):**

- It hovers over one tile and covers that tile. A ball is "over" it only when the bottom of the ball is higher than the reach of its legs (0.5 tiles). Anything lower, rolling or bouncing, counts as under and is grabbed.
- The grab deals 1 damage, unless the ball is still immune from a hit in the last 0.5 s.
- **The lift:** the ball stops moving sideways and rises over 0.5 s to 1 tile above the ground under the Snatchwing, moving to sit under it (a drifting Snatchwing carries it along). The ball spins, and the player has no control meanwhile.
- **The fling:** then it is thrown in a random direction at 6 tiles per second with an upward speed of 6 tiles per second, a high arc (the cloud threw it along the ground with a small hop of 2). The direction comes from the seeded random number generator, so the same seed and the same shots give the same fling. All four numbers (`liftHeight`, `liftTime`, `throwSpeed`, `throwUp`) are in `src/content/objects.ts`.
- Each Snatchwing grabs the ball at most once per shot, so the ball cannot be caught in a loop under it.
- The aim guide stops at the Snatchwing and marks it, because the direction of the fling is meant to be a surprise.
- A drifting Snatchwing follows a path set in the course file, back and forth, in real time like a patroller (it keeps moving while the player aims), at 1 tile per second. The course generator decides which ones drift.
- Ways over it: a lofted shot, a spring, a bounce boost, and the Hop ability.
- It also grabs rolling enemies (Lunger, Mole): lifts them and flings them in a random direction, and does **not** damage them.
- Things tied to the old cloud keep what they do, reworded: the **Static** ability makes the ball impossible to grab while it is up (the Snatchwing would get a shock); the **Storm Cloak** stops Snatchwings and spikes from hurting you (the ball is still grabbed and flung; the name is kept so saved games stay valid); the arena **Storm Steps** is now shown as **Snatchwing Steps** (its internal id stays `storm-steps`, because saves remember the last arena).

The thunder cloud was built in Milestone 4; the Snatchwing replaced it on 2026-12-02.

---

## 7. Abilities (powerups)

**Decided:** one slot. Taken from ability-carrying enemies. Replaced when a new one is picked up. Used with a key during a shot.

### Template (Default)

id, name, icon id, what activates it, effect, duration, element (or none), modifiers applied while active, uses per shot.

The archetype list is in DESIGN.md section 9. Elements: Burner is fire, Frost is ice, Static is shock. The rest have none.

**Owner, 2026-11-14:** abilities normally come **only** from defeating their carrier enemy. The one exception is the Wild pickup (section 13), a small chance from secured crates. The Tornado can be nudged left and right.

**Starter set, Milestone 4:** Anchor, Burner, Hop, and Tornado (added by the owner, 2026-11-14). **Milestone 8:** Frost and Static (round 1); **Burr, Kite, Gyre and Drift (round 2b, owner 2026-11-21: defaults)**: Burr sticks to the first thing it touches for 3 s; Kite glides (fall at most 1.5 tiles/s, 3 s, air only); Gyre steers ±150°/s for 3 s; Drift floats 1.5 s, moved in screen directions at 4 tiles/s. Their carriers: Burrgrub, Glidegrub, Gyregrub, Driftgrub. All ten grubs can appear in every region. Numbers in `docs/plans/milestone-8-round-2b.md` section 1.

**Owner, 2026-11-14:** Hop lifts the ball 1.1 tiles. **Tornado:** the ball becomes a small whirlwind for a brief time: fast and chaotic, hard to control. While it is active the ball cannot fall off an edge but can go out over one; if it runs out over a drop, the ball falls. Spiralling into an enemy deals 1 damage. Numbers in `docs/plans/milestone-4.md` section 4.

---

## 8. Gear

**Decided:**

- Three categories: **weapon**, **armour**, **bauble** (renamed from accessory by the owner, 2026-11-15).
- The ball holds one of each. **Owner, 2026-11-22:** a permanent unlock per category (Second Weapon, Armour or Bauble Pocket, **30 blue stars** each; was 17 until the owner raised it 2026-11-23) lets it hold two. Both items work. A course pickup with both pockets full replaces the lower rarity (ties: the one held longest); a shop asks which to replace. The Burrow still stores one per category.
- Rolling over gear of a category already held drops the current item and equips the new one automatically.
- Gear never needs a button. Weapon effects are automatic and trigger only on contact with an enemy.
- Gear is lost on death, except gear stored in the Burrow (owner, 2026-11-15; section 11).
- **Built (round 3, owner 2026-11-22): the Needle family**, weapons that poison on a successful roll: Pin Needle (common, 1 turn), Thistle Needle (uncommon, 2 turns), Venom Needle (rare, 2 turns, hit damage +1), Hex Needle (double rare, 3 turns, hit damage +1). Weapons now have 4 items per rarity from common to double rare, like armour and baubles (70 items in all). With two weapons, each spins its own success wheel with its own slices; the first one's element is used.

**Default:**

| Category | When its effect applies |
|---|---|
| Weapon | On contact with an enemy |
| Armour | When the ball takes damage or touches a hazard |
| Bauble | Always on |

- A swapped-out item stays on the ground where it was dropped, so an accidental swap can be undone by rolling back over it. It is lost when the player leaves the course.
- Buying gear in a shop for a filled category shows both items side by side and asks to confirm.
- Rarity (owner, 2026-11-15): common, uncommon, rare, double rare, special rare, legendary, thought of in three pairs. Rarity sets price, how often it appears at each point in the run, and strength.
- Sources: placed on courses, shops, caches, boss rewards, and the small enemy drop chance.

### Success rolls (owner, 2026-11-17)

A weapon's special effect (burn, stun, chain zap, heal, knock away, echo) only works if its **success roll** succeeds, shown by a spinning wheel of **10 slices**. Better weapons have more slices filled (by rarity: 2, 3, 4, 5, 6, 7). The permanent upgrade **Knack** fills one more slice per level, and the consumable **acorns** fill extra slices for one course. Against a boss the wheel has **20 slices**. Plain stat changes and elements always apply. Replaces the Milestone 6 fixed chances. Details in `docs/plans/milestone-7.md` section 4b. **Owner, 2026-11-17:** twelve new armour and bauble items with slice perks (the Grit and Spinner families, Gambler's Vest, Fortune's Mail, Hot Streak Charm, Golden Spinner; sheet section 4b.6), so armour and baubles have four items per rarity.

### Template (Default)

id, name, icon id, category, rarity, element (weapons only, or none), modifiers while equipped, triggered effect (if any) and its trigger, slices filled on the success wheel (weapons; owner, 2026-11-17), price.

### Gear list, Milestone 6 (owner, 2026-11-15)

Replaces the six-item starter set. **Six rarities in three pairs**: (common, uncommon), (rare, double rare), (special rare, legendary). **Three items per rarity per category**, 54 in total, all built in Milestone 6. Common to double rare are families (one effect, stronger versions); special rare and legendary each have their own effect. The third category is called **Bauble** (was accessory). Shops, caches and course drops pick from the full list; better rarities get likelier as the run goes on. The full list, prices and rarity odds are in `docs/plans/milestone-6.md` section 5.

---

## 9. Run upgrades (stat boosts)

**Owner, 2026-11-21:** these are now foods sold in the food shop (section 11), eaten from the bag before a course, lasting 1 to 3 courses instead of the run; the size of each effect is unchanged.

**Decided:** separate from gear. Plain stat boosts, no slot limit, lost on death.

**Default:** bought in shops or found in caches. Each is one modifier lasting for the run. They stack. The price rises each time the same boost is bought in one run.

**Starter set, Milestone 6:** +1 max health; +1 max shots; +10% shot power; +1 star reach; +25% drop luck.

---

## 10. Permanent upgrades

**Decided:** bought with blue stars. A levelled list plus one-time unlocks.

**Decided (owner, 2026-11-17):** bought in the Burrow (the home and hub screen), between runs or in a town mid-run, where they work at once. Each starting ability is bought separately, 8 blue stars each.

### Levelled list, Milestone 7

| Upgrade | Levels | Per level |
|---|---|---|
| Vitality | 5 | +1 max health |
| Stamina | 5 | +1 max shots |
| Head Start | 3 | +10 starting yellow stars |
| Haggler | 3 | −10% shop prices |
| Fortune | 3 | +10% drop luck |
| Knack (owner, 2026-11-17) | 5 | +1 filled slice on every success wheel |

Cost rises with each level. **Owner, 2026-11-17:** Vitality and Stamina 5, 8, 12, 16, 20; Head Start and Fortune 3, 6, 10; Haggler 4, 8, 12. **No refunds.**

### Unlocks

| Unlock | Milestone |
|---|---|
| Start each run with a chosen ability. **Owner, 2026-11-17:** each ability is bought separately; with more than one owned, the player chooses which to start with (a toggle) | 7 |
| Second weapon, armour or bauble slot (one unlock per category) | 8 |
| New gear and abilities added to the pool of things that can appear | 8 |
| New characters | 8 |

---

## 11. Shops

**Decided (owner, 2026-11-15): a shop node is a little town** with the shop and the player's **Burrow** (home base), entered and left as often as wanted, and a Continue signpost to carry on. Drawn in the game's pixel style.

**Decided (owner, 2026-11-17): the Burrow is also the hub screen between runs** (one home: stored gear, blue star stash, permanent upgrades, starting abilities). Walking into a town deposits carried blue stars into the stash.

**Decided (owner, 2026-11-15): the Burrow** stores one gear item per category. Stored gear is safe from death and waits there for later runs. In a town the player can store the item worn, take a stored one out, or swap them. The Burrow is saved in the browser (Milestone 6). In Milestone 7 the town also becomes the save point for a run in progress (leave at a town, carry on later; death still starts over).

**Decided:** each shop sells a random handful. Stock can be rerolled for yellow stars.

**Default:**

- Five offers: two gear items, two stat boosts, one service.
- Services: heal 2 health, or raise the boss countdown by 1. **Owner, 2026-11-17:** the service slot may also offer an acorn (a consumable, section 13).
- Reroll price starts low and doubles with each reroll in the same shop.
- Prices follow rarity and are multiplied by the shop prices stat.
- The run shop takes yellow stars only. Blue stars are spent only on the hub screen.

Build in Milestone 6.

**Decided (owner, 2026-11-21): two shops and the bag.** Each town has a **food shop** (consumables: food that lasts 1 to 3 courses) and a **gear shop** (gear). The player carries a **bag with 3 slots** for consumables. Before a course starts the player may **eat any number of foods** from the bag (owner, 2026-11-21; was one); **nothing can be eaten during a course**. This replaces the single pocket acorn that was used automatically. Defaults until the design sheet says otherwise:

**Owner, 2026-11-21 (after playing round 2a): food picked up on a course asks at once: eat it now or stash it in the bag.** Eaten now, it works for the rest of that course, which counts as its first. If the bag is full it is simply eaten. (This replaces "found food goes into the bag after the course; swap or leave it when full".) Shop food is still eaten only between courses.
- Eating is optional; unused food stays in the bag for later courses.
- **Owner, 2026-11-21: the food shop sells the acorns plus the existing shop items, renamed as food.** The gear shop sells gear only. Each shop has its own stock and its own reroll price. Names: Apple (heal 2) and Garlic (delay the boss) chosen by the owner; Mushroom Stew, Trail Mix, Chili Pepper, Carrot and Clover Honey for the five stat boosts are working names.
- **Owner, 2026-11-21 (later the same day): every food except Apple and Garlic lasts 1 to 3 courses**, the longer ones rarer (not as rare as gear), and food is cheaper than the old run-long boosts. Durations: 50% one course, 30% two, 20% three (owner, sheet Q1). Garlic works exactly as Delay the Boss did. No extra art: foods use the existing icons. Code names stay the same. **Food shop 4 offers, gear shop 3**, each with its own reroll for yellow stars. Full table, chances and prices: `docs/plans/milestone-8-round-2a.md` section 4 (waiting for sign-off).

**Built (round 3, owner 2026-11-22): shop variety.** The gear shop marks one of its 3 offers **SALE** (30% off; a reroll may move it) and has a 4th card, the **Grab Bag**: 25 stars for a random gear item rolled one rarity column better than the shop's own odds, once per visit; if it is for a full category you are asked which to replace, and saying no leaves it in the shop at its normal price. The food shop marks one food the **Chef's Special**: it always lasts 3 courses, at its normal price. Numbers in `src/content/run.ts` (`RUN.shop`).

Planned in Milestone 8 round 2 (rules) and 8b (walking up to each shop).

**Built (Milestone 8b, owner sign-off 2026-11-21 with every default): walkable towns.** A town is a place the armadillo walks around (W A S D or the arrow keys, Shift runs). Walking into a door opens that shop or the Burrow as a flat room picture with the same menus; Esc goes back outside the door. Each town also has a fenced practice green (step on the tee: a small fixed course where nothing counts) and a way out (asks first; you cannot come back). Places are data: `src/content/places/*.json` (three towns, one per biome, the crossroads templates and the cache clearing), props in `src/content/places.ts`; format in `src/sim/place.ts`. Adding a prop is an entry plus a placeholder sprite.

**Decided (owner, 2026-11-19), for the Milestone 9 skin:** the shop is a **food stand** with a **shopkeeper**, who animates when you buy something (and, Default, when you reroll or cannot afford something). Display only; the shop's rules do not change. The shopkeeper's species is chosen with the theme in Milestone 9 (Default: a friendly animal, not an insect, since the insects are the villains). **Owner, 2026-11-21:** with two shops, the food stand is the food shop; the gear shop gets its own look and shopkeeper (Default: a tinker's workshop), chosen in Milestone 9.

---

## 12. Status effects

**Decided:** a small set. They apply to the ball and to enemies.

### Template (Default)

id, name, icon id, modifiers while active, effect each turn, duration in turns, whether a second application adds time or is ignored.

### Starter set (Default)

Owner, 2026-11-15: Burning on enemies is built in Milestone 6 (the fire gear needs it); Burning on the ball stays in Milestone 8.

| Status | On an enemy | On the ball | Lasts |
|---|---|---|---|
| Poisoned | −1 hit damage and attack damage | −1 hit damage | 2 turns |
| Burning | 1 damage at the start of each enemy turn | 1 damage at the start of each shot | 2 turns |
| Stunned | Skips its next turn | Loses 1 shot | 1 turn |
| Chilled | Cannot move; the next hit on it does double damage | Rolls as if on ice | 2 turns |

**Owner, 2026-11-18:** fire and ice cancel each other (Burning on a chilled thing removes both, and the other way round), and water puts out a burning ball. The Burner ability burns what it hits for 1 turn, with no success roll. Water frozen by the Frost ability stays ice for 2 turns; freezing it again resets the 2 turns.

For the ball, one turn is one shot. Build the system and Stunned in Milestone 4; the rest in Milestone 8.

---

## 13. Pickups

**Default.** Things on a course that are collected by touch and are not gear.

| Pickup | Effect | Where it comes from |
|---|---|---|
| Yellow star | +1 to the meter and the wallet | Enemies, crates |
| Blue star | +1 permanent currency | Owner, 2026-11-15: beating a course, beating a boss, and an extra-rare chance in crates or under cracked ground. Owner, 2026-11-17: course 1, hard course 2, boss 5 (region 1) or 8 (region 2); crates 2%, secured crates and cracked tiles 5%, times drop luck |
| Heart | +1 health | Crates, rare enemy drop |
| Shot orb | +1 shot, up to the maximum | Crates, placed on courses |
| Wild | A random ability (not the one held), replacing the current one | Small chance from secured crates, 10% times drop luck (owner, 2026-11-14) |
| Acorn (consumable; owner, 2026-11-17) | Extra filled slices on success wheels for one course: Lucky +2, Golden +3, Star +5. **Owner, 2026-11-21:** goes into the bag and is eaten before a course (section 11) | Crates and secured crates (rarer acorns rarer), and the food shop |

Build in Milestone 3.

---

## 14. Economy and difficulty

**Default.** All values are first guesses, to be corrected in the Milestone 8 balance pass.

- **Quota:** about 60% of the stars available on a course.
- **Run budget (owner, 2026-11-15):** 8 + 2 per course, hard course or cache finished (shops do not count), hard courses ×1.5, capped at 30 for now. Running out of naps on a run course ends the run.
- **Prices:** gear by rarity 10, 15, 25, 35, 50, 70 (owner, 2026-11-15; see `docs/plans/milestone-6.md` section 5.2), stat boost 12 rising by 6, heal 10, first reroll 3.
- **Budget:** each course has a difficulty budget that rises with each node and jumps after each boss. Enemies, traits, obstacles and hazards each cost budget.
- **Owner, 2026-11-17: size and toughness scale separately in every region** (DESIGN.md section 10). Course size (areas per journey, area size), threat budget and enemy toughness (region modifiers) are three dials set per region; see `docs/plans/milestone-7.md` section 7.4.
- **Owner, 2026-12-08: natural course outlines** (sheet `docs/plans/natural-edges.md`, signed off). Courses' areas are worn from rectangles into rounded, bayed outlines, with some areas, sides and corners left sharp. Areas keep about 89% of their tiles; whether to raise `areaSize` to make up for it is left to the owner's playtest. Courses only: other places will be redesigned by hand.
- **Owner, 2026-11-19 (Milestone 8 round 1):** region three has 4 to 7 areas; a hard course never has more areas than its region's maximum; from region three on the course check's bot also wears Giant's Knuckle, Bastion Plate and Pocket Watch, and has max shots +1 and max health +1 more (sheet section 15a).
- **Owner, 2026-11-21: regions two and three step up from region one more gently** (region one unchanged: 2 to 5 areas, +1 every 2 nodes, areas 8 to 14 tiles). Region two: 3 to 5 areas, +1 every 3 nodes, areas 8 to 15 tiles. Region three (and endless): 4 to 6 areas, +1 every 3 nodes, areas 9 to 15 tiles. Hard courses still get one area more, never past the maximum.
- **Owner, 2026-11-18: the course check is relaxed.** The bot plays with a par kit per region (region 1 a fresh ball; region 2 max shots +1, hit damage +1, shot power +10%; region 3 also max shots +2 in all, shot power +20%, max health +2), needs 1 health left, and has 1.5 times the shot limit.
- **Owner, 2026-11-23: a stronger bot after the first course.** From the run's second course on, the course check's bot also has Vitality and Stamina at their top level (max health +5, max shots +5), on top of the region's par kit and par gear; it still starts every course at full health. The run's first course is checked with par only. Numbers in `BOT_BOOST` (`src/content/run.ts`).
- **Tier mix by region:** region 1 is mostly tiers 1–2; region 2 adds tier 3; region 3 adds tier 4.
- **Owner, 2026-11-15 (Milestone 5 testing, before the run exists):** after winning a generated course, the next one's budget rises by a random 0 to 4 (seeded), capped at 40. The Milestone 5 generator rules are in `docs/plans/milestone-5.md`.
- **Hard courses:** 150% of the normal budget, a guaranteed tier-up squad leader, better rewards.

---

## 15. Regions, course modifiers, unlocks and ending

**Default.**

- **Decided (owner, 2026-11-23): four regions, then endless.** Region 4 uses the Starfall theme and ends with the centipede, the new final boss; beating it wins the run. Endless mode starts at region 5. Sheet `docs/plans/milestone-8-round-4.md`.
- **Regions:** ~~three~~ four (owner, 2026-11-23), each with its own biome, enemy pool, hazard mix and boss. ~~The run ends after the third boss. Reaching the end unlocks an endless mode.~~ **Decided (owner, 2026-11-18): after the third boss the run goes on into endless mode.** Each new region scales the same way as the first three (size, threat and toughness as separate dials) and its boss is a seeded pick from the boss randomizer (all bosses, never the same as the last region). **Owner, 2026-11-18: course size caps at region 3's size; threat, toughness, boss health and everything else keep growing each region.** Built in Milestone 8 round 1; numbers in `docs/plans/milestone-8.md` section 10a.
- **Course modifiers** (Milestone 8, optional): a course may roll one rule change, such as wind, low gravity, or darkness that shortens the guide. Each is a set of modifiers and has a budget cost. **Built in round 2b (owner, 2026-11-21):** wind (cost 2), low gravity (60%, in the air; cost 1), darkness (half guide; cost 2); 0% of courses in region 1, 20% in region 2, 30% in region 3 and endless; never on boss fights.
- **Biomes (round 2b):** Meadow (region 1, unchanged), Bog (region 2), Thornwood (region 3); endless regions take them in turn.
- **Unlocks:** new content enters the pool through blue star unlocks (section 10) and by beating each boss for the first time.

## 16. Light and atmosphere (Milestone 9, round 9L)

**Decided (owner, 2026-11-26):** sheet `docs/plans/milestone-9-light.md`, signed off with option A (light drawn at the game's own 384 x 216) and option B (full-size light) in reserve. Looks only: no light changes a rule, the physics, the generator or the course check.

- **Template, a light** (`src/content/atmosphere.ts`, `LIGHT_LIST`): id, radius in tiles, strength (0 to 1), motion (still, pulse, gentle, strong), lamp height for tall lights, its prop sprite, and how much it glows on top. Its colour is in the asset manifest (`lights`).
- **Template, a theme's look** (`ATMOSPHERE`): dark or bright, ambient and light-strength multipliers, placed lights per 100 tiles, share of dead trees with a lantern. Its ambient colour is in the manifest (`themes.<theme>.ambient`).
- **Starter set (built in step L1):** fireflies, glow mushroom, ground lantern, lamp post, tree lantern, the exit, the hero, the Glowmoth. Dark themes: night, underground, spooky, Starfall.
- **Where lights go:** the course screen places them from the course, the theme and the course's seed, with their own random stream. Not in the generator: the generator doesn't know the theme, and adding to its random draws would change every course.
- The **Darkness** course modifier is drawn with the light map when lighting is on (the hero's light instead of the old fade).
- **Decided (owner, 2026-11-28, B-Q2): night is drawn with the day art**, made dark by the light; the other dark themes keep their own palettes.
- **Decided (owner, 2026-11-29): the walking places (crossroads, towns, caches) have the same light and shadow as courses.** Sun or moon shadows from the hero, buildings, signposts, lamp posts, the chest, the gate, rocks, stumps and trees; in dark themes the lamp posts are lit and the hero carries a light; fireflies glow. (Option B.)
- **Decided (owner, 2026-11-29): enemies glow faintly** so they never vanish in dark areas: an enemy is never lit darker than `ENEMY_GLOW` (0.45, in `src/content/atmosphere.ts`) of how it is drawn. The glow lights only the enemy, not the ground, so lamps still cast its shadow; in daylight it changes nothing. (Option B.)
- **Built (step B3, owner: "proceed", 2026-11-29): the air.** Fog in low ground (bog and spooky thick, day none), haze towards the top of the view, cloud shadows (day, Thornwood), light shafts (day, Thornwood, faint at night), a small glow round every light, sparkle on water and ice. Numbers per theme in `AIR_B` (`src/content/atmosphere.ts`), tunable in the light lab; an Air switch in the U panel. Fog is half as thick over the hero, enemies and pickups so they stay readable. (Option B.)
- **Built (step B4, owner: "proceed", 2026-11-29): the camera finish and particles.** A colour grade and vignette per theme over the game picture (never the HUD), tilt-shift as an off-by-default trial, and each theme's particles (dust, pollen, spores, midges, leaves, glimmers, sparkles, dripping dust, embers, wisps). Numbers in `GRADE_B` and `PARTICLES_B` (`src/content/atmosphere.ts`), tunable in the light lab; switches in the U panel. (Option B.)

---

## Open questions

Opus: use the default and say that you did.

| # | Question | Default until answered |
|---|---|---|
| F1 | Poison at base damage makes the ball deal 0. Is that right, or should damage never go below 1? | **Answered (owner, 2026-11-22): default kept.** Minimum 0. Poison lasts only 2 turns. |
| F2 | Does swapped-out gear stay on the ground? | **Answered (owner, 2026-11-22): default kept.** Yes, until the player leaves the course |
| F3 | Enemy gear drop chance | **Answered (owner, 2026-11-22): default kept.** 10% |
| F4 | Squad theme share chance | **Answered (owner, 2026-11-22): default kept.** 70% |
| F5 | Which elements exist | Fire, ice, shock |
| F6 | Can the boss countdown be bought back up in a shop? | **Answered (owner, 2026-11-22): default kept.** Yes, +1, once per shop (Garlic) |
| F7 | Do blue stars found during a run survive death? | **Answered (owner, 2026-11-17): no.** They are carried until deposited, automatically, at a town or on beating a boss; carried blue stars are lost on death or on closing the game outside a town |
| F8 | Third boss and its gimmick | **Answered (owner, 2026-11-19):** the Brood Queen, hurt only from above |
