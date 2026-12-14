# Mature bark

Use `matureBark: true` on English Oak, Weeping Willow or Sweet Chestnut with
its native bark type. In the studio select **Mature bark** or use
`?species=English+Oak&matureBark=1`. The option is independent of canopy,
shoot and growth controls.

```js
const tree = createTree({
  species: 'English Oak',
  seed: 413,
  matureBark: true,
  barkResolution: 512,
  openGrown: true,
  surfaceRoots: 0.84,
  sprayLOD: true,
})
```

The seeded relief field places longitudinal ridges, short cross breaks and a
finer grain at different scales. Chestnut has a stronger spiral. Deep grooves,
raised faces and weathering feed the same surface used for displacement, colour,
normal, occlusion and height. Warping the texture coordinates by distance up the
trunk breaks repeated courses. The collar borrows the trunk coordinates on its
first ring before the limb takes over. The original materials and draw calls
are shared.

A detailed 1024-pixel map suits close studies. Check memory before enabling it
on many species. A 512-pixel map has one quarter as many texels. The option
adds generation time. It keeps existing UV and material channels, so games can
bake once and instance the result. A donor species or a different bark type
keeps its existing grain.

Run `node test/mature-bark.test.js` for field periodicity, UV orientation,
cache keys and controls. Compare fork and root close-ups at the same seed,
map size and lighting.
