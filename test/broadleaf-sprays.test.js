import test from 'node:test'
import assert from 'node:assert/strict'
import {
  rules,
  createTree,
  createMeshLOD,
  getLeafTransforms,
  planTreeLODs,
  createTreeRig,
  ThreeJSTreeGen,
} from '../src/index.js'
import { prepare, hydrate, partKey } from '../editor/parts.js'
import { sprayAtlas, sprayTile } from '../src/broadleaf-sprays.js'
import { createForestModel } from '../src/forest/model.js'
import { upgradeTreeToWebGPU } from '../src/webgpu.js'

const base = { species: 'English Oak', seed: 413, resolution: 128, forks: 4, branches: 7 }
const recipe = { ...base, sprayLOD: true }

function check(model) {
  let triangles = 0
  for (const { geometry: g } of model.children.filter((m) => m.isMesh)) {
    const n = g.attributes.position.count
    for (const attr of Object.values(g.attributes)) {
      assert.equal(attr.count, n)
      assert.ok(attr.array.every(Number.isFinite))
    }
    assert.ok(g.index.array.every((i) => i < n))
    if (n) assert.ok(g.index.array.includes(n - 1))
    triangles += g.index.count / 3
  }
  if (model.stats) {
    assert.equal(model.stats.triangles, triangles)
    const frames = getLeafTransforms(model)
    assert.equal(frames.length, model.stats.leaves)
    assert.equal(new Set(frames.map((f) => f.id)).size, frames.length)
  }
}

test('sprays are opt-in and material cache keys follow all inputs', () => {
  assert.deepEqual(rules({ ...base, sprayLOD: false }), rules(base))
  assert.equal(rules({ species: 'Scots Pine', sprayLOD: true }).sprayLOD, undefined)
  for (const patch of [
    { habit: 'pollarded' },
    { shape: 'lance' },
    { organ: 'cone' },
    { leafSource: 'Field Maple' },
  ])
    assert.equal(sprayAtlas(rules({ ...recipe, ...patch })), false)
  const p = rules(recipe)
  for (const part of ['geometry', 'leaf']) assert.notEqual(partKey(part, p), partKey(part, rules(base)))
  assert.equal(partKey('bark', p), partKey('bark', rules(base)))
  assert.notEqual(partKey('leaf', p), partKey('leaf', { ...p, arrangement: 'opposite' }))
  const tree = createTree(recipe)
  assert.throws(() => tree.rebuildGeometry({ sprayLOD: false }), /Material/)
  assert.throws(() => tree.rebuildGeometry({ arrangement: 'opposite' }), /Material/)
  tree.dispose()
})

test('baked spray islands, buds, IDs and the traditional triangle budget survive each LOD', () => {
  for (const [species, seed] of [
    ['English Oak', 413],
    ['Field Maple', 86061],
    ['Black Alder', 16227],
    ['Sweet Chestnut', 6938],
    ['Silver Birch', 6132],
    ['European Hornbeam', 3126],
    ['European Beech', 316],
    ['Small-leaved Lime', 472],
  ]) {
    const p = { ...base, species, seed }
    const ref = createTree(p),
      tree = createTree({ ...p, sprayLOD: true })
    assert.equal(sprayAtlas(tree.recipe), true)
    assert.deepEqual(tree.stats, ref.stats)
    const leaf = tree.children[1].geometry
    assert.deepEqual(leaf.attributes.position.array, ref.children[1].geometry.attributes.position.array)
    assert.ok(leaf.attributes.uv.array.every((x) => x >= 0 && x <= 0.5))
    const { data, width: n } = tree.maps.leaf.albedo.image
    for (let tile = 0; tile < 12; tile++) {
      const [u, v, w, h] = sprayTile(tile)
      let count = 0
      for (let y = v * n; y < (v + h) * n; y++)
        for (let x = u * n; x < (u + w) * n; x++) if (data[(y * n + x) * 4 + 3] > 109) count++
      assert.ok(count > 0.09 * w * h * n * n && count < 0.72 * w * h * n * n)
    }
    for (const profile of ['game', 'mobile']) {
      const plan = planTreeLODs(tree, { profile, count: 3, system: 'none' })
      const original = planTreeLODs(ref, { profile, count: 3, system: 'none' })
      for (const [index, level] of plan.levels.entries()) {
        const model = createMeshLOD(tree, level.factor)
        check(model)
        assert.equal(level.triangles, original.levels[index].triangles)
        assert.equal(model.stats.triangles, level.triangles)
        const frames = getLeafTransforms(model)
        assert.ok(frames.some((f) => f.kind === 'shoot'))
        if (level.factor === 0.12) assert.ok(frames.some((f) => f.kind === 'leaf'))
        for (const frame of frames) {
          if (frame.kind === 'leaf') continue
          const id = frame.id - tree.stats.leaves
          assert.equal(tree.children[0].geometry.lodGrids[3 * id + 2], 3)
        }
        model.dispose()
      }
    }
    ref.dispose()
    tree.dispose()
  }
})

