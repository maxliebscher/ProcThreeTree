# Comparing canopy coverage at mesh switches

From a checkout with `npm ci` and Chromium installed, run

```sh
CHROME=chromium ENTRY=test/canopy-coverage.js node test/gpu.js
```

Set `THUMBS=on` to save the first view on each side under `dist/test/`. The
last line contains JSON after `PASS `. Each row includes the species, seed,
profile, destination level, projected height in pixels, triangles in all
three levels and eight measurements in azimuth order. The preceding
summary includes the mean absolute jump, mean overlap and worst views.
Angles are zero-based, starting at 0.28 radians and increasing by π/4.

The fixture uses 14 specimens of 12 species at the two mesh switches of
both game and mobile depth plans. It renders 448 image pairs. Each pair
uses the same orthographic camera, pixel density of a 720p viewport,
opaque cutout settings and still air. The crop can extend beyond a normal
viewport so the whole silhouette contributes. The test rejects empty
or clipped images, a fallback species and inconsistent triangle counts.

* `areaRatio` sums alpha after the switch divided by the sum before it.
  The absolute jump is the distance from 1. A mean ratio alone can hide
  alternating gains and losses.
* `overlap` divides the sum of per-pixel minima by the sum of maxima.
  For binary masks this is intersection over union. A larger leaf can
  restore area while closing a gap in the wrong place.

Values include wood. Compare with the same renderer and inspect the
thumbs alongside the scores. Different graphics drivers may give slightly
different results. This diagnostic covers mesh switches only. Moving
cameras, animation, lighting, the impostor handoff and timing on target
devices need separate checks.
