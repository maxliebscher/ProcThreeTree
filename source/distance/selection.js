export function validateThresholds(values, count) {
  if (
    values?.length !== count ||
    !Array.isArray(values) ||
    values.some((v, i) => !Number.isFinite(v) || v <= 0 || (i && v * 1.22 >= values[i - 1] * 0.86))
  ) {
    throw RangeError('Expected descending, non-overlapping projected-height bands')
  }
}

export function hardLevel(size, thresholds, previous) {
  let level = previous
  while (level < thresholds.length && size < thresholds[level]) level++
  while (level > 0 && size >= thresholds[level - 1] * 1.08) level--
  return level
}

export const smooth = (t) => t * t * (3 - 2 * t)

// A stationary observer gets a constant answer. Retreating along the same
// path exactly reverses the morph. Endpoints have zero derivative.
export function spatialLevel(size, thresholds, start = 0) {
  let i = start
  for (; i < thresholds.length; i++) {
    const x = size / thresholds[i]
    if (x >= 1.22) return i - start
    if (x > 0.86) return i - start + smooth((1.22 - x) / 0.36)
  }
  return i - start
}
