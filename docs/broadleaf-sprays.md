# Leaf spray LODs

Select **Leaf spray LODs** under Shape or set `sprayLOD: true`. The built-in blade profiles of English Oak, Field Maple, Black Alder, Silver Birch, Sweet Chestnut, European Beech, European Hornbeam and Small-leaved Lime are supported. Existing presets and custom leaves keep their own layout. Open-grown branching is an independent setting on the English Oak.

```js
const tree = createTree({ species: 'Field Maple', seed: 86061, resolution: 512, sprayLOD: true })
const near = createMeshLOD(tree, 0.12)
const far = createMeshLOD(tree, 0.012)
```

All meshes share the same two materials and texture sizes. The first atlas quadrant retains four single leaves at half linear resolution. The other three hold twelve sets of twigs with attached blades. Use 512 or 1024 for close inspection. Albedo, tangent normals, AO and roughness are projected together. Each spray is folded around the axis of the surviving wood. It has a stable root, a wind phase, a bend and a computed overhang. Its projected width comes from the original blades. Near mesh levels retain a stratified sample of those blades on top of the sprays. A level spends the same leaf triangle budget as its original recipe.

For mesh factors above 0.12 the source layout is preserved. At 0.12 and below the arrangement can contain both leaves and shoots. `getLeafTransforms` identifies the individual leaves by their original IDs. Shoot IDs are the woody path IDs plus the original number of leaves. IDs are local to this tree. `stats.leaves` counts both kinds of placement. The geometry contains different grid sizes. A consumer that assumes four vertices per visible leaf must use the index buffer or the transform API.

Run `node test/broadleaf-sprays.test.js` for the CPU paths and `ENTRY=test/canopy-broadleaves.js node test/gpu.js` for 384 paired orthographic views. The latter covers the three mesh profiles. It does not evaluate the last impostor switch or seasonal transitions.
