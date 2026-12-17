import * as T from 'three'
import { createRootSite } from '../src/root-site.js'

const V = T.Vector3,
  smooth = T.MathUtils.smoothstep,
  clamp = T.MathUtils.clamp
const { abs, atan2, cos, sin, min, max, floor, PI } = Math
export const turn = 2 * PI
export const saturate = (x) => clamp(x, 0, 1)
export const radial = (a) => new V(cos(a), 0, sin(a))

// Read the actual longitudinal grid. The last column repeats the seam and
// must be excluded from centroid and radius measurements.
function axes(geometry) {
  const pos = geometry.attributes.position
  const lines = geometry.lodGrids,
    links = geometry.rigLinks
  if (!lines || !links) throw TypeError('A grounded site needs the original growth grids')
  const result = { roots: [], limbs: [] }
  const pin = geometry.attributes.rootPin
  let cursor = 0
  for (let i = 0; i < lines.length; i += 3) {
    const steps = lines[i],
      sides = lines[i + 1],
      rank = lines[i + 2]
    const axis = { id: i / 3, first: cursor, steps, sides, rank }
    cursor += (steps + 1) * (sides + 1)
    if (i === 0) result.trunk = axis
    else if (links[i] < 0 && pin) result.roots.push(axis)
    else if (rank === 1) result.limbs.push(axis)
    else continue
    axis.slot = (j, col) => axis.first + (sides + 1) * j + col
    axis.ring = (j, offset) => {
      const center = new V(),
        p = new V(),
        value = []
      let radius = 0,
        low = Infinity,
        high = -Infinity
      for (let k = 0; k < sides; k++) {
        const id = axis.slot(j, k)
        p.fromBufferAttribute(pos, id)
        if (offset) p.y = Math.fround(p.y + offset[id * 4])
        low = min(low, p.y)
        high = max(high, p.y)
        center.add(p)
        value.push(p.clone())
      }
      center.divideScalar(sides)
      for (const v of value) radius += center.distanceTo(v) / sides
      return { center, radius, low, high, value }
    }
  }
  return result
}

// Estimate how much foliage shelters a sector around the base. Use projected
// leaf area and favour low, close sprays. This field is fixed at build time.
function crownShelter(tree) {
  const f = tree.children[1].geometry.leafFrames,
    n = 24
  const bins = new Float32Array(n)
  let total = 0
  for (let i = 0; f && i < f.length; i += 11) {
    const x = f[i + 1],
      z = f[i + 3],
      y = f[i + 2]
    const q = (atan2(z, x) / turn + 1) * n,
      k = floor(q),
      w = q - k
    const a = abs(f[i + 8] * f[i + 9]) / max(1, x * x + z * z + y * y)
    bins[k % n] += a * (1 - w)
    bins[(k + 1) % n] += a * w
    total += a
  }
  const flux = bins.map(
    (q, i) => ((q * 2 + bins[(i + n - 1) % n] + bins[(i + 1) % n]) * 0.25 * n) / max(0.001, total),
  )
  return (x, z) => {
    const q = (atan2(z, x) / turn + 1) * n,
      k = floor(q),
      w = q - k
    return smooth(flux[k % n] * (1 - w) + flux[(k + 1) % n] * w, 0.38, 1.58)
  }
}

