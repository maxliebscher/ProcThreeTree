// Long-lived structure in tree-local metres. Only shape the path before
// its descendants are placed. Each axis has a private stream of noise so
// different budgets cannot reorder buds, child axes or contact IDs.
import { Vector3, MathUtils } from 'three'
import { random } from '../src/rules.js'

const { sin, cos, abs, min, max, PI, hypot, exp } = Math
const sat = (x) => MathUtils.clamp(x, 0, 1)
const ramp = (x, a, b) => MathUtils.smoothstep(x, a, b)
export const profiles = {
  // sway, lateral bends, root ribs, ridge depth, seam roll, scar size, crown opening
  'English Oak': [0.88, 1.13, 1.0, 1.05, 1.0, 1.04, 0.98],
  'Japanese Maple': [1.14, 1.21, 0.94, 0.72, 1.24, 0.93, 1.42],
  'European Beech': [0.59, 0.66, 1.09, 0.4, 0.78, 1.0, 0.57],
  'Silver Birch': [0.45, 0.57, 0.6, 0.51, 0.48, 0.73, 0.36],
  'Norway Spruce': [0.09, 0.36, 0.86, 0.65, 0.34, 0.59, 0.09],
  'Scots Pine': [0.53, 0.84, 0.74, 0.89, 0.77, 0.77, 0.62],
  'Weeping Willow': [0.93, 0.69, 1.2, 0.84, 0.89, 1.15, 0.95],
  'Giant Sequoia': [0.06, 0.25, 1.3, 1.04, 0.32, 0.47, 0.08],
}
export function traits(species) {
  const values = profiles[species] ?? [0.53, 0.61, 0.8, 0.76, 0.69, 0.79, 0.64]
  const [sway, crook, flare, relief, flow, wounds, opening] = values
  return {
    species,
    sway,
    crook,
    flare,
    relief,
    flow,
    wounds,
    opening,
    oak: species === 'English Oak',
    maple: species === 'Japanese Maple',
    birch: species === 'Silver Birch',
    beech: species === 'European Beech',
    spruce: species === 'Norway Spruce',
  }
}
export function optionsFor(seed, species, settings = {}) {
  const unit = (name, n) => (Number.isFinite(settings[name]) ? sat(settings[name]) : n)
  return {
    ...traits(species),
    seed,
    age: unit('age', 0.83),
    character: unit('character', 0.84),
    pressure: Number.isFinite(settings.pressure) ? MathUtils.clamp(settings.pressure, -1, 1) : 0,
    forest: settings.forest === true,
    moisture: unit('moisture', 0.53),
    crowns: settings.crowns !== false,
    woundsEnabled: settings.scars !== false,
    grade: settings.grade ?? 'ultra',
    skin: settings.skin !== false,
  }
}
function smoothElbows(pts, rad, strength) {
  // Constrain the turning angle by the local radius to keep the inner
  // surface of a thick elbow from folding over. Never move the origin.
  const a = new Vector3(),
    b = new Vector3(),
    mid = new Vector3()
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 1; i < pts.length - 1; i++) {
      const n = pass % 2 ? pts.length - 1 - i : i,
        p = pts[n]
      const prev = pts[n - 1],
        next = pts[n + 1]
      const u = a.subVectors(p, prev).length(),
        v = b.subVectors(next, p).length()
      if (u * v < 1e-10) continue
      const turn = a
        .multiplyScalar(1 / u)
        .sub(b.multiplyScalar(1 / v))
        .length()
      const r = rad * (1 - (0.82 * n) / (pts.length - 1))
      const q = (r * turn) / (0.5 * (u + v))
      if (q > strength) p.lerp(mid.copy(prev).lerp(next, u / (u + v)), min(0.63, (0.77 * (q - strength)) / q))
    }
  }
}

