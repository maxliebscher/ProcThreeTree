import { strict as assert } from 'node:assert'
import { standRecipe } from '../range/specimens.js'
import { createTree } from '../src/tree.js'
import { createNeedles } from '../prime/needles/index.js'

const tree = createTree(standRecipe(2))
const first = createNeedles(tree, { budget: 40_000 })
const second = createNeedles(tree, { budget: 40_000 })
const geo = first.leaf.geometry
const pos = geo.attributes.position
const source = first.sources
assert.equal(pos.count, source.length, 'each merged vertex has one original leaf ID')
assert.ok(first.stats.addedTriangles <= 40_000, 'forest geometry remains under its cap')
assert.ok(first.stats.addedTriangles > 0, 'lower shoots were refined')
assert.ok(first.stats.fineNeedles > 0 && first.stats.fineNeedles < first.stats.needles)
assert.ok(first.stats.verticesAdded < first.stats.addedTriangles * 2, 'index reuse on the new sprays')
assert.equal(
  geo.index.count / 3,
  tree.children[1].geometry.index.count / 3 + first.stats.addedTriangles - first.stats.removedTriangles,
)
assert.ok(geo.attributes.normal.array.every(Number.isFinite))
assert.ok(first.stats.hasDepthPass && first.stats.hasDistancePass, 'shadow passes were cloned')
assert.equal(first.leaf.isMesh, true, 'enhancement is a Mesh')
assert.equal(first.stats.drawCalls, 1, 'one foliage draw')
assert.deepEqual(first.stats.sourceIds, second.stats.sourceIds, 'source selection is deterministic')
assert.equal(first.stats.addedTriangles, second.stats.addedTriangles, 'triangle count is deterministic')
for (let i = 0; i < pos.count; i++) {
  assert.ok(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i)), `finite position ${i}`)
  assert.ok(Number.isInteger(source[i]) && source[i] < tree.stats.leaves, `valid source id ${i}`)
}
for (let i = 0; i < geo.index.count; i++) assert.ok(geo.index.array[i] < pos.count, `valid index ${i}`)
for (let i = 0; i < geo.attributes.needleFresh.count; i++) {
  const value = geo.attributes.needleFresh.getX(i)
  assert.ok(Number.isFinite(value) && value >= 0 && value <= 1, `valid fresh value ${i}`)
}
const high = createNeedles(tree, { budget: 110_000 })
assert.ok(high.stats.addedTriangles <= 110_000, 'single-tree geometry remains under its cap')
assert.ok(high.stats.addedTriangles >= first.stats.addedTriangles, 'hero budget can add more detail')
console.log(
  JSON.stringify(
    {
      forest: first.stats,
      hero: high.stats,
      sourceVertices: tree.children[1].geometry.attributes.position.count,
      mergedVertices: pos.count,
      indexCount: geo.index.count,
    },
    null,
    2,
  ),
)
first.dispose()
second.dispose()
high.dispose()
tree.dispose()
