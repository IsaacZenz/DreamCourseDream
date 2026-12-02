# Mole Cricket full-body launch
Keep the existing mole-cricket enemy ID and simulation. Use each clip's frame dimensions and anchor when present, otherwise use the top-level values. All anchors are native pixels from the upper left.

While buried, show idle. While popAt is pending, show move as the warning. At the surface event, capture the takeoff coordinates for the temporary launch-hole art. Remove the hole after landing. The sleeping and warning strips include their soil.

Use attack while airborne. Render at the simulated x, y, z every tick. Select right or left from projected horizontal velocity at takeoff and retain that facing until the next launch. The seven frames follow rising, unfolding, and extending, indexed 0–6. Prefer mapping ascent to frames 0–3 and descent to 4–6 by normalized flight phase. The millisecond values are preview defaults. Never add the preview's positional arc to the simulation. On first ground contact use surfaced, including while rolling and resting. Return to idle when the simulation reburrows.

On a surviving hit play hurt once and then resume the current simulation state. On a lethal hit play defeat once at the enemy's location. Remove its visual after the final transparent frame. Integrate only the visual assets and bindings. Use the existing terrain and render ordering. The bundled reference GIF illustrates one rightward launch.
