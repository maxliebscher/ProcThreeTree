import * as T from 'three'
import { random } from '../src/rules.js'
import { turn, radial } from './wood.js'

const V = T.Vector3,
  C = T.Color
const { sin, cos, min, max, abs } = Math
const smooth = T.MathUtils.smoothstep
const wrapped = (x) => Math.atan2(sin(x), cos(x))

// The old branch bases are selected in the gaps between actual living limbs.
// Search first, then build each collar against the local bark triangles.
function mount(site, rng, azimuth, target) {
  const scale = site.s,
    anchors = site.branch.limbs.map((axis) => axis.ring(0))
  let best = -Infinity,
    picked = null
  for (let i = 0; i < 6; i++) {
    const a = azimuth + (rng() - 0.5) * 0.51
    const y = target + (rng() - 0.5) * 0.27 * scale
    const { radius, middle } = site.stemAt(y)
    const base = middle.addScaledVector(radial(a), radius)
    let clearance = 2 * scale
    for (const limb of anchors) clearance = min(clearance, limb.center.distanceTo(base) - limb.radius)
    if (clearance < 0.18 * scale) continue
    const score = min(clearance, 0.54 * scale) - abs(a - azimuth) * 0.26 - abs(y - target) * 0.18
    if (score > best) {
      best = score
      picked = { y, clearance, angle: a }
    }
  }
  if (!picked) return null
  const frame = site.cutPlane(picked.y, picked.angle)
  return frame.base ? { ...frame, ...picked } : null
}

