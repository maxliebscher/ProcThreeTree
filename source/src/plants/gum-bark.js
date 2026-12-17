// Scales are whole numbers of shedding patches around and along a tile.
// Contrast controls how far the exposed and retained layers differ in value.
// The editor's bark colour remains the base pigment for every layer.
const shed = (type, across, along, contrast, warm, cool, style = 'sheet') => ({
  type,
  across,
  along,
  contrast,
  warm,
  cool,
  style,
})
const pale = shed('smooth', 5, 3, 0.19, 0.065, 0.07)
const blue = shed('spotted', 6, 3, 0.42, 0.077, 0.136)
const skins = {
  'River Red Gum': shed('spotted', 6, 3, 0.41, 0.132, 0.132),
  'Blakely’s Red Gum': blue,
  'Snow Gum': shed('spotted', 7, 2, 0.57, 0.224, 0.22),
  'Sydney Red Gum': shed('spotted', 5, 4, 0.38, 0.143, 0.081),
  'Spotted Gum': shed('spotted', 13, 10, 0.49, 0.061, 0.135, 'dimple'),
  'Ghost Gum': shed('spotted', 5, 2, 0.06, 0.017, 0.028, 'powder'),
  'Scribbly Gum': shed('scribbly', 6, 4, 0.18, 0.072, 0.071, 'gallery'),
  'Mountain Grey Gum': blue,
  Karri: shed('spotted', 4, 2, 0.42, 0.164, 0.14),
  'Salmon Gum': shed('satin', 5, 2, 0.26, 0.147, 0.065),
  'Lemon-scented Gum': pale,
  'Mountain Gum': pale,
  'Yellow Gum': pale,
  Wandoo: shed('smooth', 6, 3, 0.3, 0.095, 0.078),
  'Forest Red Gum': shed('mottled', 6, 3, 0.47, 0.115, 0.126),
}

export function gumSkin(type, species) {
  const skin = skins[species]
  return skin?.type === type ? skin : null
}

export function shedBark(skin, { noise }, settings) {
  if (!skin) return null
  const period = (n) => Math.max(2, Math.round(n / (settings.grooveScale ?? 1)))
  const nx = period(skin.across),
    ny = period(skin.along)
  const depth = settings.grooveDepth ?? 1
  const { style, contrast } = skin
  const smooth = (x) => {
    const t = Math.max(0, Math.min(1, x))
    return t * t * (3 - 2 * t)
  }
  return (sample, u, v) => {
    const { drift, grain, chip, grit, scar } = sample
    const x = u + 0.058 * drift + 0.018 * grain + 0.008 * chip
    const y = v + 0.074 * grain + 0.028 * chip
    const breakup = smooth(0.46 + 1.23 * drift + 0.24 * grain)
    const age =
      (0.64 - 0.3 * breakup) * noise(x, y, nx, ny) +
      (0.36 + 0.3 * breakup) * noise(x, y, nx * 2, ny * 2) +
      0.052 * chip +
      0.024 * grit
    const band =
      0.41 * smooth((age - 0.33) * 19) +
      0.38 * smooth((age - 0.55) * 23) +
      0.21 * smooth((age - 0.71) * 26)
    const peel = Math.min(Math.abs(age - 0.35), Math.abs(age - 0.57), Math.abs(age - 0.73))
    const edge = smooth(1 - 30 * peel) * smooth(0.7 + 0.9 * grain + 0.75 * chip)
    const seam = noise(x, y, nx * 4, Math.max(2, Math.round(ny / 2))) + 0.13 * grain
    const ribbon = style === 'sheet' ? smooth((seam - 0.72) * 12) * smooth(0.75 + 1.5 * drift) : 0
    const lip = ribbon * smooth(1 - Math.abs(seam - 0.78) * 17)
    const dimple = style === 'dimple' ? smooth((noise(x, y, nx, ny) - 0.62) * 4.2) : 0
    const powder = style === 'powder' ? smooth(0.52 + 0.74 * chip + 0.58 * grit + 0.3 * drift) : 0
    let gallery = 0
    if (style === 'gallery') {
      const trail =
        3 * u +
        0.28 * Math.sin(4 * Math.PI * v) +
        0.131 * Math.sin(14 * Math.PI * v) +
        0.057 * Math.sin(46 * Math.PI * v + 2 * Math.PI * u) +
        0.048 * chip
      gallery =
        smooth(1 - 70 * Math.abs(trail - Math.round(trail))) * smooth((noise(x, y, 5, 6) - 0.44) * 5)
    }
    sample.groove = contrast * (edge * 0.26 + 0.33 * dimple + 0.21 * ribbon) + 0.16 * gallery
    sample.relief =
      scar +
      depth *
        (0.029 * drift +
          0.016 * grain +
          contrast * (0.081 * band + 0.086 * edge + 0.17 * lip - 0.18 * dimple - 0.038 * ribbon) -
          0.025 * gallery +
          0.021 * powder)
    sample.stain =
      contrast * (band - 0.5 - 0.1 * edge - 0.17 * dimple - 0.12 * ribbon) -
      0.23 * gallery +
      0.043 * powder
    sample.fleck = band
    sample.peelRoughness = 0.13 * band + 0.12 * powder - 0.11 * dimple + 0.046 * ribbon
  }
}
