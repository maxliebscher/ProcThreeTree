import { terrain } from './terrain.js'
import { MathUtils } from 'three'
import { random } from '../src/rules.js'
const { abs, sqrt, sin, cos, min, max, hypot, PI, exp } = Math
const smooth = MathUtils.smoothstep
export const sites = {
  edge: {
    label: 'Woodland edge',
    seed: 413,
    groundSlope: 0.008,
    moisture: 0.61,
    exposure: 0.76,
    age: 0.84,
    wind: 0.25,
    aspect: 122,
  },
  grove: {
    label: 'Sheltered grove',
    seed: 137,
    groundSlope: -0.041,
    moisture: 0.84,
    exposure: 0.28,
    age: 0.97,
    wind: 0.13,
    aspect: 142,
  },
  bank: {
    label: 'Hillside',
    seed: 9821,
    groundSlope: 0.18,
    moisture: 0.39,
    exposure: 0.94,
    age: 0.68,
    wind: 0.52,
    aspect: 218,
  },
}
// One continuous stand for the walk. The specimen viewer keeps its three
// original sites, seeds and camera presets.
sites.walk = { ...sites.edge, label: 'Ridge and grove' }

// The damp floor and the layer of low mist share the same footprint.
export const basin = { x: -12, z: -0.8, width: 11, depth: 9, skew: 0.23 }

