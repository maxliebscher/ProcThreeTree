const { sin, abs, max, min, round, PI } = Math
const tau = PI * 2
const saturate = (x) => max(0, min(1, x))
function soft(x) {
  const t = saturate(x)
  return t * t * (3 - 2 * t)
}

export function supportsMatureBark(p) {
  return ['English Oak', 'Weeping Willow', 'Sweet Chestnut'].includes(p.species)
}

export function nativeBark(p) {
  return (
    supportsMatureBark(p) &&
    p.barkSource === 'native' &&
    p.barkType === (p.species === 'English Oak' ? 'furrowed' : 'reticulate')
  )
}

// Integer periods keep the wood seamless over either repeat. Both the
// displaced trunk and the normal, height and cavity maps use this field.
export function matureField(p, noise, cells) {
  if (!p.matureBark || !nativeBark(p)) return
  const oak = p.species === 'English Oak'
  const chestnut = p.species === 'Sweet Chestnut'
  const period = (n) => max(2, round(n / p.grooveScale))
  const major = period(oak ? 31 : chestnut ? 24 : 20)
  const minor = period(oak ? 53 : 51)
  const lean = chestnut ? 0.042 : 0
  return (s, u, v) => {
    const { grain, chip, grit, drift, scar } = s
    // Old willow and chestnut ridges run through several local cracks.
    // The oak has shorter, interlocking boards and more cross breaks.
    const warp = noise(u + 0.012 * grain, v, 11, 4) - 0.5
    const x = s.x + 0.035 * warp + 0.008 * sin(tau * v + 5 * drift) + lean * sin(tau * v + drift)
    const y = s.y + 0.046 * drift
    const fibres = noise(x, y, 68, 9) - 0.5
    const join = noise(x, y, 24, 7) - 0.5
    const face = noise(x + 0.003 * fibres, y, major + 6, 3)
    const edge = cells(x + 0.008 * join + 0.003 * fibres, y, major, oak ? 6 : 5)
    const plate = cells(x + 0.0026 * grit, y + 0.022 * fibres, minor, oak ? 23 : 12)
    const width = 0.91 + 0.69 * grain + 0.31 * chip + 0.18 * fibres
    const shoulder = 1 - soft(edge * 2.7 * width)
    const inner = 1 - soft((edge + 0.023 * fibres + 0.025 * grit) * 9 * width)
    const split = (1 - soft((plate + 0.054 * fibres) * 8.4)) * soft(0.63 + 1.24 * join + 0.66 * chip)
    const seam = (1 - soft(abs(fibres + 0.38 * chip) * 14)) * soft(0.44 + grain - drift)
    s.x = x
    s.y = y
    s.face = face
    s.edge = edge
    s.groove = saturate(0.24 * shoulder + 0.45 * inner + 0.6 * split + 0.31 * seam)
    s.fleck = split
    s.stain = 0.27 * (face - 0.5) + 0.22 * join + 0.25 * fibres + 0.098 * drift
    s.relief =
      scar +
      p.grooveDepth *
        (0.26 * (face - 0.5) +
          0.121 * chip +
          0.077 * grit +
          0.18 * fibres -
          0.182 * shoulder -
          0.154 * inner -
          0.232 * split -
          0.11 * seam)
  }
}
