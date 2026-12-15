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
`kind: 'shoot'` and an ID from the growth graph. With `openGrown: true`,
near meshes use spare quads for stratified individual leaves. In that case
each shoot ID is offset by the source leaf count at every reduced level,
even after the last blade is gone. Match transforms by
**both kind and ID** within a single specimen. An individual leaf and
a shoot can have the same numeric ID. The pivot moves with the reduced
wood. The wind weight starts at zero there. Skin weights come from the
wood. Colour, depth and point-light shadows share a cutout.

## Texture and compatibility

One square PBR set reserves a quarter of its area for four individual
leaves. Up to 512 px, the other three quarters hold 24 half-height
sprays. At 1024 px and above the single leaves stack down the left
edge. Six full-height switches run alongside them. Each switch has
room for narrower blades and more of them along each lateral fork.
This trades some pattern variety for cleaner silhouettes at eye level.
Choose 1024 px to inspect the underside of an open-grown crown.

Retained close leaves on open-grown switches sit on the painted stem.
Their petioles use the triangulated fold, including the bend, inherited
flutter phase and tip leverage at their point of attachment. The triangle
budget stays constant. The atlas is generated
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
CHROME=chromium ENTRY=test/canopy-willow-close.js node test/gpu.js
```

The [coverage test](canopy-coverage.md) checks 192 Game/Mobile pairs
and 96 Full pairs over six seeds. The Full test includes the change in
representation and has its own tolerance. Set `THUMBS=on` to capture
the first azimuth of each switch.

## Dormant shoots

`habit: 'winter'` or a zero density keeps a tapered woody core.
In the reduced meshes, successive stages group the longest bare shoots
per parent. Each group carries the projected area of its siblings.
The longest switch in each fork keeps the same curve as mesh detail
changes. A chord test retains the central bend and outer elbows when
straightening them would change the outline. The strips have a fixed
orientation in tree space and use the bark material, skin weights and
wind. Leaf counts remain zero. These extra strokes cost geometry at
long range. Test the final depth impostor at the target screen size.

```sh
CHROME=chromium ENTRY=test/canopy-winter.js node test/gpu.js
```

## Multisampling

With a multisampled colour target, the regular WebGL and WebGPU paths
estimate a dormant strip's width in screen pixels and integrate its
coverage across the pixel. This uses one extra vec4 on reduced winter
wood and the existing draw call. In a WebGPU forest, this material
takes the ordinary instanced path because the meshlet pipeline skips
alpha-to-coverage. Single-sample passes, shadows, skinned exports and
outside engines use the authored width. Enable four samples or a
comparable temporal resolve for distant bare branches.

```sh
CHROME=chromium ENTRY=test/canopy-motion.js node test/gpu.js
```

The test moves a camera through one pixel in eight increments. A straight
silhouette edge has a monotonic response, so the endpoint difference
accounts for all its change. The test reports the excess absolute change
per step as a fraction of mean visible area. It checks area and motion
separately. Read `samples` in the output, since a context may decline
multisampling. A camera sweep measures a specific aliasing failure and
does not measure frame rate.

## Root budgets on a bank

For a tree growing on a slope, try
`rootSite: { slope: 19, heading: 175, exposure: 0.84, branching: 0.62 }`.
The source mesh keeps its original rings. Reduced meshes keep the top and
bottom of both ends and the ring under every lateral or descending root.
The remaining rings follow the largest deviations of the four sides from
a straight interpolation. The counting pass only needs the locked indices.

Adding a prop keeps every longitudinal sample, including the stations on
both sides of a ledge. Higher detail levels also keep the original sampling.
Baked ground contact uses the slope and objects in the recipe. A game
placing the same model on several differently eroded banks must still fit
those instances to their own surfaces. Preserve `rootPin` (`_ROOTPIN` in
glTF) when adding custom wind. It varies from 1 at the roots to 0 up the
trunk, independently of absolute height.
