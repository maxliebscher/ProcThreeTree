// Generate summer oak, birch and beech atlases. No source images or network required.
// The blade outline and its first two orders of veins share the same landmarks.
import { random } from '../src/rules.js'
import { deflateSync, gzipSync, crc32 } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const { abs, sin, cos, exp, sqrt, min, max, floor, round, hypot, pow, PI } = Math
const sat = (x) => min(1, max(0, x))
const smooth = (x) => ((x = sat(x)), x * x * (3 - 2 * x))
function hash(x, y) {
  let a = Math.imul(x, 0x68e31da4) ^ Math.imul(y, 0x1b56c4e9)
  a = Math.imul(a ^ (a >>> 13), 0x7feb352d)
  return ((a ^ (a >>> 15)) >>> 0) / 4294967296
}
function noise(x, y) {
  const i = floor(x),
    j = floor(y),
    a = smooth(x - i),
    b = smooth(y - j)
  return (
    (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) +
    (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b
  )
}
function union(a, b, k) {
  const h = max(k - abs(a - b), 0)
  return max(a, b) + h * h * (0.25 / k)
}
// Distance to the closest borders between softly warped vein-bounded cells.
function cells(x, y) {
  const ix = floor(x),
    iy = floor(y)
  let a = 30,
    b = 30
  for (let j = iy - 1; j <= iy + 1; j++)
    for (let i = ix - 1; i <= ix + 1; i++) {
      const r = i + 0.15 + 0.7 * hash(i + 707, j) - x,
        s = j + 0.15 + 0.7 * hash(j, i + 37) - y,
        d = r * r + s * s
      if (d < a) {
        b = a
        a = d
      } else if (d < b) b = d
    }
  return sqrt(b) - sqrt(a)
}
function chunk(type, data) {
  const block = Buffer.alloc(data.length + 12)
  block.writeUInt32BE(data.length)
  block.write(type, 4)
  data.copy(block, 8)
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4)
  return block
}
// Developer preview of the procedurally generated colour map.
function swatch(file, a, w, h) {
  const desc = Buffer.alloc(13)
  desc.writeUInt32BE(w)
  desc.writeUInt32BE(h, 4)
  desc[8] = 8
  desc[9] = 6
  const rows = Buffer.alloc((4 * w + 1) * h)
  for (let row = 0; row < h; row++)
    rows.set(a.subarray(row * 4 * w, (row + 1) * 4 * w), (h - 1 - row) * (4 * w + 1) + 1)
  writeFileSync(
    file,
    Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', desc),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}
const dim = +(process.argv[2] || 512)
const kind = process.argv[3] || 'summer'
if (!['summer','birch','beech','hazel'].includes(kind)) throw Error('Unknown atlas')
const birch=kind==='birch', oak=kind==='summer', hazel=kind==='hazel'
const n = 4 * dim
const data = new Uint8ClampedArray(n * n * 12)
const albedo = data.subarray(0, n * n * 4),
  normal = data.subarray(n * n * 4, n * n * 8),
  orm = data.subarray(n * n * 8)
function kAt(tile, x, y) {
  return 4 * ((floor(tile / 4) * dim + y) * n + (tile % 4) * dim + x)
}
for (let tile = 0; tile < 12; tile++) {
  const rng = random(838 + tile * 2087),
    curl = (rng() - 0.5) * 0.144,
    phase = 6.28 * rng(),
    breadth = 0.878 + 0.094 * rng()
  const N = oak ? (rng() < 0.65 ? 4 : 5) : (birch ? 6 : 8),
    age = tile >= 10 ? 0.88 : tile >= 8 ? 0.12 : 0.35 + 0.33 * rng()
  const dry = tile === 10 ? 0.41 : tile === 11 ? 0.23 : 0.011 + age * 0.042
  const damage = tile === 3 || tile === 7 || tile === 10 || tile === 11
  const lobes = [[], []],
    bites = [],
    spots = []
  for (let hand = 0; hand <= 1; hand++) {
    const skew = (0.18 + 0.32 * rng()) * (hand - 0.5) * (tile % 2 ? 1 : -1)
    for (let j = 0; j < N; j++) {
      const t = (j + 0.12 + 0.34 * rng() + skew) / N
      const f = (j + 0.36) / N
      const start = (oak?.106:.13) + (oak?.677:.724) * t
      // The lobes broaden as they approach the upper third. Their veins start at the midrib.
      const length = breadth * (0.55 + 0.47 * pow(sin(f * 2.85), 1.1)) * (0.845 + 0.135 * rng())
      const run = 0.034 + 0.13 * f + 0.037 * rng()
      const half = (0.186 / N) * (1.03 + 0.81 * rng()) + 0.011
      const width = 0.3 * length * (0.98 + 0.24 * rng())
      const endY = start + run
      const dx = length * 0.36,
        dy = run * 0.47,
        sl = 1 / hypot(dx, dy * 3)
      lobes[hand].push({
        start,
        length,
        run,
        half,
        endY,
        width,
        dx: dx * sl,
        dy: dy * 3 * sl,
        roll: rng() - 0.5,
      })
    }
  }
  for (let j = 0; j < (damage ? 9 : 0); j++) {
    let x = (0.42 + rng() * 0.51) * (rng() > 0.44 ? 1 : -1),
      y = 0.17 + rng() * 0.66
    const size = 0.03 + pow(rng(), 2) * 0.103
    for (let k = 0; k < 4; k++)
      bites.push([
        x + (rng() - 0.5) * size * 0.9,
        y + (rng() - 0.5) * size * 0.35,
        size * (0.41 + 0.38 * rng()),
      ])
  }
  for (let j = 0; j < 1 + age * 7; j++) {
    let x = (rng() - 0.5) * 1.6,
      y = 0.12 + 0.8 * rng()
    spots.push([x, y, 0.005 + rng() ** 2 * 0.031])
  }
  const H = new Float32Array(dim * dim)
  for (let row = 0; row < dim; row++)
    for (let col = 0; col < dim; col++) {
      let y = (row + 0.5) / dim
      let x = (2 * (col + 0.5)) / dim - 1 - curl * sin(PI * y) - 0.012 * sin(6.7 * y + phase) * y
      const u = abs(x),
        bias = tile * 6.28
      const px = x + bias,
        py = y * 3.14
      const broad = noise(px * 2.6, py * 2) - 0.5
      const grain = noise(px * 7.9, py * 7.1) - 0.5,
        fleck = noise(px * 34, py * 29) - 0.5
      const side = +(x >= 0)
      const f = sat((y - 0.098) / 0.865)
      const crown =
        (0.352 + 0.212 * f + 0.03 * sin(14 * y + phase) + 0.055 * broad) * sqrt(max(0, 1 - (2 * f - 1) ** 2))
      let edge = (crown - u) * 0.93
      // The two small auricles curl toward the short petiole.
      const earY = 0.13 + 0.021 * (side - 0.5) * sin(phase)
      edge = union(edge, 0.145 - hypot(u - 0.214, (y - earY + 0.16 * (u - 0.2)) * 3.06), 0.089)
      edge = union(edge, 0.14 - hypot(u - 0.094, (y - 0.141) * 2.54), 0.034)
      edge = union(edge, 0.272 - hypot(x - 0.015 * sin(phase), (y - 0.86) * 2.43), 0.055)
      let second = 0,
        third = 0,
        furrow = 0,
        thick = 0
      for (const l of lobes[side]) {
        const t = u / l.length
        const dx = u - l.length * 0.642,
          dy = (y - (l.start + 0.64 * l.run)) * 3
        const along = dx * l.dx + dy * l.dy,
          across = dy * l.dx - dx * l.dy
        const taper = 0.84 + 0.16 * sat(t * 1.6)
        const arc = sqrt((along / (l.width * 1.29)) ** 2 + (across / (l.half * 3 * taper)) ** 2)
        const petal = (1 - arc) * l.half * 3
        edge = union(edge, petal, 0.088)
        if (t > 1.17) continue
        const v = y - (l.start + l.run * (0.81 * t + 0.19 * t * t) + 0.013 * l.roll * sin(8 * t))
        const dist = abs(v) * 2.74
        const sideWeight = smooth((1.05 - t) * 4) * smooth((u + 0.013) * 34)
        const quarter = dist / (0.0036 + 0.006 * (1 - sat(t)))
        second = max(second, exp(-quarter * quarter * 0.66) * sideWeight)
        furrow = max(furrow, exp(-dist * 16) * sideWeight)
        const mid =
          t * 5 + dist * 5.2 + 0.22 * sin(t * 9 + l.roll) - 0.42 * l.roll + 0.25 * grain + 0.064 * fleck
        const phaseDist = abs(mid - Math.round(mid))
        const accents = sat(1 - t * 0.55) * smooth((0.22 - dist) * 12) * smooth((dist - 0.008) * 46)
        third = max(third, accents * exp(-phaseDist * 28))
        thick = max(thick, 0.45 * sideWeight * exp(-dist * 25))
      }
      // Birch has a double saw edge. Beech is broader in the middle with
      // softly undulating margins at the ends of the secondary veins.
      if(!oak){
        const f=sat((y-(birch?.144:.109))/(birch?.829:.855))
        const dTip=abs(2*f-1)
        const scallop=side?0:.32
        const saw=t=>2*abs(.5-(t-floor(t)))
        const margin=birch||hazel?
          (1-.049*saw(14*f+scallop)-.03*saw(34*f+scallop)):
          1-.022*cos((8.5*f+scallop)*2*PI)
        const contour=birch?
           min(pow(f/.255,.51),pow((1-f)/.745,1.04))*(.96+.06*cos(12*f)) :
           hazel?pow(sin(f*PI),.52)*(1.24-.55*f)*Math.min(1,.70+13*f) :pow(sin(f*PI),.68)*(1.02-.27*f)
        edge= min(.946,contour*breadth*margin) - u
        if(hazel&&f>.69)edge-=.12*sin(PI*(f-.69)/.31)
      }
      const petiole = y < 0.185 && u < 0.02 - 0.035 * y
      edge += 0.016 * grain + 0.011 * fleck + 0.0022 * (hash(row, col) - 0.5)
      for (const item of bites)
        edge = min(edge, hypot(x - item[0], (y - item[1]) * 3.04) - item[2] + 0.012 * fleck)
      const inside =
        ((y > 0.052 &&
          y < 0.981 &&
          edge > 0 &&
          u < 0.966 &&
          abs(x + curl * sin(PI * y) + 0.012 * sin(6.7 * y + phase) * y) < 0.988) ||
          petiole) &&
        y > 0.002 &&
        (!oak || y < 0.957 || 0.272 > hypot(x - 0.015 * sin(phase), (y - 0.86) * 2.43))
      const k = kAt(tile, col, row)
      const rib = exp(-pow(u / (0.017 - 0.0115 * y), 1.6))
      const stone = max(0.001, edge)
      const wear = smooth((dry * 0.18 + 0.019 + 0.021 * fleck - stone) * 31) * (0.56 + 0.44 * grain)
      let dot = 0
      for (let j = 0; j < spots.length; j++) {
        const p = spots[j],
          dx = x - p[0],
          dy = 3 * (y - p[1])
        if (abs(dx) > 0.056 || abs(dy) > 0.052) continue
        dot = max(dot, smooth(1.63 - (dx * dx + dy * dy) / (p[2] * p[2]) + 0.5 * fleck))
      }
      const cc = cells((px + py * 0.28 + 0.034 * grain) * 19, (py + 0.029 * grain) * 18)
      const cellular = exp(-cc * 18)
      const skin = noise(px * 69, py * 61) - 0.5,
        stain = noise(px * 12 + sin(y * 11), py * 9) - 0.5
      const yellow = sat((0.36 - age) * 1.4) + dry * 0.27 + stain * 0.14 + broad * 0.27
      const discolour = sat(0.8 * wear + dot + 0.67 * dry * smooth(6 * (stain + 0.29 * broad - 0.14)))
      const line = sat(0.93 * rib + 0.62 * second + 0.36 * third + 0.108 * cellular + (petiole ? 0.45 : 0))
      const light =
        0.93 +
        0.117 * broad +
        0.097 * grain +
        0.065 * fleck +
        0.046 * skin +
        0.06 * y +
        0.048 * furrow +
        0.048 * stain
      albedo[k] = (71 + 26 * yellow + 19 * age + line * 60 + discolour * 64) * light
      albedo[k + 1] = (106 + 43 * yellow + 14 * age + line * 42 - discolour * 36) * light
      albedo[k + 2] = (42 + 14 * yellow + 6 * age + line * 18 - discolour * 21) * light
      if(!oak){
        albedo[k] *= birch ? 1.06 : .91
        albedo[k+1] *= birch ? 1.13 : 1.014
        albedo[k+2] *= birch ? 1.19 : .90
      }
      albedo[k + 3] = inside ? 255 : 0
      orm[k] = 248 - 15 * line - 35 * dot
      orm[k + 1] = 132 + 12 * age + 16 * grain + 23 * fleck + 56 * discolour + 15 * line
      orm[k + 2] = 0
      orm[k + 3] =
        255 *
        sat(
          0.79 +
            0.14 * yellow -
            0.1 * age +
            0.12 * grain -
            0.5 * line -
            0.31 * discolour -
            0.067 * thick +
            0.064 * stain,
        )
      H[row * dim + col] =
        0.59 * rib +
        0.34 * second +
        0.17 * third +
        0.054 * cellular +
        0.2 * furrow +
        0.17 * grain +
        0.072 * fleck +
        0.06 * skin +
        0.035 * broad -
        0.22 * dot -
        0.058 * wear
    }
  for (let j = 0; j < dim; j++)
    for (let i = 0; i < dim; i++) {
      const z = j * dim + i,
        k = kAt(tile, i, j)
      const u = ((H[z - 1] - H[z + 1] || 0) * dim) / 195
      const v = ((H[z - dim] - H[z + dim] || 0) * dim) / 284
      const q = 127.5 / sqrt(1 + u * u + v * v)
      normal[k] = 128 + q * u
      normal[k + 1] = 128 + v * q
      normal[k + 2] = 128 + q
      normal[k + 3] = 255
    }
}
// Each distant card represents a shoot including the intervening branch.
// Bake projected normals with the same leaf rotations as the silhouettes.
for (let tile = 12; tile < 16; tile++) {
  const rng = random(tile * 641 + 17)
  const spin = (rng() - 0.5) * 0.11
  function stamp(x, y, theta, L, W, stem = false) {
    const cs = cos(theta),
      sn = sin(theta),
      id = floor(rng() * 8)
    const gm = 0.84 + 0.26 * rng() + 0.1 * y
    const roll = (rng() - 0.5) * 0.49
    const pad = max(L, W) * 1.12 * dim
    const xmin = max(2, floor(dim * x - pad)),
      xmax = min(dim - 3, dim * x + pad)
    const ymin = max(2, floor(dim * y - pad)),
      ymax = min(dim - 3, dim * y + pad)
    for (let j = ymin; j <= ymax; j++)
      for (let i = xmin; i <= xmax; i++) {
        const a = (i + 0.5) / dim - x,
          b = (j + 0.5) / dim - y,
          dx = (a * cs - b * sn) / W + 0.5,
          dy = (a * sn + b * cs) / L
        if (dx < 0 || dx >= 1 || dy < 0 || dy >= 1) continue
        const k = kAt(tile, i, j)
        if (stem) {
          if (abs(dx - 0.5) > 0.49 - 0.27 * dy) continue
          albedo.set([91 + 22 * dx, 76 + 18 * dx, 45, 255], k)
          normal.set([118 + 32 * dx, 128, 247, 255], k)
          orm.set([226, 189, 0, 38], k)
          continue
        }
        const p = kAt(id, floor(dx * dim), floor(dy * dim))
        if (!albedo[p + 3]) continue
        const val = gm * (0.84 + 0.23 * dy + 0.09 * abs(dx - 0.5))
        const nx = (normal[p] - 128) * 0.47 + (dx - 0.5) * 35 + roll * 99
        const ny = (normal[p + 1] - 128) * 0.47 + (dy - 0.5) * 45
        albedo[k] = albedo[p] * val
        albedo[k + 1] = albedo[p + 1] * val
        albedo[k + 2] = albedo[p + 2] * val
        albedo[k + 3] = 255
        normal[k] = 128 + cs * nx + sn * ny
        normal[k + 1] = 128 - sn * nx + cs * ny
        normal[k + 2] = 247
        normal[k + 3] = 255
        orm[k] = 239
        orm[k + 1] = orm[p + 1] * 0.83 + 37
        orm[k + 2] = 0
        orm[k + 3] = orm[p + 3] * 0.9
      }
  }
  const count = tile > 13 ? 7 : 4
  const end = tile > 13 ? 0.735 : 0.648
  stamp(0.5, 0, spin, end + 0.01, 0.015, true)
  for (let j = 0; j < count; j++) {
    const t = 0.09 + (j * (end - 0.12)) / (count - 1)
    const m = tile > 13 ? 0.292 : 0.397
    const angle = (j % 2 ? 1 : -1) * (0.87 + 0.57 * rng()) * (1 - 0.38 * t)
    stamp(0.5 + sin(spin) * t, t * cos(spin), angle, m * (0.83 + 0.18 * rng()), m * (0.61 + 0.28 * rng()))
  }
  stamp(0.5 + sin(spin) * end * 0.96, 0.97 * end, spin - 0.036, (1 - end) * 1.04, (1 - end) * 0.83)
}
// Dilate the hidden texels of a cluster to keep linear mip filters from pulling black onto the leaf.
for (let tile = 12; tile < 16; tile++) {
  let mask = new Uint8Array(dim * dim)
  for (let j = 0; j < dim; j++)
    for (let i = 0; i < dim; i++) {
      const k = kAt(tile, i, j)
      if (albedo[k + 3]) mask[j * dim + i] = 1
      else {
        albedo.set([74, 105, 39, 0], k)
        normal.set([128, 128, 255, 255], k)
        orm.set([244, 166, 0, 158], k)
      }
    }
  for (let step = 0; step < 5; step++) {
    const old = mask.slice()
    for (let j = 1; j < dim - 1; j++)
      for (let i = 1; i < dim - 1; i++) {
        const p = j * dim + i
        if (old[p]) continue
        const off = old[p - 1] ? -1 : old[p + 1] ? 1 : old[p - dim] ? -n : old[p + dim] ? n : 0
        if (!off) continue
        const k = kAt(tile, i, j),
          s = k + 4 * off
        for (let c = 0; c < 3; c++) {
          albedo[k + c] = albedo[s + c]
          normal[k + c] = normal[s + c]
          orm[k + c] = orm[s + c]
        }
        orm[k + 3] = orm[s + 3]
        mask[p] = 1
      }
  }
}
const cover = Array.from({ length: 16 }, (_, t) => {
  let q = 0
  for (let j = 0; j < dim; j++) for (let i = 0; i < dim; i++) q += +(albedo[kAt(t, i, j) + 3] > 0)
  return +(q / dim ** 2).toFixed(3)
})
console.log('Coverage', cover)
if (dim > 192) writeFileSync('../docs/'+kind+'-' + n + '.bin', gzipSync(data, { level: 4 }))
const px = min(dim, 230),
  preview = new Uint8ClampedArray((4 * px) ** 2 * 4)
for (let t = 0; t < 16; t++)
  for (let j = 0; j < px; j++)
    for (let i = 0; i < px; i++) {
      const c = i / px
      const u = (c - 0.5) * (t < 12 ? 1.52 : 1) + 0.5
      const a = kAt(t, max(0, min(dim - 1, floor(u * dim))), floor((j * dim) / px))
      const p = 4 * ((3 - floor(t / 4)) * px * 4 * px + j * px * 4 + (t % 4) * px + i)
      for (let k = 0; k < 3; k++)
        preview[p + k] = u < 0 || u >= 1 || !albedo[a + 3] ? [228, 223, 203][k] : albedo[a + k] * 1.3
      preview[p + 3] = 255
    }
swatch('qa/'+kind+'-' + dim + '.png', preview, px * 4, px * 4)
