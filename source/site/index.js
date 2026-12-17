import * as T from 'three'
import { substrate } from './wood.js'
import { growthTexture } from './culture.js'
import { padTexture } from './pads.js'
import { floorField } from './floor-field.js'
import { Batch } from './mesh.js'
import { laterals } from './laterals.js'
import { scars } from './scars.js'
import { tufts, litter } from './litter.js'
import { attachment, finishBark } from './surface.js'

const V = T.Vector3
const passes = ['material', 'customDepthMaterial', 'customDistanceMaterial']
const debugModes = ['off', 'moisture', 'moss', 'roots']
function unit(value, name) {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw RangeError('Expected ' + name + ' between zero and one')
  return value
}
function frame(site, wounds) {
  const first = wounds.find((w) => !w.wound) ?? wounds[0]
  const { s, ground } = site
  const p = first?.focus ?? new V(-0.21 * s, 1.27 * s, 0.31 * s)
  const n = first?.aim ?? new V(-0.61, 0, 0.79)
  const side = first?.across ?? new V(0.79, 0, 0.61)
  const pos = p
    .clone()
    .addScaledVector(n, 1.08 * s)
    .addScaledVector(side, -0.44 * s)
  pos.y += 0.42 * s
  const bark = [[-1.42 * s, 1.22 * s, 1.93 * s], [0.08 * s, 0.87 * s, 0.07 * s], 54]
  const roots = [
    [-1.62 * s, ground(-1.62 * s, 2.54 * s) + 0.76 * s, 2.54 * s],
    [-0.21 * s, 0.31 * s, 0.49 * s],
    52,
  ]
  const scar = [pos.toArray(), p.toArray(), 40]
  return { bark, roots, scar }
}

function cloneMaterial(m) {
  const clone = m.clone()
  clone.onBeforeCompile = m.onBeforeCompile
  clone.customProgramCacheKey = m.customProgramCacheKey
  return clone
}

// Stock mesh reductions keep a subset of the source wood coordinates. Carry
// exactly the same terrain and climate across that subset, including seam and
// duplicate tip normals. No second direction search is needed at run time.
function correspondence(full) {
  const attrs = full.attributes
  const key = (a, i) => a.getX(i) + ',' + a.getY(i) + ',' + a.getZ(i)
  const formAt = (i) => {
    const form = attrs.siteForm
    return form.getX(i) || form.getY(i) || form.getZ(i) || form.getW(i)
  }
  let slots
  return (mesh) => {
    const original = mesh.geometry
    const sourceIndex = original.getAttribute('sourceIndex')
    if (!sourceIndex && !slots) {
      slots = new Map()
      for (let i = 0; i < attrs.position.count; i++) {
        if (formAt(i)) slots.set(key(attrs.position, i), i)
      }
    }
    const geometry = new T.BufferGeometry()
    geometry.setIndex(original.index)
    geometry.setDrawRange(original.drawRange.start, original.drawRange.count)
    for (const [k, a] of Object.entries(original.attributes)) {
      geometry.setAttribute(k, a)
    }
    for (const group of original.groups) geometry.addGroup(group.start, group.count, group.materialIndex)
    geometry.name = original.name
    geometry.userData = { ...original.userData }
    const p = original.attributes.position,
      form = new Float32Array(p.count * 4),
      normal = new Int16Array(p.count * 3)
    let transferred = 0,
      bound = 0
    for (let i = 0; i < p.count; i++) {
      const slot = sourceIndex ? sourceIndex.getX(i) : slots.get(key(p, i))
      if (slot === undefined || !formAt(slot)) continue
      form.set(attrs.siteForm.array.subarray(slot * 4, slot * 4 + 4), i * 4)
      normal.set(attrs.siteNormal.array.subarray(slot * 3, slot * 3 + 3), i * 3)
      transferred++
      bound = Math.max(bound, Math.abs(form[i * 4]))
    }
    geometry.setAttribute('siteForm', new T.BufferAttribute(form, 4))
    geometry.setAttribute('siteNormal', new T.BufferAttribute(normal, 3, true))
    geometry.computeBoundingSphere()
    geometry.boundingSphere.radius += bound
    return { geometry, transferred }
  }
}

/**
 * Attach the optional age and site treatment to a source oak. Pass a separate
 * near mesh to preserve a side-by-side reference. All positions, including
 * ground(x,z), are in tree-local metres. Build once per tree, before any
 * interaction or distance shader decoration. Add group beside the wood.
 */
