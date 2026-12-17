// Correct the lowest mips *per shoot*. At 2x2 texels within an atlas
// cell the thin twigs can be averaged out by every bilinear texture fetch.
// Fit the alpha threshold against interpolated sub-texel samples in the
// actual atlas neighbourhood, including the gutter shared with adjacent cells.
import { foliageMips } from '../src/foliage-mips.js'
function lookup(p, n, x, y) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j
  const a = Math.max(0, i),
    b = Math.max(0, j),
    c = Math.min(i + 1, n - 1),
    d = Math.min(j + 1, n - 1)
  return (
    (1 - v) * ((1 - u) * p[4 * (a + b * n) + 3] + u * p[4 * (c + b * n) + 3]) +
    v * ((1 - u) * p[4 * (a + d * n) + 3] + u * p[4 * (c + d * n) + 3])
  )
}
export function preserveSprays(src, n, strength = 1) {
  const levels = foliageMips(src, n, true)
  const fill = new Float64Array(4)
  for (let y = (n * 3) / 4; y < n; y++)
    for (let x = 0; x < n; x++)
      if (src[4 * (x + y * n) + 3] >= 110) fill[Math.floor((x * 4) / n)] += 16 / (n * n)
  for (let k = 0; k < levels.length; k++) {
    const w = n >> (k + 1)
    if (w > 64) continue
    const pixels = levels[k],
      side = w / 4
    if (w === 1) break
    if (w === 2) {
      for (let id of [11, 15]) pixels[id] = Math.max(112, pixels[id])
      continue
    }
    for (let repeat = 0; repeat < 3; repeat++)
      for (let tile = 0; tile < 4; tile++) {
        const vals = new Float32Array(24 * 24)
        for (let x = 0; x < 24; x++)
          for (let y = 0; y < 24; y++) {
            vals[x + 24 * y] = lookup(
              pixels,
              w,
              (tile + (x + 0.5) / 24) * side - 0.5,
              (3 + (y + 0.5) / 24) * side - 0.5,
            )
          }
        vals.sort()
        const cut = vals[Math.round((1 - fill[tile]) * (vals.length - 1))]
        const delta = Math.pow(Math.max(0.86, Math.min(1.48, 110 / Math.max(1, cut))), strength)
        for (let y = 3 * side; y < w; y++)
          for (let x = tile * side; x < (tile + 1) * side; x++) {
            const i = (y * w + x) * 4 + 3
            pixels[i] = Math.min(255, Math.round(pixels[i] * delta))
          }
      }
  }
  return levels
}