export function substrate(tree, config) {
  const original = config.wood.geometry,
    branch = axes(original)
  const { age, moisture, exposure, ground } = config
  const { trunk, roots } = branch
  const r = tree.parameters?.radius || trunk.ring(4).radius
  const s = clamp(r / 0.39, 0.52, 1.74)
  const canopy = crownShelter(tree)
  const wind = (config.aspect * Math.PI) / 180
  const shelter = (x, z) => saturate(0.31 + 0.48 * canopy(x, z) + 0.21 * cos(atan2(z, x) - wind))
  // Wetness responds to sheltered aspect, gravity, leaf cover and escarpment.
  // Moss favours low surfaces and upward-facing bark, even on a dry trunk.
  function climate(p, normal, isRoot, above = undefined) {
    const h = max(0, above ?? p.y - ground(p.x, p.z))
    const lee = shelter(p.x, p.z),
      shelf = smooth(normal.y, -0.2, 0.88)
    const foot = 1 - smooth(h / s, 0.035, 0.78),
      reach = 1 - smooth(h / s, 0.16, 2.4)
    const soil = 1 - smooth(h / s, 0.004, 0.15)
    const damp = saturate(
      0.45 * moisture +
        0.23 * lee +
        0.26 * foot +
        0.13 * reach +
        0.12 * shelf -
        0.23 * exposure +
        0.11 * soil,
    )
    const wet = saturate(damp * (0.31 + 0.46 * foot + 0.23 * reach) + 0.07 * soil)
    const potential = saturate(
      0.42 * damp +
        0.32 * shelf +
        0.17 * foot +
        0.1 * reach +
        0.13 * lee +
        0.07 * age -
        0.13 -
        0.05 * exposure -
        (isRoot ? 0.129 : 0),
    )
    return { wet, potential }
  }
  // Existing position, UV and skin data are immutable. Forks, parent IDs,
  // save points and wind stay in the same order used by the source asset.
  const geometry = new T.BufferGeometry()
  for (const [name, buffer] of Object.entries(original.attributes)) geometry.setAttribute(name, buffer)
  geometry.setIndex(original.index)
  geometry.setDrawRange(original.drawRange.start, original.drawRange.count)
  for (const g of original.groups) geometry.addGroup(g.start, g.count, g.materialIndex)
  for (const key of ['branchLayout', 'lodGrids', 'tipCaps', 'tipSources', 'rigLinks', 'rootBuds']) {
    if (original[key] != null) geometry[key] = original[key]
  }
  geometry.name = original.name
  geometry.userData = { ...original.userData }
  const { position, normal, rootPin, uv } = geometry.attributes
  const data = new Float32Array(position.count * 4)
  const mapped = new Int16Array(position.count * 3)
  const reference = tree.recipe.rootSite ? createRootSite(tree.recipe.rootSite) : null
  const delta = (x, z) => ground(x, z) - (reference?.floor(x, z) ?? 0)
  const p = new V(),
    n = new V()
  const records = []
  let bound = 0,
    maxError = 0,
    checks = 0
  for (const axis of [trunk, ...roots]) {
    const root = axis !== trunk
    for (let j = 0; j <= axis.steps; j++) {
      for (let k = 0; k <= axis.sides; k++) {
        const i = axis.slot(j, k)
        p.fromBufferAttribute(position, i)
        n.fromBufferAttribute(normal, i)
        if (!root && p.y > 4.1 * s) continue
        const follow = root ? 1 : rootPin ? rootPin.getX(i) : 1 - smooth(p.y, 0, r * 2.7)
        const grade = delta(p.x, p.z)
        const dy = Math.fround(grade * follow - (root ? 0 : 0.018 * s * (1 - smooth(j, 0, 2))))
        bound = max(bound, abs(dy))
        const h = Math.fround(p.y + dy) - ground(p.x, p.z)
        if (root) {
          maxError = max(maxError, abs(h - (p.y - (reference?.floor(p.x, p.z) ?? 0))))
          checks++
        }
        p.y = Math.fround(p.y + dy)
        if (follow > 0) {
          const d = 0.016 * s,
            gain = (0.5 * follow) / d
          const gx = (delta(p.x + d, p.z) - delta(p.x - d, p.z)) * gain
          const gz = (delta(p.x, p.z + d) - delta(p.x, p.z - d)) * gain
          // Inverse transpose of the local height shear.
          n.set(n.x - gx * n.y, n.y, n.z - gz * n.y).normalize()
        }
        const { potential, wet } = climate(p, n, root, h)
        const off = i * 4
        data[off] = dy
        data[off + 1] = potential
        data[off + 2] = wet
        data[off + 3] = root ? 1 : 0
        mapped[i * 3] = Math.round(n.x * 32767)
        mapped[i * 3 + 1] = Math.round(n.y * 32767)
        mapped[i * 3 + 2] = Math.round(n.z * 32767)
      }
    }
    if (root) {
      const samples = []
      for (let j = 0; j <= axis.steps; j++) {
        const ring = axis.ring(j, data)
        const center = ring.center
        let minHeight = Infinity,
          maxHeight = -Infinity
        for (const v of ring.value) {
          const h = v.y - ground(v.x, v.z)
          minHeight = min(minHeight, h)
          maxHeight = max(maxHeight, h)
        }
        samples.push({ center, radius: ring.radius, minHeight, maxHeight })
      }
      records.push({ ...axis, samples })
    }
  }
  reference?.dispose()
  geometry.setAttribute('siteForm', new T.BufferAttribute(data, 4))
  geometry.setAttribute('siteNormal', new T.BufferAttribute(mapped, 3, true))
  geometry.boundingSphere =
    original.boundingSphere?.clone() ||
    new T.Sphere().setFromPoints([new V(), new V(0, tree.parameters.height, 0)])
  if (!original.boundingSphere) geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += bound
  if (original.boundingBox) {
    geometry.boundingBox = original.boundingBox.clone()
    geometry.boundingBox.min.y -= bound
    geometry.boundingBox.max.y += bound
  }
  const point = (id, v) => {
    v.fromBufferAttribute(position, id)
    v.y = Math.fround(v.y + data[id * 4])
    return v
  }
  const normalAt = (id, v) => v.fromBufferAttribute(geometry.attributes.siteNormal, id)
  // Project a small piece of the bark onto the broken branch's tangent
  // plane. Bin the projected triangles once. Every lip vertex then queries
  // its local bin, including a barycentric sample of the original UV seam.
  const stations = Array.from({ length: trunk.steps + 1 }, (_, j) => {
    const { radius, center } = trunk.ring(j, data)
    return { radius, center }
  })
  function stemAt(y) {
    let low = 0
    while (low < trunk.steps - 1 && stations[low + 1].center.y < y) low++
    const from = stations[low],
      to = stations[low + 1]
    const k = clamp((y - from.center.y) / max(0.0001, to.center.y - from.center.y), 0, 1)
    return {
      low,
      middle: from.center.clone().lerp(to.center, k),
      radius: from.radius + (to.radius - from.radius) * k,
    }
  }
  function cutPlane(y, azimuth) {
    const aim = radial(azimuth)
    const { low, middle, radius } = stemAt(y)
    const up = new V(0, 1, 0),
      across = up.clone().cross(aim)
    const side = 32,
      span = radius * 1.59,
      scale = side / (2 * span)
    const cells = new Array(side * side)
    function project(index) {
      const offset = point(index, new V()).sub(middle)
      return { id: index, x: offset.dot(across), y: offset.y, z: offset.dot(aim) }
    }
    function add(a, b, c) {
      if (max(a.z, b.z, c.z) < 0) return
      const x0 = max(0, floor((min(a.x, b.x, c.x) + span) * scale))
      const x1 = min(side - 1, floor((max(a.x, b.x, c.x) + span) * scale))
      const y0 = max(0, floor((min(a.y, b.y, c.y) + span) * scale))
      const y1 = min(side - 1, floor((max(a.y, b.y, c.y) + span) * scale))
      const dx = b.x - a.x,
        dy = b.y - a.y,
        ex = c.x - a.x,
        ey = c.y - a.y
      const det = dx * ey - dy * ex
      if (abs(det) < 1e-12) return
      const entry = { a, b, c, ux: ey / det, uy: -ex / det, vx: -dy / det, vy: dx / det }
      for (let j = y0; j <= y1; j++)
        for (let i = x0; i <= x1; i++) {
          const key = i + side * j
          ;(cells[key] ??= []).push(entry)
        }
    }
    let previous
    const count = Math.ceil(((span * trunk.steps) / tree.parameters.height) * 1.45) + 5
    for (let j = max(0, low - count); j <= min(trunk.steps, low + count); j++) {
      const row = []
      for (let col = 0; col <= trunk.sides; col++) {
        row.push(project(trunk.slot(j, col)))
        if (previous && col > 0) {
          add(previous[col - 1], previous[col], row[col])
          add(previous[col - 1], row[col], row[col - 1])
        }
      }
      previous = row
    }
    function hit(u, v, chart, host) {
      const i = floor((u + span) * scale),
        j = floor((v + span) * scale)
      if (i < 0 || j < 0 || i >= side || j >= side) return null
      const list = cells[i + j * side]
      let top = -Infinity
      if (list)
        for (const e of list) {
          const { a, b, c } = e
          const x = u - a.x,
            y = v - a.y
          const wb = x * e.ux + y * e.uy,
            wc = x * e.vx + y * e.vy,
            wa = 1 - wb - wc
          if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue
          const z = wa * a.z + wb * b.z + wc * c.z
          if (z <= top) continue
          top = z
          if (host) {
            const color = geometry.attributes.color
            const aa = a.id,
              bb = b.id,
              cc = c.id
            host.normal = normalAt(aa, new V())
              .multiplyScalar(wa)
              .addScaledVector(normalAt(bb, new V()), wb)
              .addScaledVector(normalAt(cc, new V()), wc)
              .normalize()
            host.color = new T.Color(
              color.getX(aa) * wa + color.getX(bb) * wb + color.getX(cc) * wc,
              color.getY(aa) * wa + color.getY(bb) * wb + color.getY(cc) * wc,
              color.getZ(aa) * wa + color.getZ(bb) * wb + color.getZ(cc) * wc,
            )
            host.potential = wa * data[4 * aa + 1] + wb * data[4 * bb + 1] + wc * data[4 * cc + 1]
            host.wet = wa * data[4 * aa + 2] + wb * data[4 * bb + 2] + wc * data[4 * cc + 2]
          }
          if (chart)
            chart.set(
              uv.getX(a.id) * wa + uv.getX(b.id) * wb + uv.getX(c.id) * wc,
              uv.getY(a.id) * wa + uv.getY(b.id) * wb + uv.getY(c.id) * wc,
            )
        }
      return Number.isFinite(top)
        ? middle.clone().addScaledVector(across, u).addScaledVector(up, v).addScaledVector(aim, top)
        : null
    }
    const axisUV = new T.Vector2(),
      base = hit(0, 0, axisUV)
    const repeats = Math.max(1, Math.round(abs(uv.getX(trunk.sides) - uv.getX(0))))
    return { up, across, aim, radius, middle, hit, base, axisUV, repeats }
  }
  const primary = records.filter((q) => q.rank === 1)
  const stats = {
    axes: records.length,
    primary: primary.length,
    vertices: checks,
    maxHeightError: maxError,
    maxExposedGap: max(0, ...records.flatMap((r) => r.samples.slice(1).map((s) => s.minHeight))),
    highestTip: records.length ? max(...records.map((r) => r.samples.at(-1).maxHeight)) : null,
    visibleRings: records.reduce(
      (n, r) => n + r.samples.filter((t) => t.maxHeight > 0.002 && t.minHeight < 0.001).length,
      0,
    ),
    groundOffset: bound,
  }
  return {
    r,
    s,
    tree,
    geometry,
    branch,
    records,
    primary,
    climate,
    point,
    normalAt,
    shelter,
    cutPlane,
    stemAt,
    stats,
    ...config,
  }
}