function trunk(pts, radius, p, c, rng) {
  const n = pts.length - 1,
    h = pts[n].y - pts[0].y
  const phi = (rng() - 0.5) * 1.36
  const sign = rng() < 0.5 ? 1 : -1
  const a = 1.38 + 2.6 * rng(),
    freq = 1.65 + 0.66 * rng(),
    freqB = 0.95 + 0.8 * rng()
  const loss =
    (c.maple ? 0.28 : c.oak ? 0.095 : 0) * c.character * (0.52 + 0.48 * c.age) * (c.forest ? 0.26 : 1)
  const sway = sign * (0.09 + 0.18 * rng())
  const swing = c.sway * c.character * (0.27 + 0.79 * c.age) * (c.forest ? 0.79 : 1)
  const reach = min(0.087 * h, 1.93 * radius)
  const k1 = 0.14 + 0.095 * rng(),
    k2 = k1 + 0.11 + 0.085 * rng(),
    k3 = k2 + 0.14 + 0.12 * rng()
  for (let i = 1; i <= n; i++) {
    const t = i / n,
      s = pts[i],
      pace = ramp(t, 0.006, 0.155)
    const lean = (0.2 + rngPhase(t, a)) * t * 0.007 * h
    // A leader shifts its centre of growth twice. The return is never
    // a mirror image and the base remains pinned at the planting point.
    const wrap =
      1.01 * ramp(t, 0, k1) - 1.44 * ramp(t, k1, k2) + 1.13 * ramp(t, k2, k3) - 0.44 * ramp(t, k3, 1)
    const bend = (wrap * 0.81 + pace * (0.22 * sin(PI * 2 * freq * t + a) + 0.33 * t)) * reach * sign
    const cross = reach * (0.54 * sin(PI * 2 * freqB * t + a * 0.43) - 0.32 * cos(3.2 * t + a)) * pace
    const pull = c.pressure * h * t * t * 0.077 * (0.28 + 0.72 * c.opening)
    const tip = ramp(t, k1, 0.91)
    s.y -= loss * h * max(0, t - k1) * 1.12
    s.x += sway * loss * h * (tip * 1.88 + 0.36 * sin(t * 9.67) * tip)
    s.z += loss * h * tip * 0.4 * cos(a + 6.84 * t)
    s.x += swing * (cos(phi) * bend - sin(phi) * cross + lean) + pull
    s.z += swing * (sin(phi) * bend + cos(phi) * cross)
    // Let an eccentric trunk emerge from a planted buttress.
    const foothold = 0.15 + 0.85 * ramp(s.y, 0, radius * 1.63)
    s.x *= foothold
    s.z *= foothold
  }
  smoothElbows(pts, radius, 0.52)
}
const rngPhase = (t, a) => sin(a + t * 4.3)
function limb(pts, radius, level, p, c, rng, host, order) {
  const m = pts.length - 1,
    a = pts[0],
    end = pts[m]
  const x = end.x - a.x,
    z = end.z - a.z,
    flat = hypot(x, z)
  const length = end.distanceTo(a)
  if (length < 0.075 || flat < 0.012) return radius
  const dx = x / flat,
    dz = z / flat
  const reach = ramp(length, 0.19, 1.8)
  const veteran = c.character * (0.38 + 0.62 * c.age) * c.crook * reach
  const wave = rng() * 2 * PI,
    phase = rng() * 2 * PI
  const side = rng() < 0.5 ? 1 : -1
  const turn = 0.22 + 0.29 * rng(),
    back = turn + 0.14 + 0.2 * rng()
  const amount = level === 1 ? 0.108 : level === 2 ? 0.071 : 0.038
  const settle = (level === 1 ? 0.08 : 0.027) * (c.oak ? 1.26 : c.maple ? 0.75 : 0.62)
  const growth = c.pressure * dx
  const reachFactor = level === 1 ? ((rng() - 0.42) * 0.26 + growth * 0.35) * c.opening * c.character : 0
  const crotch = ramp(m, 4, 10)
  const first = level === 1 && host?.id === 0 && !c.spruce
  const ascending = first && order % 6 === 1
  const rise = ascending ? 0.19 : level === 1 ? (rng() - 0.56) * 0.19 : 0
  const weight = level === 1 && order % 4 === 0
  const sag = c.birch ? (level === 3 ? 0.24 : level === 2 ? 0.105 : 0) : 0
  const tilt = c.spruce && level > 1 ? 0.09 : 0
  for (let j = 1; j <= m; j++) {
    const t = j / m,
      pnt = pts[j]
    const u = ramp(t, 0.03, 0.44),
      tip = ramp(t, 0.55, 1)
    const elbow = ramp(t, 0, turn) - 1.57 * ramp(t, turn, back) + 0.82 * ramp(t, back, 1)
    const offset =
      length * amount * veteran * side * (0.81 * elbow + 0.31 * u * sin(8 * t + phase) + 0.36 * t * sin(wave))
    const spread = reachFactor * u * (0.3 + 0.7 * t) * flat
    const low = settle * length * (weight ? 1.6 : 0.8)
    const bend = length * crotch * (0.043 * sin(PI * t) * sin(t * 6 + phase) + rise * t * t)
    const lean = level > 1 ? length * 0.046 * t * c.pressure * c.opening : 0
    pnt.x += dx * spread - dz * offset + lean
    pnt.z += dz * spread + dx * offset
    pnt.y +=
      veteran * (bend - low * (u - 0.67 * tip)) - (sag + tilt) * length * t * t * (0.66 + 0.23 * sin(phase))
    if (c.spruce) {
      // Ground-facing whorls turn up before the longest spray reaches
      // the soil. Protect that same petiole when a distant card enlarges.
      const clearance = min(a.y * 0.95, p.height * (level === 1 ? 0.069 : level === 2 ? 0.061 : 0.058))
      const q = clearance - pnt.y
      pnt.y += 0.5 * (q + Math.sqrt(q * q + 0.028)) * ramp(t, 0, 0.39)
    } else pnt.y = max(min(0.21, a.y * 0.69), pnt.y)
  }
  if (level < 3) smoothElbows(pts, radius, 0.64)
  if (!first) return radius
  const change = (ascending ? 0.285 : weight ? 0.155 : -0.01) + 0.105 * cos(phase) + 0.18 * growth
  const cap = p.radius * max(0.035, (1 - (host?.t || 0)) ** 0.81) * 0.72
  return min(radius * max(0.8, 1 + veteran * change), max(radius, cap))
}
// The earliest rings are wider than the stem and only centimetres apart.
// Limit frame rotation in object space. A fast lean can move the inside
// of one wide ring backwards even if the centreline is strictly rising.
export function stemFrames(points, radius, flare) {
  const N = points.length - 1,
    path = new Float64Array(points.length)
  for (let i = 1; i <= N; i++) path[i] = path[i - 1] + points[i].distanceTo(points[i - 1])
  const frames = [new Vector3(0, 1, 0)]
  const up = new Vector3(0, 1, 0)
  for (let i = 1; i <= N; i++) {
    const t = i / N
    const width = radius * (0.07 + 0.93 * (1 - t) ** 0.74) * (1 + flare * exp(-20 * t))
    const span = 0.54 * width
    let a = i - 1,
      b = min(i + 1, N)
    while (a > 0 && path[i] - path[a] < span) a--
    while (b < N && path[b] - path[i] < span) b++
    const wanted = points[b].clone().sub(points[a]).normalize()
    wanted.lerp(up, 1 - ramp(path[i], radius * 0.21, radius * 2.52)).normalize()
    const previous = frames[i - 1]
    const chord = previous.distanceTo(wanted)
    const budget = ((path[i] - path[i - 1]) * 0.412) / max(0.007, width)
    if (chord > budget) wanted.lerp(previous, 1 - budget / chord).normalize()
    frames.push(wanted)
  }
  return frames
}

