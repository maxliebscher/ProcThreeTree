import * as T from 'three'

const { min, max, abs, ceil, floor, hypot } = Math
const smooth = T.MathUtils.smoothstep

// Orthographic height queries over the exact root skin. Rasterization is
// continuous in x/z in the triangle list. The derived 2D contact field is
// only used for shading and suppressing blades of grass near exposed wood.
export function floorField(site) {
  const { s, ground } = site
  const side = 289
  const span = s * 3.92,
    k = (side - 1) / (span * 2)
  const cells = new Array((side - 1) ** 2)
  const dist = new Float32Array(side * side).fill(side)
  const contact = new Uint8Array(side * side)
  function triangle(a, b, c, contact = true) {
    const ux = b.x - a.x,
      uz = b.z - a.z,
      vx = c.x - a.x,
      vz = c.z - a.z
    const det = ux * vz - uz * vx
    if (abs(det) < 1e-10) return
    const left = max(0, floor((min(a.x, b.x, c.x) + span) * k))
    const right = min(side - 2, floor((max(a.x, b.x, c.x) + span) * k))
    const near = max(0, floor((min(a.z, b.z, c.z) + span) * k))
    const far = min(side - 2, floor((max(a.z, b.z, c.z) + span) * k))
    const entry = {
      x: a.x,
      y: a.y,
      z: a.z,
      u: vz / det,
      v: -vx / det,
      w: -uz / det,
      t: ux / det,
      by: b.y - a.y,
      cy: c.y - a.y,
    }
    for (let j = near; j <= far; j++)
      for (let i = left; i <= right; i++) {
        const index = i + j * (side - 1)
        ;(cells[index] ??= []).push(entry)
      }
    if (!contact) return
    for (let j = near; j <= far + 1; j++)
      for (let i = left; i <= right + 1; i++) {
        const x = i / k - span,
          z = j / k - span
        const u = (x - entry.x) * entry.u + (z - entry.z) * entry.v
        const v = (x - entry.x) * entry.w + (z - entry.z) * entry.t
        if (u >= 0 && v >= 0 && u + v <= 1 && a.y + entry.by * u + entry.cy * v - ground(x, z) > -0.002)
          dist[i + j * side] = 0
      }
  }
  function top(x, z) {
    let h = ground(x, z)
    const col = floor((x + span) * k),
      row = floor((z + span) * k)
    if (col < 0 || row < 0 || col >= side - 1 || row >= side - 1) return h
    const list = cells[col + row * (side - 1)]
    if (list)
      for (const e of list) {
        const u = (x - e.x) * e.u + (z - e.z) * e.v
        if (u < 0 || u > 1) continue
        const v = (x - e.x) * e.w + (z - e.z) * e.t
        if (v < 0 || u + v > 1) continue
        h = max(h, e.y + e.by * u + e.cy * v)
      }
    return h
  }
  const a = new T.Vector3(),
    b = a.clone(),
    c = a.clone(),
    d = a.clone()
  for (const axis of site.records) {
    for (let j = 0; j < axis.steps; j++)
      for (let i = 0; i < axis.sides; i++) {
        site.point(axis.slot(j, i), a)
        site.point(axis.slot(j, i + 1), b)
        site.point(axis.slot(j + 1, i + 1), c)
        site.point(axis.slot(j + 1, i), d)
        triangle(a, b, c)
        triangle(a, c, d)
      }
  }
  function bake() {
    const diag = Math.SQRT2
    for (let j = 0; j < side; j++)
      for (let i = 0; i < side; i++) {
        const n = i + j * side
        if (i) dist[n] = min(dist[n], dist[n - 1] + 1)
        if (j)
          dist[n] = min(
            dist[n],
            dist[n - side] + 1,
            (i ? dist[n - side - 1] : side) + diag,
            (i + 1 < side ? dist[n - side + 1] : side) + diag,
          )
      }
    for (let j = side - 1; j >= 0; j--)
      for (let i = side - 1; i >= 0; i--) {
        const n = i + j * side
        if (i < side - 1) dist[n] = min(dist[n], dist[n + 1] + 1)
        if (j < side - 1)
          dist[n] = min(
            dist[n],
            dist[n + side] + 1,
            (i ? dist[n + side - 1] : side) + diag,
            (i + 1 < side ? dist[n + side + 1] : side) + diag,
          )
      }
  }
  function distance(x, z) {
    const u = (x + span) * k,
      v = (z + span) * k
    const i = floor(u),
      j = floor(v)
    if (i < 0 || j < 0 || i >= side - 1 || j >= side - 1) return Infinity
    const f = u - i,
      g = v - j,
      n = i + j * side
    return (
      ((dist[n] * (1 - f) + dist[n + 1] * f) * (1 - g) +
        (dist[n + side] * (1 - f) + dist[n + side + 1] * f) * g) /
      k
    )
  }
  function impression(cx, cz, dx, dz, length, width, amount) {
    const l = length + 0.014 * s,
      w = width + 0.014 * s
    const radius = max(l, w)
    const row0 = max(0, floor((cz - radius + span) * k)),
      row1 = min(side - 1, ceil((cz + radius + span) * k))
    const col0 = max(0, floor((cx - radius + span) * k)),
      col1 = min(side - 1, ceil((cx + radius + span) * k))
    for (let i = col0; i <= col1; i++)
      for (let j = row0; j <= row1; j++) {
        const x = i / k - span - cx,
          z = j / k - span - cz
        const u = (x * dx + z * dz) / l,
          v = (x * dz - z * dx) / w
        const shade = amount * (1 - smooth(u * u + v * v, 0.22, 1))
        contact[i + j * side] = max(contact[i + j * side], Math.round(shade * 255))
      }
  }
  function shadow(x, z) {
    const u = (x + span) * k,
      v = (z + span) * k,
      i = floor(u),
      j = floor(v)
    if (i < 0 || j < 0 || i >= side - 1 || j >= side - 1) return 0
    const f = u - i,
      g = v - j,
      n = i + j * side
    return (
      ((contact[n] * (1 - f) + contact[n + 1] * f) * (1 - g) +
        (contact[n + side] * (1 - f) + contact[n + side + 1] * f) * g) /
      255
    )
  }
  const clearance = (x, z) =>
    abs(x) >= span || abs(z) >= span
      ? 1
      : smooth(distance(x, z), 0.004 * s, 0.085 * s) * smooth(x * x + z * z, (0.51 * s) ** 2, (0.7 * s) ** 2)
  const occlusion = (x, z) =>
    abs(x) >= span || abs(z) >= span
      ? 1
      : (0.44 + 0.56 * smooth(distance(x, z), 0, 0.136 * s)) *
        (0.79 + 0.21 * smooth(x * x + z * z, (0.42 * s) ** 2, (0.98 * s) ** 2)) *
        (1 - shadow(x, z))
  function clearQueries() {
    cells.length = 0
  }
  return {
    top,
    triangle,
    bake,
    distance,
    impression,
    clearance,
    occlusion,
    clearQueries,
    bytes: dist.byteLength + contact.byteLength,
  }
}
