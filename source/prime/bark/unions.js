/*! Adapted from Tree Lab, Blendi (@blendi), commit a0cd034.
 * https://patch.gg/blendi/tree-lab/files/growth/collars.js
 * ProcThreeTree uses physical arc distance, pooled mesh grids and measured
 * local cross sections. Limit each pass to the visible region of the fork.
 *
 * MIT License
 *
 * Copyright (c) 2026 Blendi (@blendi)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
 * associated documentation files (the "Software"), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
 * following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial
 * portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
 * LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
 * EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
 * IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
 * USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 */
import { Vector3 as V } from 'three'
const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n))
function smooth(t) {
  t = clamp(t)
  return t * t * (3 - 2 * t)
}
// A branch collar is asymmetric. The loaded underside develops a long raised
// ridge and the acute crotch collects a narrow dark crease. Evaluate the
// neighbouring tapered axis only in a short window around each union.
export function healForks(ranges, positions, normals, bark, maple = false) {
  const p = new V(),
    closest = new V(),
    other = new V(),
    normal = new V(),
    tangent = new V()
  // Adjacent forks can share a vertex, especially among the root buttresses.
  // Resolve the strongest union once so adding neighbours cannot fold the skin.
  let count = 0,
    longest = 0
  for (const { base, stride, rows, axis } of ranges.values()) {
    count = Math.max(count, base + stride * rows)
    longest = Math.max(longest, axis.points.length)
  }
  const lift = new Float32Array(count),
    strength = new Float32Array(count)
  const field = new Float32Array(count * 3)
  const segments = new Float64Array(longest * 9)
  function dress(surface, start, end, neighbour, lo, hi, size, dominance) {
    const { base, stride, sub } = surface
    const first = base + stride * Math.max(0, Math.floor(start * sub))
    const last = base + stride * (Math.min(surface.rows - 1, Math.ceil(end * sub)) + 1)
    const path = neighbour.axis.points,
      radii = neighbour.axis.radii
    const min = Math.max(0, Math.floor(lo)),
      max = Math.min(path.length - 1, Math.ceil(hi))
    const reach = size * 1.53
    // Prepare each local segment once instead of rebuilding its projection
    // for every surrounding bark vertex. Entries store start, delta, 1/L²,
    // starting radius and change in radius.
    let used = 0
    for (let j = min; j < max; j++) {
      const a = path[j],
        b = path[j + 1]
      a.toArray(segments, used)
      p.subVectors(b, a).toArray(segments, used + 3)
      segments[used + 6] = 1 / (p.lengthSq() || 1)
      segments[used + 7] = radii[j]
      segments[used + 8] = radii[j + 1] - radii[j]
      used += 9
    }
    for (let i = first; i < last; i++) {
      const px = positions[i * 3],
        py = positions[i * 3 + 1],
        pz = positions[i * 3 + 2]
      let gap = reach,
        found = false
      for (let j = 0; j < used; j += 9) {
        const dx = px - segments[j],
          dy = py - segments[j + 1],
          dz = pz - segments[j + 2]
        const vx = segments[j + 3],
          vy = segments[j + 4],
          vz = segments[j + 5]
        const t = clamp((dx * vx + dy * vy + dz * vz) * segments[j + 6])
        const x = dx - t * vx,
          y = dy - t * vy,
          z = dz - t * vz
        const r = segments[j + 7] + t * segments[j + 8]
        const sq = x * x + y * y + z * z
        if (gap + r <= 0 || sq >= (gap + r) * (gap + r) || !sq) continue
        const distance = Math.sqrt(sq)
        gap = distance - r
        closest.set(x, y, z).multiplyScalar(1 / distance)
        found = true
      }
      if (!found || gap < -size * 0.83) continue
      normal.fromArray(normals, i * 3)
      const facing = normal.dot(closest)
      const load = clamp(0.58 - 0.36 * normal.y - 0.24 * closest.y)
      const blend = smooth(1 - Math.max(0, gap) / (size * (0.61 + load * 0.92)))
      const fade = smooth(1 + Math.min(0, gap) / (size * 0.84))
      const relief = blend * fade * (1 - smooth(bark[4 * i + 2] * 8))
      // A collar may reach the much thinner end of its supporting branch.
      // Bound displacement in terms of the local ring, so the relief cannot
      // push adjacent vertices past one another at the tapered tip.
      const local = bark[4 * i]
      const scale = Math.min(size, local * (surface.axis.kind === 'trunk' ? 0.35 : 0.51))
      const mapleFork = maple && !surface.axis.cut && !neighbour.axis.cut
      // A narrow groove separates the outer fold from the trunk.
      // Leave root contacts and exposed ends on their original profiles.
      const loadedFork = !surface.axis.cut && !neighbour.axis.cut
      // Similar-sized leaders form a ridge in the crotch. A distinct
      // lower collar belongs to the smaller lateral on a dominant stem.
      const collar = 1 - 0.74 * dominance
      const rim = loadedFork ? smooth((size - 0.012) / 0.059) * smooth((stride - 5) / 10) : 0
      const shoulder = rim * Math.exp(-(((gap / size - 0.35) * 4.5) ** 2))
      const inset = rim * Math.exp(-(((gap / size - 0.064) * 7.1) ** 2))
      const ridge = clamp(0.45 + 0.6 * normal.y + 0.41 * closest.y) * smooth(0.48 - facing)
      const volume = 0.034 + (0.063 * shoulder + load * 0.125) * collar + 0.072 * ridge * rim - 0.035 * inset
      const row = Math.floor((i - base) / stride)
      const fitted = surface.joinRows ? smooth(row / Math.max(2, surface.joinRows * 0.36)) : 1
      const depth = volume * scale * relief * fitted
      // Keep the two surfaces distinct below the cambium. Lift the visible
      // edge and average both normal fields only within the swelling.
      lift[i] = Math.max(lift[i], depth)
      if (strength[i] >= relief) continue
      strength[i] = relief
      other.copy(closest)
      if (facing < -0.82) other.addScaledVector(tangent, 0.24)
      normal
        .lerp(other, relief * (mapleFork && stride > 32 ? 0.323 : 0.43))
        .normalize()
        .toArray(field, i * 3)
      const j = 4 * i
      bark[j + 1] *= 1 - inset * (0.171 + 0.171 * load) + 0.038 * shoulder
      bark[j + 1] *= 1 - relief * (0.095 + 0.16 * Math.max(0, -facing))
      if (mapleFork) {
        // Occlusion is strongest where the two outward normals oppose
        // one another. Convex shoulders receive mostly skylight.
        const hollow = smooth(0.51 - facing * 0.58)
        bark[j + 1] *= 1 - relief * (0.044 + 0.26 * hollow)
      }
      bark[j + 3] = Math.max(bark[j + 3], blend)
    }
  }
  for (const child of ranges.values()) {
    const axis = child.axis
    if (!axis.parentId) continue
    const parent = ranges.get(axis.parentId)
    if (!parent) continue
    const { points, radii } = parent.axis
    const at = Math.min(axis.at, points.length - 1)
    const j = Math.max(0, Math.min(points.length - 2, Math.floor(at)))
    const r = radii[j] + (radii[j + 1] - radii[j]) * (at - j)
    const size = Math.min(r, axis.radii[0])
    if (size < 0.003 || size < r * 0.12) continue
    tangent.subVectors(points[j + 1], points[j]).normalize()
    const dominance = smooth((size / r - 0.46) / 0.37)
    const a = axis.points
    if (a.length < 2) continue
    const d = r * 1.72 + size * 2.2
    let last = 1
    while (last < a.length - 1 && a[last].distanceToSquared(a[0]) < d * d) last++
    const pitch = Math.max(0.002, points[j + 1].distanceTo(points[j]))
    const extent = Math.min(points.length, Math.max(2, (size * 2.7 + r * 0.75) / pitch))
    dress(child, 0, last, parent, at - extent, at + extent, size, dominance)
    dress(parent, at - extent, at + extent, child, 0, last, size, dominance)
  }
  for (let i = 0; i < count; i++) {
    if (!strength[i]) continue
    const j = i * 3
    p.fromArray(positions, j).addScaledVector(normal.fromArray(normals, j), lift[i])
    p.toArray(positions, j)
    normal.fromArray(field, j).toArray(normals, j)
  }
}
