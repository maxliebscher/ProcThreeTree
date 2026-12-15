# Comparing the editor mesh with an exported plant

See [model formats and engine plugins](engines.md) for standalone OBJ, OBJ ZIP, FBX, USDZ, PLY, STL, BlenderCLI, engine LODs, wind and Unreal Nanite.

[Apple Tree](https://samg-coder.github.io/ProcThreeTree/?species=Apple%20Tree) · [Yellow Flag Iris](https://samg-coder.github.io/ProcThreeTree/?kind=flower&species=Yellow%20Flag%20Iris) · [Cherry Bloom](https://samg-coder.github.io/ProcThreeTree/?species=Cherry%20Bloom) · [Wood Millet](https://samg-coder.github.io/ProcThreeTree/?species=Wood%20Millet)

Choose **Shape → Mesh & textures → Mesh detail → Close-up · 3D** for full geometry. The editor selects this by default for flowering trees, fruit trees and wildflowers in the full profile. **Inspect** moves the camera. **Isolate selection** hides surrounding geometry in the viewport and PNG capture. Model exports keep the complete plant at the selected profile’s LOD 0.

![Full Apple Tree and Yellow Flag Iris patch in the editor with inspection off](specimens.webp)

## Root site placement

After [fitting roots to the site](studio.md#root-sites), choose the output for your scene.

| Output | Contents and coordinates |
| --- | --- |
| Regular mesh export | The plant with its fitted roots, with the planting point at the origin. Ground and props stay out of the file. |
| **Roots → Export placement → Site GLB** | Tree, roots, ground plane and all support meshes in one scene. Imported props use a neutral material. |
| **Tree in source space · GLB** | Select an imported prop first. This writes only the plant, transformed back to that file’s axes, units and position. Place it alongside the original textured prop, with the same scene transform. |
| **Transforms** | Placement JSON with the ground normal, a point on the plane and both transform directions for each prop. |

Tree space is in metres with +Y up. Each column-major 4×4 matrix `sourceToTree` maps a prop into tree space. Its inverse `treeToSource` places a regular tree export in that prop’s frame. The source-space GLB already includes this conversion. Applying it a second time will move the tree out of alignment.

For a precise placement check in Godot, disable mesh compression on import. With [GLTFDocument](https://docs.godotengine.org/en/stable/classes/class_gltfdocument.html), pass `GLTFDocument.IMPORT_FLAG_FORCE_DISABLE_MESH_COMPRESSION` as the third argument to `append_from_file`. In the tilted OBJ example in `test/root-editor.js`, Godot 4.8’s maximum position difference across 285,390 vertices was 0.000408 source units with default compression and 0.00000271 with compression off. Error depends on the mesh bounds and source units.

## Sprites and animation sheets

Use **Export → Sprite & sheet** for the complete plant on transparent pixels. **Viewport** captures the current inspection view. The [sprite guide](sprites.md) covers the engine presets, resize filters, pixel art palettes, animation timing and optional lighting channels.

## Misc

Open **Export → Misc** for **Leaf transforms** (JSON), **BlenderCLI** (.ptt), **USD package** (.usdz), **Vertex colours** (.ply) and **Triangle mesh** (.stl). **Leaf transforms** lists each leaf or shoot on each mesh LOD of the current tree. [Use the IDs in Three.js or draw and import your own blades](custom-leaves.md).

## Skeletal mesh

Choose [**Export → Skeletal mesh**](https://samg-coder.github.io/ProcThreeTree/?view=rig&species=English+Oak&profile=game&v=2.14.0) for a tree or flexible plant. Inspect the joints, try pushing a branch and download a skinned GLB or glTF. Include a wind loop for ordinary animation playback or drive the bones in your engine. [Set up GPU instancing and contact in Three.js](skinning.md).

## Roblox Studio

[Try an English Oak](https://samg-coder.github.io/ProcThreeTree/?view=roblox&species=English+Oak) · [Try a Cooktown Orchid](https://samg-coder.github.io/ProcThreeTree/?view=roblox&species=Cooktown+Orchid)

Choose **Export → Roblox Studio** with a single model selected. Drag to rotate the preview or zoom with the wheel or a pinch. The readout shows the height in studs after scaling. At 100%, one stud represents [28 cm](https://create.roblox.com/docs/physics/units). You can change the export settings without changing the original recipe, camera or mesh detail. Preview effects and animated wind stay out of both files. TreeGen saves the download locally.

### Textured mesh (.glb)

1. Use the current mesh detail for a close view. Try **Game** or **Mobile** to reduce the triangle count for repeated scenery. Changing the detail in this dialog updates the preview and the number of MeshParts.
2. Download the GLB. In Roblox Studio choose **File → Import**, set **Scale Unit** to **Studs** and leave the scale factor at 1. The file already contains the conversion. Enable **Anchored** for stationary scenery and keep **Merge Meshes** off.
3. Check the preview, then import. For thin leaves, check **Make Double Sided**. If leaf cards look rectangular, check that the foliage SurfaceAppearance uses the colour map's alpha for transparency. For a trial import you can switch off **Upload to Roblox**.

The file includes base colour, normal and surface maps, vertex colours and tangents. Large meshes split automatically at the [20,000-triangle limit](https://create.roblox.com/docs/art/modeling/specifications). Pieces share their materials. The importer may group them into nested models. Set collision behaviour in Studio after import. See the [Studio importer guide](https://create.roblox.com/docs/studio/importer).

### Editable blocks (.rbxmx)

![Roblox export preview of an English Oak built from coloured blocks](roblox.webp)

1. Choose **Editable blocks** to approximate the model with anchored parts. The detail number sets the number of cells along the longest dimension. Start with **Coarse** for background scenery. A finer grid preserves more small features and can produce thousands of parts.
2. Check the part count. **Block collisions** is off by default so players can move through decorative plants. Turning it on makes every block collidable, including leaves.
3. Download the RBXMX. Right-click **Workspace** in Studio's Explorer, select **Insert → Import Roblox Model** and choose the file. Expand the model to edit its parts.

The exporter samples the coloured surfaces and leaf cutouts, then merges neighbouring blocks of similar colour. This grid can round dimensions by a fraction of a block. The file contains a Model and Parts with no scripts, textures or external asset references.

## Round-trip renders

Each row shows the original Three.js mesh followed by the three exported files reopened in Three.js under the same lights and camera. All use the default seed and 256 px maps. The tree views show a branch in context. The iris and grass views show the entire patch.

![Source and reloaded GLB, glTF and OBJ models for Apple Tree, Yellow Flag Iris, Cherry Bloom and Wood Millet](exports.webp)

| Plant | Triangles in each model | GLB silhouette overlap | glTF | OBJ + MTL |
| --- | ---: | ---: | ---: | ---: |
| Apple Tree | 309,786 | 99.7% | 99.7% | 99.7% |
| Yellow Flag Iris | 13,356 | 99.8% | 99.8% | 99.4% |
| Cherry Bloom | 381,626 | 100.0% | 100.0% | 100.0% |
| Wood Millet | 6 | 98.5% | 98.5% | 98.5% |

Overlap measures the intersection of nontransparent pixels divided by their union, rounded to one decimal place. It checks coverage in these views. Lighting, colour and fine edges can still differ.

## Import settings

- **GLB or glTF** preserves vertex colours and standard materials. Keep vertex colours enabled. Foliage at 100% uses alpha masking. Lower [leaf opacity](spruce.md#foliage-opacity) uses alpha blending. GLB is the easiest single file to move between tools.
- **OBJ** needs the MTL and PNG files beside the OBJ. Use `leaf-opacity.png` as the opacity mask and the MTL `d` factor for the overall opacity. The diffuse texture has no transparency so readers that multiply the two maps preserve thin blades. The exporter bakes approximate tints for the 3D surfaces into the texture so importers can ignore vertex colours. Small gradients and fine texture detail can be lost. Set the foliage to double-sided with alpha clipping if your importer defaults to blended or opaque faces. The comparison uses a cutoff of 0.43.
- **Mobile, Game and distant LODs** use simplified geometry, including cards. Use the LOD bundle to take several levels together. Wind, the custom bark shader and the editor lighting are runtime effects. Use **Export → Viewport** for a still of the current view.

## Reproduce the checks

Run `npm run test:exports` with Chromium available as `chromium` or set `CHROME` to its executable. The first check reopens the mesh formats, compares triangle counts, silhouette coverage and RGB differences, and writes the comparison frames to `dist/test/check*.png`. The second reopens GLBs for all 92 wildflowers, the original two fruit trees, Cherry Bloom, Golden Wattle, both dogwoods, Coast Banksia, the crops, ferns, original rocks, nature presets, formations, arboretum, bushes and the [Kutch](kutch.md), [Colombia](colombia.md) and [country collection](countries.md) additions. The editor smoke test separately checks the downloaded GLB while inspecting a shoot or bloom.
