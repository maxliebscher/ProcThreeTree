const shapes = {
  'English Oak': 'oak',
  'Field Maple': 'maple',
  'Black Alder': 'round',
  'Silver Birch': 'oval',
  'Sweet Chestnut': 'lance',
  'European Beech': 'oval',
  'European Hornbeam': 'oval',
  'Small-leaved Lime': 'oval',
}

export function supportsSpray(p) {
  return Object.hasOwn(shapes, p.species)
}

export function sprayAtlas(p) {
  return (
    p.sprayLOD === true &&
    supportsSpray(p) &&
    p.shape === shapes[p.species] &&
    p.leafSource === 'native' &&
    p.organ === 'native' &&
    p.habit !== 'pollarded' &&
    !p.branchSketch &&
    !p.epiphytes
  )
}

export function sprayTile(id) {
  const tile = id % 12
  const i = tile < 4 ? 2 + (tile % 2) + 4 * Math.floor(tile / 2) : tile + 4
  return [(i % 4) / 4, Math.floor(i / 4) / 4, 0.25, 0.25]
}

// A spray has one axis all the way to its last leaf. Paint petioles first,
// then the blades with the original species' profile, relief and roughness.
// Alternating and paired buds can share this small set of UV islands.
export function paintSpray(p, tile, size, noise, stroke) {
  const { cos, sin, sqrt, min, max } = Math
  const paired = p.arrangement === 'opposite' || (p.arrangement === 'native' && p.shape === 'maple')
  const narrow = p.shape === 'lance'
  const ratio = narrow ? 0.36 : p.shape === 'oak' ? 0.63 : p.shape === 'maple' ? 0.94 : 0.76
  const bend = (noise(211) - 0.5) * 0.19
  const lean = (noise(77) - 0.5) * 0.16
  const top = 0.76 + 0.08 * noise(31)
  const tip = (t) => 0.5 + lean * t + sin(t * Math.PI) * bend
  const line = (x, y, dx, dy, w, blade, shade) =>
    stroke(size * x, size * y, size * dx, size * dy, size * w, blade, shade)
  const leaves = []
  const shoot = (x, y, dx, dy, r) => {
    const length = Math.hypot(dx, dy)
    const n = max(3, Math.round(length * (narrow ? 26 : 17) + noise(r + 3) * 1.8))
    const turn = Math.atan2(dx, dy)
    line(x, y, dx, dy, 0.008)
    for (let i = 0; i < n; i++) {
      const t = paired
        ? (Math.floor(i / 2) + 0.4) / Math.ceil(n / 2)
        : (i + 0.22 + noise(r + i) * 0.63) / n
      const angle = turn + (i % 2 ? -1 : 1) * (0.62 + 0.64 * noise(r + 15 + i) - 0.25 * t)
      const l = (narrow ? 0.215 : 0.168) * (0.7 + noise(r + 94 + i) * 0.54) * (1.08 - 0.21 * t)
      leaves.push([x + t * dx, y + t * dy, angle, l, r + i])
    }
    leaves.push([
      x + dx,
      y + dy,
      turn + (noise(r + 37) - 0.5) * 0.41,
      0.138 + noise(r + 99) * 0.048,
      r + 31,
    ])
  }
  for (let i = 0; i < 16; i++) {
    const t = i / 16
    line(tip(t), t * top, tip(t + 1 / 16) - tip(t), top / 16 + 0.003, 0.014 - 0.009 * t)
  }
  const arms = 5 + (tile % 3)
  for (let k = 0; k < arms; k++) {
    const t = 0.07 + (0.68 * (k + noise(k) * 0.45)) / arms
    const x = tip(t),
      y = t * top
    const sign = (k + tile) % 2 ? 1 : -1
    const dx = ((sign > 0 ? 0.83 : 0.17) - x) * (0.71 + 0.28 * noise(k + 8)) * (1 - 0.33 * t)
    const dy = (0.12 + 0.21 * noise(87 + k)) * (1 - 0.18 * t)
    shoot(x, y, dx, dy, k * 71 + 3)
  }
  shoot(tip(0.61), 0.61 * top, tip(1) - tip(0.61), top * 0.39, 628)
  for (const [x, y, a, l, id] of leaves) {
    const dx = sin(a),
      dy = cos(a)
    const w = ratio * (0.78 + 0.33 * noise(id + 49))
    const clearance = (p, d) => (d < 0 ? p - 0.025 : 0.975 - p) / max(1e-4, Math.abs(d))
    const len = min(l, clearance(x, dx), clearance(y, dy), 0.72 * sqrt(max(0, min(x, 1 - x, y, 1 - y))))
    if (len < 0.043) continue
    line(x, y, len * dx * 0.22, len * dy * 0.22, 0.0048)
    const shade = 0.74 + noise(id + 82) * 0.32 + y * 0.19
    line(
      x + len * dx * 0.068,
      y + len * dy * 0.068,
      len * dx * 0.93,
      len * dy * 0.93,
      len * w,
      id % 4,
      shade,
    )
  }
}
