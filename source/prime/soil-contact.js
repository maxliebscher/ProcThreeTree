import { DataTexture, RedFormat, LinearFilter, MathUtils } from 'three'

// Rasterise the soil contact once from the actual ground-level sections.
// A thin branch high in the crown should never project a permanent stain.
export function soilContact() {
  const n = 384,
    field = new Uint8Array(n * n)
  const texture = new DataTexture(field, n, n, RedFormat)
  texture.magFilter = texture.minFilter = LinearFilter
  const extent = { value: 1 }
  function update(model) {
    const g = model.wood.geometry,
      p = g.attributes.position
    const radius = model.tree.recipe.radius
    const span = (extent.value = Math.max(radius * 7.9, (g.userData.rootFocus?.[3] ?? 1) * 1.17))
    const s = n / (2 * span)
    field.fill(0)
    function mark(x, z, rad, gain) {
      const size = Math.max(1.1, rad * s),
        rr = size * size
      x = x * s + n / 2
      z = z * s + n / 2
      const x0 = Math.max(0, Math.floor(x - size)),
        x1 = Math.min(n - 1, Math.ceil(x + size))
      const z0 = Math.max(0, Math.floor(z - size)),
        z1 = Math.min(n - 1, Math.ceil(z + size))
      for (let j = z0; j <= z1; j++)
        for (let i = x0; i <= x1; i++) {
          const d = ((i - x) ** 2 + (j - z) ** 2) / rr
          if (d > 1) continue
          const local = (1 - MathUtils.smoothstep(d, 0.085, 1)) * gain
          const k = i + j * n
          field[k] = Math.max(field[k], Math.round(local * 255))
        }
    }
    let off = 0
    mark(0, 0, radius * 2.08, 0.96)
    for (let grid = 0; grid < g.lodGrids.length; grid += 3) {
      const rows = g.lodGrids[grid],
        sides = g.lodGrids[grid + 1]
      const end = off + (rows + 1) * (sides + 1)
      if (!grid) {
        for (let i = off; i < off + sides; i += 2) mark(p.getX(i), p.getZ(i), radius * 0.69, 0.82)
      } else if (g.rigLinks[grid] === -1) {
        let prev
        for (let ii = off; ii < end; ii += sides + 1) {
          let x = 0,
            z = 0,
            h = 0,
            width = 0
          for (let j = ii; j < ii + sides; j++) {
            x += p.getX(j) / sides
            z += p.getZ(j) / sides
            h = Math.max(h, p.getY(j))
          }
          for (let j = ii; j < ii + sides; j++)
            width = Math.max(width, Math.hypot(p.getX(j) - x, p.getZ(j) - z))
          const w = width * 1.68 + 0.021
          const gain = 0.817 * MathUtils.smoothstep(h, 0.001, 0.025)
          mark(x, z, w, gain)
          if (prev) {
            const m = Math.min(8, Math.ceil(Math.hypot(x - prev.x, z - prev.z) / (0.46 * w)))
            for (let k = 1; k < m; k++) {
              const t = k / m,
                v = 1 - t
              mark(t * x + v * prev.x, t * z + v * prev.z, t * w + v * prev.w, t * gain + v * prev.gain)
            }
          }
          prev = { x, z, w, gain }
        }
      }
      off = end
    }
    texture.needsUpdate = true
  }
  return { texture, extent, update }
}