export function newStructure(c) {
  let primary = 0,
    ordinal = 0
  const strength = c.age * c.character
  return function axis({ points, level, radius, sides, segments, id, recipe: p, link, stub, guide }) {
    if (level > 3 || (level > 0 && points[0].y < 0.025 && !guide)) return
    // Root subdivisions occupy different numbers of mesh grids. Keep their
    // IDs out of the noise stream used by the living crown.
    const serial = level === 0 ? 0 : 9 + ++ordinal
    const rng = random((p.seed + Math.imul(serial + 1, 174763)) >>> 0)
    if (!guide && !stub && c.crowns) {
      if (!level) trunk(points, radius, p, c, rng)
      else radius = limb(points, radius, level, p, c, rng, link, level === 1 ? ++primary : 0)
    }
    const hero = !c.forest
    const trunkAxis = level === 0
    if (!trunkAxis && (level >= 3 || radius < (hero ? 0.031 : 0.053))) return
    const resolution = trunkAxis ? (hero ? 152 : 92) : level === 1 ? (hero ? 42 : 25) : hero ? 18 : 11
    const sidesWanted = trunkAxis
      ? resolution
      : Math.round(min(resolution, max(11, (2 * PI * radius) / (hero ? 0.026 : 0.048))))
    const samples = trunkAxis
      ? guide
        ? 0
        : segments * (hero ? 8 : 3)
      : segments * (level === 1 ? (hero ? 4 : 2) : hero && radius > 0.056 ? 2 : 1)
    return {
      id,
      serial,
      level,
      radius,
      sides: max(sides, sidesWanted),
      link,
      stub,
      samples,
      smooth: samples > segments && !guide,
      phase: rng() * PI * 2,
      seed: p.seed,
      height: p.height,
      strength,
      basal: p.radius,
    }
  }
}
