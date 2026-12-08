# Trapjaw — approved art handoff
Enemy ID: trapjaw. Frame size: 20×16, transparent RGBA, anchor [10,14] per existing placeholder. No baked shadow.
The eight rows are screen-space N, NE, E, SE, S, SW, W, NW. The direction refers to the jaws, not the abdomen. Columns are temporal frames. Index = row * framesPerDirection + column. Use nearest-neighbor rendering.
Preserve current Trapjaw simulation, front guard, bite, weak rear and stationary tile. Convert the existing facing vector via the game's isometric projection before selecting the closest screen-space direction. Do not rotate or interpolate sprites.
Use idle loop normally; play attack on bite, hurt on damage and defeat once before existing removal/grave behavior. Lock facing through attack/hurt/defeat; update facing when the simulation changes it. For turns, step through the shortest sequence of directional idle poses (or snap if the engine requires immediate visual alignment). Do not introduce gameplay delay or change hit timing.
Frame-duration arrays in manifest.json are authored preview timings; use the existing event/animation conventions when integrating. Do not use defeat's transparent frame as a replacement for the engine's grave or star.
Use corrected E/W assets; no protrusion above rear torso. SW approved original preserved, SE mirror. No asset redesign.
Validate all 8 facings in test bench, red hurt flash, front/back readability, jaw snap and defeat, nearest-neighbor filtering, anchor and shadow. Run existing project tests and report changed files. Do not alter other enemies.
