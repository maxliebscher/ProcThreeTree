import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { createTree, createMeshLOD, createTreeRig, rules } from '../src/index.js'
import { partKey } from '../editor/parts.js'

const options = {
  resolution: 128,
  seed: 137,
  openGrown: true,
  surfaceRoots: 0.84,
  deadStubs: { amount: 0.32, low: 0.11, high: 0.35, scale: 0.66 },
}

function check(mesh) {
  const g = mesh.geometry
  const size = g.attributes.position.count
  for (const a of Object.values(g.attributes)) {
    assert.equal(a.count, size)
    assert.ok(a.array.every(Number.isFinite))
  }
  assert.ok(g.index.array.every((i) => i < size))
}

test('open crowns keep custom trunks, growth, pollards and other species intact', () => {
  const base = { ...options, species: 'English Oak' }
  const old = rules({ ...base, openGrown: false })
  const next = rules(base)
  assert.ok(!('openGrown' in old))
  assert.equal(next.openGrown, true)
  assert.notEqual(partKey('geometry', old), partKey('geometry', next))
  for (const part of ['leaf', 'bark']) assert.equal(partKey(part, old), partKey(part, next))
  for (const patch of [
    { species: 'Silver Birch' },
    { habit: 'pollarded' },
    { growth: { age: 12 } },
    { habit: 'uprooted' },
  ]) {
    const a = createTree({ ...base, ...patch })
    const b = createTree({ ...base, ...patch, openGrown: false })
    assert.deepEqual(
      a.children[0].geometry.attributes.position.array,
      b.children[0].geometry.attributes.position.array,
    )
    a.dispose()
    b.dispose()
  }
})

for (const species of ['English Oak', 'Weeping Willow']) {
  test(species + ' splits scaffolds, retains joints in winter and binds healed wood to its stem', () => {
    const p = { ...options, species, shootLOD: true }
    const tree = createTree(p)
    const bare = createTree({ ...p, habit: 'winter' })
    const wood = tree.children[0].geometry
    const { lodGrids: grid, rigLinks: links, userData, tipCaps, attributes } = wood
    const winter = bare.children[0].geometry
    assert.deepEqual(links, winter.rigLinks)
    assert.deepEqual(grid, winter.lodGrids)
    const start = userData.scarStart
    assert.equal(grid.length / 3 - start, 4)
    const point = (index) => new Vector3().fromBufferAttribute(attributes.position, index)
    let offset = 0,
      split = 0,
      primary = 0
    const referenced = new Set(wood.index.array)
    for (let i = 0; i < grid.length; i += 3) {
      const rows = grid[i],
        cols = grid[i + 1],
        level = grid[i + 2],
        parent = links[i]
      const id = i / 3
      if (i) assert.ok(parent < id)
      if (level === 1 && parent >= 0 && id < start) {
        primary++
        if (parent) {
          split++
          assert.equal(grid[3 * parent + 2], 1)
          assert.equal(links[3 * parent], 0)
          assert.ok(links[i + 1] > 0.1 && links[i + 1] < 0.6)
        }
        assert.ok(
          point(offset).distanceTo(
            new Vector3().fromBufferAttribute(winter.attributes.position, offset),
          ) < 1e-5,
        )
      }
      if (id >= start) {
        assert.equal(parent, 0)
        assert.ok(tipCaps[id])
        for (let row = 0; row <= rows; row++) {
          const index = offset + row * (cols + 1)
          assert.ok(point(index).distanceTo(point(index + cols)) < 0.00001)
          for (let j = 0; j <= cols; j++) assert.ok(referenced.has(index + j))
        }
      }
      offset += (rows + 1) * (cols + 1)
    }
    assert.equal(primary, tree.recipe.branches)
    assert.ok(split / primary > 0.32 && split / primary < 0.7)
    assert.equal(offset, attributes.position.count)
    const clean = createTree({ ...p, deadStubs: null })
    assert.deepEqual(
      clean.children[1].geometry.attributes.position.array,
      tree.children[1].geometry.attributes.position.array,
    )
    for (const factor of [0.12, 0.075, 0.019, 0.0035]) {
      const a = createMeshLOD(tree, factor),
        b = createMeshLOD(clean, factor),
        c = createMeshLOD(bare, factor)
      for (const model of [a, b, c]) {
        for (const mesh of model.children) check(mesh)
        assert.equal(
          model.stats.triangles,
          model.children.reduce((sum, m) => sum + m.geometry.index.count / 3, 0),
        )
      }
      if (factor < 0.12) assert.equal(a.stats.triangles, b.stats.triangles)
      else assert.ok(a.stats.triangles > b.stats.triangles)
      for (const model of [a, b, c]) model.dispose()
    }
    const rig = createTreeRig(tree, { profile: 'game', maxBones: 32 })
    for (const child of rig.children) if (child.isSkinnedMesh) check(child)
    for (const model of [rig, clean, bare, tree]) model.dispose()
  })
}
