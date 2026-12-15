import test from 'node:test'
import { Triangle, Vector3 } from 'three'
import assert from 'node:assert/strict'
import {
  createTree,
  createMeshLOD,
  planTreeLODs,
  createTreeRig,
  getLeafTransforms,
  rules,
  ThreeJSTreeGen,
} from '../src/index.js'
import { createForestModel } from '../src/forest/model.js'
import { upgradeTreeToWebGPU } from '../src/webgpu.js'
import { partKey, hydrate, prepare } from '../editor/parts.js'
import { leafDocument } from '../editor/leaf-files.js'
import { gltfGeometry } from '../editor/model-export.js'
import { shootTile, shootAtlas } from '../src/shoot-atlas.js'

const base = { species: 'Weeping Willow', resolution: 128, seed: 137 }
const willow = { ...base, shootLOD: true, branches: 6, forks: 4 }
function checkGeometry(g) {
  const size = g.attributes.position.count
  for (const a of Object.values(g.attributes)) {
    assert.equal(a.count, size)
    assert.ok(a.array.every(Number.isFinite))
  }
  assert.ok(g.index.array.every((i) => i < size))
  assert.ok(!size || g.index.array.includes(size - 1))
}

test('existing recipes and custom organs retain the blade layout', () => {
  assert.deepEqual(rules({ ...base, shootLOD: false }), rules(base))
  assert.deepEqual(rules({ shootLOD: true }), rules({}))
  for (const recipe of [{ shape: 'oak' }, { organ: 'cone' }, { leafSource: 'English Oak' }]) {
    assert.equal(shootAtlas(rules({ ...willow, ...recipe })), false)
  }
  const old = rules({ ...willow, shootLOD: false }),
    active = rules(willow)
  for (const part of ['geometry', 'leaf']) {
    assert.notEqual(partKey(part, old), partKey(part, active))
    assert.equal(partKey(part, active), partKey(part, rules(active)))
  }
  assert.equal(partKey('bark', old), partKey('bark', active))
  const tree = createTree(willow)
  assert.throws(() => tree.rebuildGeometry({ shootLOD: false }), /Material/)
  tree.dispose()
})

test('shoots are budgeted, anchored, deterministic, and share the wind and shadow materials', () => {
  const ref = createTree(base),
    tree = createTree({ ...base, shootLOD: true })
  const [bark, leaf] = tree.children
  assert.deepEqual(tree.stats, ref.stats)
  assert.deepEqual(
    bark.geometry.attributes.position.array,
    ref.children[0].geometry.attributes.position.array,
  )
  const source = leaf.geometry.attributes
  assert.ok(source.uv.array.every((x) => x >= 0 && x <= 0.5))
  let original
  for (const profile of ['game', 'mobile']) {
    const plan = planTreeLODs(tree, { profile, count: 3, system: 'none' })
    const native = planTreeLODs(ref, { profile, count: 3, system: 'none' })
    for (const level of plan.levels) {
      const lod = createMeshLOD(tree, level.factor)
      const mesh = lod.children[1],
        g = mesh.geometry
      assert.equal(lod.stats.triangles, native.levels[level.level].triangles)
      assert.equal(
        lod.stats.triangles,
        lod.children.reduce((a, m) => a + m.geometry.index.count / 3, 0),
      )
      assert.equal(level.triangles, lod.stats.triangles)
      assert.equal(level.leaves, 760)
      assert.equal(mesh.material, leaf.material)
      assert.equal(mesh.customDepthMaterial, leaf.customDepthMaterial)
      assert.equal(mesh.customDistanceMaterial, leaf.customDistanceMaterial)
      const frames = getLeafTransforms(lod)
      assert.equal(frames.length, level.leaves)
      assert.ok(frames.every((f) => f.kind === 'shoot'))
      const ids = frames.map((f) => f.id)
      assert.equal(new Set(ids).size, ids.length)
      original ??= ids
      assert.deepEqual(ids, original)
      const { position, wind, uv } = g.attributes
      assert.ok(wind.normalized)
      let shoots = 0
      for (let i = 0; i < position.count;) {
        const { id, position: origin } = frames[shoots++]
        const [u, v, w, h] = shootTile(id)
        const first = i
        while (i < position.count && wind.getX(i) === 0) i++
        assert.ok(i - first === 2 || i - first === 3)
        for (let k = 0; k < 3; k++) {
          const mid = (position.getComponent(first, k) + position.getComponent(i - 1, k)) * 0.5
          if (i - first === 2) assert.ok(Math.abs(mid - origin[k]) < 1e-5)
          else assert.equal(position.getComponent(first + 1, k), origin[k])
        }
        while (i < position.count && wind.getX(i) > 0) i++
        assert.equal(wind.getX(i - 1), 1)
        for (let j = first; j < i; j++) {
          assert.equal(wind.getY(j), wind.getY(first))
          assert.ok(uv.getX(j) > u && uv.getX(j) < u + w && uv.getY(j) > v && uv.getY(j) < v + h)
        }
      }
      assert.equal(shoots, level.leaves)
      checkGeometry(g)
      checkGeometry(lod.children[0].geometry)
      const exported = gltfGeometry(g)
      assert.ok(exported.attributes.wind.normalized)
      exported.dispose()
      lod.dispose()
    }
  }
  tree.dispose()
  ref.dispose()
})

