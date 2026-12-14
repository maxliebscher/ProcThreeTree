import { Vector3 } from 'three'
import { surface } from './junction.js'

const { min, max, cos, sin, PI } = Math
// Radius, height above the sampled bark and brightness. The outside lip
// starts under the skin. A dark inner crease separates the roll of living
// bark from the exposed end grain. All strips share the original material.
const profile = [
  [1.32, -0.11, 1],
  [1.14, 0.045, 0.97],
  [0.99, 0.17, 1.08],
  [0.79, 0.26, 1.16],
  [0.65, 0.215, 0.96],
  [0.55, 0.09, 0.43],
  [0.46, 0.12, 0.61],
  [0.4, 0.15, 1.03],
  [0.21, 0.08, 0.67],
  [0.055, 0.062, 0.31],
]

export function branchScars(parent, options, rng, offset, grids, links, caps) {
  const { path, wood, sides } = parent
  const { amount, low, high, scale } = options
  const count = max(1, Math.round(1 + 9 * amount))
  const last = path.length - 1
  const n = Math.min(24, Math.max(12, Math.round(sides / 4)))
  for (let j = 0; j < count; j++) {
    const t = low + (high - low) * ((j + 0.2 + 0.6 * rng()) / count)
    const row = t * last
    const col = ((offset + j * 2.399963 + rng() * 0.88) * sides) / (2 * PI)
    const center = surface(parent, row, col)
    const axial = path[Math.floor(row)].clone().lerp(path[Math.floor(row) + 1], row % 1)
    const trunkRadius = center.pos.distanceTo(axial)
    const rise = path[Math.floor(row)].distanceTo(path[Math.floor(row) + 1])
    if (rise < 1e-6 || trunkRadius < 1e-6) continue
    const radius = trunkRadius * min(0.44, scale * (0.22 + 0.34 * rng()))
    const vertical = (radius / rise) * (1.01 + 0.44 * rng())
    const across = (sides * radius) / (2 * PI * trunkRadius)
    if (row - vertical * 1.75 <= 0 || row + vertical * 1.75 >= last) continue
    const drift = rng() * 0.31 - 0.155
    const spur = rng() ** 2 * 1.1
    const phase = rng() * 2 * PI
    const start = wood.count
    const id = grids.length / 3
    grids.push(profile.length - 1, n, 1)
    links.push(0, row / last, 0)
    caps[id] = 1
    for (let k = 0; k < profile.length; k++) {
      const [width, height, light] = profile[k]
      for (let s = 0; s <= n; s++) {
        const a = (2 * PI * s) / n
        const w = width * (1 + 0.072 * sin(3 * a + phase) + 0.044 * sin(5 * a - phase))
        const v = row + vertical * (w * sin(a) + 0.17 * (1 - width))
        const u = col + across * w * (cos(a) + drift * sin(a))
        const { pos, normal, tint } = surface(parent, v, u)
        const uv = surface(parent, v, u, true)
        const splinter = k < 5 ? 0 : (k === 5 ? 0.23 : 1) * spur * (1 + 0.18 * cos(7 * a))
        pos.addScaledVector(normal, radius * (height * (1 + 0.23 * sin(2 * a + phase)) + splinter))
        tint.multiplyScalar(light)
        if (k > 5) tint.multiply(new Vector3(1.38, 1.04, 0.74))
        const index = wood.count
        wood.vertex(pos, normal, uv.u, uv.v, tint)
        if (s && k) wood.quad(index - n - 2, index - n - 1, index, index - 1)
      }
    }
    const rim = start + (profile.length - 1) * (n + 1)
    for (let s = 1; s < n - 1; s++) wood.tri(rim, rim + s, rim + s + 1)
    // Keep the normal from the trunk at the boundary, derive the others
    // from the asymmetric roll. Wrap derivatives across the seam.
    const point = (k, s) => new Vector3().fromArray(wood.pos, (start + k * (n + 1) + s) * 3)
    for (let k = 1; k < profile.length - 1; k++)
      for (let s = 0; s <= n; s++) {
        const tangent = point(k, (s + 1) % n).sub(point(k, (s + n - 1) % n))
        const inward = point(k + 1, s).sub(point(k - 1, s))
        const normal = tangent.cross(inward)
        if (normal.lengthSq() > 1e-16)
          normal.normalize().toArray(wood.nor, (start + k * (n + 1) + s) * 3)
      }
  }
}
