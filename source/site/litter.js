import * as T from 'three'
import { random } from '../src/rules.js'
import { sweep } from './mesh.js'
import { turn } from './wood.js'
import { colony } from './culture.js'

const V = T.Vector3,
  C = T.Color
const { min, max, sin, cos, floor, sqrt, PI, abs, hypot } = Math
const smooth = T.MathUtils.smoothstep

// Tiny tufts are rooted in barycentric samples on the final displaced bark.
// Choose only the wet islands visible in the material. The rest of the moss
// is represented by its filtered reflectance and relief.
export function tufts(site, batch, offset) {
  const { s, seed, geometry, branch, point, normalAt, ground } = site
  const rng = random(seed ^ 0x52855fe1),
    form = geometry.attributes.siteForm
  const pins = geometry.attributes.rootPin
  const up = new V(0, 1, 0),
    right = new V(),
    back = new V()
  const a = new V(),
    b = new V(),
    c = new V(),
    n = new V(),
    p = new V(),
    v = new V(),
    tmp = new V()
  const anchors = []
  function sample(ia, ib, ic) {
    point(ia, a)
    point(ib, b)
    point(ic, c)
    if (a.y - ground(a.x, a.z) < -0.015 * s) return
    const area = tmp.subVectors(b, a).cross(v.subVectors(c, a)).length() * 0.5
    const trials = Math.min(13, Math.floor((area * 680) / s ** 2 + rng()))
    for (let k = 0; k < trials; k++) {
      const wa = 1 - sqrt(rng()),
        wb = (1 - wa) * rng(),
        wc = 1 - wa - wb
      p.copy(a).multiplyScalar(wa).addScaledVector(b, wb).addScaledVector(c, wc)
      const h = p.y - ground(p.x, p.z)
      if (h < 0.006 * s || h > 1.17 * s) continue
      const potential = form.getY(ia) * wa + form.getY(ib) * wb + form.getY(ic) * wc
      const density = potential + 0.92 * (colony(p.x, p.y, p.z, offset) - 0.5)
      if (density < 0.75) continue
      normalAt(ia, n)
        .multiplyScalar(wa)
        .addScaledVector(normalAt(ib, tmp), wb)
        .addScaledVector(normalAt(ic, tmp), wc)
        .normalize()
      if (n.y < -0.18) continue
      const pin = pins ? pins.getX(ia) * wa + pins.getX(ib) * wb + pins.getX(ic) * wc : 1
      anchors.push({ p: p.clone(), n: n.clone(), pin, density, rank: density * 0.3 + rng() })
    }
  }
  for (const axis of [branch.trunk, ...branch.roots]) {
    const count = axis === branch.trunk ? min(axis.steps, Math.ceil(axis.steps * 0.18)) : axis.steps
    for (let row = 0; row < count; row++)
      for (let col = 0; col < axis.sides; col++) {
        const i = axis.slot(row, col),
          j = i + axis.sides + 1
        sample(i, i + 1, j + 1)
        sample(i, j + 1, j)
      }
  }
  anchors.sort((a, b) => b.rank - a.rank)
  anchors.length = min(anchors.length, 530)
  const base = new V(),
    tip = new V(),
    normal = new V(),
    w = new V()
  const mid = new C(),
    rootColor = new C(),
    topColor = new C()
  const before = batch.index.length
  for (const anchor of anchors) {
    const { p, n, pin, density } = anchor
    right.crossVectors(n, abs(n.y) > 0.94 ? v.set(1, 0, 0) : up).normalize()
    back.crossVectors(n, right)
    const phase = rng() * turn
    const count = 5 + floor(rng() * 8)
    const length = s * (0.006 + 0.012 * rng()) * (0.84 + 0.26 * density)
    const pigment = 0.61 + 0.73 * rng()
    rootColor.setRGB(0.012, 0.017, 0.004).multiplyScalar(pigment)
    mid.setRGB(0.047, 0.075, 0.009).multiplyScalar(pigment)
    topColor.setRGB(0.114 + 0.041 * rng(), 0.145 + 0.035 * rng(), 0.032).multiplyScalar(pigment)
    for (let i = 0; i < count; i++) {
      const angle = phase + (turn * i) / count + rng() * 0.42
      const gain = 0.44 + 0.87 * rng(),
        spray = 0.24 + 0.72 * rng(),
        tilt = 0.2 + 0.3 * rng()
      v.copy(right).multiplyScalar(cos(angle)).addScaledVector(back, sin(angle))
      base
        .copy(p)
        .addScaledVector(v, length * spray * 0.65)
        .addScaledVector(n, -0.0024 * s)
      normal.copy(n).addScaledVector(v, spray).addScaledVector(up, tilt).normalize()
      tip.copy(base).addScaledVector(normal, length * gain)
      w.crossVectors(v, n).multiplyScalar(length * (0.067 + rng() * 0.069))
      const A = batch.vertex(tmp.copy(base).sub(w), 0, 0, rootColor, 5, pin)
      const B = batch.vertex(tmp.copy(base).add(w), 1, 0, rootColor, 5, pin)
      const D = batch.vertex(
        tmp
          .copy(base)
          .lerp(tip, 0.5)
          .addScaledVector(n, 0.12 * length)
          .addScaledVector(w, 0.71),
        0.5,
        0.51,
        mid,
        5,
        pin,
      )
      const E = batch.vertex(tip, 0.5, 1, topColor, 5, pin)
      batch.face(A, B, D)
      batch.face(A, D, E)
    }
    batch.anchor(p.clone().addScaledVector(n, -0.004 * s), 0.81 + 0.14 * (1 - pigment * 0.48))
  }
  return { patches: anchors.length, triangles: (batch.index.length - before) / 3 }
}

