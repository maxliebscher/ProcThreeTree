# Open-grown trees

Set `openGrown: true` on an English Oak or Weeping Willow, or use **Open-grown crown** in the editor. The existing recipes stay unchanged. Set `deadStubs` to grow callus rolls and short weathered breaks on the lower bole. On the willow, `shootLOD` is a separate switch for the foliage and dormant switches.

```js
const oak = createTree({
  species: 'English Oak',
  seed: 413,
  openGrown: true,
  surfaceRoots: 0.84,
  deadStubs: { amount: 0.32, low: 0.11, high: 0.35, scale: 0.66 },
})
```

The main branches divide into secondary leaders before forming the crown. Each new axis is registered in the same rig as its parent. Changing leaf density preserves the branching pattern. Cambium ridges and root flares share the grain of the stem. Scars are additional grids sampled on the two triangles of each trunk cell, including across the cylindrical seam. They inherit the parent weights, occupy no extra material slots and are dropped below mesh detail 0.12. At the ends of the height band a scar is skipped if its full rim would fall outside the trunk.

The silhouette can extend past a preset's old bounds. Rebuild bounds, collision proxies and impostors together. Pollards, toppled trees, artist-drawn strokes and growth simulations retain their authored branching and stubs. Run `node test/open-grown.test.js` to check the branch hierarchy, seasonal identity, seam closure, mesh budgets, rig and editor cache keys.