test('the atlas survives filtered minification and worker hydration without a DOM', () => {
  const recipe = rules(willow)
  const parts = {}
  for (const part of ['geometry', 'leaf']) {
    const { data, buffers } = prepare(part, recipe)
    parts[part] = hydrate(part, recipe, structuredClone(data, { transfer: buffers }))
  }
  const tree = new ThreeJSTreeGen(recipe, parts)
  const direct = createTree(willow)
  const mips = tree.maps.leaf.albedo.mipmaps
  for (let i = 0; i < mips.length; i++) {
    const { width: n, data } = mips[i]
    assert.deepEqual(data, direct.maps.leaf.albedo.mipmaps[i].data)
    if (n < 8) continue
    let visible = 0
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if ((x >= n / 2 || y >= n / 2) && data[4 * (y * n + x) + 3] >= 110) visible++
    const coverage = visible / (n * n * 0.75)
    assert.ok(coverage > 0.11 && coverage < 0.31, 'shoot coverage ' + n + ' ' + coverage)
  }
  const a = createMeshLOD(tree, 0.075),
    b = createMeshLOD(direct, 0.075)
  assert.deepEqual(getLeafTransforms(a), getLeafTransforms(b))
  for (const [name, attr] of Object.entries(a.children[1].geometry.attributes)) {
    assert.deepEqual(attr.array, b.children[1].geometry.attributes[name].array)
  }
  a.dispose()
  b.dispose()
  tree.dispose()
  direct.dispose()
})

test('rig weights, forest meshlets and the WebGPU upgrade preserve the shoot graph', () => {
  const tree = createTree({ ...willow, detail: 'closeup', curveRes: 1.55 })
  const rig = createTreeRig(tree, { profile: 'mobile', maxBones: 24 })
  const doc = leafDocument(tree, { profile: 'mobile', count: 3, system: 'depth' })
  assert.deepEqual(getLeafTransforms(rig), doc.levels[0].leaves)
  for (const m of rig.children.filter((m) => m.isSkinnedMesh)) {
    const { skinWeight: w, skinIndex: index } = m.geometry.attributes
    for (let i = 0; i < w.count; i++) {
      assert.ok(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) < 1e-5)
      assert.ok(index.getX(i) < m.skeleton.bones.length)
    }
  }
  rig.dispose()
  upgradeTreeToWebGPU(tree, { meshlet: true })
  const reduced = createMeshLOD(tree, 0.028)
  assert.deepEqual(getLeafTransforms(reduced), doc.levels[0].leaves)
  checkGeometry(reduced.children[1].geometry)
  reduced.dispose()
  tree.dispose()
  const forest = createForestModel(willow, { detail: 0.028, resolution: 128 })
  assert.ok(forest.children[1].geometry.meshlets)
  assert.equal(getLeafTransforms(forest)[0].kind, 'shoot')
  forest.dispose()
})

test('sparse canopies, changing seasons and bare wood stay finite', () => {
  for (const recipe of [
    { density: 0.1 },
    { growth: { age: 6 } },
    { habit: 'uprooted' },
    { habit: 'storm' },
    { habit: 'winter' },
    { surfaceRoots: 0.82, deadStubs: { amount: 0.32 } },
  ]) {
    const tree = createTree({ ...willow, ...recipe })
    for (const factor of [0.2, 0.075, 0.019, 0.0035, 0.0001]) {
      const group = createMeshLOD(tree, factor)
      for (const m of group.children) checkGeometry(m.geometry)
      assert.equal(getLeafTransforms(group).length, group.stats.leaves)
      if (recipe.habit === 'winter') assert.equal(group.stats.leaves, 0)
      group.dispose()
    }
    tree.dispose()
  }
})