function dryLeaf(batch, rng, x, z, L, field, pigment) {
  const ground = field.top
  const angle = rng() * turn,
    dx = sin(angle),
    dz = cos(angle)
  const width = L * (0.225 + 0.13 * rng()),
    curl = rng() * 0.24,
    age = rng()
  const lobes = 4 + floor(3 * rng()),
    rows = 4 * lobes + 2
  const lean = (rng() - 0.5) * 0.11,
    fold = rng() * 0.33
  const points = [],
    p = new V(),
    C0 = new C()
  let low = Infinity,
    high = -Infinity
  const damage = rng() < 0.34 ? floor(rng() * rows) : -5
  const face = rng() < 0.5 ? 1 : -1
  const lift = 0.0007 + rng() * 0.0013
  for (let j = 0; j <= rows; j++) {
    const t = j / rows
    const base = sin((0.018 + 0.972 * t) * PI) ** 0.46 * (0.76 + 0.35 * t)
    const u = L * (t - 0.5)
    for (let side = -1; side <= 1; side++) {
      const a = turn * lobes * t + side * 0.37 + 0.47 * sin(11 * t)
      const waviness = 0.61 + 0.38 * (0.5 + 0.5 * cos(a)) ** 0.42
      const loss = abs(j - damage) <= 1 && side === face ? 0.61 : 1
      const h = base * waviness * loss * (0.89 + 0.14 * rng())
      const v = side * width * h + L * lean * t * t
      const w = u + 0.05 * L * abs(side) * sin(t * PI)
      const X = x + dx * w - dz * v,
        Z = z + dz * w + dx * v
      const Y = ground(X, Z)
      low = min(low, Y)
      high = max(high, Y)
      const wrinkle = width * sin(3 * PI * t + angle) * 0.054
      const bend =
        L * curl * (t - 0.47) ** 2 + abs(side) * width * fold * (0.52 + 0.46 * sin(angle + t * 6)) * h
      points.push([X, Y + lift + max(0, wrinkle + bend), Z, side, t])
    }
  }
  if (high - low > L * 0.41) return false
  field.impression(x, z, dx, dz, L * 0.53, width * 0.97, 0.53)
  let prev = null
  for (let j = 0; j <= rows; j++) {
    const row = []
    for (let i = 0; i < 3; i++) {
      const [x0, y0, z0, u, v] = points[3 * j + i]
      const stain = (0.68 + 0.21 * rng() + 0.17 * v) * (u === 0 ? 0.97 + 0.19 * age : 1)
      C0.copy(pigment).multiplyScalar(stain)
      row.push(batch.vertex(p.set(x0, y0, z0), u, v, C0, 4))
    }
    if (prev) for (let k = 1; k <= 2; k++) batch.quad(prev[k - 1], prev[k], row[k], row[k - 1])
    prev = row
  }
  return true
}

