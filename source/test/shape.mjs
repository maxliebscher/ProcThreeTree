import assert from 'node:assert/strict'
import { createSpecimen, recipeFor, specimens } from '../prime/create.js'
import { Vector3 } from 'three'
// Meshes from the unmodified growth pass, including the leaf anchor patch.
const hashes={
  "English Oak": "806a95d78d32bc98a402544804afd452021e007992295b09c086f04639866135",
  "Japanese Maple": "2a0a20f69ca30283a1a71c1584ba5625e15b560cf5a06e6220c4e810f6fc88d6",
  "European Beech": "7159ab0111cb1101d56079dd5d864f1ecc187319894f063161eb19dec83de4ee",
  "Silver Birch": "32c3d5231c3a93787fdc9bd7335d8ed03a86169d3e80fbefe710e18103885ace",
  "Norway Spruce": "e4bc0d2dc57b8d3c702b8b13d461ffb917866e57db7516f3ea1aa45d62e836e1"
}
import { createHash } from 'node:crypto'
import { standRecipe } from '../range/specimens.js'
const digest = (tree) => {
  const h = createHash('sha256')
  for (const mesh of tree.children) {
    h.update(mesh.geometry.index.array)
    for (const a of Object.values(mesh.geometry.attributes)) h.update(a.array)
  }
  return h.digest('hex')
}
function inspect(p, original = false) {
  const now = performance.now()
  const tree = createSpecimen(p),
    g = tree.children[0].geometry,
    info = g.userData.heartwood
  const { position, normal } = g.attributes
  const ms = Math.round(performance.now() - now)
  assert.equal(!!info, !original)
  if (original) {
    assert.equal(digest(tree), hashes[p.species])
  }
  for (const mesh of tree.children)
    for (const [name, a] of Object.entries(mesh.geometry.attributes))
      assert.ok(a.array.every(Number.isFinite), name + ' must be finite')
  let low = 1,
    seams = 0
  const v = new Vector3()
  for (let i = 0; i < normal.count; i++) low = Math.min(low, v.fromBufferAttribute(normal, i).lengthSq())
  let start = 0
  for (let k = 0; k < g.lodGrids.length; k += 3) {
    const rows = g.lodGrids[k] + 1,
      sides = g.lodGrids[k + 1]
    if (g.lodGrids[k + 2] === 0)
      for (let y = 0; y < rows; y++) {
        const a = start + y * (sides + 1),
          b = a + sides
        if (
          v
            .fromBufferAttribute(position, a)
            .distanceToSquared(new Vector3().fromBufferAttribute(position, b)) > 1e-12
        )
          seams++
      }
    start += rows * (sides + 1)
  }
  console.log(
    p.species,
    p.seed,
    p.heartwood?.forest ? 'forest' : original ? 'native' : 'hero',
    ms + 'ms',
    g.index.count / 3,
    tree.stats.leaves,
    info?.axes,
    info?.marks.length,
    'minN',
    low.toFixed(3),
    'seams',
    seams,
    info?.marks.map((m) => m.kind + '@' + m.point[1].toFixed(2)).join(','),
  )
  assert.ok(low > 0.96)
  assert.equal(seams, 0)
  tree.dispose()
}
for (const species of Object.keys(specimens)) {
  let p = recipeFor(species)
  p.resolution = p.barkResolution = 256
  inspect(p)
  if (process.argv.includes('--full')) {
    inspect({ ...p, heartwood: null }, true)
    for (const seed of [61, 101, 8457])
      inspect({ ...p, seed, heartwood: { age: 1, character: 1, pressure: seed === 101 ? -1 : 1 } })
  }
}
for (let i = 0; i < 4; i++)
  inspect({ ...standRecipe(i), resolution: 128, barkResolution: 256, heartwood: { forest: true } })
