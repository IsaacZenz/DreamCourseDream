# Milestone 9, round 9L: light and atmosphere — design sheet

**Status: signed off by the owner, 2026-11-26.** Option A (section 1), with option B kept in reserve: if A doesn't feel right once it's on screen, we pivot to B. The other questions in section 7 take their Defaults. Building starts with step L1.

**Update, 2026-11-28: option B signed off by the owner** ("the shadows look good, I think we can proceed"), after trying the prototype. Section 9 is now the plan; questions B-Q1 to B-Q4 take their Defaults. Building starts with step B1.

**Owner request, 2026-11-26:** start Milestone 9 with the dynamic lighting and shadows, and widen it into an "atmosphere engine" with the feel of *Sea of Stars* and *Octopath Traveler*. This sheet replaces section 7.1 of `docs/plans/milestone-9.md` and moves it from round 9c to the first round. The rest of that sheet (name, art, sound, tutorial) is unchanged and still waiting for your review.

## 0. What makes those two games look the way they do

There's no single "atmosphere engine" in either game. The look comes from **several thin layers stacked on top of the art**. Each one is simple. Together they make the scene feel like it has air and weather and a time of day.

| Layer | What you notice | In *Octopath* | In *Sea of Stars* |
|---|---|---|---|
| Colour grade | the whole screen has a mood: warm afternoon, cold night | strong | strong, changes with time of day |
| Ambient light + light sources | dark scenes with warm pools of light round lamps and fires | yes | yes, the main feature |
| Shadows from the terrain | cliffs and walls throw shadows onto the ground below them | real 3D shadows | painted height data, shadows move with the sun |
| Bloom / glow | bright things bleed a soft halo | strong | light |
| Particles | dust in sunbeams, fireflies, leaves, embers | yes | yes |
| Fog and mist | low mist in hollows, haze in the distance | yes | yes |
| Light shafts | angled beams through trees | yes | yes |
| Depth of field (tilt-shift) | top and bottom of the screen blurred, like a miniature | **the signature look** | no |
| Vignette | corners slightly darker | yes | light |

**Where our game is lucky:** every course already knows the height of every tile. That's the same information *Sea of Stars* painted by hand to get its terrain shadows, so we can work out real cliff shadows from the course itself, for free, on every generated course.

## 1. One honest catch: the low resolution (please read)

DESIGN.md pillar 1 is **Decided**: the game draws at 384 × 216 pixels and scales up, with crisp pixels. *Octopath*'s smooth blur and soft glow come from drawing the effects at full screen resolution on top of the pixel art. At 384 × 216, a blur or glow is made of big chunky pixels. That can look very good and very "SNES" if it's done on purpose (soft edges become a few stepped bands, sometimes dithered), but it won't look like *Octopath*'s smooth glow.

| Option | Looks like | Cost |
|---|---|---|
| **A (Default): keep 384 × 216 for everything** | chunky, stepped light bands, closer to a late-SNES game with modern lighting. Fits pillar 1. | no change to how the game is drawn |
| B: effects at full screen size over pixel art | smooth glows and blur, closer to *Octopath*'s "HD-2D". Bends pillar 1. | a bigger change: the game would draw twice (art small, effects large); every screen and the text need checking. Roughly an extra round. |

I recommend **A**. It keeps a decision you've already made, and the layers below work the same way in either option, so we can still try B later if A doesn't feel like enough. Only you can reopen pillar 1, so I won't change it unless you say so.

**Decided (owner, 2026-11-26): A, with B in reserve.** To keep the pivot cheap, the atmosphere layers draw into their own pictures whose size is one setting (`resolution` in `src/content/atmosphere.ts`). Under A it's 1 (384 × 216). Moving to B means raising that number and drawing those pictures at full screen size; the presets, lights and shadows don't change.

## 2. The layers, in drawing order

Everything here is **display only**. It lives in `src/render/atmosphere/` and never touches the rules, the physics, the generator or the bot (CLAUDE.md rules 2 and 3). The look of each theme is **data** in a new file, `src/content/atmosphere.ts` (rule 4), and light sources are scenery entries in `src/content/scenery.ts`. Every layer can be switched off on its own from the U panel, so you can see what each one adds.

