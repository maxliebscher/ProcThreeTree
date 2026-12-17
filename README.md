<h1 align="center">
  <a href="https://maxliebscher.github.io/ProcThreeTree/"><img src="docs/media/heartwood.svg" width="100%" alt="Heartwood · Forest walk"></a>
</h1>

<p align="center">A first-person walk among <strong>431 trees</strong> grown with <a href="https://github.com/SamG-Coder/ProcThreeTree">ProcThreeTree</a> · Three.js &amp; WebGL 2</p>

<p align="center">
  <a href="https://maxliebscher.github.io/ProcThreeTree/"><img src="docs/media/open-lab.svg" width="328" alt="Launch live demo"></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/ProcThreeTree/media/Heartwood-Ridge.mp4"><picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/walk.jpg">
    <img src="docs/media/ridge-walk.webp" width="100%" alt="Walking under a spruce into a sunlit birch clearing. A branch brushes past the brass-rimmed compass as the trail bends into the mist.">
  </picture></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/ProcThreeTree/media/Heartwood-Ridge.mp4"><strong>Watch in Full HD · 9.8 s</strong></a> ·
  <a href="#along-the-trail">Along the trail</a> ·
  <a href="#controls">Controls</a> ·
  <a href="https://maxliebscher.github.io/ProcThreeTree/tree.html">Tree viewer</a> ·
  <a href="https://maxliebscher.github.io/ProcThreeTree/notes.html">Field notes</a> ·
  <a href="#run-locally">Run locally</a>
</p>

Follow the path downhill until a low birch branch reaches across it. Walk into the leaves, then turn around to watch the branch settle. Beyond the clearing the ground dips, the light cools and mist gathers between the beeches. The trail climbs back into the sun beside an oak.

Heartwood is an independent field study built on **[ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree)** by SamG-Coder and contributors. The trees, ground and contact simulation run in your browser. The whole walk takes place in one continuous woodland.

## Along the trail

Choose a picture to stand where it was taken. Press **H** for the unobstructed view, **P** to carry on walking or **M** to visit any tree.

<p align="center">
  <a href="https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&amp;at=0.085&amp;light=morning"><img src="docs/media/spruce-ridge.webp" width="49%" alt="01 · Spruce ridge. Morning under a dark spruce canopy, looking downhill towards the clearing"></a>
  <a href="https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&amp;at=0.28&amp;light=amber"><img src="docs/media/birch-clearing.webp" width="49%" alt="02 · Birch clearing. Low amber sunlight catching a silver birch and the tips of the grass"></a>
</p>

<p align="center">
  <a href="https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&amp;at=0.405&amp;light=soft"><img src="docs/media/beech-hollow.webp" width="49%" alt="03 · Beech hollow. A path under arching branches disappears into the mist in the beech hollow"></a>
  <a href="https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&amp;at=0.76&amp;light=noon"><img src="docs/media/oak-path.webp" width="49%" alt="04 · Oak path. A twisted oak and an exposed root on the uphill bend at midday"></a>
</p>

## The field meter

<img align="right" src="docs/assets/scout.svg" width="98" alt="A field meter with a round compass, two amber Nixie tubes, a brass slider and four weather keys">

North stays at the top of the dial. The arrow shows where you are looking. A ring fills as a nearby tree reaches full detail. Amber means a branch is bending.

The Nixie tubes show simulated wind speed in metres per second. Drag the brass slider and watch the grass and leaves respond to the same gusts. The four keys set morning, daylight, overcast or sunset. Mist stays with the hollow as you walk through it.

The case, glove and glass digits are pre-rendered. The dial draws on a small canvas and shares the forest update loop. Reduced motion disables hand sway. [Use the steady meter without the glove](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&hand=0).

## Controls