export function createSite(
  tree,
  {
    wood,
    maps = {},
    ground = () => 0,
    seed = tree.recipe.seed,
    moisture = 0.65,
    age = 0.84,
    exposure = 0.55,
    aspect = 126,
    enabled = true,
    scan = 0.79,
  } = {},
) {
  if (!wood?.isMesh || wood === tree.children[0])
    throw TypeError('Expected a separate wood mesh for the site')
  if (!Number.isSafeInteger(seed) || !Number.isFinite(aspect)) throw RangeError('Invalid site seed or aspect')
  for (const [name, value] of Object.entries({ moisture, age, exposure, scan })) unit(value, name)
  if (typeof ground !== 'function' || !Number.isFinite(ground(0, 0)))
    throw TypeError('Invalid site ground sampler')
  const site = substrate(tree, { wood, ground, seed, moisture, age, exposure, aspect })
  const group = new T.Group()
  group.name = 'Oak site'
  const culture = growthTexture(),
    pads = padTexture(),
    offset = ((seed * 13) % 109) / 109
  const state = {
    active: { value: +!!enabled },
    scan: { value: scan },
    debug: { value: 0 },
    coverage: { value: 8 },
    offset: { value: offset },
    texture: { value: culture },
    pads: { value: pads },
  }
  const field = floorField(site)
  const axes = new Batch(true),
    pieces = new Batch()
  const breaks = scars(site, axes, pieces)
  axes.band(0.115)
  pieces.band(0.115)
  const lateral = laterals(site, axes, field)
  axes.anchor(ground, 0.296)
  axes.band(0.296)
  field.bake()
  const floor = litter(site, pieces, field)
  pieces.anchor(ground, 0.451)
  pieces.band(0.451)
  const moss = tufts(site, pieces, offset)
  pieces.band(0.81)
  field.clearQueries()
  const ecology = axes.index.length ? attachment(axes.build(site), tree.children[0], true, state, maps) : null
  const debris = pieces.index.length
    ? attachment(pieces.build(site), tree.children[0], false, state, maps)
    : null
  if (ecology) {
    ecology.geometry.scarCharts = breaks.map((w) => w.chart)
    ecology.name = 'Scar collars and lateral roots'
    group.add(ecology)
  }
  if (debris) {
    debris.name = 'Torn wood, moss and litter'
    group.add(debris)
  }
  const prepared = new Map(),
    decorated = new WeakSet()
  const project = correspondence(site.geometry)
  let disposed = false
  function install(mesh, geometry, transferred) {
    const original = mesh.geometry,
      owned = []
    // Separate shared source materials before decorating them. A reduced
    // object may already share the patched near material.
    for (const pass of passes) {
      const originalMaterial = mesh[pass]
      const material = originalMaterial ?? tree.children[0][pass]
      if (!material || decorated.has(material)) continue
      if (material === tree.children[0][pass]) {
        mesh[pass] = cloneMaterial(material)
        owned.push([pass, originalMaterial, mesh[pass]])
      }
    }
    const pending = Object.fromEntries(
      passes.map((key) => [key, mesh[key] && !decorated.has(mesh[key]) ? mesh[key] : null]),
    )
    const undo = finishBark(pending, state, maps)
    for (const material of Object.values(pending)) if (material) decorated.add(material)
    mesh.geometry = geometry
    const info = { transferred, vertices: geometry.attributes.position.count }
    prepared.set(mesh, {
      info,
      free() {
        undo()
        if (mesh.geometry === geometry) mesh.geometry = original
        geometry.dispose()
        for (const [key, source, copy] of owned) {
          if (mesh[key] === copy) mesh[key] = source
          copy.dispose()
        }
      },
    })
    return info
  }
  install(wood, site.geometry, site.geometry.attributes.position.count)
  const bytes = (g) =>
    g.index.array.byteLength +
    [...new Set(Object.values(g.attributes))].reduce((sum, a) => sum + a.array.byteLength, 0)
  const stats = {
    seed,
    age,
    moisture,
    exposure,
    aspect,
    roots: site.stats,
    lateral,
    scars: breaks.map((w) => ({
      type: w.wound ? 'healed' : 'snag',
      basis: w.base.toArray(),
      radius: w.radius,
      misses: w.misses,
    })),
    floor,
    moss,
    triangles: (axes.index.length + pieces.index.length) / 3,
    parts: group.children.length,
    meshBytes:
      group.children.reduce((sum, m) => sum + bytes(m.geometry), 0) +
      site.geometry.attributes.siteForm.array.byteLength +
      site.geometry.attributes.siteNormal.array.byteLength,
    contactBytes: field.bytes,
    textureBytes: culture.image.data.byteLength + pads.image.data.byteLength,
  }
  const status = { coverage: 8, triangles: 0, calls: 0 }
  function setCoverage(value) {
    if (!(value >= 0)) throw RangeError('Invalid projected height')
    if (value === status.coverage) return status
    state.coverage.value = status.coverage = Math.min(value, 8)
    status.triangles = status.calls = 0
    const active = !!state.active.value
    for (const mesh of group.children) {
      const shape = mesh.geometry
      let count = 0
      if (active)
        for (const slot of shape.userData.siteBands) {
          if (value <= slot.start) break
          count = slot.count
        }
      mesh.visible = count > 0
      if (count !== shape.drawRange.count) shape.setDrawRange(0, count)
      status.triangles += count / 3
      if (count) status.calls++
    }
    group.visible = status.calls > 0
    return status
  }
  function setEnabled(flag) {
    state.active.value = +!!flag
    const prior = state.coverage.value
    status.coverage = -1
    setCoverage(prior)
  }
  setEnabled(enabled)
  return {
    group,
    stats,
    shots: frame(site, breaks),
    // Export fits every reduced chart against the same full-resolution stem.
    fullWood: wood.geometry,
    clearance: field.clearance,
    occlusion: field.occlusion,
    setEnabled,
    setCoverage,
    status,
    setDebug(name = 'off') {
      const id = debugModes.indexOf(name)
      if (id < 0) throw RangeError('Invalid site diagnostic')
      state.debug.value = id
    },
    setScan(weight) {
      state.scan.value = unit(weight, 'scan')
    },
    prepareReduced(mesh) {
      if (disposed) throw Error('This oak site has been disposed')
      if (prepared.has(mesh)) return prepared.get(mesh).info
      if (!mesh?.isMesh || mesh === tree.children[0]) throw TypeError('Expected a reduced bark mesh')
      const { geometry, transferred } = project(mesh)
      return install(mesh, geometry, transferred)
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const row of prepared.values()) row.free()
      prepared.clear()
      for (const m of group.children) {
        m.geometry.dispose()
        for (const key of passes) m[key]?.dispose()
      }
      group.clear()
      culture.dispose()
      pads.dispose()
    },
  }
}
