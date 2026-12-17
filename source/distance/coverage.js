// A branch with few competing leaves should retain the sky behind it. Build
// a coarse, area-weighted field of the *source* blades in tree-local metres.
// Each surviving carrier then estimates how much nearby area it represents.
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

function field(tree) {
  const source = tree.children[1].geometry,
    frames = source.leafFrames
  const n = frames.length / 11
  let total = 0,
    span = 0
  for (let j = 0; j < frames.length; j += 11) {
    total += frames[j + 8] * frames[j + 9]
    span += frames[j + 9]
  }
  const { max, min } = tree.bounds
  const width = max.x - min.x,
    height = max.y - min.y,
    depth = max.z - min.z
  const longest = Math.max(width, height, depth)
  const cells = clamp(Math.round((0.47 * n * longest) / span), 14, 42)
  const scale = (cells - 3) / longest,
    layer = cells * cells
  const volume = new Float32Array(layer * cells),
    subset = new Float32Array(volume.length)
  const taps = new Float32Array(n * 4)
  const fill = total / Math.max(0.001, height * (width + depth))
  function deposit(data, i, area) {
    const b = taps[i],
      f = taps[i + 1],
      g = taps[i + 2],
      h = taps[i + 3]
    const lo = area * (1 - h),
      hi = area * h,
      b2 = b + layer
    data[b] += (1 - f) * (1 - g) * lo
    data[b + 1] += f * (1 - g) * lo
    data[b + cells] += (1 - f) * g * lo
    data[b + cells + 1] += f * g * lo
    data[b2] += (1 - f) * (1 - g) * hi
    data[b2 + 1] += f * (1 - g) * hi
    data[b2 + cells] += (1 - f) * g * hi
    data[b2 + cells + 1] += f * g * hi
  }
  function sample(data, i) {
    const b = taps[i],
      f = taps[i + 1],
      g = taps[i + 2],
      h = taps[i + 3]
    const b2 = b + layer
    const lo =
      ((1 - f) * data[b] + f * data[b + 1]) * (1 - g) +
      ((1 - f) * data[b + cells] + f * data[b + cells + 1]) * g
    const hi =
      ((1 - f) * data[b2] + f * data[b2 + 1]) * (1 - g) +
      ((1 - f) * data[b2 + cells] + f * data[b2 + cells + 1]) * g
    return lo * (1 - h) + hi * h
  }
  for (let j = 0, k = 0; j < frames.length; j += 11, k += 4) {
    const x = frames[j + 4],
      y = frames[j + 5],
      z = frames[j + 6],
      w = frames[j + 7]
    const l = frames[j + 9]
    const px = clamp(1 + (frames[j + 1] - min.x + l * (x * y - z * w)) * scale, 0, cells - 2)
    const py = clamp(1 + (frames[j + 2] - min.y + l * (0.5 - x * x - z * z)) * scale, 0, cells - 2)
    const pz = clamp(1 + (frames[j + 3] - min.z + l * (y * z + x * w)) * scale, 0, cells - 2)
    const ix = Math.floor(px),
      iy = Math.floor(py),
      iz = Math.floor(pz)
    taps[k] = ix + iy * cells + iz * layer
    taps[k + 1] = px - ix
    taps[k + 2] = py - iy
    taps[k + 3] = pz - iz
    deposit(volume, k, frames[j + 8] * l)
  }
  return {
    frames,
    total,
    fill,
    volume,
    subset,
    sample,
    deposit,
    needles: Boolean(source.userData.coniferShoots),
  }
}

function distribute(data, geometry) {
  const { frames, total, fill, volume, subset, sample, deposit, needles } = data
  const rows = geometry.leafFrames
  const position = geometry.attributes.position
  const weights = new Float32Array(rows.length / 11)
  const unmodified = position.array
  let represented = 0,
    kept = 0,
    weighted = 0
  subset.fill(0)
  for (let j = 0; j < rows.length; j += 11) {
    const id = rows[j],
      i = id * 11
    const area = frames[i + 8] * frames[i + 9]
    kept += area
    represented += rows[j + 8] * rows[j + 9]
    deposit(subset, id * 4, area)
  }
  const density = represented / total
  const fraction = kept / total
  for (let j = 0; j < rows.length; j += 11) {
    const slot = rows[j] * 4
    const local = (sample(volume, slot) * fraction) / Math.max(1e-8, sample(subset, slot))
    const gain = clamp(local ** 0.26, 0.74, 1.27)
    weighted += gain * gain * rows[j + 8] * rows[j + 9]
    weights[j / 11] = gain
  }
  // The stock card enlargement is capped at far levels. Recover part of
  // the resulting deficit, biasing width to keep the silhouette compact.
  // Needles represent entire sprays and tend to overfill at mid range.
  // These bounded envelopes are calibrated for the stock WebGL tree maps.
  const floor = needles
    ? clamp(0.565 + 0.43 * fraction, 0.57, 0.71)
    : clamp(0.69 - 0.073 * (fill - 3.8), 0.53, 0.69)
  const compensate = Math.sqrt(needles ? clamp(floor / density, 0.77, 1.64) : clamp(floor / density, 1, 1.9))
  const gain = compensate * Math.sqrt(represented / Math.max(weighted, 1e-9))
  const shape = needles ? 0.95 : 0.94
  const values = new Float32Array(unmodified.length)
  for (let j = 0; j < rows.length; j += 11) {
    const k = (j / 11) * 12
    const weight = clamp(weights[j / 11] * gain, 0.72, 1.55)
    const length = clamp(Math.pow(weight, 0.81) * shape, 0.72, 1.32)
    const width = clamp((weight * weight) / length, 0.72, 1.72)
    for (let axis = 0; axis < 3; axis++) {
      const base = rows[j + 1 + axis]
      for (let side = 0; side < 2; side++) {
        const i = k + axis + 6 * side
        const center = 0.5 * (unmodified[i] + unmodified[i + 3])
        const mid = base + (center - base) * length
        const radius = (unmodified[i] - center) * width
        values[i] = mid + radius
        values[i + 3] = mid - radius
      }
    }
  }
  return {
    density,
    fill,
    compensate,
    set(enabled) {
      const next = enabled ? values : unmodified
      if (position.array !== next) {
        position.array = next
        position.needsUpdate = true
      }
    },
  }
}

export function balanceCoverage(tree, levels) {
  const data = field(tree)
  const adjustment = levels.map((level) => distribute(data, level.model.children[1].geometry))
  const set = (enabled) => {
    for (const layer of adjustment) layer.set(enabled)
  }
  set(true)
  return set
}
