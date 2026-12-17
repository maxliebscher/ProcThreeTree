import { MathUtils } from 'three'
import { random } from '../src/rules.js'

// A field maple can split its crown over several low scaffolds. Make
// laterals on those axes genuine descendants, including for the wind rig.
// A closed forest and excurrent species keep a stronger central leader.
export function leaders(c) {
  if (!c.crowns || !(c.oak || c.maple || c.beech)) return {}
  const mix = c.character * (0.27 + 0.73 * c.age) * (c.forest ? 0.53 : 1)
  const amount = mix * (c.maple ? 1 : c.oak ? 0.83 : 0.44)
  const spread = random(c.seed ^ 0x56b6b32)
  const main = [],
    groupPhase = spread() * 6.28,
    stagger = spread() > 0.5
  const { min, max, sin, cos, pow, hypot } = Math
  const { smoothstep, clamp, lerp } = MathUtils
  const taper = (t, start) =>
    1 -
    amount * (0.24 * smoothstep(t, start - 0.02, start + 0.15) + 0.27 * smoothstep(t, start + 0.125, 0.75))
  function arm(i, u, azimuth, t, line, at, p) {
    if (!amount || p.growth || p.habit === 'pollarded' || p.branches < 8) return
    const rng = random(p.seed + Math.imul(i + 1, 331013))
    const primary = i < 5 && (i === 0 || i === 2 || i === (stagger ? 3 : 4))
    const top = u > 0.86
    let start = t
    if (!top)
      start = clamp(
        t + amount * ((rng() - 0.5) * 0.084 - 0.085 * sin(Math.PI * u * 1.14)),
        p.start * 0.87,
        0.96,
      )
    let parent
    if (!top && i > 4 && main.length && rng() < min(0.87, amount * 1.16)) {
      let best = -1
      for (const entry of main) {
        const score = cos(entry.angle - azimuth) - entry.n * 0.49 + 0.21 * rng()
        if (score > best && entry.n < 3) {
          parent = entry
          best = score
        }
      }
      if (parent) {
        start = [0.4, 0.677, 0.537][parent.n] + 0.08 * (rng() - 0.5)
        parent.n++
      }
    }
    const base = at(parent?.points ?? line, start)
    const phase = groupPhase + 0.23 * rng(),
      h = p.height
    const light = cos(azimuth - phase)
    const branchAngle = azimuth + amount * (0.53 * (rng() - 0.5) + 0.22 * sin(phase - azimuth))
    const scale = primary ? 0.72 + 0.27 * rng() : 0.71 + 0.45 * rng()
    const yaw = parent
      ? parent.angle + (sin(azimuth - parent.angle) >= 0 ? 1 : -1) * (0.68 + 0.85 * rng())
      : branchAngle
    function shape(d, radius) {
      const flat = hypot(d.x, d.z)
      const reach = flat * scale * (1 + 0.12 * light) * (parent ? 0.77 : 1)
      const topHeight = max(h - base.y, 0)
      let y = d.y
      if (parent) y = (0.17 + 0.41 * rng()) * topHeight
      else if (primary) y = (0.43 + 0.32 * rng()) * topHeight
      else if (i < 6) y = (0.036 + 0.29 * rng()) * topHeight
      else y = min(0.87 * topHeight, d.y * (0.65 + 0.68 * rng()))
      d.y = lerp(d.y, y, amount)
      d.x = lerp(d.x, reach * cos(yaw), amount)
      d.z = lerp(d.z, reach * sin(yaw), amount)
      if (parent) return min(radius * 0.85, parent.radius * 0.62 * pow(1 - start, 0.84))
      const neck = p.radius * (0.027 + 0.973 * pow(1 - start, c.oak ? 0.89 : 0.76)) * taper(start, p.start)
      return (
        min(max(radius * (1 - 0.38 * amount), 0.012), neck * 0.58) + (primary ? 0.15 : 0.022) * amount * neck
      )
    }
    function remember(points, radius) {
      if (primary) main.push({ points, radius, angle: branchAngle, n: 0 })
    }
    return {
      base,
      shape,
      remember,
      angle: lerp(azimuth, yaw + Math.round((azimuth - yaw) / (2 * Math.PI)) * Math.PI * 2, amount),
    }
  }
  return { arm, taper }
}
