import test from 'node:test'
import assert from 'node:assert/strict'
import { createTree, createMeshLOD, planTreeLODs } from '../src/index.js'

const bank = { slope: 19, heading: 175, reach: 1.04, exposure: 0.84, branching: 0.62 }
const small = { seed: 137, branches: 8, forks: 5, resolution: 128 }
const config = (species, rootSite = bank) => ({ ...small, species, rootSite })

function key(g, i) {
  const p = g.attributes.position
  return [p.getX(i), p.getY(i), p.getZ(i)].join(',')
}
function supports(g) {
  const keys = new Set()
  const pin = g.attributes.rootPin
  for (let i = 0; i < pin.count; i++) if (pin.getX(i) === 1) keys.add(key(g, i))
  return keys
}

// Both sides of the ring under each bud have to survive. A fork that only
// keeps its own start can still separate from the simplified parent.
function required(g, all) {
  const keys = new Set()
  let offset = 0,
    children = 0
  for (let k = 0; k < g.lodGrids.length; k += 3) {
    const rows = g.lodGrids[k],
      cols = g.lodGrids[k + 1]
    if (g.rigLinks[k] < 0) {
      const locked = all ? Array.from({ length: rows + 1 }, (_, i) => i) : g.rootBuds[k / 3]
      children += locked.length - 2
      for (const row of locked)
        for (const col of [0, cols / 2]) keys.add(key(g, offset + row * (cols + 1) + col))
    }
    offset += (rows + 1) * (cols + 1)
  }
  if (!all) assert.equal(children, g.userData.rootSite.forks + g.userData.rootSite.anchors)
  return keys
}

test('reduced site roots keep both ends and every lateral junction on an unobstructed slope', () => {
  const configs = ['Weeping Willow', 'English Oak', 'Norway Spruce', 'Moreton Bay Fig'].map((s) =>
    config(s),
  )
  for (const species of ['Weeping Willow', 'English Oak', 'Black Alder', 'Sweet Chestnut']) {
    const willow = species === 'Weeping Willow'
    const open = willow || species === 'English Oak'
    const canopy = {
      ...config(species),
      ...(open && { openGrown: true, deadStubs: { amount: 0.32, low: 0.11, high: 0.35, scale: 0.66 } }),
      ...(species !== 'Black Alder' && { matureBark: true }),
      ...(willow ? { shootLOD: true } : { sprayLOD: true }),
    }
    configs.push(canopy, { ...canopy, habit: 'winter' })
  }
  for (const settings of configs) {
    const tree = createTree(settings)
    try {
      const wood = tree.children[0].geometry
      const points = required(wood, false)
      const total = supports(wood).size
      for (const profile of ['game', 'mobile']) {
        const { levels } = planTreeLODs(tree, { profile, count: 3, system: 'none' })
        for (const level of levels) {
          const lod = createMeshLOD(tree, level.factor)
          const bark = lod.children[0].geometry
          const actual = supports(bark)
          assert.equal(
            lod.children.reduce((sum, m) => sum + m.geometry.index.count / 3, 0),
            level.triangles,
          )
          assert.equal(lod.stats.triangles, level.triangles)
          if (level.level === 2) assert.ok(actual.size < total * 0.35)
          for (const k of points) assert.ok(actual.has(k), 'Missing pinned support ' + k)
          lod.dispose()
        }
      }
    } finally {
      tree.dispose()
    }
  }
})

test('props and higher detail keep every station along the root path', () => {
  const rock = {
    kind: 'rock',
    width: 1.34,
    height: 0.75,
    depth: 0.87,
    x: 1.23,
    z: 0.4,
    lift: -0.16,
    seed: 246,
  }
  for (const [rootSite, factor] of [
    [{ ...bank, props: [rock] }, 0.003],
    [bank, 0.25],
  ]) {
    const tree = createTree(config('Weeping Willow', rootSite))
    try {
      const wood = tree.children[0].geometry
      const lod = createMeshLOD(tree, factor)
      const actual = supports(lod.children[0].geometry)
      for (const k of required(wood, true)) assert.ok(actual.has(k))
      lod.dispose()
    } finally {
      tree.dispose()
    }
  }
})