function acorn(batch, rng, p, ground, s) {
  const a = rng() * turn
  const axis = new V(cos(a), 0, sin(a)),
    width = new V(sin(a), 0, -cos(a))
  const length = (0.021 + 0.012 * rng()) * s
  const radius = length * (0.26 + 0.13 * rng())
  const fresh = new C(0.13, 0.062, 0.015),
    cap = new C(0.085, 0.069, 0.038)
  const tint = new C()
  const profile = [
    [0, 0.1],
    [0.055, 0.66],
    [0.17, 1],
    [0.31, 1.08],
    [0.36, 1.03],
    [0.36, 0.91],
    [0.48, 0.93],
    [0.71, 0.85],
    [0.9, 0.53],
    [0.97, 0.27],
    [1, 0.026],
  ]
  let prior
  for (let i = 0; i < profile.length; i++) {
    const [t, r] = profile[i]
    const row = []
    for (let k = 0; k <= 9; k++) {
      const phi = (k * turn) / 9
      const q = p
        .clone()
        .addScaledVector(axis, length * (t - 0.4))
        .addScaledVector(width, r * radius * cos(phi))
      q.y = ground(q.x, q.z) + radius * (1.025 - 0.52 * t * t + r * sin(phi))
      tint.copy(i <= 4 ? cap : fresh).multiplyScalar(0.69 + 0.37 * sin(phi) + 0.23 * rng())
      row.push(batch.vertex(q, t, k / 9, tint, 0))
    }
    prior = batch.append(row, prior, true)
  }
}

function fallenTwig(site, batch, field, rng, origin, angle, run, r, order) {
  const steps = order ? 5 : 10
  const path = [],
    width = []
  let heading = angle,
    point = origin.clone()
  const stain = new C(0.073, 0.057, 0.036).multiplyScalar(0.67 + 0.75 * rng())
  for (let j = 0; j <= steps; j++) {
    const t = j / steps
    if (j) {
      heading += (j === 4 || j === 7 ? 0.98 : 0.45) * (rng() - 0.5)
      point = point.clone()
      point.x += (cos(heading) * run) / steps
      point.z += (sin(heading) * run) / steps
    }
    const w = r * (1 - 0.75 * t) * (0.79 + 0.31 * rng()) * (j === 3 || j === 7 ? 1.31 : 1)
    point.y = max(field.top(point.x, point.z) + w * 0.84, order && !j ? origin.y : -Infinity)
    width.push(w)
    path.push(point)
  }
  for (let j = 1; j < steps; j++) {
    const v = path[j]
    const candidate = 0.25 * (path[j - 1].y + path[j + 1].y) + 0.5 * v.y
    v.y = max(v.y, candidate)
  }
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      x = b.x - a.x,
      z = b.z - a.z
    const length = hypot(x, z)
    field.impression(
      (a.x + b.x) * 0.5,
      (a.z + b.z) * 0.5,
      x / length,
      z / length,
      length * 0.55,
      width[i],
      0.41,
    )
  }
  sweep(batch, path, width, {
    sides: order ? 5 : 7,
    shade: stain,
    flatten: 0.9,
    barkScale: 0.165 * site.s,
  })
  if (!order) {
    for (const k of [3, 7]) {
      const root = path[k],
        tip = root.clone().lerp(path[k + 1], 0.3)
      tip.y += width[k] * 1.73
      tip.x += width[k] * (k === 3 ? 1 : -1) * cos(angle)
      const shin = stain.clone().multiplyScalar(1.12)
      sweep(batch, [root, tip], [width[k] * 0.56, width[k] * 0.29], {
        sides: 5,
        shade: shin,
        barkScale: 0.078 * site.s,
      })
    }
  }
  if (!order) {
    const i = 3 + floor(4 * rng())
    fallenTwig(
      site,
      batch,
      field,
      rng,
      path[i],
      angle + (rng() > 0.5 ? 1 : -1) * (0.51 + 0.57 * rng()),
      run * (0.24 + 0.32 * rng()),
      width[i] * 0.54,
      1,
    )
  }
}

