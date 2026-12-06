# Glowmoth v1
Integrate with the existing glowmoth floating patrol. Retain its simulation, collision rules, elevated rendering and ground shadow. Select left or right from projected patrol movement and retain facing during one-shot clips.

Idle and move share the approved four wing poses. Preserve flap phase during a patrol reversal. Movement and altitude come from the simulation. The GIFs show art direction and preview staging.

Read each horizontal strip from left to right. Use the clip frame dimensions and the existing native anchor [10, 12] measured from the upper left in all states. Hurt and defeat extend the canvas below this anchor. The four-pixel downward impact is painted into both clips. Render it once. Play hurt on surviving overhead damage and defeat directly on lethal damage. Both start with the same impact. Defeat ends on a transparent frame. Leave the flag and removal timing to the game's existing defeat handling. Glowmoth has no contact attack.

Test a patrol reversal, an overhead hit, a lethal hit and a ball rolling underneath. Check that the shadow tracks the simulation while the sprite drops and that hurt returns to the hover anchor. Preview timings are milliseconds per frame.