test('spray geometry survives worker transfer, skeletons and the forest WebGPU path', () => {
  const p = rules({ ...recipe, openGrown: true, detail: 'closeup' })
  const direct = createTree(p),
    parts = {}
  for (const part of ['geometry', 'leaf']) {
    const { data, buffers } = prepare(part, p)
    parts[part] = hydrate(part, p, structuredClone(data, { transfer: buffers }))
  }
  const transfer = new ThreeJSTreeGen(p, parts)
  const a = createMeshLOD(direct, 0.075),
    b = createMeshLOD(transfer, 0.075)
  check(a)
  check(b)
  assert.deepEqual(getLeafTransforms(a), getLeafTransforms(b))
  assert.deepEqual(
    a.children[1].geometry.attributes.position.array,
    b.children[1].geometry.attributes.position.array,
  )
  const rig = createTreeRig(transfer, { profile: 'game', maxBones: 24 })
  for (const mesh of rig.children.filter((x) => x.isSkinnedMesh)) {
    const weights = mesh.geometry.attributes.skinWeight
    for (let i = 0; i < weights.count; i++)
      assert.ok(
        Math.abs(1 - weights.getX(i) - weights.getY(i) - weights.getZ(i) - weights.getW(i)) < 1e-5,
      )
  }
  upgradeTreeToWebGPU(direct, { meshlet: true })
  const c = createMeshLOD(direct, 0.075)
  assert.deepEqual(getLeafTransforms(a), getLeafTransforms(c))
  const forest = createForestModel(p, { detail: 0.019, resolution: 128 })
  assert.ok(forest.children[1].geometry.meshlets)
  assert.ok(getLeafTransforms(forest).some((f) => f.kind === 'shoot'))
  for (const model of [a, b, c, forest, rig, direct, transfer]) model.dispose()
})

test('sparse and dormant trees have valid draw ranges', () => {
  for (const change of [
    { density: 0.1 },
    { habit: 'winter' },
    { growth: { age: 3 } },
    { density: 0.3, leafOpacity: 65 },
  ]) {
    const tree = createTree({ ...recipe, ...change })
    const lod = createMeshLOD(tree, 0.0035)
    check(lod)
    lod.dispose()
    tree.dispose()
  }
})

test('winter fans retain attachment ribbons and count only the wood they draw', () => {
  for (const [species, seed] of [
    ['Silver Birch', 6132],
    ['English Oak', 413],
    ['Field Maple', 86061],
  ]) {
    const tree = createTree({
      species,
      seed,
      resolution: 128,
      sprayLOD: true,
      habit: 'winter',
      openGrown: true,
    })
    assert.ok(tree.children[0].material.alphaToCoverage)
    assert.ok(!tree.children[0].geometry.attributes.twigEdge)
    const old = createTree({ ...tree.recipe, sprayLOD: false })
    for (const profile of ['game', 'mobile']) {
      const plan = planTreeLODs(tree, { profile, count: 3, system: 'none' })
      let last = Infinity
      for (const level of plan.levels) {
        const lod = createMeshLOD(tree, level.factor)
        check(lod)
        assert.equal(lod.stats.leaves, 0)
        assert.equal(lod.stats.triangles, level.triangles)
        assert.ok(level.triangles < last)
        last = level.triangles
        const { twigEdge: e } = lod.children[0].geometry.attributes
        let pairs = 0
        for (let i = 0; i < e.count; i++) {
          if (!e.getW(i)) continue
          assert.equal(e.getW(i), -1)
          assert.equal(e.getW(i + 1), 1)
          for (let k = 0; k < 3; k++)
            assert.ok(Math.abs(e.getComponent(i, k) + e.getComponent(i + 1, k)) < 1e-6)
          i++
          pairs++
        }
        assert.ok(pairs > tree.recipe.forks * tree.recipe.branches)
        lod.dispose()
      }
      assert.ok(last < 5700)
    }
    const legacy = createMeshLOD(old, 0.012)
    assert.ok(!legacy.children[0].geometry.hasAttribute('twigEdge'))
    legacy.dispose()
    old.dispose()
    tree.dispose()
  }
})