export function litter(site, batch, field) {
  const { s, seed, age, exposure, moisture } = site
  const rng = random(seed ^ 0x34f47ada),
    size = 3.12 * s
  const target = floor((102 + 49 * age + 27 * moisture) * (1.13 - 0.24 * exposure))
  const pigments = [0x825833, 0x714e27, 0x503621, 0x89643b, 0x765633, 0x736241, 0x58452d, 0x625037, 0x9d763f]
  let leaves = 0,
    pairs = 0,
    tiny = 0
  const points = []
  for (let j = 0; j < 320 && leaves < target; j++) {
    const a = turn * rng(),
      d = 0.55 * s + size * (0.15 + 0.73 * rng()) ** 1.51
    const X = d * cos(a),
      Z = d * sin(a)
    const cover = site.shelter(X, Z),
      prox = 1 - smooth(field.distance(X, Z), 0, 0.29 * s)
    if (rng() > 0.26 + 0.38 * cover + 0.34 * prox) continue
    const count = 2 + floor((3 + 4 * prox + 1.6 * cover) * rng())
    for (let i = 0; i < count && leaves < target; i++) {
      const x = X + s * (rng() - 0.5) * 0.54,
        z = Z + s * (rng() - 0.5) * 0.54
      const step = field.top(x, z) - site.ground(x, z)
      // Broad dry leaves gather beside the roots. A steep crown would
      // not hold a flat blade for long, even in a sheltered patch.
      if (hypot(x, z) < 0.62 * s || step > 0.045 * s || (step > 0.009 * s && i % 4 !== 1)) continue
      if (points.some((p) => (x - p.x) ** 2 + (z - p.z) ** 2 < (0.038 * s) ** 2)) continue
      const shade = (0.48 + rng() * 0.67) * (1 - 0.19 * moisture)
      const tint = new C(pigments[floor(pigments.length * rng())]).multiplyScalar(shade)
      if (!dryLeaf(batch, rng, x, z, (0.061 + 0.076 * rng()) * s, field, tint)) continue
      const q = new V(x, 0, z)
      points.push(q)
      leaves++
      if (tiny < 11 && rng() < 0.076) {
        acorn(batch, rng, q.clone().add(new V(0.045 * s, 0, 0)), field.top, s)
        tiny++
      }
    }
  }
  for (let i = 0; i < 31; i++) {
    const a = turn * rng(),
      d = (0.88 + 1.76 * rng()) * s
    const p = new V(cos(a) * d, 0, sin(a) * d)
    if (field.distance(p.x, p.z) < 0.043 * s || rng() > 0.29 + 0.54 * site.shelter(p.x, p.z)) continue
    fallenTwig(
      site,
      batch,
      field,
      rng,
      p,
      a + PI * 0.5 + (rng() - 0.5) * 0.89,
      s * (0.135 + rng() * 0.51),
      s * (0.003 + rng() * 0.008),
      0,
    )
    pairs++
  }
  return { leaves, acorns: tiny, twigs: pairs * 2 }
}