// Two spurs shelter a damp hollow. The gap between their tips opens to the
// east. Distance is in world metres and all masks soften before the old oak.
function relief(x, z) {
  const west = 1 - smooth(x, -4.5, 9)
  const extent = 1 - smooth(x * x + z * z, 23 * 23, 45 * 45)
  const ridge = west * smooth(-0.49 * (x + 4) - 0.87 * (z + 6) + 0.28 * cos(0.42 * x), -3, 15.2)
  const spur = (1 - smooth(x, -13, -1)) * smooth(z - 0.18 * (x + 12), 0.15, 15.5)
  const hollow = 1 - smooth(hypot((x - basin.x + basin.skew * z) / basin.width,
    (z - basin.z) / basin.depth), 0.15, 1.24)
  const edge = 1 - smooth(hypot((x + 2.4) / 10, (z + 7) / 6), 0.2, 1.15)
  const scarp = smooth(-x + 1.3 * sin(z * 0.51), 14.5, 23)
  const height = 5.1 * ridge + 3.85 * spur - 0.9 * hollow + 3.2 * scarp
  return { height, ridge, spur, hollow, edge, weight: extent * smooth(x * x + z * z, 9, 36) }
}
export const treeSpecies = ['Silver Birch', 'European Beech', 'Norway Spruce', 'English Oak']
// Keep the path out of the heart of the trunk. Its near bend passes the low bough.
export function pathX(z) {
  const close = 2.69 + 0.38 * cos(0.69 * z) + 0.27 * sin(0.86 * z) - 0.038 * z
  return close + (1.56 * sin(0.17 * z - 0.95) + 0.91 * cos(0.34 * z + 0.28) - close) * smooth(abs(z), 5.5, 20)
}
export function trail(x, z) {
  return abs(x - pathX(z))
}
export function layoutFor(name = 'edge') {
  const site = sites[name],
    rng = random(332 + site.seed)
  const trees = [],
    plots = treeSpecies.map(() => []),
    undergrowth = [],
    rocks = [],
    ferns = [],
    stumps = []
  if (!site) throw Error('Unknown woodland site')
  const reliefAt = name === 'walk' ? relief : null
  const rise = site.groundSlope
  function ground(x, z) {
    const d = sqrt(x * x + z * z)
    const way = 1 - 0.85 * smooth(z, 3.8, 14) * (1 - smooth(abs(x), 2.9, 19.5))
    const bank = rise * (x * 0.946 - z * 0.324) * (1 - smooth(d, 4.5, 13))
    const ripples =
      0.063 * sin(x * 1.71 + z * 0.74) +
      0.036 * sin(x * 2.85 - z * 0.645) +
      0.027 * sin(z * 2.9 - x * 0.41) +
      0.018 * sin(z * 4.3 + x * 3.22) +
      0.014 * (cos(x * 4.19 + z * 2) - 1) +
      0.0075 * sin(x * 8 + z * 6.51)
    const rut = 0.045 * smooth(trail(x, z), 0.32, 1.52) * smooth(d, 1.9, 6)
    const shoulder =
      smooth(d, 4.7, 17.4) *
      (0.74 +
        0.59 * sin(0.38 * x + 0.15 * z) +
        0.38 * cos(0.44 * z - 0.076 * x) +
        0.3 * sin(0.68 * z + 0.28 * x))
    const ridge =
      smooth(d, 14, 55) * (3.1 + 1.9 * cos(0.15 * x + 0.05 * z) + 0.92 * sin(0.19 * z)) +
      smooth(d, 47, 94) * 2.1
    const outcrop =
      smooth(hypot(x, z - Math.min(63, Math.max(0, z))), 24, 78) *
      (6.45 + 3.45 * sin(0.113 * x - 0.063 * z) + 2.25 * cos(0.14 * z + 0.08 * x))
    let hills = shoulder + ridge, texture = 1
    if (reliefAt) {
      const field = reliefAt(x, z)
      hills += field.weight * (field.height - 0.87 * hills)
      // Keep short ripples off the two steep sides of the trail.
      texture -= 0.7 * field.weight * smooth(field.ridge + field.spur, 0.08, 0.44)
    }
    return outcrop + bank + way * (texture * ripples * (0.29 + 0.71 * smooth(d, 0.13, 1.8)) + hills) + rut
  }
  function plant(i, x, z, h, w = h) {
    const extent = [3.78, 5.96, 4.1, 5.9][i]
    // A narrow opening toward the morning sky at this woodland edge. Allow
    // young regrowth beneath the opening instead of cutting a line of trunks.
    const down = x * 0.613 - z * 0.79,
      across = abs(x * 0.79 + z * 0.613)
    const gap =
      (1 - smooth(across, 4.65, 11)) *
      smooth(down, 2.1, 8.5) *
      (1 - smooth(down, 20, 37)) *
      (name === 'grove' ? 0.48 : 1)
    h *= 1 - 0.76 * gap
    w *= (1 - 0.64 * gap) * (i === 1 ? 0.7 : 0.93)
    const fall =
      abs(ground(x + 0.44, z) - ground(x - 0.44, z)) + abs(ground(x, z + 0.44) - ground(x, z - 0.44))
    const t = {
      x,
      z,
      y: ground(x, z) - 0.078 - 0.54 * fall,
      angle: rng() * 2 * PI,
      w,
      h,
      top: [15, 15, 22, 10][i] * h,
      radius: extent * w,
      type:i,
      species: treeSpecies[i],
      tint: 0.65 + 0.35 * rng(),
    }
    plots[i].push(t)
    trees.push(t)
  }
  const fixed = [
    [0, -5.75, -5.6, 1.03, 0.69],
    [1, -10.9, 0.45, 1.26, 0.94],
    [0, 9.3, 1.5, 1.16, 0.64],
    [3, -12.1, 10.6, 1.32, 0.93],
    [2, -8.7, -13.7, 1.21, 0.72],
    [1, -2.62, -14.5, 1.06, 0.81],
    [0, 7.4, -12.8, 0.89, 0.73],
    [3, 12.5, 5, 0.88, 0.84],
    [0, -7.65, 7.44, 1.04, 0.61],
    [2, 11.58, 13, 1.04, 0.61],
    [0, 8.15, 12.3, 0.91, 0.68],
    [1, -8.8, 19.5, 1.27, 1.1],
    [2, 8.16, 19.3, 0.83, 0.62],
    [1, 6.23, 26.8, 1.35, 0.9],
    [0, -5.96, 32.4, 0.84, 0.68],
  ]
  if (name === 'grove')
    fixed.push(
      [3, -5.93, 2.4, 1.3, 1.02],
      [1, 4.9, -4.8, 1.42, 0.97],
      [0, 7.5, 4.5, 1.01, 0.71],
      [2, -3.6, -7.88, 0.96, 0.93],
    )
  if (name === 'bank')
    fixed.push([1, -7.8, 3.4, 1.08, 0.96], [0, 6.5, -4.8, 1.08, 0.82], [2, 4.25, -8.4, 1.22, 0.93])
  // Compress the canopy over the low point, leaving the view across the
  // birch glade open. These stems count towards the same 230-tree core.
  if (reliefAt) fixed.push([3, -6.03, 1.96, 1.21, 0.91], [1, -16.7, 0.64, 1.33, 1.01],
    [1, -10.38, 4.83, 1.11, 0.87], [2, -15.75, -5.84, 0.93, 0.77])
  for (const t of fixed) plant(...t)
  for (let i = 0; i < 2400 && trees.length < 230; i++) {
    const x = (rng() - 0.5) * 95,
      z = rng() * 128 - 52
    const d = hypot(x, z)
    if (
      d < 10.8 ||
      // Leave the rocky lip above the birch clearing open to the morning sun.
      (reliefAt && hypot(x + 13.7, z + 12.5) < 3.9) ||
      trail(x, z) < 3.15 ||
      (z > -7 && abs(x) < (z < 17 ? 7 : 4.7)) ||
      x * x + (z - 16) ** 2 > 66 * 66
    )
      continue
    const k = rng(),
      type = k < 0.21 ? 0 : k < 0.57 ? 1 : k < 0.81 ? 2 : 3
    const scale = (0.68 + 0.72 * rng()) * (type === 2 ? 0.86 : 1.04)
    const squeeze = type === 2 ? 0.8 : 1
    const spacing = (type === 2 ? 3.7 : 4.42) * scale
    if (trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < Math.max(3.43, spacing) ** 2)) continue
    plant(type, x, z, scale, scale * (0.65 + 0.37 * rng()) * squeeze)
  }
  const neighbours = trees.filter((t) => hypot(t.x, t.z) < 13.7)
  for (let i = 0; i < 248; i++) {
    const x = (rng() - 0.5) * 64,
      z = rng() * 96 - 34
    if (hypot(x, z) < 7.8 || trail(x, z) < 1.9 || (z > 2 && abs(x) < 4.4)) continue
    const h = 0.24 + 0.69 * rng()
    undergrowth.push({
      x,
      z,
      y: ground(x, z) - 0.095,
      angle: rng() * PI * 2,
      h,
      w: h * (0.92 + 0.44 * rng()),
      tint: 0.59 + 0.33 * rng(),
    })
  }
  function put(list, x, z, scale, kind, drop = 0) {
    list.push({
      x,
      z,
      y: ground(x, z) - drop * scale,
      angle: rng() * 2 * PI,
      h: scale,
      w: scale,
      tint: 0.8 + rng() * 0.26,
      kind,
    })
  }
  for (const [x, z, r, i] of [
    [-2.95, 0.2, 0.4, 2],
    [-2.59, 0.48, 0.21, 1],
    [-3.4, -0.23, 0.54, 0],
    [-2.58, -0.34, 0.4, 4],
    [4.66, 2.16, 0.22, 1],
    [5.41, 1.26, 0.54, 4],
    [5.8, 1.42, 0.27, 2],
    [-4.17, 4.13, 0.38, 0],
    [-4.91, 3.57, 0.82, 3],
    [6.68, -5.82, 0.81, 4],
  ])
    put(rocks, x, z, r, i, 0.146)
  for (let i = 0; i < 27; i++) {
    const x = (rng() - 0.5) * 29,
      z = rng() * 42 - 12
    if (hypot(x, z) < 6 || trail(x, z) < 1.9) continue
    put(rocks, x, z, 0.17 + 0.51 * rng(), floorIndex(rng, 5), 0.18)
  }
  for (const [x, z, w] of [
    [-3.98, 2.3, 0.86],
    [4.55, -4.45, 1.24],
    [5.18, 7.93, 0.79],
    [-4.5, 15, 1.06],
    [3.3, 25.9, 0.84],
  ])
    put(stumps, x, z, w, 0, 0.066)
  for (const [x, z, w] of [
    [-0.94, 0.82, 0.39],
    [-1.42, 0.5, 0.75],
    [-1.85, 0.64, 0.98],
    [-1.32, 0.24, 0.68],
    [1.24, -0.68, 0.78],
    [0.88, -1.03, 0.75],
    [-2.21, 2.08, 0.73],
    [-3.44, 2.07, 1.45],
    [4.63, 3.34, 0.9],
    [4.88, 2.93, 1.15],
    [0.55, 3.45, 0.42],
    [-2.2, -4, 1.22],
    [2.67, -4.64, 0.96],
  ]) {
    put(ferns, x, z, w, floorIndex(rng, 3), 0.038)
  }
  for (let i = 0; i < 133; i++) {
    const x = (rng() - 0.5) * 33,
      z = rng() * 48 - 14
    if (hypot(x, z) < 3.45 || trail(x, z) < 1.08 || (z > 3 && abs(x) < 2.1)) continue
    const amount = 0.44 + 0.87 * rng()
    put(ferns, x, z, amount, floorIndex(rng, 4), 0.065)
    for (let j = 0; j < 2; j++)
      put(ferns, x + rng() - 0.5, z + rng() - 0.5, amount * (0.4 + 0.42 * rng()), floorIndex(rng, 4), 0.056)
  }
  // Distant bands follow the relief. Keep these out of the expensive
  // close crown and collision sample sets. They use the existing five batches.
  const coreCount = trees.length
  for (let row = 0; row < 3; row++) {
    const rx = 38 + row * 10,
      rz = 62 + row * 9,
      n = 53 + row * 14
    for (let j = 0; j < n; j++) {
      const a = (PI * 2 * (j + rng() * 0.73)) / n
      const x = cos(a) * (rx + 7 * rng()),
        z = 21 + sin(a) * (rz + 5 * rng())
      const i = floorIndex(rng, 4)
      const h = 0.44 + 0.54 * rng()
      plant(i, x, z, h, h * (0.62 + 0.54 * rng()))
    }
  }
  // Younger, wide growth in the sheltered fringe at the base of each bank.
  // Leave the path and the three metres of space around the focal oak clear.
  function hazel(x, z, w, h) {
    if (hypot(x, z) < 4.51 || (z > -4 && z < 21 && abs(x) < 4.65)) return
    if (z < -4.5 || trail(x, z) > 1.78)
      undergrowth.push({
        x,
        z,
        y: ground(x, z) - 0.103,
        angle: rng() * 2 * PI,
        w,
        h,
        tint: 0.63 + 0.46 * rng(),
      })
  }
  for (let i = 0; i < 118; i++) {
    const x = rng() * 50 - 25,
      z = rng() * 26 - 29
    const h = 0.23 + 0.68 * rng()
    hazel(x, z, h * (0.94 + 0.5 * rng()), h)
  }
  for (let i = 0; i < 118; i++) {
    const side = rng() > 0.5 ? 1 : -1,
      z = rng() * 76 - 9
    const x = pathX(z) + side * (3.28 + 9.1 * rng())
    const h = 0.17 + 0.47 * rng()
    hazel(x, z, h * 1.47, h)
    if (i % 3 === 0) hazel(x + 1.23, z + 0.72, h * 1.1, h * 0.75)
  }
  for (const [x, z, r] of [
    [-5.3, -1.2, 0.36],
    [5.17, -2.62, 0.31],
    [4.62, -2.1, 0.23],
    [-2.57, -6.2, 0.42],
    [0.48, -5.88, 0.34],
    [1.14, -5.19, 0.17],
    [6.68, -4.76, 0.46],
    [-4.3, 1.66, 0.25],
    [7.88, 2.4, 0.74],
    [-5.66, 9.9, 0.26],
    [5.78, 10.36, 0.41],
  ])
    hazel(x, z, r * 1.6, r)
  for (let i = 0; i < 125; i++) {
    const z = -10.3 + 32.9 * rng(),
      side = i % 3 === 0 ? 1 : -1
    const x = pathX(z) + side * (1.21 + 9.8 * rng())
    if (hypot(x, z) < 4.6 || trail(x, z) < 1.17 || (z > 3 && abs(x) < 3.6)) continue
    const h = 0.67 + 0.86 * rng()
    put(ferns, x, z, h, floorIndex(rng, 4), 0.065)
    for (let j = 0; j < 2; j++)
      put(ferns, x + rng() - 0.5, z + rng() - 0.5, h * (0.43 + 0.4 * rng()), floorIndex(rng, 4), 0.05)
  }
  const surface=terrain(ground)
  if (reliefAt) {
    // Broken ledges, with smaller fallen stones on the low side.
    for (const [x, z, size, kind] of [
      [-13.91, -12.05, 1.27, 3], [-12.86, -11.71, 0.86, 0], [-12.4, -11.12, 0.41, 2],
      [-10.8, -9.61, 1.11, 4], [-10.2, -9.36, 0.74, 2], [-9.64, -9.61, 0.48, 1],
      [-6.19, -12.14, 1.32, 0], [-5.64, -11.55, 0.84, 4], [-5.5, -10.92, 0.35, 1],
      [-15.52, 4.9, 1.57, 3], [-15.26, 4.1, 0.94, 1], [-14.95, 3.49, 0.64, 2],
      [-10.49, 6.32, 1.25, 4], [-10.14, 6.74, 0.73, 1], [-9.88, 6.35, 0.43, 3],
    ]) put(rocks, x, z, size, kind, 0.21)
    for (const [x, z] of [[-8.72,-0.65], [-10.38,-4.36], [-13.94,-2.62], [-14.81,1.86], [-11.74,2.68]]) {
      for (let n = 0; n < 7; n++) {
        const a = n * 2.4, r = 0.23 * n
        put(ferns, x + cos(a) * r, z + sin(a) * r, 1.45 - 0.12 * n, floorIndex(rng, 4), 0.06)
      }
    }
    for (const group of [rocks, ferns, stumps])
      for (const p of group) p.y += surface(p.x, p.z) - ground(p.x, p.z)
  }
  // Under the deep canopy, shade and competition keep new hazel growth low.
  // Leave the root flare beneath a mature stem free of large shrubs.
  for(const u of undergrowth){
     let distance=Infinity
     for(const stem of trees)distance=Math.min(distance,(u.x-stem.x)**2+(u.z-stem.z)**2)
     const scale=.34+.66*smooth(distance,.64,13)
     u.w*=scale
     u.h*=scale
     u.y=surface(u.x,u.z)-.044
  }
  return { site, ground, surface, relief: reliefAt, neighbours, trees, plots, undergrowth, ferns, rocks, stumps, coreCount }
}
function floorIndex(rng, n) {
  return Math.floor(rng() * n)
}