test('dormant willow budgets count the retained supports as wood, including in rigs', () => {
  const tree = createTree({ ...base, shootLOD: true, habit: 'winter' })
  for (const profile of ['game', 'mobile']) {
    const plan = planTreeLODs(tree, { profile, count: 3, system: 'none' })
    const rig = createTreeRig(tree, { profile })
    assert.equal(rig.stats.leaves, 0)
    assert.equal(rig.stats.triangles, plan.levels[0].triangles)
    rig.dispose()
    let last = Infinity
    for (const level of plan.levels) {
      const lod = createMeshLOD(tree, level.factor)
      const [wood, crown] = lod.children
      assert.equal(crown.geometry.index.count, 0)
      assert.equal(lod.stats.leaves, 0)
      checkGeometry(wood.geometry)
      assert.equal(wood.geometry.index.count / 3, level.triangles)
      assert.ok(level.triangles < last)
      last = level.triangles
      const { position: p } = wood.geometry.attributes
      const idx = wood.geometry.index.array
      let ribbons = 0
      for (let i = 0; i < idx.length; i += 6)
        if (idx[i + 2] - idx[i] === 3) {
          const a = idx[i],
            b = idx[i + 1]
          assert.ok(Math.hypot(p.getX(a) - p.getX(b), p.getY(a) - p.getY(b), p.getZ(a) - p.getZ(b)) > 0)
          ribbons++
        }
      assert.ok(ribbons >= tree.recipe.branches * tree.recipe.forks)
      lod.dispose()
    }
    assert.ok(last < 3000)
  }
  tree.dispose()
})

test('only reduced dormant wood needs the optional edge attribute', () => {
  const tree = createTree(willow)
  const bark = tree.children[0]
  assert.equal(bark.material.alphaToCoverage, false)
  tree.rebuildGeometry({ density: 0 })
  assert.equal(bark.material.alphaToCoverage, true)
  assert.equal(bark.geometry.hasAttribute('twigEdge'), false)
  const lod = createMeshLOD(tree, 0.012)
  const geo = lod.children[0].geometry
  assert.equal(geo.attributes.twigEdge.count, geo.attributes.position.count)
  assert.ok(geo.attributes.twigEdge.array.some((x) => x === 1))
  const exported = gltfGeometry(geo)
  assert.ok(!exported.hasAttribute('twigEdge'))
  exported.dispose()
  lod.dispose()
  upgradeTreeToWebGPU(tree, { meshlet: true })
  assert.ok(bark.material.vertexNode && bark.material.opacityNode)
  const low = createMeshLOD(tree, 0.028)
  assert.equal(low.children[0].material, bark.material)
  assert.ok(low.children[0].geometry.hasAttribute('twigEdge'))
  low.dispose()
  tree.rebuildGeometry({ density: 1 })
  assert.equal(bark.material.alphaToCoverage, false)
  tree.dispose()
})

test('closed twig tips still collapse to open strips while broken stubs keep caps', () => {
  const tree = createTree({
    ...willow,
    habit: 'winter',
    tipRadius: 0.033,
    deadStubs: { amount: 0.32 },
    surfaceRoots: 0.8,
  })
  const wood = tree.children[0].geometry
  assert.ok(wood.userData.stubStart > 0 && wood.tipCaps[wood.userData.stubStart])
  const lod = createMeshLOD(tree, 0.003)
  const g = lod.children[0].geometry
  checkGeometry(g)
  assert.ok(g.attributes.twigEdge.array.some((v) => v === 1))
  assert.equal(g.index.count, lod.stats.triangles * 3)
  lod.dispose()
  tree.dispose()
})

