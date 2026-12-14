import { sprayAtlas, sprayTile, paintSpray } from './broadleaf-sprays.js'

// The standard brush still paints all four blades. Keep them in the
// first quadrant for close views and use them as the source for 24
// distinct, longer cutouts. One PBR material serves every mesh level.
export function shootAtlas(p) {
  return (
    p.shootLOD === true &&
    p.species === 'Weeping Willow' &&
    p.leafSource === 'native' &&
    p.shape === 'lance' &&
    p.organ === 'native' &&
    p.habit !== 'pollarded' &&
    !p.branchSketch &&
    !p.epiphytes
  )
}

// Use the same axis for the individual near leaves and the coarse spray.
export function shootAngle(id, t) {
  return (
    id * 2.399963 +
    0.4 * Math.sin(id * 0.92) +
    (0.5 * t + 0.14 * Math.sin(Math.PI * t)) * Math.sin(id * 5.45)
  )
}

export function shootTile(id) {
  const tile = id % 24
  const i = tile < 8 ? 4 + (tile % 4) + 8 * Math.floor(tile / 4) : tile + 8
  return [(i % 8) / 8, Math.floor(i / 8) / 4, 1 / 8, 1 / 4]
}

function compact(data, n) {
  for (let y = 0; y < n / 2; y++)
    for (let x = 0; x < n / 2; x++) {
      const a = 8 * (y * n + x),
        b = a + 4 * n
      for (let k = 0; k < 4; k++)
        data[4 * (y * n + x) + k] =
          (data[a + k] + data[a + k + 4] + data[b + k] + data[b + k + 4] + 2) >> 2
    }
}

