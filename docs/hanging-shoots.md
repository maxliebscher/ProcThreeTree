# Hanging shoots for Weeping Willow

In a build of this branch, select **Weeping Willow → Shape → Hanging shoot
LODs** or open `?species=Weeping+Willow&shootLOD=1`. Switch the LOD
preview between Game and Mobile. The switch is off on existing recipes.

```js
import { createTree, createMeshLOD, getLeafTransforms } from 'threejs-tree-gen'

const source = createTree({ species: 'Weeping Willow', seed: 137, shootLOD: true })
const mobile = createMeshLOD(source, 0.028)
const sprays = getLeafTransforms(mobile)
source.updateWind(2.4, 0.55)
// Once every renderer has finished using the shared material
mobile.dispose()
source.dispose()
```

## How it works

The full model grows individual blades. Their reach and alternate
arrangement follow the roll of the parent spray. At mesh factors up to
0.12, each leaf-bearing pendant twig gets a tapered surface. Its centre
starts on the retained parent path. Longer sprays get more bends and,
when possible, a fold. The reducer spends the same leaf triangle budget
as ordinary thinning. Sparse canopies may have fewer quads than shoots.
In that case each fork's longest shoot has priority, then second shoots,
with the remaining sprays covering some of the lost volume.

`stats.leaves` counts drawable units. Reduced transforms have
`kind: 'shoot'` and an ID from the growth graph. Match transforms by
**both kind and ID** within a single specimen. An individual leaf and
a shoot can have the same numeric ID. The pivot moves with the reduced
wood. The wind weight starts at zero there. Skin weights come from the
wood. Colour, depth and point-light shadows share a cutout.

## Texture and compatibility

One square PBR set at the requested resolution contains the four
near blades in the first quadrant and 24 larger sprays in the remaining
space. Close views therefore have half the linear resolution for a
single blade. Try 512 or 1024 for close viewing. The atlas is generated
from the actual leaf colours, normal and surface maps. It works in a
worker and Node. Coverage correction is per tile until a tile becomes
too small, then per quadrant.

Branch sketches, pollards, mounted epiphytes, custom organs and donor
blades keep the original blade scheme. Recreate the tree when switching
layouts. When importing a mesh into another engine use the exported
UVs and cutout threshold of 0.43. Preserve the supplied alpha coverage
when regenerating mipmaps. Use the same recipe for mesh and impostor.

## Checks

```sh
node test/shoot-lod.test.js
CHROME=chromium ENTRY=test/canopy-willow.js node test/gpu.js
```

The [coverage test](canopy-coverage.md) checks 192 Game/Mobile pairs
and 96 Full pairs over six seeds. The Full test includes the change in
representation and has its own tolerance. Set `THUMBS=on` to capture
the first azimuth of each switch.

## Dormant shoots

`habit: 'winter'` or a zero density keeps a tapered woody core.
In the reduced meshes, successive stages group the longest bare shoots
per parent. Each group carries the projected area of its siblings.
The middle bend survives wherever collapsing it would introduce a
large deviation from the branch chord. The strips have a fixed
orientation in tree space and use the bark material, skin weights and
wind. Leaf counts remain zero. These extra strokes cost geometry at
long range. Test the final depth impostor at the target screen size.

```sh
CHROME=chromium ENTRY=test/canopy-winter.js node test/gpu.js
```
