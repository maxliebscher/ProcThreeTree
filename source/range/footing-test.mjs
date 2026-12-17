import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { ShaderLib } from 'three'
import { createTree } from '../src/tree.js'
import { layoutFor, sites, treeSpecies } from '../world/layout.js'
import { seatTrees } from '../world/terrain.js'
import { standRecipe } from './specimens.js'
import { createFooting } from './footing.js'

const { abs, min, max } = Math
function trace(foot, entries) {
  const g = foot.group.children[0].geometry
  const windows = entries.map((_, i) =>
    Array.from({ length: 6 }, (_, k) => entries[(i + k) % entries.length]),
  )
  const fixed = windows[6],
    reversed = fixed.slice().reverse()
  foot.update(fixed, true)
  const before = foot.stats.uploads
  for (let i = 0; i < 20; i++) foot.update(i % 2 ? fixed : reversed, true)
  assert.equal(foot.stats.uploads, before, 'Sorting must not rewrite a resident mesh')
  const version = g.attributes.position.version
  const values = foot.group.children[0].material
  const shader = { vertexShader: ShaderLib.standard.vertexShader, uniforms: {} }
  values.onBeforeCompile(shader)
  assert.ok(shader.vertexShader.includes('#include <worldpos_vertex>'))
  assert.ok(shader.vertexShader.includes('rootWeights[int(rootSlot)]'))
  const weights = shader.uniforms.rootWeights.value
  for (const entry of fixed) entry.weight = 0.5
  foot.update(fixed, true)
  assert.equal(g.attributes.position.version, version)
  assert.ok(weights.every((w) => w === 0.5))
  for (const entry of fixed) entry.weight = 1
  const dynamic = Object.entries(g.attributes)
    .filter(([name]) => name !== 'rootSlot')
    .map(([, a]) => a)
  for (const a of dynamic) a.clearUpdateRanges()
  const subset = fixed.slice(),
    n = foot.stats.verticesPerTree
  subset[2] = entries[39]
  foot.update(subset, true)
  for (const a of dynamic) {
    const span = n * a.itemSize
    assert.deepEqual(a.updateRanges, [{ start: 2 * span, count: span }])
  }
  // Two substitutions without a render must preserve both pending writes.
  subset[5] = entries[40]
  foot.update(subset, true)
  for (const a of dynamic) {
    const span = n * a.itemSize
    assert.deepEqual(a.updateRanges, [{ start: 2 * span, count: 4 * span }])
  }
  const results = {}
  for (const [name, advance] of [
    ['fade', 0],
    ['changeOne', 1],
    ['changeSix', 6],
  ]) {
    const times = []
    let cursor = 0
    const frames = 1200
    for (let i = -96; i < frames; i++) {
      const window = windows[cursor]
      cursor = (cursor + advance) % windows.length
      window[0].weight = 0.5 + 0.4 * Math.sin(i * 0.012)
      // Simulate the renderer consuming the previous range outside the CPU measurement.
      for (const a of dynamic) a.clearUpdateRanges()
      const begin = performance.now()
      foot.update(window, true)
      if (i >= 0) times.push(1000 * (performance.now() - begin))
    }
    times.sort((a, b) => a - b)
    results[name] = { median: +times[frames * 0.5].toFixed(2), p95: +times[frames * 0.95].toFixed(2) }
  }
  foot.update(fixed, false)
  assert.ok(!foot.group.visible && foot.stats.triangles === 0 && g.drawRange.count === 0)
  foot.update([], true)
  assert.equal(foot.stats.calls, 0)
  return results
}

