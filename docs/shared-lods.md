# Load several mesh levels from one GLB

In a local build, open **LODs**, set **Mesh levels** and choose **One GLB · shared textures** in **Bundle format**. Use **Mesh only** to work exclusively with geometry. Download **Export LOD bundle**, then unzip it. The API value of this format is `glb-scenes`.

- `model.glb` stores each mesh level in its own glTF scene. A viewer that opens the default scene shows the highest detail from the selected profile.
- `lod.json` records each mesh's `file` and zero-based `scene` index, its screen-height threshold and its triangle count. An optional impostor uses its own atlas and has no scene index.
- `recipe.json` opens the project in Studio. If you request collisions, `collision.json` describes the shared proxy.
- Use the existing separate GLB format when an importer only reads the default scene, or to avoid fetching the most detailed geometry on low-memory devices.

## Three.js

This example uses a mesh-only bundle. Put the files next to your demo and adjust the library path to your checkout.

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { selectTreeLOD } from '../src/index.js'

const plan = await fetch('./lod.json').then((r) => r.json())
const { scenes } = await new GLTFLoader().loadAsync(plan.levels[0].file)
let active = 0
const meshes = plan.levels.map(({ scene }, i) => {
  const mesh = scenes[scene]
  mesh.visible = i === active
  parent.add(mesh) // parent is the tree's world transform
  return mesh
})

function drawLevel(heightInPixels, viewportHeight) {
  const next = selectTreeLOD(plan, (100 * heightInPixels) / viewportHeight, active)
  if (next === active) return
  meshes[active].visible = false
  meshes[next].visible = true
  active = next
}
```

All scenes share material and image references. Changing the roughness on a shared material affects all levels. Clone the material first to give one scene an independent value. When releasing a bundle, dispose each unique resource once. The meshes retain their wind attributes. See [traveling gusts](traveling-gusts.md) for movement and [rendering](rendering.md#screen-size-lods) for screen coverage.

## Check the export

Run `ENTRY=test/lods.js node test/gpu.js` with a browser available. The round trip reads all three willow scenes with GLTFLoader, checks the default scene, validates the triangle counts and normalized leaf weights, and verifies that two materials use six images total. A bark and a foliage surface each need color, normal and a packed occlusion / roughness / metalness map.

A local measurement used three Mobile levels with trunk collisions at 512 px for both surface and bark textures. English Oak and Weeping Willow each had a leafy and a winter form. European Hornbeam, Silver Birch and European Beech each had one leafy form. In this example the GLBs for the 21 mesh levels took 61,463,968 bytes in separate files with packed maps and 26,221,820 bytes across seven multi-scene files. The triangle counts were identical. File size varies with the tree, texture resolution and encoder. This comparison measures GLB payloads only.
