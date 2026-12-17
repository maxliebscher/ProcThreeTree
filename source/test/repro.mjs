import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { grow } from '../src/grow.js'
import { optionsFor } from '../prime/form.js'
import { woodProfile } from '../prime/bark/sculpt.js'
import { recipeFor, specimens } from '../prime/create.js'
import { lightGaps } from '../range/light-gaps.js'
import { layoutFor, treeSpecies } from '../world/layout.js'
import { rules } from '../src/rules.js'
import { writeFileSync as write } from 'node:fs'
const hash = (...args) => {
  const digest = createHash('sha256')
  for (const array of args) digest.update(array)
  return digest.digest('hex')
}
const report = []
function build(species, roots, age = 0.83, scars = true, character = 0.84, seed = 1826) {
  const options = { roots, age, scars, character }
  const p = recipeFor(species, seed, options)
  const { wood: g, foliage: l } = grow(p, woodProfile(optionsFor(seed, species, options)))
  const n = g.attributes.position.count,
    layout = g.branchLayout
  const marks = g.userData.heartwood.marks
  assert.ok((scars && age > 0.3 && character > 0.3) || !marks.length)
  let off = 0,
    ring = 0,
    rootCount = 0,
    rootsTris = 0
  for (let i = 0; i < g.lodGrids.length; i += 3) {
    const [rows, sides, level] = g.lodGrids.subarray(i, i + 3)
    const start = off
    off += (rows + 1) * (sides + 1)
    if (g.rigLinks[i] < 0) {
      rootCount++
      rootsTris += 2 * rows * sides
    }
    if (i / 3 === layout.first) ring = start
    if (i && g.rigLinks[i] >= 0) {
      assert.ok(g.rigLinks[i] < i / 3, 'branch parent must already exist')
      assert.ok(g.rigLinks[i + 1] >= 0 && g.rigLinks[i + 1] <= 1)
    }
  }
  assert.equal(n, off + (g.tipSources?.length ?? 0))
  for (let i = 0; i < (g.tipSources?.length ?? 0); i++) {
    const j = g.tipSources[i],
      k = off + i
    for (let d = 0; d < 3; d++)
      assert.equal(g.attributes.position.array[j * 3 + d], g.attributes.position.array[k * 3 + d])
  }
  for (const mesh of [g, l]) {
    for (const a of Object.values(mesh.attributes)) assert.ok(a.array.every(Number.isFinite))
    const count = mesh.attributes.position.count
    assert.equal(mesh.index.count % 3, 0)
    assert.ok(mesh.index.array.every((v) => v >= 0 && v < count))
  }
  assert.ok(l.rigLinks.every(Number.isFinite))
  const r = {
    species,
    roots,
    rootCount,
    rootsTris,
    marks: marks.length,
    mesh: hash(g.attributes.position.array, g.index.array, g.rigLinks),
    crown: hash(l.attributes.position.array, l.leafFrames, l.index.array),
    branches: hash(g.attributes.position.array.subarray(ring * 3)),
  }
  g.dispose()
  l.dispose()
  return r
}
for (const species of Object.keys(specimens)) {
  const normal = build(species, 0.9)
  const rerun = build(species, 0.9)
  assert.deepEqual(normal, rerun)
  const compact = build(species, 0)
  const far = build(species, 1)
  assert.equal(normal.crown, far.crown, 'exposure changed leaf attachment positions')
  assert.equal(normal.crown, compact.crown, 'compact roots shifted the crown')
  assert.equal(normal.branches, compact.branches, 'compact roots tilted a branch')
  assert.notEqual(far.mesh, compact.mesh)
  assert.equal(build(species, 0.9, 0.83, false).crown, normal.crown)
  assert.equal(build(species, 1, 0.05).marks, 0)
  console.log(species, 'repeatable. Root triangles', normal.rootsTris, 'marks', normal.marks)
  report.push(normal)
}
const stand = treeSpecies.map((species) => ({ recipe: rules({ species }) }))
for (const location of ['edge', 'bank', 'grove']) {
  const { trees } = layoutFor(location)
  lightGaps(trees, stand)
  const shifts = trees.map((p) => p.gap.clone())
  const magnitude = trees.map((p) => p.gap.length() / stand[p.type].recipe.height)
  assert.ok(magnitude.every((v) => Number.isFinite(v) && v < 0.088))
  lightGaps(trees.slice().reverse(), stand)
  for (const [i, t] of trees.entries()) assert.ok(t.gap.distanceTo(shifts[i]) < 0.00001)
  console.log(location, shifts.length, 'crown offsets, maximum', Math.max(...magnitude).toFixed(4))
}
write('qa/growth.json', JSON.stringify(report, null, 2))
