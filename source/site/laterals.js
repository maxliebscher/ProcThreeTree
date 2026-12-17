import * as T from 'three'
import { random } from '../src/rules.js'
import { sweep } from './mesh.js'
import { turn } from './wood.js'

const { sin, cos, hypot, atan2, abs, min, max, round } = Math
const smooth = T.MathUtils.smoothstep,
  clamp = T.MathUtils.clamp
const V = T.Vector3

// Keep the load-bearing root fan. New shallow runners start inside an
// exposed ring, follow the contour and taper out below mineral soil.
export function laterals(site, batch, field) {
  const { s, seed, primary, ground, age, exposure } = site
  const rng = random(seed ^ 0x2cab057c)
  const stats = {
    runners: 0,
    forks: 0,
    highestTip: -Infinity,
    openArches: 0,
    maxExposedGap: 0,
    rings: 0,
    visibleLength: 0,
    buriedLength: 0,
  }
  const run = (base, direction, initialWidth, span, order) => {
    const phase = rng() * turn,
      grain = rng() * turn,
      steps = order ? 12 : 22
    const width = [],
      path = [base.clone()]
    const stride = span / steps
    const low = 0.59 + rng() * 0.16
    const arch = 0.08 + 0.12 * rng()
    const anchor = min(0.073 * initialWidth, base.y - ground(base.x, base.z))
    // Seat the branch point at the low side of a raised parent, so even
    // a fine fork remains in the soil as it leaves the parent cylinder.
    path[0].y = ground(base.x, base.z) + anchor
    let heading = direction
    width.push(0.85 * initialWidth)
    for (let i = 1; i <= steps; i++) {
      const prev = path[i - 1],
        t = i / steps
      const w = initialWidth * (0.98 - 0.74 * t) * (1 + 0.083 * sin(16 * t + phase)) * (1 - 0.64 * t ** 5)
      const aim =
        direction + 0.26 * sin(t * 9 + phase) + 0.2 * sin(17 * t + grain) + 0.074 * sin(26 * t - phase)
      const follow = aim * 0.36 + heading * 0.64
      let best = Infinity,
        x,
        z,
        next
      for (const delta of [0, 0.28, -0.28, 0.51, -0.51]) {
        const a = follow + delta,
          u = prev.x + stride * cos(a),
          v = prev.z + stride * sin(a)
        const grade = abs(ground(u, v) - ground(prev.x, prev.z)) / stride
        const occupied = smooth(t, 0.1, 0.46) * smooth(field.top(u, v) - ground(u, v), 0, initialWidth)
        const cost =
          grade * (0.64 + 0.31 * exposure) + 0.15 * occupied + delta * delta + 0.05 * (a - direction) ** 2
        if (cost < best) {
          best = cost
          next = a
          x = u
          z = v
        }
      }
      heading = next
      // The centre periodically dips below grade. The underside remains in
      // contact even on wind-scoured, exposed surface roots.
      const crest =
        initialWidth * (arch * sin(t * 12 + phase) - 0.13 - 0.19 * sin(t * 8 + grain) + 0.12 * exposure)
      const sink = (w + 0.014 * s) * smooth(t, low, 1)
      const offset = min(w * 0.136, anchor + (min(crest, w * 0.13) - sink - anchor) * smooth(t, 0, 0.18))
      const h = ground(x, z) + offset
      if (offset + w * 0.62 > 0) stats.visibleLength += stride
      else stats.buriedLength += stride
      path.push(new V(x, h, z))
      width.push(w)
    }
    const measure = (index, last, low, high) => {
      stats.rings++
      if (index === last) stats.highestTip = max(stats.highestTip, high)
      if (index > 0 && low > 0.001 * s) stats.openArches++
      if (index > 0) stats.maxExposedGap = max(stats.maxExposedGap, low)
    }
    sweep(batch, path, width, {
      sides: order ? 6 : 9,
      shade: new T.Color(0.89, 0.84, 0.74),
      ground,
      isRoot: true,
      flatten: order ? 0.56 : 0.69,
      grain,
      barkScale: 0.68 * s,
      field,
      measure,
    })
    if (order === 0) {
      stats.runners++
      if (rng() < 0.49 + 0.34 * age) {
        const i = round((0.24 + rng() * 0.27) * steps)
        const d = path[i + 1].clone().sub(path[i - 1])
        run(
          path[i],
          atan2(d.z, d.x) + (rng() < 0.5 ? -1 : 1) * (0.57 + rng() * 0.68),
          width[i] * (0.41 + 0.24 * rng()),
          span * (0.39 + rng() * 0.42),
          1,
        )
      }
    } else stats.forks++
  }
  for (const root of primary) {
    const choices = []
    for (let j = 2; j < root.steps - 2; j++) {
      const { center, radius, maxHeight } = root.samples[j]
      const d = hypot(center.x, center.z)
      const t = j / root.steps
      if (d > 0.56 * s && t > 0.21 && t < 0.67 && maxHeight > 0.013 * s && radius > 0.026 * s) choices.push(j)
    }
    if (!choices.length) continue
    let sign = rng() < 0.5 ? -1 : 1
    const count = 1 + Number(choices.length > 7 && rng() < age * 0.81)
    for (let k = 0; k < count; k++) {
      const progress = count === 1 ? 0.26 + 0.52 * rng() : k ? 0.63 + 0.36 * rng() : 0.02 + 0.37 * rng()
      const i = choices[Math.min(choices.length - 1, Math.floor(progress * choices.length))]
      const a = root.samples[i],
        vec = root.samples[i + 1].center.clone().sub(root.samples[i - 1].center)
      const heading = atan2(vec.z, vec.x) + sign * (0.39 + rng() * 0.78)
      const w = clamp(a.radius * (0.32 + rng() * 0.33), 0.018 * s, 0.059 * s)
      const span = (0.47 + 0.99 * rng()) * (0.62 + 0.49 * age) * s
      run(a.center, heading, w, span, 0)
      sign *= -1
    }
  }
  if (!stats.runners) stats.highestTip = null
  return stats
}