function check(layout, stand, quality) {
  seatTrees(layout, stand)
  const { surface, trees } = layout
  const entries = trees.map((plant, id) => ({
    id,
    plant,
    type: treeSpecies.indexOf(plant.species),
    weight: 1,
  }))
  const started = performance.now()
  const foot = createFooting({ layout, stand, quality })
  const startup = performance.now() - started
  const { stats, group } = foot
  assert.equal(group.children.length, 1)
  assert.equal(stats.trees, 431)
  const mesh = group.children[0],
    g = mesh.geometry
  const attr = g.attributes
  const p = attr.position,
    n = attr.normal
  const balanced = quality === 'balanced'
  const runs = Array.from({ length: balanced ? 12 : 14 }, (_, k) =>
    k < 9 ? [balanced ? 10 : 13, balanced ? 5 : 7] : [balanced ? 6 : 8, 5],
  )
  const vertices = stats.verticesPerTree
  let rings = 0,
    contacts = 0,
    tips = 0,
    visible = 0,
    highest = -Infinity,
    hide = -Infinity
  let steepest = -Infinity,
    folds = 0,
    degenerate = 0,
    lengthError = 0,
    minArea = Infinity,
    top = -Infinity
  let nativeRings = 0,
    nativeGap = 0,
    uncovered = 0,
    under = 0
  let exposed = 0,
    openEdge = -Infinity,
    hiddenFace = -Infinity,
    visibleSeam = 0
  const plots = new Uint32Array(4)
  for (const entry of entries) {
    const { id, plant, type } = entry
    plots[type]++
    foot.update([entry], true)
    assert.equal(stats.active, 1)
    assert.equal(stats.triangles, stats.trianglesPerTree)
    const r = stand[type].parameters.radius * plant.w
    let index = 0,
      peak = -Infinity
    for (const [axis, [rows, cols]] of runs.entries()) {
      if (axis < 9) {
        const d = Math.hypot(
          p.getX(index + (cols >> 1)) - plant.x,
          p.getZ(index + (cols >> 1)) - plant.z,
        )
        assert.ok(d < r * 1.12, 'Root should start inside the stem')
      }
      for (let j = 0; j < rows; j++) {
        let lo = Infinity,
          hi = -Infinity
        for (let i = 0; i < cols; i++, index++) {
          const x = p.getX(index),
            z = p.getZ(index),
            h = p.getY(index) - surface(x, z)
          const u = 2 * attr.uv.getX(index) - (type % 2),
            v = 2 * attr.uv.getY(index) - (type >> 1)
          assert.ok(
            u > 0.02 && u < 0.98 && v > 0.02 && v < 0.98,
            'UVs must stay inside the species tile',
          )
          const length = n.getX(index) ** 2 + n.getY(index) ** 2 + n.getZ(index) ** 2
          lengthError = max(lengthError, abs(length - 1))
          lo = min(lo, h)
          hi = max(hi, h)
          hide = max(hide, h - 2 * attr.rootRise.getX(index))
          if (!i || i === cols - 1) assert.ok(h < -0.004, 'No exposed cut shell edge')
          if (j && (!i || i === cols - 1)) {
            const other = index - cols
            for (let s = 1; s < 8; s++) {
              const a = s / 8,
                b = 1 - a
              const gap =
                a * p.getY(index) +
                b * p.getY(other) -
                surface(a * x + b * p.getX(other), a * z + b * p.getZ(other))
              openEdge = max(openEdge, gap)
              if (gap > 0) exposed++
            }
          }
          if (i && j && h > 0 && attr.uv.getY(index) === attr.uv.getY(index - cols)) visibleSeam++
        }
        rings++
        if (lo < 0) contacts++
        if (hi > 0.003) visible++
        if (j === rows - 1) {
          highest = max(highest, hi)
          tips++
        }
        if (axis >= 9 && j === 0) assert.ok(hi < 0, 'No exposed cut at a fork')
        peak = max(peak, hi)
      }
    }
    top = max(top, peak)
    assert.ok(peak > 0.005)
    assert.equal(index, vertices)
    const idx = g.index
    for (let k = 0; k < g.drawRange.count; k += 3) {
      const a = idx.getX(k),
        b = idx.getX(k + 1),
        c = idx.getX(k + 2)
      const dx = p.getX(b) - p.getX(a),
        dz = p.getZ(b) - p.getZ(a)
      const ex = p.getX(c) - p.getX(a),
        ez = p.getZ(c) - p.getZ(a)
      const area = dz * ex - dx * ez
      const x = (p.getX(a) + p.getX(b) + p.getX(c)) / 3,
        z = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3
      const y = (p.getY(a) + p.getY(b) + p.getY(c)) / 3
      const fall = (2 * (attr.rootRise.getX(a) + attr.rootRise.getX(b) + attr.rootRise.getX(c))) / 3
      hiddenFace = max(hiddenFace, y - fall - surface(x, z))
      if (area < 0) folds++
      if (abs(area) < 1e-12) degenerate++
      minArea = min(minArea, area)
    }
    steepest = max(steepest, surface(plant.x, plant.z) - plant.y)
    const original = stand[type].children[0].geometry
    const source = original.attributes.position,
      grid = original.lodGrids
    const ca = Math.cos(plant.angle) * plant.w,
      sa = Math.sin(plant.angle) * plant.w
    let offset = 0
    for (let k = 0; k < grid.length; k += 3) {
      const steps = grid[k],
        sides = grid[k + 1]
      if (k && original.rigLinks[k] >= 0) break
      for (let j = 0; j <= (k ? steps : 0); j++) {
        let low = Infinity,
          high = -Infinity
        for (let i = 0; i < sides; i++) {
          const t = offset + j * (sides + 1) + i
          const x = plant.x + ca * source.getX(t) + sa * source.getZ(t)
          const z = plant.z + ca * source.getZ(t) - sa * source.getX(t)
          const h = source.getY(t) * plant.h + plant.y - surface(x, z)
          low = min(low, h)
          high = max(high, h)
        }
        if (!k) assert.ok(high < 0, 'Trunk ring must stay underground')
        else {
          if (j === steps) assert.ok(high < 0, 'Original anchor tips must be covered')
          nativeGap = max(nativeGap, low)
          nativeRings++
          if (low > 0.001) uncovered++
          if (high < 0) under++
        }
      }
      offset += (steps + 1) * (sides + 1)
    }
  }
  const transitions = trace(foot, entries)
  console.log({
    site: layout.site.label,
    quality,
    startupMS: +startup.toFixed(2),
    plots: [...plots],
    rings,
    contacts,
    tips,
    highest,
    hide,
    top,
    visible,
    lengthError,
    folds,
    degenerate,
    minArea,
    steepest,
    nativeRings,
    nativeGap,
    uncovered,
    under,
    trianglesPerTree: stats.trianglesPerTree,
    openEdge,
    exposed,
    hiddenFace,
    visibleSeam,
    cacheBytes: stats.cacheBytes,
    poolBytes: stats.poolBytes,
    atlasBytes: stats.atlasBytes,
    updateMicroseconds: transitions,
  })
  assert.equal(rings, contacts)
  assert.ok(highest < -0.01 && hide < -0.012)
  assert.ok(lengthError < 0.0001)
  assert.equal(degenerate, 0)
  assert.equal(folds, 0)
  assert.equal(visibleSeam, 0)
  assert.equal(exposed, 0)
  assert.ok(hiddenFace < 0)
  assert.equal(uncovered, 0)
  let releases = 0
  const material = mesh.material
  for (const object of [g, material, material.map, material.normalMap, material.aoMap]) {
    object.addEventListener('dispose', () => releases++)
  }
  foot.dispose()
  foot.dispose()
  assert.equal(releases, 5)
  assert.equal(foot.group.children.length, 0)
}

for (const quality of ['high', 'balanced']) {
  const stand = treeSpecies.map((_, i) => createTree(standRecipe(i, quality)))
  for (const key of Object.keys(sites)) check(layoutFor(key), stand, quality)
  for (const tree of stand) tree.dispose()
}