function breakage(site, wood, small, frame, wound, rng, importance) {
  const { age, moisture, s } = site
  const { up, across, aim, base, hit } = frame
  const radius = min(frame.radius * 0.43, frame.clearance * 0.45, 0.156 * s) * importance
  const pin = 1 - smooth(base.y, 0, site.r * 2.7)
  const sides = wound ? 44 : 80,
    phase = rng() * turn,
    tilt = wound ? 0.13 : 0.29 + 0.22 * rng()
  const tints = new C(1.05, 0.95, 0.81)
  const chart = new T.Vector2()
  const torn = rng() * turn
  const tornSide = torn + 2.38
  const rotate = 0.73 * sin(torn) - 0.32 * cos(3 * phase)
  const checkU = cos(rotate),
    checkV = sin(rotate)
  const rot = (0.59 * age + 0.41 * moisture) ** 2
  const endProfile = Array.from({ length: sides }, (_, i) => {
    const a = (turn * i) / sides
    const ridge = max(0, cos(a - torn)) ** 3
    const tooth = rng() ** 3 * 0.116 + 0.027 * cos(11 * a + phase) + 0.034 * abs(sin(a * 5 + phase))
    const splinter = ridge * (0.17 + 0.28 * max(0, sin(3 * a + phase)))
    const shear = (0.5 + 0.25 * site.exposure) * smooth(cos(a - tornSide), -0.73, 0.43)
    return max(0.98, 1.68 + splinter - 0.13 * sin(a) + 0.061 * sin(4 * a + phase) + tooth - shear)
  })
  // Each pair describes radial extent and distance along the break.
  const profile = wound
    ? [
        [1.29, -0.13],
        [1.22, 0.026],
        [1.14, 0.11],
        [1.01, 0.185],
        [0.89, 0.34],
        [0.78, 0.44],
        [0.67, 0.51],
        [0.57, 0.49],
        [0.51, 0.39],
        [0.49, 0.22],
      ]
    : [
        [1.4, -0.15],
        [1.26, 0.04],
        [1.15, 0.12],
        [1.02, 0.21],
        [0.96, 0.29],
        [0.86, 0.45],
        [0.8, 0.61],
        [0.77, 0.85],
        [0.72, 1.04],
        [0.69, 1.22],
        [0.68, 1.47],
        [0.668, 1.64],
      ]
  const rows = []
  const first = wood.pos.length / 3
  let misses = 0
  for (let j = 0; j < profile.length; j++) {
    const [ratio, axial] = profile[j],
      t = j / (profile.length - 1)
    const ring = []
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * turn
      const swell = 1 + 0.088 * sin(3 * a + phase) + 0.056 * sin(5 * a - phase) + 0.032 * sin(9 * a + phase)
      const spread =
        1 + 0.063 * sin(a * 7 - t * 1.7) + 0.031 * sin(11 * a + phase + t * 2) + 0.016 * sin(19 * a + t)
      const tornDepth = woodDepth(axial, t, endProfile[i % sides], wound)
      const crush = wound ? 0 : 0.22 * smooth(cos(a - tornSide), -0.11, 0.67) * t ** 2
      const irregular = ratio * (swell * (1 - 0.74 * t) + 0.74 * t) * spread * (1 - crush)
      const heal = wound ? 1 - 0.58 * age * t ** 2 : 1
      const u = radius * (irregular * cos(a) * heal + 0.078 * sin(2.1 * t) * t)
      const fall = 1 + (0.54 + 0.24 * max(0, -sin(a))) * (1 - t) ** 2
      const v =
        radius *
        (irregular * sin(a) * fall +
          tilt * max(0, tornDepth) +
          0.017 * sin(2 * a) * t +
          (wound ? 0.11 * sin(a) * t : 0))
      const angle = 0.045 * sin(a * 6 + t + phase) + 0.018 * sin(13 * a)
      const along = radius * (tornDepth + angle * smooth(t, 0.06, 0.55) - tilt * 0.3 * sin(a) * t)
      const uv = chart.set(0, 0)
      const host = t < 0.51 ? {} : null
      let surface = hit(u, v, uv, host)
      if (!surface) {
        misses++
        if (j < 3) return null
        surface = base.clone().addScaledVector(across, u).addScaledVector(up, v)
      }
      const transported = base.clone().addScaledVector(across, u).addScaledVector(up, v)
      const point = surface.lerp(transported, smooth(t, 0.13, 0.73)).addScaledVector(aim, along)
      // Use the trunk's chart under the collar, unwrap through a U seam.
      uv.x -= frame.repeats * Math.round((uv.x - frame.axisUV.x) / frame.repeats)
      ring.push({ point, u, v, a, parent: uv.clone(), along, host })
    }
    rows.push(ring)
  }
  const shade = new C()
  let prev = null
  for (let j = 0; j < rows.length; j++) {
    const t = j / (rows.length - 1)
    const ring = rows[j].map(({ point, u, v, a, parent, along, host }, i) => {
      const tint = 0.89 + 0.09 * cos(5 * a + phase) + 0.07 * sin(8 * a - phase) - 0.21 * smooth(t, 0.76, 1)
      shade.copy(tints).multiplyScalar(tint)
      const travel = radius * 0.64 * (1 - profile[j][0]) + along
      const fit = 1 - smooth(t, 0.119, 0.475)
      if (host?.color) shade.lerp(host.color, fit)
      const vertex = wood.vertex(point, i / sides + phase, travel / (0.78 * s) + phase, shade, 0, pin, [
        parent.x,
        parent.y,
        fit,
      ])
      if (host?.normal) wood.joins.set(vertex, host)
      return vertex
    })
    prev = wood.append(ring, prev)
  }
  const rim = rows.at(-1),
    layers = wound ? 7 : 22
  const axis = aim.clone().addScaledVector(up, tilt).normalize()
  const knot = base
    .clone()
    .addScaledVector(aim, radius * (wound ? 0.115 : 1.39))
    .addScaledVector(up, radius * (wound ? 0.1 : 1.39) * tilt)
    .addScaledVector(across, radius * (wound ? 0 : -0.064))
  const fresh = new C(0.34, 0.244, 0.154),
    old = new C(0.213, 0.163, 0.117)
  fresh.lerp(old, 0.49 * age + 0.19 * moisture)
  const dent = wound ? 0 : radius * (0.19 + 0.511 * rot)
  const root = knot.clone().addScaledVector(axis, -dent)
  const core = wound ? 0.076 : 0.117
  const center = small.vertex(root, 0, 0, fresh.clone().multiplyScalar(core), 2, pin)
  const fibres = []
  prev = null
  // The heart recedes below a broad ledge of broken sapwood. Correlated
  // radial checks run through the rim instead of meeting in a flat centre.
  for (let k = 1; k <= layers; k++) {
    const r = k / layers,
      row = [],
      surface = []
    for (let i = 0; i <= sides; i++) {
      const { point, a } = rim[i]
      const x = r * cos(a),
        y = r * sin(a)
      const pit =
        0.091 +
        0.162 * rot +
        0.079 * cos(a - tornSide) +
        0.04 * sin(3 * a + phase) +
        0.032 * cos(6 * a - 0.7 * r) +
        0.046 * sin(14 * a + 0.41 * phase)
      let check = 0
      for (const [delta, strength] of [
        [0, 1],
        [1.7, 0.55],
        [3.32, 0.68],
        [4.51, 0.39],
      ]) {
        const d = abs(wrapped(a - torn - delta + 0.069 * sin(7 * r + delta)))
        check = max(check, strength * (1 - smooth(d, 0.012, 0.124)) * smooth(r, 0.21, 0.6))
      }
      const valley = 1 - smooth(r, pit - 0.076, pit + 0.1)
      const rough = sin(21 * x + 9 * y + phase) * sin(13 * y - 18 * x) + 0.47 * sin(42 * x + 28 * y)
      const grainLine = cos(68 * x + 3 * sin(6.1 * y + phase))
      const faceKink = x + 0.12 * sin(2.6 * y) - 0.24
      const tear = -0.142 * (1 - smooth(abs(faceKink), 0.009, 0.12)) * smooth(y, -0.72, 0.34)
      const ledge = 0.11 * smooth(faceKink, 0, 0.108) - 0.13 * smooth(y + 0.31 * x, -0.128, -0.074)
      const texture = 0.019 * rough + 0.012 * sin(r * 41 + sin(7 * a)) + 0.018 * grainLine - 0.156 * check
      const q = knot.clone().lerp(point, r)
      const breakDepth = new V().subVectors(point, knot).dot(axis)
      const central = radius * (tear + ledge + texture - 0.11 * x - 0.14 * y) * smooth(r, 0, 0.21)
      const toRim = smooth(r, 0.57, 0.99)
      if (!wound) q.addScaledVector(axis, (central - r * breakDepth) * (1 - toRim) - dent * valley)
      const dead = (1 - 0.78 * valley) * (1 - 0.67 * check) * (1 - 0.41 * smooth(r, 0.79, 1))
      const tint =
        (0.77 + 0.09 * rough + 0.061 * grainLine + 0.09 * sin(a * 13 + r * 2)) * (wound ? 0.16 : 1) * dead
      shade.copy(fresh).multiplyScalar(tint)
      row.push(small.vertex(q, x * checkU + y * checkV, y * checkU - x * checkV, shade, 2, pin))
      surface.push(q)
    }
    fibres.push(surface)
    if (!prev) {
      for (let i = 1; i <= sides; i++) small.face(center, row[i - 1], row[i])
      small.append(row)
    } else small.append(row, prev, true)
    prev = row
  }
  if (!wound) {
    // Splinters emerge along the grain in small groups along the natural
    // tear, with a second sparse band around the weathered hollow.
    const tip = new V(),
      l = new V(),
      r = new V(),
      edge = new V()
    const chose = random(site.seed ^ 0x2d8192e4)
    for (let k = 0; k < 62; k++) {
      const front = chose() > 0.31
      const angle = front ? torn + (chose() - 0.5) * 1.46 : chose() * turn
      const i = Math.floor((angle / turn + 2) * sides) % sides,
        next = (i + 1) % sides
      const j = front ? layers - 2 - Math.floor(chose() * 5) : Math.floor(layers * (0.38 + 0.26 * chose()))
      const fraction = (j + 1) / layers
      const a = rim[i].a
      l.copy(fibres[j][i]).addScaledVector(axis, -0.004 * s)
      r.copy(fibres[j][next]).addScaledVector(axis, -0.004 * s)
      edge.copy(fibres[j - 1][i]).addScaledVector(axis, -0.003 * s)
      tip
        .copy(l)
        .lerp(r, 0.57)
        .addScaledVector(axis, radius * (0.046 + 0.31 * chose() ** 3))
        .addScaledVector(up, radius * (chose() - 0.5) * 0.045)
      const push = (p, t) =>
        small.vertex(
          p,
          cos(a - rotate) * t,
          sin(a - rotate) * t,
          fresh.clone().multiplyScalar(0.43 + chose() * 0.6),
          3,
          pin,
        )
      const a0 = push(l, fraction),
        b0 = push(r, fraction),
        c0 = push(edge, fraction - 0.16),
        d0 = push(tip, fraction)
      small.face(a0, b0, d0)
      small.face(b0, c0, d0)
      small.face(c0, a0, d0)
      small.face(a0, c0, b0)
    }
  }
  const retract = base.clone().addScaledVector(aim, -radius * 0.91)
  wood.anchor(retract, 0.115)
  small.anchor(retract, 0.115)
  const projection = { first, sides, rows: rows.length, centre: frame.axisUV.toArray() }
  return {
    base,
    focus: root.clone().lerp(rim[0].point, 0.24),
    aim,
    across,
    radius,
    pin,
    misses,
    wound,
    chart: projection,
  }
}

