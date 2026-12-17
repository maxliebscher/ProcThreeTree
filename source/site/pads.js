import * as T from 'three'
import { random } from '../src/rules.js'
import { saturate, turn } from './wood.js'

const { sin, cos, min, max, sqrt, floor, ceil } = Math
const n = 384
const byte = (f) => Math.round(255 * saturate(f))
let generated

// A small physical-scale chart for moss. Paint each cushion as overlapping
// sprays of tapered leaflets. Their relative heights drive ambient shadow
// and the derivative normal, with only two bytes left for tip and age.
function growPads() {
  const rng = random(0xe4c3b967)
  const elevation = new Float32Array(n * n)
  const pigment = new Float32Array(n * n),
    green = new Float32Array(n * n)
  const data = new Uint8Array(n * n * 4)
  for (let i = 0; i < elevation.length; i++) {
    elevation[i] = rng() * 0.23
    pigment[i] = rng() * 0.31
    green[i] = rng()
  }
  for (let cluster = 0; cluster < 1930; cluster++) {
    const cx = rng() * n,
      cy = rng() * n,
      dir = rng() * turn
    const age = rng(),
      vigor = rng()
    const length = 3.5 + 5.6 * rng(),
      root = 0.4 + 1.9 * rng()
    const count = floor(7 + 7 * rng())
    for (let i = 0; i < count; i++) {
      const section = i / count
      const angle = dir + i * 2.399963 + (rng() - 0.5) * 0.51
      const dx = cos(angle),
        dy = sin(angle)
      const reach = length * (1.12 - 0.69 * section) * (0.78 + 0.46 * rng())
      const w = 0.76 + 1.43 * rng()
      const pigmentBase = 0.13 + 0.33 * vigor + 0.12 * section
      const half = reach * 0.5
      const x0 = cx + dx * half,
        y0 = cy + dy * half
      const range = ceil(half + w)
      for (let y = floor(y0) - range; y <= floor(y0) + range; y++)
        for (let x = floor(x0) - range; x <= floor(x0) + range; x++) {
          const a = x - cx,
            b = y - cy,
            t = (a * dx + b * dy) / reach
          if (t < 0 || t > 1) continue
          const u = (a * dy - b * dx) / w,
            core = 1 - u * u - (t - 0.36) ** 2 * 2.33
          if (core < 0) continue
          const pos = ((n + x) % n) + n * ((n + y) % n)
          const h = root + section + 0.34 * core + 0.56 * t - 0.36 * (1 - core)
          if (h <= elevation[pos]) continue
          elevation[pos] = h
          pigment[pos] = pigmentBase + 0.27 * t + 0.15 * core
          green[pos] = age + 0.092 * section
        }
    }
  }
  const at = (x, y) => elevation[((x + n) % n) + ((y + n) % n) * n]
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = x + y * n
      const dx = at(x + 1, y) - at(x - 1, y),
        dy = at(x, y + 1) - at(x, y - 1)
      const lift = elevation[k] - (at(x + 3, y) + at(x - 3, y) + at(x, y - 3) + at(x, y + 3)) * 0.25
      const m = 0.5 / sqrt(dx * dx + dy * dy + 0.7)
      data[4 * k] = byte(0.1 + 0.81 * pigment[k] + min(0.11, max(-0.3, lift * 0.26)))
      data[4 * k + 1] = byte(green[k])
      data[4 * k + 2] = byte(0.5 - dx * m)
      data[4 * k + 3] = byte(0.5 - dy * m)
    }
  return data
}

export function padTexture() {
  generated ??= growPads()
  const t = new T.DataTexture(generated, n, n, T.RGBAFormat)
  t.name = 'Moss tufts'
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.generateMipmaps = true
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}
