import { sprayAtlas, sprayTile, paintSpray } from './broadleaf-sprays.js'

// Use the four standard blades to paint the longer cutouts. One PBR
// material serves every mesh level, including the individual blades.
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

// At 1024 px and above the closest views need clean blade silhouettes.
// One quarter of the area still holds the four native leaves. The other
// three quarters now hold six uninterrupted full-height switches.
export function longShoots(p) {
  return p?.resolution >= 1024 && shootAtlas(p)
}

export function shootTile(id, p) {
  if (longShoots(p)) return [0.25 + (id % 6) / 8, 0, 1 / 8, 1]
  // A full switch is several metres long. Allocate more texels along
  // its axis so individual lanceolate blades stay short under the tree.
  const i = 8 + (id % 24)
  return [(i % 16) / 16, Math.floor(i / 16) / 2, 1 / 16, 1 / 2]
}

// The atlas painter and the retained leaves share this segmented rachis.
// Sampling the ideal curve alone can miss the centre of a one-pixel stem.
function noiseAt(tile, k) {
  return 0.5 + 0.5 * Math.sin((k + tile * 397) * 649.241 + Math.cos(k * 10.15) * 3.1)
}

export function shootStem(id, p) {
  const tile = id % (longShoots(p) ? 6 : 24)
  const end = 0.882 + 0.062 * noiseAt(tile, 49)
  const bend = (noiseAt(tile, 112) - 0.5) * 0.32
  const frequency = 4 + 3 * noiseAt(tile, 87)
  const forks = 28 + (tile % 9)
  const axis = (t) => 0.5 + Math.sin(frequency * t + tile) * Math.sin(Math.PI * t) * bend
  return { end, bend, forks, axis }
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
  const tall = longShoots(p)
  if (tall)
    for (const map of [albedo, normal, orm])
      for (let y = 0; y < n / 2; y++) {
        const from = (y * n + n / 4) * 4
        map.copyWithin((y + n / 2) * n * 4, from, from + n)
      }
  const tiles = tall
    ? [0, 2, 1, 3].map((row) => [0, row / 4, 0.25, 0.25])
    : [
        [0, 0, 0.25, 0.25],
        [0.25, 0, 0.25, 0.25],
        [0, 0.25, 0.25, 0.25],
        [0.25, 0.25, 0.25, 0.25],
      ]
  const broad = sprayAtlas(p)
  const scale = Math.max(1, (tall ? 2048 : 1024) / n),
    columns = broad ? 4 : tall ? 8 : 16,
    rows = broad ? 4 : tall ? 1 : 2,
    width = (n / columns) * scale,
    height = (n / rows) * scale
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
          const rect = tiles[blade]
          const j = 4 * (Math.floor((rect[0] + r * 0.25) * n) + n * Math.floor((rect[1] + t * 0.25) * n))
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
  for (let tile = 0; tile < columns * rows * 0.75; tile++) {
    const rect = broad ? sprayTile(tile) : shootTile(tile, p)
    tiles.push(rect)
    const [u, v] = rect
    const noise = (k) => noiseAt(tile, k)
    colour.fill(0)
    if (broad) paintSpray(p, tile, width, noise, stroke)
    else {
      // Alternate lateral twigs. A short leaf is drawn in the physical
      // aspect of the tile. The end bud stays on the same curved rachis.
      const stem = shootStem(tile, p)
      const end = height * stem.end
      const bend = width * stem.bend
      const axis = (t) => width * stem.axis(t)
      const forks = stem.forks
      for (let k = 0; k < forks; k++) {
        const x = axis(k / forks)
        stroke(
          x,
          (k * end) / forks,
          axis((k + 1) / forks) - x,
          end / forks + 0.55,
          width * (0.023 - (0.015 * k) / forks),
        )
      }
      for (let g = 0; g < forks; g++) {
        const t = (g + 0.11 + 0.53 * noise(g + 46)) / forks
        const x = axis(t),
          y = t * end
        const hand = g % 2 ? 1 : -1
        const reach = (1 - 0.63 * t * t) * (0.75 + 0.25 * noise(g + 912))
        const dx = hand * width * (0.046 + 0.235 * noise(g + 64)) * reach
        const dy = Math.min(end - y, height * (0.012 + 0.033 * noise(g + 7)))
        stroke(x, y, dx, dy, width * 0.015)
        const count = tall ? 5 + Math.floor(4.5 * noise(g + 36)) : 3 + Math.floor(3.7 * noise(g + 36))
        for (let j = 0; j < count; j++) {
          const z = g * 11 + 57 * tile + j,
            r = j / (count - 1)
          const angle = (j % 2 ? 1 : -1) * (0.203 + 0.58 * noise(z) + 0.21 * (1 - r)) + 0.13 * hand
          const length = height * (0.021 + 0.026 * noise(z + 156)) * (1 - 0.28 * t)
          const w = width * (tall ? 0.028 + 0.039 * noise(z + 82) : 0.049 + 0.058 * noise(z + 82))
          stroke(
            x + r * dx,
            y + r * dy - 0.8,
            length * Math.sin(angle),
            length * Math.cos(angle),
            w,
            z % 4,
            0.81 + 0.42 * noise(z + 19),
          )
        }
      }
      stroke(width * 0.5, end - 1, bend * 0.58, height * 0.04, width * 0.051, tile % 4)
    }
    for (let y = 0; y < n / rows; y++)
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
