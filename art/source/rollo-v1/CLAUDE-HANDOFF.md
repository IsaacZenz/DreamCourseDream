# Rollo animation test
Build a pixel-perfect preview using the supplied transparent sheets, manifest fragment and playback timings. Offer four walk directions and a separate idle → curl → flight → uncurl → idle sequence. Display at integer zoom with nearest-neighbor filtering. The standing transitions are authored in the down-right view. All flight directions use the same ball loop. Position the ball along the shot path separately from its animation. Uncurl once the shot ends.

The walk sheets use the existing armadillo and armadillo-left keys and frame order. Frame dimensions and anchors here apply to the new 32×32 art. Merge only the listed sprite entries for a game test. The placeholder renderer selects ball frame zero during ordinary shots, so advance the flight frames explicitly for this test. Keep physics, hitboxes, shadow placement and other characters independent of the art. Regenerate matching normal maps if testing with game lighting.

The timings reproduce the review previews, including endpoint holds. Use input and shot state to trigger gameplay transitions. Test relative character size and foot alignment on a course before adopting the proposed anchors.
