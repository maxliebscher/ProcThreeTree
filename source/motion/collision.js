// Constrain the upright player's capsule against sturdy wood. The vertical
// interval matters here: a raised limb must not block a path underneath it.
export function makeConstraint(capsules, ground) {
  const segments = capsules.map(({ start, end, radius }) => {
    const [x, y, z] = start
    const dx = end[0] - x,
      dy = end[1] - y,
      dz = end[2] - z
    const flat = dx * dx + dz * dz
    return {
      x,
      y,
      z,
      dx,
      dy,
      dz,
      radius,
      flat,
      len2: flat + dy * dy,
      minX: Math.min(x, end[0]) - radius,
      maxX: Math.max(x, end[0]) + radius,
      minZ: Math.min(z, end[2]) - radius,
      maxZ: Math.max(z, end[2]) + radius,
    }
  })
  const clamp = (t) => Math.max(0, Math.min(1, t))
  return function constrain(fromX, fromZ, toX, toZ, { radius = 0.31, height = 1.82 } = {}) {
    if (
      ![fromX, fromZ, toX, toZ, radius, height].every(Number.isFinite) ||
      radius <= 0 ||
      height < 2 * radius
    )
      throw RangeError('Choose a finite horizontal step and a valid upright capsule.')
    let x = fromX,
      z = fromZ,
      blocked = false
    const dx = toX - fromX,
      dz = toZ - fromZ,
      length = Math.hypot(dx, dz)
    const n = Math.max(1, Math.ceil(length / Math.min(0.1, radius * 0.32)))
    if (n > 8192) throw RangeError('Use a teleport for a long-distance move.')
    for (let i = 0; i < n; i++) {
      x += dx / n
      z += dz / n
      // Successive projections let the tangential component survive a slide
      // and settle intersections shared by adjacent tapered segments.
      for (let pass = 0; pass < 6; pass++) {
        const floor = ground(x, z),
          low = floor + radius,
          high = floor + height - radius
        let hit = false
        for (const s of segments) {
          if (x < s.minX - radius || x > s.maxX + radius || z < s.minZ - radius || z > s.maxZ + radius)
            continue
          const a = x - s.x,
            b = z - s.z,
            dot = a * s.dx + b * s.dz
          let t = s.flat > 1e-14 ? clamp(dot / s.flat) : 0
          let y = s.y + t * s.dy
          if ((y < low || y > high) && s.len2 > 1e-14) {
            t = clamp((dot + ((y < low ? low : high) - s.y) * s.dy) / s.len2)
            y = s.y + t * s.dy
          }
          const vertical = Math.max(0, low - y, y - high)
          const r = s.radius + radius,
            reach2 = r * r - vertical * vertical
          let ux = a - t * s.dx,
            uz = b - t * s.dz
          const dist2 = ux * ux + uz * uz
          if (dist2 >= reach2 - 1e-10) continue
          blocked = hit = true
          const d = Math.sqrt(dist2)
          if (d < 1e-7) {
            // Deterministic escape if a spawn or teleport starts on an axis.
            if (s.flat > 1e-14) {
              ux = s.dz / Math.sqrt(s.flat)
              uz = -s.dx / Math.sqrt(s.flat)
              if (ux * dx + uz * dz > 0) {
                ux = -ux
                uz = -uz
              }
            } else {
              ux = length ? -dx / length : 1
              uz = length ? -dz / length : 0
            }
          } else {
            ux /= d
            uz /= d
          }
          const dOut = Math.sqrt(reach2) - d + 1e-6
          x += ux * dOut
          z += uz * dOut
        }
        if (!hit) break
      }
    }
    return { x, z, blocked }
  }
}