function woodDepth(axial, t, tip, wound) {
  return wound ? axial : axial * (1 + (tip / 1.64 - 1) * smooth(t, 0.18, 1))
}

export function scars(site, wood, small) {
  const { seed, s, age, tree } = site
  const rng = random(seed ^ 0x729f2311)
  // Vary the lifetime break pattern separately from the geometry of each scar.
  const history = random(seed ^ 0x843178d4)
  const bearing = 2.1 + 0.51 * wrapped((site.aspect * turn) / 360 - 2.1) + 0.76 * (history() - 0.5)
  const height = Math.min((1.24 + 0.32 * history()) * s, 0.17 * tree.parameters.height)
  const plans = [[bearing, height, false, 0.91 + 0.13 * history()]]
  if (age > 0.3)
    plans.push([bearing - 1.42 - 0.56 * history(), height * (0.56 + 0.16 * history()), true, 0.78])
  if (age > 0.59)
    plans.push([bearing + 1.98 + 0.49 * history(), height * (1.15 + 0.22 * history()), true, 0.81])
  if (age > 0.77)
    plans.push([bearing + 0.96 + 0.22 * history(), height * (0.58 + 0.18 * history()), true, 0.42])
  const wounds = []
  for (const [az, y, wound, size] of plans) {
    const support = mount(site, rng, az, y)
    if (!support) continue
    const finish = breakage(site, wood, small, support, wound, rng, size * (0.62 + 0.43 * age))
    if (finish) wounds.push(finish)
  }
  return wounds
}
