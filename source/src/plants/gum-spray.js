import { presetHeight, random } from '../rules.js'

export const sprayWidth = 0.42

// Cluster blades on native crowns only. Grafting a gum leaf onto another
// species must transfer the blade, not the original tree's shoot spacing.
export function gumSprayScale(p, profile) {
  if (!profile.adultLength || profile.blade !== p.species || p.leafForm !== 'native') return 0
  const span = presetHeight(p.species) / profile.adultLength
  return Math.min(6, Math.max(1.8, 0.29 * Math.sqrt(span)))
}

// Reuse the native blade in tile zero, including its veins, colour and
// cutout. All coordinates below are in fractions of the shoot length.
export function paintGumSpray(p, profile, { albedo, orm, height, n }) {
  const scale = gumSprayScale(p, profile)
  if (!scale) return
  const rand = random(p.seed + 419)
  const side = n / 2
  const span = 2 * sprayWidth
  const length = 1 / scale
  for (let y = 0; y < side; y++) {
    for (let i = y * n + side; i < (y + 1) * n; i++) {
      albedo[i * 4 + 3] = 0
      height[i] = 0
    }
  }
  function stamp(x, y, dx, dy, stem = false) {
    const len = Math.hypot(dx, dy)
    const radius = stem ? Math.max(0.6 / side, length * 0.018) : len * profile.width
    const shade = stem ? 0.68 : 0.78 + 0.36 * rand()
    const column = (u) => Math.floor((0.5 + u / span) * side)
    const left = Math.max(1, column(x + Math.min(0, dx) - radius))
    const right = Math.min(side - 2, column(x + Math.max(0, dx) + radius))
    const low = Math.max(1, Math.floor((y - radius) * side))
    const high = Math.min(side - 2, Math.ceil((y + dy + radius) * side))
    for (let row = low; row <= high; row++) {
      const v = (row + 0.5) / side - y
      for (let col = left; col <= right; col++) {
        const u = ((col + 0.5) / side - 0.5) * span - x
        const along = (u * dx + v * dy) / (len * len)
        const across = 0.5 + (u * dy - v * dx) / (2 * len * radius)
        if (along < 0 || along >= 1 || across < 0 || across >= 1) continue
        const src = Math.floor(along * side) * n + Math.floor(across * side)
        const alpha = stem ? 255 : albedo[4 * src + 3]
        if (!alpha) continue
        const dst = row * n + side + col
        for (let c = 0; c < 3; c++) {
          albedo[4 * dst + c] = albedo[4 * src + c] * shade
          orm[4 * dst + c] = orm[4 * src + c]
        }
        albedo[4 * dst + 3] = alpha
        height[dst] = stem ? 0.04 : height[src] * length
      }
    }
  }
  const tip = 1 - length
  const lean = (rand() - 0.5) * 0.12
  stamp(0, 0, lean, tip, true)
  stamp(lean, tip, -lean, length)
  const ranks = Math.round(scale * 2)
  for (let j = 0; j < ranks; j++) {
    const t = (j + 0.2 + 0.6 * rand()) / ranks
    const sign = j % 2 ? 1 : -1
    const x = lean * t,
      y = tip * t
    const reach = (0.32 - 0.34 * length) * (1 - 0.65 * t * t)
    const dx = sign * reach * (0.68 + rand() * 0.32)
    const dy = Math.min(tip - y, Math.abs(dx) * (0.5 + rand()))
    stamp(x, y, dx, dy, true)
    const count = Math.ceil(2 + (6 * Math.hypot(dx, dy)) / length)
    for (let i = 0; i < count; i++) {
      const a = (i + 0.5) / count
      const angle = sign * (0.36 + (i % 2 ? 0.56 : -0.56) + 0.68 * (rand() - 0.5))
      const size = length * (0.7 + 0.32 * rand())
      const base = x + dx * a
      const limit = Math.max(0, sprayWidth - Math.abs(base) - size * profile.width)
      const lateral = Math.min(limit, Math.max(-limit, size * Math.sin(angle)))
      stamp(base, y + dy * a, lateral, Math.sqrt(size * size - lateral * lateral))
    }
  }
}
