# Grublet v1 — approved pixel art
Replace assets/sprites/grublet.png with sprites/grublet.png, retaining existing single-frame manifest entry. Copy the three animation strips into assets/sprites/. Merge manifest-entries.json into assets/manifest.json's sprites object (do not overwrite the manifest). Add a dedicated ['grublet', <contents of animations.json>] entry to ENEMY_ANIMS in src/content/enemyAnims.ts. Do not use grubSheet or grubAnims: Grublet has distinct sizes and timings.

Native frame 10 x 8; anchor [5,7]; binary alpha; both facings share SW art. Idle loops. Hurt is red until the normal pose. Defeat ends blank; preserve normal enemy removal/gravestone behavior. Grublet has 1 HP so lethal hits normally play defeat rather than hurt. No move or attack required. Preserve all existing gameplay stats and Splitting spawn behavior. Regenerate any derived normal maps using the existing asset workflow and run the repository's validation/build/tests. Confirm actual sprite playback, grounding and rendering at native scale.

Store the delivery under art/source/grublet-v1/ using the existing art source conventions. Preview GIFs are reference only; do not import into gameplay.