test('open willow tips keep real leaves at close range within the same triangle budget', () => {
  const recipe = { ...base, openGrown: true }
  const ordinary = createTree(recipe)
  const tree = createTree({ ...recipe, shootLOD: true })
  let ids
  for (const factor of [0.12, 0.075, 0.028, 0.012]) {
    const ref = createMeshLOD(ordinary, factor)
    const lod = createMeshLOD(tree, factor)
    checkGeometry(lod.children[1].geometry)
    assert.equal(lod.stats.triangles, ref.stats.triangles)
    const frames = getLeafTransforms(lod)
    const shoots = frames.filter((f) => f.kind === 'shoot').map((f) => f.id)
    assert.ok(shoots.length && shoots.every((id) => id >= tree.stats.leaves))
    assert.deepEqual(shoots, (ids ??= shoots))
    assert.equal(new Set(frames.map((f) => f.id)).size, lod.stats.leaves)
    const leaves = frames.filter((f) => f.kind === 'leaf')
    assert.ok(leaves.every((f) => f.id < tree.stats.leaves))
    assert.equal(leaves.length > 0, factor >= 0.075)
    assert.equal(lod.children[1].material, tree.children[1].material)
    ref.dispose()
    lod.dispose()
  }
  ordinary.dispose()
  tree.dispose()
})

test('willow close-up keeps all four blade tiles and seats every petiole on a folded shoot', () => {
  const options = rules({ ...willow, openGrown: true, resolution: 1024, barkResolution: 256 })
  const smaller = rules({ ...options, resolution: 512 })
  assert.notEqual(partKey('geometry', smaller), partKey('geometry', options))
  const tree = createTree(options)
  const source = tree.children[1].geometry
  const islands = new Set()
  for (let i = 0; i < source.attributes.uv.count; i++) {
    const { uv } = source.attributes
    assert.ok(uv.getX(i) > 0 && uv.getX(i) < 0.25)
    islands.add(Math.floor(4 * uv.getY(i)))
  }
  assert.deepEqual([...islands].sort(), [0, 1, 2, 3])
  const lod = createMeshLOD(tree, 0.075)
  const g = lod.children[1].geometry
  const { position, uv, wind } = g.attributes
  const frames = getLeafTransforms(lod)
  const blades = frames.filter((f) => f.kind === 'leaf')
  const shoots = frames.filter((f) => f.kind === 'shoot')
  assert.ok(blades.length && shoots.length)
  const ranges = new Map()
  // Each spray starts at zero flutter weight. Its final row winds at
  // unit leverage. All preceding individual leaves use four vertices.
  let start = 4 * blades.length
  for (const shoot of shoots) {
    const id = shoot.id - tree.stats.leaves
    const [u, v, w, h] = shootTile(id, options)
    assert.equal(h, 1)
    let end = start
    while (end < position.count && wind.getX(end) === 0) end++
    const columns = end - start
    assert.ok(columns === 2 || columns === 3)
    while (end < position.count && wind.getX(end) > 0) end++
    for (let i = start; i < end; i++) {
      assert.ok(uv.getX(i) > u && uv.getX(i) < u + w)
      assert.ok(uv.getY(i) > v && uv.getY(i) < v + h)
    }
    ranges.set(id, { start, end, columns })
    start = end
  }
  assert.equal(start, position.count)
  const a = new Vector3(),
    b = new Vector3(),
    point = new Vector3()
  const triangle = new Triangle()
  for (const [j, blade] of blades.entries()) {
    const first = 4 * j
    a.fromBufferAttribute(position, first)
    b.fromBufferAttribute(position, first + 1)
    const seat = a.lerp(b, 0.5)
    assert.ok(seat.distanceTo(point.fromArray(blade.position)) < 2e-6)
    const { start, end, columns } = ranges.get(source.rigLinks[2 * blade.id])
    assert.equal(wind.getY(first), wind.getY(start))
    assert.equal(wind.getZ(first), wind.getZ(start))
    let error = Infinity
    function measure(i, k, l) {
      triangle.a.fromBufferAttribute(position, i)
      triangle.b.fromBufferAttribute(position, k)
      triangle.c.fromBufferAttribute(position, l)
      triangle.closestPointToPoint(seat, point)
      error = Math.min(error, point.distanceTo(seat))
    }
    for (let i = start; i < end - columns; i++) {
      if ((i - start) % columns === columns - 1) continue
      measure(i, i + 1, i + columns + 1)
      measure(i, i + columns + 1, i + columns)
    }
    assert.ok(error < 2e-6, 'Detached willow leaf ' + blade.id)
  }
  lod.dispose()
  tree.dispose()
})
