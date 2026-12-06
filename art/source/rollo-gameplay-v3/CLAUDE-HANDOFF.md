# Rollo gameplay sprites — compact v3

This is a separate gameplay-only set derived from the approved Rollo 32×32 town artwork. Do not replace the existing town textures or animation keys.

- All gameplay frames are 20×20 transparent PNGs, native pixel grid; 62.5% linear size of the source.
- First standing frame is 16×17 visible pixels; first ball frame is 12×11.
- All 31 source frames, frame order and playback timings are preserved.
- Gameplay anchor: [10,19] (left and right sheets). Coordinates are in frame pixels.
- Merge manifest entries instead of replacing the full game manifest.
- Select the new `-gameplay` texture/animation keys on courses only; retain existing keys in town.
- Render at native world scale with nearest-neighbor filtering, not an additional 0.625 scale.
- Keep collision, shot trajectory, camera, and shadow logic unchanged. Derive matching normal maps if required.
- Test visual anchor alignment and animation transitions in the actual game before merging. Existing transitions are down-right; flight ball is shared across directions.

V2: palette consolidated to 10 intended colors. Same dimensions, alpha masks, anchors, frame order and timings as V1. Replace only the gameplay V1 files; do not alter town artwork.

V3: palette consolidated to 7 intended colors. Same dimensions, alpha masks, anchors, frame order and timings as V2. Replace only the gameplay V2 files; do not alter town artwork.