// Paint a small supersampled tile at a time. This also runs in Node,
// without Canvas, image decoders or a second set of GPU textures.
export function packShoots(p, n, albedo, normal, orm) {
  for (const map of [albedo, normal, orm]) compact(map, n)
  const tiles = [
    [0, 0, 0.25, 0.25],
    [0.25, 0, 0.25, 0.25],
    [0, 0.25, 0.25, 0.25],
    [0.25, 0.25, 0.25, 0.25],
  ]
  const broad = sprayAtlas(p)
  const scale = Math.max(1, 1024 / n),
    columns = broad ? 4 : 8,
    width = (n / columns) * scale,
    height = (n / 4) * scale
  const stem = [1, 3, 5].map((i) => parseInt(p.bark.slice(i, i + 2), 16))
  const colour = new Uint8ClampedArray(width * height * 4)
  const relief = new Uint8ClampedArray(colour.length)
  const surface = new Uint8ClampedArray(colour.length)

  // Draw in local branch coordinates. The clipped border keeps the
  // neighbourhood of every albedo/normal/ORM island independent.
  function stroke(x, y, dx, dy, w, blade = -1, value = 1) {
    const len = Math.hypot(dx, dy)
    const s = dx / len,
      c = dy / len
    const x0 = Math.max(3, Math.floor(Math.min(x, x + dx) - w * 0.5))
    const y0 = Math.max(0, Math.floor(Math.min(y, y + dy) - w * 0.5))
    const x1 = Math.min(width - 3, Math.ceil(Math.max(x, x + dx) + w * 0.5))
    const y1 = Math.min(height - 3, Math.ceil(Math.max(y, y + dy) + w * 0.5))
    for (let v = y0; v < y1; v++)
      for (let u = x0; u < x1; u++) {
        const a = u + 0.5 - x,
          b = v + 0.5 - y
        const t = (a * s + b * c) / len,
          r = (a * c - b * s) / w + 0.5
        if (t < 0 || t >= 1 || r < 0 || r >= 1) continue
        const i = 4 * (u + width * v)
        if (blade < 0) {
          colour.set(stem, i)
          colour[i + 3] = 255
          relief.set([128, 128, 255, 255], i)
          surface.set([224, 204, 0, 124], i)
        } else {
          const j =
            4 *
            (Math.floor((((blade % 2) + r) * n) / 4) +
              n * Math.floor(((Math.floor(blade / 2) + t) * n) / 4))
          if (albedo[j + 3] < 100) continue
          for (let k = 0; k < 3; k++) colour[i + k] = albedo[j + k] * value
          colour[i + 3] = 255
          const nx = normal[j] - 128,
            ny = normal[j + 1] - 128
          relief[i] = 128 + c * nx + s * ny
          relief[i + 1] = 128 + c * ny - s * nx
          relief[i + 2] = normal[j + 2]
          relief[i + 3] = 255
          for (let k = 0; k < 4; k++) surface[i + k] = orm[j + k]
        }
      }
  }

  const values = new Uint32Array(10)
  const source = 4 * (Math.floor(n / 8) + n * Math.floor(n / 8))
  for (let tile = 0; tile < columns * 3; tile++) {
    const rect = broad ? sprayTile(tile) : shootTile(tile)
    tiles.push(rect)
    const [u, v] = rect
    const noise = (k) => 0.5 + 0.5 * Math.sin((k + tile * 397) * 649.241 + Math.cos(k * 10.15) * 3.1)
    colour.fill(0)
    if (broad) paintSpray(p, tile, width, noise, stroke)
    else {
      // Keep the rachis at the wood axis. Drape the short lateral sprays
      // alternately, graduating from a heavier shoulder to a single tip.
      const end = height * (0.715 + 0.165 * noise(49)),
        bend = width * (noise(112) - 0.5) * 0.25
      const axis = (t) =>
        width * 0.5 + Math.sin((4 + 3 * noise(87)) * t + tile) * Math.sin(Math.PI * t) * bend
      for (let k = 0; k < 20; k++) {
        const x = axis(k / 20)
        stroke(x, (k * end) / 20, axis((k + 1) / 20) - x, end / 20 + 0.6, width * (0.018 - 0.00057 * k))
      }
      const forks = 8 + (tile % 6)
      for (let g = 0; g < forks; g++) {
        const t = (g + 0.12 + 0.43 * noise(g + 46)) / forks
        const x = axis(t),
          y = t * end
        const dx = (g % 2 ? 1 : -1) * width * (0.068 + 0.234 * noise(g + 64)) * (1 - 0.33 * t)
        const dy = Math.min(end - y, end * (0.046 + 0.079 * noise(g + 7)))
        stroke(x, y, dx, dy, width * 0.0105)
        const count = 3 + Math.floor(2.8 * noise(g + 36))
        for (let j = 0; j < count; j++) {
          const z = g * 11 + 57 * tile + j,
            r = j / (count - 1)
          const angle =
            (j % 2 ? 1 : -1) * (0.23 + 0.85 * noise(z) + 0.27 * (1 - r)) + 0.19 * Math.sign(dx)
          const length = height * (0.072 + 0.097 * noise(z + 156)) * (1 - 0.26 * t)
          const w = width * (0.051 + 0.075 * noise(z + 82))
          stroke(
            x + r * dx,
            y + r * dy - 1,
            length * Math.sin(angle),
            length * Math.cos(angle),
            w,
            z % 4,
            0.8 + 0.38 * noise(z + 19),
          )
        }
      }
      stroke(width * 0.5, end - 2, bend * 0.77, height * 0.112, width * 0.046, tile % 4)
    }
    for (let y = 0; y < n / 4; y++)
      for (let x = 0; x < n / columns; x++) {
        const dst = 4 * ((v * n + y) * n + u * n + x)
        let count = 0
        values.fill(0)
        for (let j = 0; j < scale; j++)
          for (let k = 0; k < scale; k++) {
            const i = 4 * ((y * scale + j) * width + x * scale + k)
            if (!colour[i + 3]) continue
            count++
            for (let c = 0; c < 3; c++) {
              values[c] += colour[i + c]
              values[c + 3] += relief[i + c]
            }
            for (let c = 0; c < 4; c++) values[c + 6] += surface[i + c]
          }
        // Fill transparent neighbours with the blade palette, flat
        // normals and a rough surface for hardware bilinear filtering.
        for (let c = 0; c < 3; c++) {
          albedo[dst + c] = count ? values[c] / count : albedo[source + c]
          normal[dst + c] = count ? values[c + 3] / count : c === 2 ? 255 : 128
        }
        for (let c = 0; c < 4; c++) orm[dst + c] = count ? values[c + 6] / count : orm[source + c]
        normal[dst + 3] = 255
        albedo[dst + 3] = (255 * count) / (scale * scale)
      }
  }
  return tiles
}