### 2.1 Theme look (the "preset")

Each theme gets one preset: the numbers below. Starting values (all tunable live in the U panel, section 4):

| Theme | Ambient (brightness, tint) | Sun | Grade | Particles | Fog | Shafts | Dark? |
|---|---|---|---|---|---|---|---|
| day | 100%, warm white | high, from upper left | slightly warm, +10% saturation | dust motes, pollen | none | yes, few | no |
| bog | 85%, green-grey | low, hazy | desaturated −20%, green shadows | spores, midges | thick, low-lying | no | no |
| thornwood | 75%, gold-green | low, through canopy | warm highlights, teal shadows | falling leaves | light | yes, many (canopy) | no |
| starfall | 45%, violet | none (night) | purple-blue | falling star sparkles | light haze | no | yes |
| night | 35%, deep blue | moon, from upper right | blue shadows, warm lights | fireflies | thin | moonbeams, few | yes |
| underground | 25%, cold grey | none | low saturation, warm lights | dripping dust | thin | no | yes |
| spooky | 30%, green-violet | none | green shadows, −30% saturation | embers, wisps | thick, drifting | no | yes |

"Dark?" matches the existing Default (milestone-9.md Q9): night, underground, spooky and Starfall get placed light sources. The bright themes get sun, grade, particles and fog but no lamps.

### 2.2 Light (the "light map")

- **How it works:** a hidden picture the size of the screen is filled with the ambient colour, then each light is painted onto it as a soft round glow. That picture is then **multiplied** over the course: where it's white, the art shows normally; where it's dark blue, the art goes dark blue. The cost is one extra layer, however many lights there are.
- **Why not Phaser's built-in lights?** Those need a "normal map" (a second picture telling which way each pixel faces) for every sprite. That doubles the art work, and placeholder art doesn't have them. The light map works with any art, including whatever gets drawn in round 9b. Normal maps can be added later for a few showpiece sprites if you want.
- **Light sources** (scenery entries, no collision, so the course check is unaffected):

| Light | Radius (tiles) | Colour | Flicker | Height | Placed |
|---|---|---|---|---|---|
| fireflies (exists) | 1.5 | yellow-green | strong, random | floats | dark themes, by the detail dial |
| glow mushroom | 1.5 | cyan or violet | slow pulse | ground | underground, spooky, bog |
| ground lantern | 2.5 | warm orange | gentle | ground | night, starfall |
| lamp post | 4 | warm yellow | none | tall (2 tiles) | night, spooky |
| tree lantern | 3 | warm orange | gentle sway | tall (3 tiles) | night, spooky |
| the exit | 3 | the flag colour | slow pulse | ground | every dark theme, always |
| the hero | 1.5 | soft white | none | follows the ball | every dark theme (so you can always see yourself) |
| glowing enemies (e.g. the Glowmoth) | 2 | from its manifest tint | its own | follows it | every theme |

- **Stepped bands (Default):** the soft edge of each light is cut into 4 brightness steps with a small dither between them, so it reads as pixel art, not a smooth airbrush.
- **The existing "Darkness" course mod** (dark away from the ball) is rebuilt on this layer: ambient goes very dark and the hero's light shrinks. Same rule, nicer look.

### 2.3 Shadows

Three kinds, from biggest effect to smallest:

