import * as T from 'three'
import { random } from '../src/rules.js'
import { saturate, turn } from './wood.js'

const { atan2, cos, floor, max, sin, sqrt } = Math
const smooth = T.MathUtils.smoothstep
const size = 384
const bytes = (x) => Math.round(saturate(x) * 255)
let pixels = null

// Tileable density, foliose rosettes and their microrelief share one local
// height field. Generate once per session, including headless builds.
function makePixels() {
  const data = new Uint8Array(size * size * 4),
    heights = new Float32Array(size * size)
  const density = new Float32Array(size * size),
    patch = new Float32Array(size * size)
  const rng = random(0xd0a6b1)
  for (const [n, gain] of [
    [6, 0.42],
    [12, 0.24],
    [24, 0.139],
    [48, 0.095],
    [96, 0.075],
    [192, 0.047],
    [384, 0.038],
  ]) {
    const cells = Float32Array.from({ length: n * n }, () => rng() - 0.5)
    for (let j = 0; j < size; j++) {
      const v = (j * n) / size,
        y = floor(v),
        r = (v - y) ** 2 * (3 - 2 * (v - y))
      const next = ((y + 1) % n) * n
      for (let i = 0; i < size; i++) {
        const u = (i * n) / size,
          x = floor(u),
          f = (u - x) ** 2 * (3 - 2 * (u - x)),
          b = (x + 1) % n
        const a = cells[y * n + x] * (1 - f) + cells[y * n + b] * f
        const c = cells[next + x] * (1 - f) + cells[next + b] * f
        density[i + j * size] += (a * (1 - r) + c * r) * gain
      }
    }
  }
  // Young colonies have a lobed spreading rim and a slightly darker centre.
  for (let n = 0; n < 240; n++) {
    const radius = 3 + 18 * rng() ** 2,
      extent = Math.ceil(1.7 * radius)
    const x = floor(rng() * size),
      y = floor(rng() * size),
      a = rng() * turn
    const scale = 0.54 + 0.59 * rng(),
      lobes = 4 + floor(9 * rng())
    for (let v = -extent; v <= extent; v++)
      for (let u = -extent; u <= extent; u++) {
        const i = ((x + u + size) % size) + ((y + v + size) % size) * size
        const angle = atan2(v, u)
        const rad = sqrt(u * u + (v * v) / (scale * scale)) / radius
        const depth =
          rad * (1 + 0.19 * sin(lobes * angle + a) + 0.097 * cos(17 * angle + a) + 0.64 * density[i])
        if (depth > 1.17) continue
        const lobe = 1 - smooth(depth + (0.5 - rng()) * 0.19, 0.68, 1.05)
        const crust = 0.48 + 0.38 * smooth(depth, 0.06, 0.65) + 0.13 * rng()
        patch[i] = max(patch[i], lobe * crust)
      }
  }
  for (let i = 0; i < heights.length; i++) {
    const hair = rng() ** 2
    data[i * 4] = bytes(0.5 + 1.52 * density[i])
    data[i * 4 + 1] = bytes(patch[i])
    heights[i] = 0.63 * density[i] + 0.37 * patch[i] + 0.24 * hair
  }
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const q = i + j * size
      const dx = heights[((i + 1) % size) + j * size] - heights[((i + size - 1) % size) + j * size]
      const dy = heights[i + ((j + 1) % size) * size] - heights[i + ((j + size - 1) % size) * size]
      data[q * 4 + 2] = bytes(0.5 - 1.6 * dx)
      data[q * 4 + 3] = bytes(0.5 - 1.6 * dy)
    }
  return data
}

export function growthField() {
  pixels ??= makePixels()
  return { data: pixels, width: size, height: size }
}

export function growthTexture() {
  const t = new T.DataTexture(growthField().data, size, size, T.RGBAFormat)
  t.name = 'Moss and lichen microrelief'
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 2
  t.needsUpdate = true
  return t
}

// This oblique projection is shared by the GPU mask and the anchors of the
// physical moss at the silhouette. No growth depends on the viewer.
export function colony(x, y, z, offset) {
  const u = (0.714 * x + 0.164 * y + 0.389 * z + offset) * size - 0.5
  const v = (-0.318 * x + 0.672 * y + 0.478 * z + offset * 0.71) * size - 0.5
  const a = floor(u),
    b = floor(v),
    f = u - a,
    g = v - b
  const col = ((a % size) + size) % size,
    row = ((b % size) + size) % size
  const u0 = col * 4,
    u1 = ((col + 1) % size) * 4
  const v0 = row * size * 4,
    v1 = ((row + 1) % size) * size * 4
  return (
    ((pixels[v0 + u0] * (1 - f) + pixels[v0 + u1] * f) * (1 - g) +
      (pixels[v1 + u0] * (1 - f) + pixels[v1 + u1] * f) * g) /
    255
  )
}
