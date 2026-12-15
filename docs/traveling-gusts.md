# Traveling gusts

Choose **Scene → Shader wind → Traveling gusts** in the local editor, or
set the same field on each live tree or forest. The bundled Three.js wind
adapter also supports it on an exported GLB.

```js
const wind = { direction: 25, speed: 1, gusts: 0.85, flutter: 0.9 }
renderer.setAnimationLoop(ms => {
  forest.updateWind(ms * 0.001, 0.8, wind)
  renderer.render(scene, camera)
})
```

Set `gusts` between 0 and 1. Zero is the original motion and remains the
default. Use one clock for the whole stand. At full mix the main front
travels five world units per second at speed one. Direction is in degrees
from +X towards +Z. Position an instance five metres downwind with the
same height and orientation to see the same bough bend a second later.

The crosswind component varies the size of the gust. Flexible tips respond
first, followed by slower pressure on the wood and a smaller oscillation.
The displacement stays within the existing maximum swing. Roots stay put.
The pressure calculation reads the model and instance transforms in the
vertex shader. It adds no mesh attributes, draw calls or simulation step.
WebGPU meshlets use the forest transform for both bounds and shading.

Sprite loops quantize oscillator rates to close the loop, so the exact
travel speed applies to continuous playback. The field assumes Y-up and
a shared scene origin. If you rebase your world, keep the wind coordinates
continuous in your adapter. Skeletal animation keeps control of the wood
on skinned meshes. The pressure field does not solve leaf collisions.

## Checks

```sh
node test/gusts.test.js
CHROME=chromium node test/gpu.js --wind-angles
npm run test:webgpu
```

The WebGL test reads vertex positions with transform feedback, comparing
a translated tree and a translated instance. It checks the delay under a
moving front and the closure of an eight-second animation loop.
