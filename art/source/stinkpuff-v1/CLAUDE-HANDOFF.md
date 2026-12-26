# Stinkpuff v1 — approved art handoff

Enemy ID: stinkpuff. Stationary radial poison enemy. All character frames are 20 × 17 RGBA PNG, horizontal strips, proposed anchor [10,15]. SW is the approved art; SE is a per-frame horizontal mirror. No eight-way rotations or move animation needed for the stationary pulse behavior.

## Integrate
- Inspect current assets/manifest.json and animation loader; replace the existing 18 × 15 placeholder with the new 20 × 17 frames. Preserve world-space scale and collision radius; align feet to the existing world anchor. Proposed anchor requires visual verification.
- Default to SW; SE is optional if facing is supported. Do not rotate these isometric sprites.
- Idle loops; attack, hurt and defeat are one-shots. Preview durations in manifest include display pauses: shorten or omit leading/trailing idle holds in gameplay. Return to idle after attack/hurt; remove after defeat.
- Attack and defeat effects are independent 40 × 32 strips. Composite character at [10,8] relative to FX canvas (shared foot anchor [20,23]); mirror FX horizontally with SE if used. Use the wispy effect only, not earlier orb version.
- Trigger attack on actual puff event, not the preceding ring telegraph. Preserve preexisting mark/puff radius and poison rules. Side contact can puff; aerial pin must not. Defeat wisps are cosmetic and do not cause damage.
- Hurt stays red through recovery. Do not double-tint if engine already applies a red overlay.
- Keep nearest-neighbor texture sampling, transparency and engine-owned shadows. No gameplay changes.
- Review previews and test alignment, animation transitions, puff event sync, and aerial pin behavior before committing.
