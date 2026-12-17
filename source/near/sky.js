// A sparse field of projected blade area. Probe the hemisphere at occupied
// cells only. First moments approximate the direction of the nearest opening.
import { Vector3, MathUtils } from 'three'
const { abs, min, max, floor, exp, sqrt, cos, sin, hypot } = Math
export function crownLight(tree, { neighbours = [], height = tree.recipe.height } = {}) {
  const frames = tree.children[1].geometry.leafFrames
  const b = tree.bounds,
    pitch = max(0.17, height / 51, (b.max.x - b.min.x) / 84, (b.max.z - b.min.z) / 84)
  const N = 4 + Math.ceil((b.max.x - b.min.x) / pitch),
    M = 5 + Math.ceil((b.max.z - b.min.z) / pitch),
    H = 5 + Math.ceil((b.max.y - b.min.y) / pitch)
  const stride = N * M,
    size = H * stride,
    density = new Float32Array(size),
    sky = new Float32Array(size * 3)
  const x0 = b.min.x - 2 * pitch,
    y0 = b.min.y - 2 * pitch,
    z0 = b.min.z - 2 * pitch
  function at(x, y, z) {
    return floor((x - x0) / pitch) + N * floor((z - z0) / pitch) + stride * floor((y - y0) / pitch)
  }
  const sites = new Set()
  for (let i = 0; i < frames.length; i += 11) {
    const cell = at(frames[i + 1], frames[i + 2], frames[i + 3])
    // A cutout blocks less of the sky than its enclosing rectangle.
    density[cell] += (frames[i + 9] * frames[i + 8] * 0.22) / (pitch * pitch)
    sites.add(cell)
  }
  const taps = []
  for (let k = 0; k < 13; k++) {
    const vertical = 0.27 + (0.73 * k) / 12,
      r = sqrt(1 - vertical ** 2),
      x = cos(k * 2.39996323) * r,
      z = sin(k * 2.39996323) * r
    const path = []
    for (let i = 1; i <= 13; i++) {
      const dx = Math.round(i * x),
        dz = Math.round(i * z),
        dy = Math.round(i * vertical)
      const d = dx + dz * N + dy * stride
      if (path.at(-1)?.d !== d) path.push({ dx, dz, dy, d, fade: 1 / (1 + 0.065 * i) })
    }
    taps.push({ path, x, z, w: 0.6 + 0.4 * vertical })
  }
  const normalization = 1 / taps.reduce((s, t) => s + t.w, 0)
  let mn = 1,
    mx = 0
  for (const cell of sites) {
    const a = cell % N,
      c = floor(cell / N) % M,
      h = floor(cell / stride)
    const px = x0 + (a + 0.5) * pitch,
      py = y0 + (h + 0.5) * pitch,
      pz = z0 + (c + 0.5) * pitch
    let open = 0,
      u = 0,
      v = 0
    for (const tap of taps) {
      let depth = density[cell] * 0.19
      for (const step of tap.path) {
        if (
          depth > 4 ||
          a + step.dx <= 0 ||
          a + step.dx >= N - 1 ||
          c + step.dz <= 0 ||
          c + step.dz >= M - 1 ||
          h + step.dy >= H
        )
          break
        const j = cell + step.d
        depth +=
          (density[j] * 0.54 + 0.115 * (density[j + 1] + density[j - 1] + density[j + N] + density[j - N])) *
          step.fade
      }
      for (const other of neighbours) {
        const x = other.x - px,
          z = other.z - pz,
          m = other.top - py
        if (m <= 0) continue
        const inFront = x * tap.x + z * tap.z
        if (inFront <= 0 || inFront > m * 2.1) continue
        const d = abs(x * tap.z - z * tap.x)
        depth +=
          0.9 * (1 - MathUtils.smoothstep(d, 0.25, other.radius)) * (1 - MathUtils.smoothstep(inFront, 2, 10))
      }
      const w = Math.exp(-depth) * tap.w * normalization
      open += w
      u += w * tap.x
      v += w * tap.z
    }
    sky[cell * 3] = open
    sky[cell * 3 + 1] = u / max(0.054, open)
    sky[cell * 3 + 2] = v / max(0.054, open)
    mn = min(mn, open)
    mx = max(mx, open)
  }
  return {
    get(p, dir) {
      const i = at(p.x, p.y, p.z) * 3
      dir.set(sky[i + 1], 0.36, sky[i + 2]).normalize()
      return sky[i]
    },
    stats: { pitch, cells: sites.size, min: mn, max: mx },
  }
}
