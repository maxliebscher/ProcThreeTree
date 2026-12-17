# Heartwood · Forest walk

[Walk through the forest](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&wind=1&play=1) · [Inspect a single tree](https://maxliebscher.github.io/ProcThreeTree/tree.html) · [Field notes](https://maxliebscher.github.io/ProcThreeTree/notes.html)

An independent demo built on [ProcThreeTree](https://github.com/SamG-Coder/ProcThreeTree) by SamG-Coder and contributors. Walk up to a spruce, brush past a branch, or look at how an oak meets the hillside. The map shows 431 trees. Pick one to jump there.

![A walk past a silver birch with the handheld map and wind gauge](walk.jpg)

## Try it

Use a desktop browser with WebGL 2 and hardware acceleration. The first visit downloads about 107 MB, mostly textures. The trees are built in your browser. The guided walk starts automatically from the first link above. [Start with the camera still](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen) if you prefer to look around first.

| Action | Control |
| --- | --- |
| Walk, run, look around | WASD, Shift, drag |
| Pause or resume the tour | P |
| Open the map | Click the instrument or press M |
| Choose a tree | Click a marker, or use arrow keys and Enter |
| Start or pause the breeze | Space |
| Switch between batched and nearby detail | Q |
| Freeze and drag a comparison | V |
| Inspect performance, set 30 or 60 fps, or turn off the glove | I |
| Hide or restore controls | H or Esc |

North stays at the top of the dial. The arrow shows your heading. A circle fills as a tree switches to its full mesh. An amber ring means a branch is bending. The two Nixie tubes show simulated wind speed in m/s. One unit of the wind control corresponds to 5 m/s before gusts. Pausing the breeze holds the leaves still and returns the display to zero.

The case, glove and ten glass digits are pre-rendered. Only the map, the active digits and the small movement from walking change in the browser. The instrument shares the forest update loop. It has no WebGL context of its own. Reduced motion disables the sway. Use [the steady version](https://maxliebscher.github.io/ProcThreeTree/forest.html?q=specimen&hand=0) for an unobstructed view.

## What changes up close

The four forest species share one growth template each. Position, scale, colour, crown offset and soil contact vary by tree. The highest setting uses the single-tree meshes nearby with extra low branches for contact. A pool holds up to four full trees and one extra while a tree fades out. The budget can reduce that count on slower frames.

This demo is based on [v2.17.3](https://github.com/SamG-Coder/ProcThreeTree/tree/68fe2ed88194767072116e310b6050d09053c706) with the leaf anchor and contact changes in [#56](https://github.com/SamG-Coder/ProcThreeTree/pull/56) and [#57](https://github.com/SamG-Coder/ProcThreeTree/pull/57). It is a standalone experiment on a separate branch.

## Run locally

Download this branch or clone it with the following command.

```sh
git clone --single-branch --branch demo/heartwood-nixie https://github.com/maxliebscher/ProcThreeTree.git
cd ProcThreeTree
node start.cjs
```

Open [the forest](http://127.0.0.1:43190/) or [the tree viewer](http://127.0.0.1:43190/tree.html). The server binds to localhost. Run `node start.cjs 5000` to choose another port. The built files in `docs/` include the textures and worker, so viewing needs no npm install.

## Build and test

Use Node.js 24. From `source/`, run `npm ci`, `npm run build` and `npm test`. The build writes three bundles to `docs/`. To run browser checks, leave the server running, then run `npx playwright-core install chromium` or set `CHROME_PATH` to your Chromium executable. Set `STUDY_PORT` if you changed the port.

* `npm run test:scout` checks the wind display, idle state, hand toggle, map travel and layout.
* `npm run browser` checks the single-tree viewer and forest controls.
* `npm run parity` compares the Ultra geometry and texture buffers before placement.
* `npm run passages` walks all three habitats.
* `npm run exports` builds and reimports the twenty GLB levels. Allow about 1 GB of temporary space for this check.

## Credits

The [source license](source/LICENSE) and [full notices](docs/credits.txt) cover ProcThreeTree, WeedsJS, Three.js, the other libraries and the individual assets. [Tree Lab by Blendi](https://patch.gg/blendi/tree-lab) supplied the branch collar reference and [CC BY 4.0 artwork](docs/botany/LICENSE-ART.txt). We repacked and recoloured the maple artwork, derived surface maps and adapted bark for weathering. The glove uses a mirrored and refitted pose from [Quaternius](https://quaternius.com/) Universal Animation Library 2 (CC0). Keep the relevant artwork credits with exported assets.