Use a desktop browser with WebGL 2 and hardware acceleration. A first visit downloads about 107 MB, mostly textures. [Start with the camera still](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen) or [take the guided walk](https://maxliebscher.github.io/ProcThreeTree/).

| Action | Control |
| --- | --- |
| Walk, run, look around | WASD, Shift, drag |
| Pause or resume the tour | P |
| Open the map | Click the round dial or press M |
| Visit a tree | Click a marker, or use the arrow keys and Enter |
| Start or pause the breeze | Wind key or Space |
| Switch between batched trees and nearby detail | Q |
| Freeze the view and drag the comparison | V |
| Inspect performance, set 30 or 60 fps, or turn off the glove | I |
| Hide or restore controls | H or Esc |

## What changes up close

The four forest species share one growth template each. Position, scale, colour, crown offset and soil contact vary by tree. Ultra brings the single-tree meshes within reach, including surface roots and extra low branches. Up to four trees can use this detail at once, with space for one more during a handover. The frame budget can reduce that count on slower hardware.

[Inspect an oak at ground level](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&target=oak&view=roots) or [look at the needles on a spruce](https://maxliebscher.github.io/ProcThreeTree/tree.html?species=spruce&seed=2203&view=leaves). The [field notes](https://maxliebscher.github.io/ProcThreeTree/notes.html) cover growth, contact, lighting and glTF export.

## Light and colour

The hollow collects a layer of low mist. Crossing the clearing brings back direct sunlight. With light shafts enabled on supported hardware, a 32³ Game Vibrance lookup table grades the forest after tone mapping. The instrument keeps its own colours.

Compare the same bend in the path with [base lighting](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&at=0.405&light=morning&weather=0&grade=0), [local mist](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&at=0.405&light=morning&grade=0) and [the final colour grade](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&at=0.405&light=morning).

* [Original walk · 9 s](https://maxliebscher.github.io/ProcThreeTree/media/Heartwood-Original.mp4) and [graded walk · 9.8 s](https://maxliebscher.github.io/ProcThreeTree/media/Heartwood-Ridge.mp4) follow the same camera path for the first nine seconds. Both clips are silent, at 1080p and 30 fps.
* [Game Vibrance · 65³ .cube](https://maxliebscher.github.io/ProcThreeTree/media/Heartwood-Game-Vibrance.cube) reproduces the in-game grade on display-referred sRGB footage. The final clip already includes it.

## Run locally

The demo lives on its own branch of the fork. Use Node.js 24 to launch the included local server.

```sh
git clone --single-branch --branch demo/heartwood-nixie https://github.com/maxliebscher/ProcThreeTree.git
cd ProcThreeTree
node start.cjs
```

Open [the forest](http://127.0.0.1:43190/) or [the tree viewer](http://127.0.0.1:43190/tree.html). The server binds to localhost. Run `node start.cjs 5000` to choose another port. The built files in `docs/` include the textures and worker, so viewing needs no npm install.

<details>
<summary><strong>Rebuild the demo and run the checks</strong></summary>

From `source/`, run `npm ci`, `npm run build` and `npm test`. The build writes three bundles to `docs/`. To run browser checks, leave the server running, then run `npx playwright-core install chromium` or set `CHROME_PATH` to your Chromium executable. Set `STUDY_PORT` if you changed the port.

* `npm run test:scout` checks the sky keys, wind gauge, map, idle state and layout, and verifies that the whole trail uses the same scene.
* `npm run browser` checks the single-tree viewer and forest controls.
* `npm run parity` compares the Ultra geometry and texture buffers before placement.
* `npm run passages` checks contact at every tree in the continuous woodland and the three original planting sites.
* `npm run exports` builds and reimports the twenty GLB levels. Allow about 1 GB of temporary space for this check.

</details>

## Credits

Heartwood is based on ProcThreeTree [v2.17.3](https://github.com/SamG-Coder/ProcThreeTree/tree/68fe2ed88194767072116e310b6050d09053c706) with the leaf anchor and contact changes in [#56](https://github.com/SamG-Coder/ProcThreeTree/pull/56) and [#57](https://github.com/SamG-Coder/ProcThreeTree/pull/57).

The [source license](source/LICENSE) and [full notices](docs/credits.txt) cover ProcThreeTree, WeedsJS, Three.js, the other libraries and the individual assets. [Tree Lab by Blendi](https://patch.gg/blendi/tree-lab) supplied the branch collar reference and [CC BY 4.0 artwork](docs/botany/LICENSE-ART.txt). We repacked and recoloured the maple artwork, derived surface maps and adapted bark for weathering. The glove uses a mirrored and refitted pose from [Quaternius](https://quaternius.com/) Universal Animation Library 2 (CC0). Keep the relevant artwork credits with exported assets.