1. **Cliff shadows from the sun (bright themes).** From the course heights and the sun's direction, each tile works out whether a higher tile between it and the sun blocks it. Shadowed ground is darkened by 35% and tinted with the theme's shadow colour. Worked out **once when the course loads**, so it costs nothing while playing. This is the single biggest "*Sea of Stars*" improvement.
2. **Contact shadows (all themes).** The ground at the foot of a wall, and in the corner of a step, is darkened a little (about 15%). This makes the terrain look solid. Also worked out once per course.
3. **Moving shadows from objects.** The ball, enemies and tall props cast a shadow:
   - bright themes: a short shadow pointing away from the sun
   - dark themes: away from the nearest light in reach (at most the 2 nearest, as the main sheet said), longer the further the light is, fading out at the edge of its reach
   - the ball's shadow stays directly under it as well, because that's how you judge its height in the air (that rule matters for play, so it's never removed)
4. **Later, if you want it:** walls blocking lamp light (light that doesn't pass through a cliff). It's possible because lamps don't move, so it could be worked out once per course too, but it's the most work, so it's last.

The shadow calculations are plain functions (course in, shadow grid out), so they get **unit tests** like the rest of the game.

### 2.4 Air: fog, mist, cloud shadows and light shafts

- **Cloud shadows (day, thornwood):** a huge soft blotchy pattern drifts slowly over the ground, darkening it by about 15%. One moving layer. Cheap and very effective.
- **Ground fog (bog, spooky):** mist that collects in **low** tiles, because we know the heights. Two layers of drifting noise at different speeds, clearest on high ground and thickest in hollows.
- **Distance haze:** tiles further up the screen get a small push towards the theme's sky colour.
- **Light shafts (day, thornwood, night):** a few angled, see-through bright strips that sway and fade in and out slowly. Additive, so they brighten what's under them.

### 2.5 Particles

Small moving pixels, each theme from its preset: dust motes (drift, catch the light inside light shafts), pollen, falling leaves (tumble), spores, midges, embers (rise), star sparkles (fall and twinkle), dripping dust. **Starting numbers:** at most 40 on screen per type, 1 to 2 pixels each, spawned around the camera only. The hero's rolling also kicks up a few particles by surface (grass bits, sand puffs), which joins the "animation for most actions" list.

Particles may use ordinary randomness, because they're display only and never feed back into the game. Nothing in `src/sim/` or `src/gen/` changes.

### 2.6 Finishing touches (camera)

- **Bloom:** bright pixels (lights, the exit, sparkles) get a small halo. At our resolution that's a 1 to 2 pixel glow; it's subtle.
- **Colour grade:** the preset's tint and saturation over the whole picture, plus a gradient map for shadows and highlights (e.g. night: blue shadows, warm highlights).
- **Vignette:** corners darkened about 15%.
- **Tilt-shift (the *Octopath* look):** the top 20% and bottom 10% of the screen slightly blurred. **Default: off**, available in the U panel to try. At 384 × 216 the blur is chunky and can make the edges of the course hard to read, and you need to see the edges to aim. If you like it, we turn it on for some themes.
- **Water shimmer:** water tiles get a slow wobble and a few sparkles where light falls on them.

## 3. Settings and speed

| Setting | Choices | Default |
|---|---|---|
| Lighting | on / off | on |
| Shadows | on / off | on |
| Atmosphere (fog, particles, shafts, bloom) | full / light / off | full |

"Light" keeps the colour grade and lights but halves particles and drops bloom and fog layers.

**Speed target:** at least 60 frames per second on an ordinary laptop with everything on. I'll measure the frame time with the automatic browser in the busiest theme, and report the number for each layer. If a layer is too slow, it's cut down before you see it.

## 4. The "light lab" (a tuning tool for you)

Like the U panel for physics, a **light lab** section in the U panel:

- switch each layer on and off
- sliders for the current theme's preset: ambient brightness and tint, sun angle, shadow darkness, fog amount, particle amount, bloom, vignette, tilt-shift
- a theme picker, to see any course in any theme
- a **"copy numbers"** button that gives you the preset as text, which you paste to me (or straight into `src/content/atmosphere.ts`) to keep it

That way you can tune the look by eye, as a tester would, instead of describing it to me in words.

## 5. Build order: four small steps, each with a test build

| Step | Builds | What you'll be able to judge |
|---|---|---|
| **L1: light** | atmosphere presets, the light map, the light sources table, the exit and hero lights, the new Darkness, the settings switches, the light lab | does night *feel* like night; are lamps placed well |
| **L2: shadows** | cliff shadows from the sun, contact shadows, moving object shadows | does the terrain look solid; can you still read slopes and heights |
| **L3: air** | colour grade, cloud shadows, ground fog, haze, light shafts, particles, water shimmer | does each theme have its own mood |
| **L4: camera** | bloom, vignette, tilt-shift trial, a speed pass, final numbers per theme | the overall feel, and whether it runs smoothly |

**About placeholder art.** The main sheet put lighting last because it's easier to judge on final art. Building it first is fine: the layers work with any art, and the presets are numbers you can retune once the art arrives. Expect one short tuning pass after round 9b.

## 5a. Built: step L1 (2026-11-26)

What was built, and where it differs from the plan above:

- **Theme looks, the light map and the light sources** as in sections 2.1 and 2.2: `src/content/atmosphere.ts` (numbers), the manifest (colours), `src/render/atmosphere/` (drawing). The lamp post reuses the town's lamp sprite; the glow mushroom, the ground lantern and the tree lantern are new placeholder props.
- **Changed: where lights are placed.** Section 2.2 said the generator's detail dial would place them. They're placed by the course screen instead, from the course, the theme and the course's seed, with their own random stream. Why: the generator doesn't know the theme, and adding to its random draws would change every generated course. A bonus: the U panel's theme list now shows lamps straight away, on every course, including hand-built ones. The tests check lights never stand on the start, the exit, a rail, an object or a slope, and keep 3.5 tiles apart.
- **Added: a faint glow on top.** Multiplying can only darken, and the dark themes are drawn dark already, so a lamp couldn't warm the ground round it. Each light is also added on top, faintly (`glow`, 0.35; the hero's 0.3 of that, so the Darkness modifier doesn't wash the hero out). Tunable in the light lab.
- **Ambient colours raised** for the dark themes (night `#5c6aa0`, starfall `#7c68a8`, underground `#56565e`, spooky `#5e5878`): their art is already recoloured dark, so the light map darkens it less than the section 2.1 percentages.
- **Settings:** the Lighting switch is in the U panel for now (and `?lighting=0` in the address); the settings screen comes in round 9a.
- **Not yet:** the light map is on courses only, not the town or the map screen. Light spills down cliff faces below a lamp; shadows (step L2) will deal with the terrain.
- **Speed:** in the headless test browser (software drawing, no graphics card) a frame took about 21 ms with lighting off and 22 to 26 ms with it on. On a real graphics card the two extra layers should cost far less; please report any slowdown.

## 6. What stays the same

- The rules, physics, generator, bot and course check. Light props have no collision.
- The save format. Settings are saved under their own browser key.
- The ball's straight-down shadow (it shows height, which matters for play).
- Readability comes first: if a layer ever hides the aim guide, the hole, an enemy or a slope, it's toned down. Fog never covers the ball, enemies or the exit.

## 7. Questions for you

**Owner, 2026-11-26:** answered L-Q1; L-Q2 to L-Q6 take their Defaults.

| # | Question | Default |
|---|---|---|
| L-Q1 | Option A (keep 384 × 216, chunky stepped light) or B (smooth effects at full size, closer to *Octopath*, bends pillar 1)? (section 1) | **Answered (owner, 2026-11-26): A, with B in reserve** |
| L-Q2 | Do the presets in section 2.1 sound right for each theme's mood? | as listed |
| L-Q3 | Tilt-shift: off and available to try, or on from the start? (section 2.6) | off, try it in the light lab |
| L-Q4 | A day-to-dusk change during a run (each course a little later in the day), or keep one fixed look per theme? | one fixed look per theme (themes already change after each boss) |
| L-Q5 | Walls blocking lamp light (section 2.3, item 4): build it in L2, or leave it for later? | later |
| L-Q6 | Build order L1 to L4 (section 5)? | yes |

## 8. Things you'll be asked to playtest (once built)

- Play one course in each theme with everything on, then with each layer off in turn (light lab). Which layer adds the most? Does any of them make the game harder to read?
- In a dark theme, can you always find the exit and see the ball?
- In a bright theme, do the cliff shadows make heights and slopes **easier** or **harder** to judge before a shot?
- Turn Atmosphere to "off": does the game still look and play right?
- Watch for slowdown in the bog and spooky themes (the most fog and particles).

## 9. Option B: modern light on SNES art (owner, 2026-11-28)

**The owner's brief:** keep the pixel art looking exactly as it does now, as if the whole game sits on one pixel grid, but with sharp, realistic shadows and atmosphere: "modern-day shaders on an SNES-era game". The art must not change.

### 9.1 Answers so far (owner, 2026-11-28)

| Question | Answer |
|---|---|
| Grid for the edges of light and shadow | **Leaning to full screen size; wants to see it first.** A prototype was built for that (9.3). |
| Directional shading | **Terrain and sprites.** Terrain normals come from the course shape; sprites get normals made from their outline. |
| Effects in the plan | **All four groups:** shadows and light; fog, mist and haze; glow and light shafts; camera finish (grade, vignette, tilt-shift, particles). |
| Hardware | **Ordinary laptops:** 60 frames a second on built-in graphics, with a full / light / off setting. |

### 9.2 How option B works

- **The art stays exactly as drawn.** The game draws on a canvas the size of the screen, and the camera scales the art by a whole number (2, 3, 4...), so every art pixel is still an exact square of screen pixels.
- **Light is worked out per screen pixel** by a shader (a small program on the graphics card). For each pixel it finds which point of the course it shows by walking down the line of sight through the course's heights; standing sprites come from a "mask" picture drawn each frame, which gives each sprite pixel its 3D spot and a rounded normal from the sprite's outline.
- **Shadows are real:** from each point the shader walks towards the sun and each lamp, through the heights and past standing things (upright cylinders). Cliffs, walls, the hero, enemies, trees and lamp posts cast sharp shadows that move as things move.
- **Blend: "double multiply".** The light is laid over the art so that 1 leaves the art as drawn, less darkens it, and more brightens it (lamps can make the art glow).
- Everything is display only: `src/sim/` and `src/gen/` are untouched.

### 9.3 The prototype (built 2026-11-28, behind `?light=b`)

`src/render/atmosphere/lightB.ts` (the shader), `SKY_B` in `src/content/atmosphere.ts` (each theme's sky light), and small changes in the course screen and `src/render/game.ts`. Without `?light=b` the game is exactly as before.

What it does: ray-marched terrain, sun or moon shadows, up to 16 lamps with shadows, up to 32 shadow-casting sprites, outline normals on sprites, the Darkness modifier. What it doesn't do yet: the opening zoom and the overview (switched off), the town and other screens (course screen only), fog, glow, particles, grading, settings.

**What it showed:**

1. **It works and looks right.** Shadows are sharp and follow the terrain exactly, on every generated course, with no hand work.
2. **Dark themes look better on day-coloured art.** The night, underground and spooky art is already recoloured dark, with little red in it, so warm lamp light has nothing to brighten. Night drawn as *day art lit by a dark blue sky* (`?theme=day&sky=night-on-day`) lets lamps glow warm and fireflies green. This is how modern-lit games do night. See question B-Q2.
3. **Speed needs the real build's tricks.** The prototype works everything out every frame. The real build would "bake" what doesn't move (sun and lamp shadows on the ground) once per course into pictures, and only work out the moving things each frame. The test browser here has no graphics card, so it can't measure laptop speed; the owner's own computer is the real test.

**Owner playtest, 2026-11-28: "black lines outlining everything".** Fixed the same day:

- The shader decided *where* each surface was per screen pixel, but the art's edges are whole art pixels, so a strip one screen pixel wide along every edge (course edges, cliff tops, ground bumps) was lit as if it were the side wall. Now the surface is decided at the middle of each art pixel (so light and shadow shapes line up exactly with the art), and the light inside the art pixel is still worked out per screen pixel.
- The ground bumps (1-2 pixel lifts drawn for texture) no longer cast shadows, and their thin edge is lit like their top; before, the art's dark-green edge went black.
- Sprites were too dark: they are drawn with their own shading, so the light now wraps round them instead of darkening their far side fully.
- Not a bug: gentle slopes now show as soft shading (they face the sun more or less), which the flat art barely shows. A row of slopes running towards the camera looks like a vertical band.
- Debug views for checking the shader: `?lightdebug=1` (which point of the course), `2` (which way it faces), `3` (sun shadow).

### 9.4 Build steps if option B is chosen

| Step | Builds |
|---|---|
| **B1: the canvas** | Every screen drawn at screen size with whole-number scaling (course, town, map, rooms), the opening zoom and the overview working again, the HUD untouched by light. |
| **B2: light and shadow** | The prototype made fast: baked ground light per course, a proper sprite buffer (height, normal, which sprite), generated sprite normal maps through the asset manifest, the settings switch. |
| **B3: air** | Fog pooling in low ground, haze, cloud shadows, light shafts, glow (bloom), water sparkle. |
| **B4: camera** | Colour grading per theme, vignette, tilt-shift, particles, a speed pass on the owner's laptop. |

### 9.4a Built: step B1 (2026-11-28)

- **Option B is the default.** `?light=a` in the address goes back to option A for comparing.
- **Every screen** (Burrow, course, crossroads and places, run map, town) draws on a screen-sized canvas; each camera scales the art by the whole-number RENDER_SCALE from its top left (`pixelCamera` in `src/render/config.ts`). Resizing the window rescales.
- **The opening zoom and the overview** work again: the course screen zooms round its own centre point (`viewAt`), and the light and sprite mask follow whatever the camera shows.
- **Checked:** with lighting off, every art pixel is an exact square of screen pixels, except a few pixels at the corners of HUD boxes.
- **Fixed on the way:** 1-pixel box outlines (HUD boxes, menus) sat half an art pixel off the grid on the bigger canvas; they are now drawn on it (`src/render/pixelStrokes.ts`).
- **Known differences:** thin lines drawn by code (the aim guide, map lines, rings) are now drawn at screen resolution, so their steps are finer than the art's. The walking places scale the art by 1.25, so their pixels are uneven at some screen sizes, as before.
- Lighting is on courses only; the town, crossroads and map are unlit until a later step.

**Owner, 2026-11-29: enemies glow faintly.** Not a light of their own (that would light the ground and wash out the shadow a lamp casts from them), but a floor on their brightness: an enemy (and a centipede's body) is never lit darker than `ENEMY_GLOW` = 0.45 of how it is drawn. In daylight they are brighter than that anyway, so nothing changes there.

**Owner, 2026-11-29: the crossroads, towns and caches get the shadows too.** Built the same day: the walking places use the same shader (`PlaceScene.drawLight`), mapped onto their picture (drawn at 1.25, or smaller in the overview). Casters: the hero, buildings (by their footprint), signposts, lamp posts, the chest, the gate, rocks, stumps, trees. Lights: lamp posts and the hero's light in dark themes only (lamps don't shine in daylight), fireflies always.

**Owner, 2026-11-29: a bright 1-pixel line up every edge of the course.** An art pixel on the very edge of the ground is drawn even when its middle is just off the ground, and the light treated it as sky (left as drawn). Now, when the middle misses, the light tries the art pixel's corners. Fixed on the way: the opening zoom and the overview hide everything pinned to the screen (the HUD), and that hid the light layer too, so both were unlit; the light layer is now left alone.

**Owner, 2026-11-29: movement looked jittery** (more obvious with the shadows). Causes found and fixed:

1. The camera moved in whole art pixels (3 to 4 screen pixels), so the course stepped along unevenly. It now moves in screen pixels (`snapPx` in `src/render/config.ts`).
2. The ball and the camera were rounded to art pixels separately, so the ball wobbled against the course. Now things in motion (the ball in flight, moving enemies and movers) are drawn in screen pixels; at rest they sit on the art's pixel grid as before.
3. Drawing went between the state before the frame's *first* physics step and the newest, so the lag changed with how many steps a frame took. Now it goes between the state before the *last* step and the newest (standard interpolation), for the ball and, newly, for moving enemies and movers.
4. The hero's light and shadow used the physics position, not the drawn one; they now use the drawn one, so they move with the sprite.

Measured by stepping the game frame by frame while the bot shoots (3 screen pixels per art pixel, 60 fps): frame-to-frame unevenness of the camera fell from about 1.3 to 0.4 screen pixels, and of the ball on screen from about 2.0 to 0.8. The walking places get the smooth camera; the hero there still steps in art pixels, because the place is drawn onto one art-sized picture (its 1.25 zoom).

### 9.4b Step B2 (owner: "proceed", 2026-11-29)

Built in four parts; Defaults used where the plan left a choice (as CLAUDE.md asks):

- **B2a, measuring and a lighter setting.** The U panel shows frames per second. Lighting is **full / light / off** (`?lighting=light` or `?lighting=0` in the address). *Light* (Default meaning): the light is worked out once per art pixel into a small picture that is stretched over the screen, shifted by the camera's fraction of a pixel so it lines up with the art. About 9 to 16 times less work; shadow edges fall on the art grid. Measured in the test browser: 132 ms a frame against 876 ms for *full*. The light lab's option B sliders: sky light, sun or moon, lamp strength, how many lamps (by theme), enemy glow (all).
- **B2b, night drawn with the day art** (B-Q2). The art tool no longer makes a darkened night palette; night uses the plain art and the sky settings of the old "night-on-day" trial, which is gone from the theme list. Underground, spooky and Starfall keep their own palettes (Default): theirs are materials (stone, pale greens, purples), not just darkness. Option A's light map (`?light=a`) darkens the now-bright night art more to match.

- **B2c, sprite normal maps.** The art tool makes a normal map "<id>~n" for every standing sprite (characters, enemies, objects, pickups, props): which way each pixel faces, from the sprite's outline as if it were a rounded cushion (Default). They are ordinary manifest sprites, so a hand-made `art/drawn/<id>~n.png` replaces one. Each frame the shader gets them drawn where the sprites stand, instead of guessing from the outline (which stays only as a fallback). A test checks every enemy and object sprite has one.
- **B2d, speed: the fixed shadows baked once.** When a course or place opens, a one-off shader works out, for a grid of up to 32 points per tile edge, whether each point on the ground's top can see the sun and each of up to 23 fixed lights (lamps, mushrooms, lanterns, fireflies, the exit). Only the ground counts there; one yes/no bit each. Each frame the light shader looks the answers up (blending the four nearest points, so shadow edges stay smooth) and checks only moving things (the hero, enemies, movers) live. Side walls, sprites and moving lights (the hero's light, Glowmoths) still trace live; they cover few pixels. Also: open sky no longer runs the edge-corner checks, which were costly where much sky shows. Checked: the baked and live shadows match (lamp pools and shadows in the same places).
- **Signed off** by the owner on 2026-11-29 ("approved. merge"). Merged into main.
- **Merging with main** (the island surroundings, willows, the blast-door hatch, the sky drop-in): the surroundings now read the camera's own origin and count zoom in art pixels (option B's camera has its origin at the top left and a zoom of 3 at full size), so the sea and sky line up; the drop-in zooms with `viewAt` and grows the light shader's soft shadow under the falling ball; the crossroads pop-out hides that shadow while the hero is down in the hatch. The willow's night recolour is gone (night uses the day art); its normal map is made once, not per theme; the surroundings get no normal maps. During the opening zoom, hairline gaps between tiles can show the sea for a moment (they used to show the dark backdrop).

**Owner, 2026-11-29: "in crossroads, shadow clips on every tile".** The small dark patch under the hero (and under the ball) was a sprite drawn among the ground tiles, so tiles drawn after it cut it along their edges. With option B lighting on, the light shader draws it instead, on the finished picture (`BLOB` in `src/content/atmosphere.ts`); it can't be cut, and on courses it still sits straight under the ball in the air, showing its height. With lighting off, the old sprite is used.

### 9.4c Step B3: the air (owner: "proceed", 2026-11-29)

Built to the sheet's section 2.4 with its starting numbers; Defaults used where it left a choice:

- **A second layer, "the air"**, drawn over the light. The light layer can only darken or brighten the art; fog and haze have to cover it with a colour, so they need a see-through layer of their own (colour plus the picture behind it). It uses the same course heights, sprite mask and lights as the light shader, and the same full / light setting.
- **Fog** lies in the course's lowest ground: thickest in hollows (up to 1.25 tiles above the lowest ground), a thin film higher up, drifting in two layers. Over standing things (the hero, enemies, pickups) it is half as thick, so they stay easy to read (Default, for play). No fog over the sea or sky.
- **Haze:** the top of the screen (the far part of the view) fades towards the theme's haze colour.
- **Cloud shadows:** soft blotches drift over the ground and take some of the sun away (in the light shader: clouds only block sunlight). Day and Thornwood only, as the sheet says.
- **Light shafts:** angled see-through strips fixed to the world, swaying a little and fading in and out. Day and Thornwood; faint moonbeams at night.
- **Glow:** a small halo round every light (lamps, lanterns, mushrooms, fireflies, the exit, the hero's light). Worked out per light instead of from the finished picture, which is much cheaper; it is the "small halo" the sheet asked for.
- **Water sparkle:** a few art pixels on water and ice twinkle (`SPARKLE_SURFACES`).
- **Data:** `AIR_B` in `src/content/atmosphere.ts` (amounts 0 to 1 and colours per theme). **Light lab:** six new sliders per theme (fog, haze, cloud shadows, light shafts, glow round lights, sparkle); "Copy light numbers" now also gives the theme's `AIR_B` line. **U panel:** "Air (fog, haze, shafts...)" switch (`?air=0` starts it off). The air needs lighting on (full or light).
- **Speed** (test browser, software graphics, `?course=1`): *light* 148 ms a frame with the air, 149 without (no measurable cost); *full* 657 ms with, 531 without (about a quarter more). The owner's laptop is the real test.
- Display only: nothing in `src/sim/` or `src/gen/` changed. 4 new tests (615 in total).
- **Signed off** by the owner on 2026-11-29 ("approved. merge"). Merged into main.

### 9.4d Step B4: the camera (owner: "proceed", 2026-11-29)

Built to the sheet's sections 2.5 and 2.6; Defaults where it left a choice:

- **How:** the game picture and the HUD are now drawn by two cameras. Phaser runs "filters" over everything a camera draws, so the grade, vignette and blur go on the game camera, and a second camera draws only the HUD on top, untouched. Each frame every object is told which camera draws it, so things added later are sorted too. `src/render/atmosphere/finish.ts`; the grade's maths in `grade.ts` (tested in Node).
- **Colour grade** per theme: saturation, contrast, a gain per colour channel (warms or cools the bright parts) and a lift (tints the dark parts, e.g. blue shadows at night). **Vignette** per theme (0.15 to 0.3). `GRADE_B` in `src/content/atmosphere.ts`.
- **Tilt-shift: off by default** (sheet). A trial switch in the U panel (`?tiltshift=1`). Phaser's tilt-shift is a bokeh blur; its "contrast" and "amount" squared the colours and boosted bright ones, so both are 0 (a plain blur), it grows only with the distance from the middle row (no sideways blur), and it runs first so the grade after it makes every pixel solid again (Phaser's blur leaves them see-through).
- **Particles** per theme (`PARTICLES_B`, sprites `particle-dot`, `particle-mote`, `particle-leaf` made white by the art tool and tinted from the data): day dust motes and pollen; bog spores and midges; Thornwood falling leaves; night glimmers; Starfall star sparkles; underground dripping dust; spooky embers and wisps. At most 40 of a kind (sheet). Glowing ones are drawn over the light; the rest under it, so they are lit like the world. Hidden during the opening zoom and the overview. Ordinary randomness (display only). Not built yet: the particles kicked up by the rolling ball (they belong with the "animation for most actions" work).
- **Light lab:** saturation, contrast, vignette and particle count per theme; "Copy light numbers" adds the `GRADE_B` line. **U panel:** "Colour grade and vignette" (`?finish=0` starts it off), "Tilt-shift blur (trial)", "Particles: full / half / off" (`?particles=0`).
- **Speed** (test browser, software graphics, `?course=1`): lighting *light*: 144 ms a frame without the finish and particles, 168 with; lighting off: 58 and 89; tilt-shift: 557. On a graphics card these full-screen passes are cheap; the tilt-shift blur is the one that costs. **The speed pass on the owner's laptop is still to do:** the owner reads the frames-per-second counter with each setting.
- Display only: nothing in `src/sim/` or `src/gen/` changed. 3 new tests (618 in total).

### 9.5 Questions for the owner

**Owner, 2026-11-28: signed off; all four take their Defaults** (full screen size; dark themes drawn with the day art and made dark by the light; a simplified option B as the light setting; steps B1 to B4 in order).

| # | Question | Default |
|---|---|---|
| B-Q1 | Having seen it: edges of light and shadow at full screen size (as in the prototype), or on the art grid? | full screen size |
| B-Q2 | Dark themes: draw them with the day art and let the light make them dark (warm lamps work), or keep the recoloured dark art? | day art, made dark by the light |
| B-Q3 | Keep option A's light map as the "light" setting for weak computers, or a simplified option B? | simplified option B |
| B-Q4 | Go ahead with B1 to B4 in that order? | yes |
