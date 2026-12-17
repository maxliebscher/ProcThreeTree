// Card thinning widens the remaining sprays. Shorten only those that
// would cross the local soil, about their recorded growth pivot. This
// keeps the shoot base, local orientation and source identity unchanged.
export function seatSprays(g, ground = 0.012) {
  const frames = g.leafFrames,
    pos = g.attributes.position
  if (!frames?.length) return 0
  const per = pos.count / (frames.length / 11)
  if (!Number.isInteger(per)) return 0
  let clips = 0
  for (let k = 0, base = 0; k < frames.length; k += 11, base += per) {
    let low = Infinity
    for (let i = base; i < base + per; i++) low = Math.min(low, pos.getY(i))
    if (low >= ground) continue
    const x = frames[k + 1],
      y = frames[k + 2],
      z = frames[k + 3]
    if (y <= ground) continue
    const scale = (y - ground) / (y - low)
    for (let i = base; i < base + per; i++) {
      pos.setXYZ(
        i,
        x + scale * (pos.getX(i) - x),
        y + scale * (pos.getY(i) - y),
        z + scale * (pos.getZ(i) - z),
      )
      const wind = g.attributes.wind
      if (wind) wind.setW(i, wind.getW(i) * scale)
    }
    frames[k + 8] *= scale
    frames[k + 9] *= scale
    clips++
  }
  if (clips) {
    g.computeBoundingSphere()
    if (g.boundingBox) g.computeBoundingBox()
  }
  return clips
}
