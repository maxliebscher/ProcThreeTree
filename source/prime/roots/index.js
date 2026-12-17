import { Color, MathUtils, Vector3 } from 'three'
import { random } from '../../src/rules.js'
import { surface } from '../../src/junction.js'
import { supportsSurfaceRoots } from '../../src/surface-roots.js'

const { sin, cos, exp, max, min, atan2, PI } = Math
const tau = PI * 2
const up = new Vector3(0, 1, 0)
const smooth = MathUtils.smoothstep
const clamp = MathUtils.clamp

// Species-specific balance of elevated shoulders and near-buried runners.
const habits = {
  'English Oak': { buttress: 0.92, low: 0.21, raised: 0.23, fork: 0.82, reach: 1.12 },
  'Japanese Maple': { buttress: 0.45, low: 0.42, raised: 0.16, fork: 1.02, reach: 0.92 },
  'Silver Birch': { buttress: 0.25, low: 0.53, raised: 0.11, fork: 0.88, reach: 1.12 },
  'European Beech': { buttress: 0.61, low: 0.29, raised: 0.21, fork: 0.98, reach: 0.96 },
  'Norway Spruce': { buttress: 0.34, low: 0.56, raised: 0.08, fork: 0.83, reach: 1.18 },
}
const generic = { buttress: 0.54, low: 0.34, raised: 0.19, fork: 0.84, reach: 1 }

function pickKind(rng, habit) {
  const q = rng()
  if (q < habit.low) return 'low'
  if (q < habit.low + habit.raised) return 'muscle'
  if (q < habit.low + habit.raised + 0.28) return 'branching'
  return 'buttress'
}

// Broaden the bottom few rings before sampling the collar. A long rib can
// flatten into the soil between two large roots, while its neighbour ends
// in a small lip. Only the local radius changes, never the height of a ring.
function flareFoot(parent, radius, habit, amount, phase) {
  const { wood, path, sides } = parent
  const p = wood.pos,
    color = wood.tint
  const strength = (0.58 + 0.42 * habit.buttress) * smooth(amount, 0, 0.54)
  for (let row = 0; row < path.length && path[row].y < radius * 1.12; row++) {
    const origin = path[row]
    for (let i = 0; i <= sides; i++) {
      const j = 3 * (row * (sides + 1) + i)
      const x = p[j] - origin.x,
        z = p[j + 2] - origin.z
      const u = p[j + 1] / radius,
        a = atan2(-z, x)
      const axis = 9 * a + 0.61 * sin(3 * a + phase) + 0.29 * sin(5 * a - phase)
      const lobe = (0.5 + 0.5 * cos(axis)) ** 2.25
      const weight = 0.52 + 0.28 * sin(4 * a + phase) + 0.2 * sin(3 * a - 0.7 * phase)
      const spread = sin(13 * a + 0.64 * cos(5 * a + phase))
      const hem = (0.16 + 0.25 * weight + 0.13 * spread) * exp(-9.4 * u)
      const web = (0.13 + 0.44 * weight) * lobe * exp(-3.72 * u)
      const gain =
        1 + (strength * radius * (hem + web) * (1 - smooth(u, 0.69, 1.08))) / max(0.001, Math.hypot(x, z))
      p[j] = origin.x + x * gain
      p[j + 2] = origin.z + z * gain
      const earth = (1 - smooth(u, 0.011, 0.26 + 0.1 * weight)) * (0.73 - 0.17 * lobe)
      color[j] *= 1 - 0.85 * earth
      color[j + 1] *= 1 - 0.83 * earth
      color[j + 2] *= 1 - 0.98 * earth
    }
  }
}

function collarRadius(direction, rim, radius) {
  let best = -Infinity
  let foot = radius
  for (const vertex of rim) {
    const length = vertex.length()
    if (length < 1e-5) continue
    const alignment = direction.dot(vertex) / length
    if (alignment < 0.97) continue
    const score = length + radius * 5 * (alignment - 1)
    if (score > best) {
      best = score
      foot = length
    }
  }
  return foot
}

export function surfaceRootsUltra(p, parent, grids, branches, joints, settings = {}) {
  const amount = clamp(p.surfaceRoots ?? 0, 0, 1)
  // Leave native geometry byte-for-byte unchanged at the disabled setting;
  // the caller then falls back to Sam's original surface-root generator.
  if (!amount || !supportsSurfaceRoots(p.species, p.habit)) return
  const { wood, path } = parent
  if (!wood || !path?.length || !parent.sides) return

  const radius = p.radius
  const habit = habits[p.species] ?? generic
  const paper = p.barkType === 'paper' || p.barkType === 'scroll'
  const detail = p.detail === 'closeup' || settings.grade === 'ultra'
  const segments = detail ? 46 : 24
  const sides = detail ? 26 : 16
  const forkSegments = detail ? 26 : 15
  const forkSides = detail ? 14 : 12
  const rngFor = (index, salt = 0) =>
    random((p.seed ^ Math.imul(index + 1, 0x45d9f3b) ^ salt ^ 0x7f4a7c15) >>> 0)
  const phaseAtFoot = rngFor(0, 0x71d2ce4a)() * tau
  flareFoot(parent, radius, habit, amount, phaseAtFoot)
  const rim = Array.from({ length: parent.sides }, (_, i) => new Vector3().fromArray(wood.pos, i * 3).setY(0))
  const bark = new Color()
  let anchor = 0

  // Transfer the parent bark chart, colour and normal across the hidden collar.
  // The actual meshes overlap inside the trunk so there is no visible socket seam.
  function blendIntoTrunk(pos, normal, colour, startAngle) {
    let i = 0
    while (i < path.length - 2 && path[i + 1].y < pos.y) i++
    const span = max(0.0001, path[i + 1].y - path[i].y)
    const t = clamp((pos.y - path[i].y) / span, 0, 0.999)
    const row = i + t
    const center = path[i].clone().lerp(path[i + 1], t)
    const offset = atan2(center.z - pos.z, pos.x - center.x) - startAngle
    const angle = startAngle + atan2(sin(offset), cos(offset))
    const col = (angle * parent.sides) / tau
    const base = surface(parent, row, col)
    const mix = 1 - smooth(pos.distanceTo(base.pos) / radius, 0.055, 0.88)
    if (mix < 0.003) return
    const uv = surface(parent, row, col, true)
    const socket = base.pos.clone().addScaledVector(base.normal, -radius * 0.019)
    pos.lerp(socket, mix * 0.27)
    joints.push(wood.count, uv.u, uv.v, mix)
    bark.setRGB(base.tint.x, base.tint.y, base.tint.z)
    colour.lerp(bark, mix)
    normal.lerp(base.normal, mix).normalize()
  }

  // A root surface is a shallow, asymmetric arch. Its underside is seated at
  // y=0 while species and root identity control the crest and flare profile.
  function trace(base, direction, length, width, spec, fork = false, seed = 0) {
    const local = rngFor(seed, fork ? 0x13c6ef37 : 0x2d98c4a1)
    const side = direction.clone().cross(up).normalize()
    const phase = local() * tau
    const curve = (local() - 0.5) * (spec.kind === 'low' ? 0.36 : 0.53) * (settings.crook ?? 1)
    const drift = (local() - 0.5) * 0.42
    const crestAt = 0.34 + 0.43 * local()
    const crestSize =
      spec.kind === 'muscle'
        ? 0.38 + 0.29 * local()
        : spec.kind === 'low'
          ? 0.08 + 0.13 * local()
          : 0.14 + 0.14 * local()
    const rootSegments = fork ? forkSegments : segments
    const rootSides = fork ? forkSides : sides
    const sections = []
    const startAngle = atan2(-direction.z, direction.x)
    const foot = spec.foot ?? 0
    const baseHeight = spec.kind === 'low' ? 0.27 : spec.kind === 'muscle' ? 0.61 : 0.43
    const toe = fork
      ? 0
      : radius *
        (0.14 + 0.27 * habit.buttress + 0.14 * local()) *
        (spec.kind === 'low' ? 0.55 : spec.kind === 'muscle' ? 1.11 : 0.93)
    const flare =
      spec.kind === 'buttress' ? 1.28 : spec.kind === 'muscle' ? 0.86 : spec.kind === 'low' ? 0.38 : 0.64
    const curl = 0.63 + 0.38 * local()
    const wiggle = (fork ? 0.24 : 0.19 + 0.058 * habit.fork) * curl
    const lean = local() - 0.5
    for (let i = 0; i <= rootSegments; i++) {
      const t = i / rootSegments
      const d = length * t
      const emerge = smooth(d, max(0.025, foot * 0.31), foot + radius * 0.44)
      const mound = exp(-(((d - foot - radius * 0.34) / max(0.05, radius * 0.72)) ** 2))
      const shoulder = fork
        ? 0.36 + 0.64 * smooth(d, 0, radius * 0.58)
        : (0.16 + 0.84 * emerge) * (1 + habit.buttress * flare * 0.62 * mound)
      const taper = 0.039 + 0.961 * (0.945 - 0.37 * t) * max(0.0004, 1 - smooth(t, 0.54, 1)) ** 0.45
      const swell = 1 + 0.105 * sin(t * tau * 1.7 + phase) + 0.051 * sin(t * tau * 3.1 - phase * 0.61)
      const inlet = i === 0 ? (fork ? 0.3 : 0.31) : 1
      // A buttress fans into the stem and narrows again at soil level.
      const riseAtFoot = exp(-(((d - foot + radius * 0.3) / (radius * 0.94)) ** 2))
      const halfWidth = width * taper * swell * shoulder * inlet * (fork ? 0.87 : 0.87 + 0.17 * riseAtFoot)
      // Bend after leaving the parent, with a second smaller turn where
      // feeder roots emerge. Widen on the outside of the bend.
      const sweep = wiggle * (0.74 * sin(10.2 * t + phase) + 0.29 * sin(16.6 * t - phase)) * t * (1 - t)
      const bend =
        sweep +
        curve * t * (1 - t) * (1.45 + 0.62 * sin(t * tau + phase)) +
        drift * t * t +
        0.075 * sin(t * tau * 1.7 + phase) * t * (1 - t)
      const center = base
        .clone()
        .addScaledVector(direction, d)
        .addScaledVector(side, length * bend)
      const muscle = exp(-(((t - crestAt) / 0.16) ** 2))
      const lowTail = 0.72 + 0.28 * (1 - smooth(t, 0.38, 0.9))
      const tailFade = 1 - smooth(t, 0.6, 0.98)
      const ridge = toe * riseAtFoot * smooth(d, 0, foot * 0.68)
      const breathe = 0.71 + 0.29 * sin(t * tau * 1.72 + phase)
      const heave = 0.93 + 0.22 * sin(14 * t - phase) + 0.084 * cos(23 * t + phase)
      const visible = spec.runner ? (0.39 + 0.89 * breathe) * heave : (0.96 + 0.21 * breathe) * heave
      const height =
        ridge +
        halfWidth *
          (baseHeight * lowTail + crestSize * muscle + 0.061 * sin(t * 9 + phase)) *
          tailFade *
          visible
      sections.push({
        center,
        halfWidth,
        height,
        t,
        shelf: ridge / radius,
        slant: lean * 0.32 + 0.12 * sin(2 * tau * t + phase),
      })
      parent.extent = max(parent.extent ?? 0, center.length() + halfWidth)
    }

    const tileHeight = max(0.15, min(1.14 * p.barkScale, tau * width * 1.6))
    grids.push(rootSegments, rootSides, fork ? 2 : 1)
    branches.push(-1, 0, 0)
    let distance = 0
    for (let i = 0; i <= rootSegments; i++) {
      const { center, halfWidth, height, t, shelf } = sections[i]
      const prev = sections[max(0, i - 1)]
      const next = sections[min(rootSegments, i + 1)]
      if (i) distance += center.distanceTo(prev.center)
      const tangent = next.center.clone().sub(prev.center)
      if (tangent.lengthSq() < 1e-10) tangent.copy(direction)
      const slope = (prev.height - next.height) / max(0.0001, tangent.length())
      tangent.normalize()
      const across = tangent.clone().cross(up).normalize()
      const earth =
        (fork ? 0.61 : 0.39 + 0.27 * (1 - smooth(distance, foot, foot + radius * 1.25))) * (paper ? 1.28 : 1)
      const burial = 0.55 + 0.45 * (1 - smooth(t, 0.5, 1))
      for (let j = 0; j <= rootSides; j++) {
        const a = (tau * j) / rootSides
        const upper = max(0, -cos(a))
        const shape = 1 + 0.062 * sin(5 * a + t * 7 + phase) + 0.034 * cos(3 * a - t * 9 + phase * 0.7)
        const split = 7*a+phase+t*5+1.24*sin(2*a+phase-7*t)+.64*cos(3*a+14*t)
        const flutes = 1 - (0.083 + 0.18 * shelf) * (0.5 + 0.5 * sin(split)) ** 3
          -.056*(.5+.5*cos(4*a+11*t+sin(2*a-29*t)))**4
        const rise = upper ** (0.89 + shelf * 1.06)
        const pos = center
          .clone()
          .addScaledVector(across, (-sin(a) + rise * sections[i].slant) * halfWidth * shape)
        pos.y = max(0, height * rise * shape * flutes)
        const normal = across.clone().multiplyScalar(-sin(a) * height)
        normal.y = -cos(a) * halfWidth
        normal.addScaledVector(tangent, slope * rise * normal.y).normalize()
        const crestShade = (0.44 + 0.55 * rise) * flutes
        bark.setRGB(1 - 0.53 * earth * burial, 1 - 0.45 * earth * burial, 1 - 0.4 * earth * burial)
        bark.multiplyScalar(crestShade * (1 - 0.18 * t))
        if (!fork && distance < foot + radius * 1.25) blendIntoTrunk(pos, normal, bark, startAngle)
        const vertex = wood.count
        const grainDrift = .027*sin(3*a+phase+t*8)+.019*cos(2*a-11*t+phase)
        wood.vertex(pos, normal, j / rootSides + phase + grainDrift, distance / tileHeight + phase + .034*sin(2*a+13*t), bark)
        if (i && j) wood.quad(vertex - rootSides - 2, vertex - rootSides - 1, vertex, vertex - 1)
      }
    }
    return sections
  }

  let previousMain = null
  return (points) => {
    if (points.length < 2) return
    const index = anchor++
    const rng = rngFor(index, 0x31415927)
    const delta = points.at(-1).clone().sub(points[0]).setY(0)
    const load = clamp(delta.length() / radius, 1, 4.8)
    const incoming = delta.normalize()

    // Every second attachment grows out of the previous main root. The root
    // plate therefore divides into a living network instead of nine spokes.
    if (index % 2 === 1) {
      if (!previousMain || amount < 0.18) return
      const t = min(0.79, max(0.44 + rng() * 0.19, previousMain.outside + 0.055))
      const at = min(
        previousMain.sections.length - 2,
        max(1, Math.round(t * (previousMain.sections.length - 1))),
      )
      const section = previousMain.sections[at]
      const forward = previousMain.sections[at + 1].center
        .clone()
        .sub(previousMain.sections[at - 1].center)
        .setY(0)
        .normalize()
      const dir = forward
        .clone()
        .lerp(incoming, 0.64)
        .normalize()
        .applyAxisAngle(up, (rng() - 0.5) * 0.41)
      const fork = trace(
        section.center.clone(),
        dir,
        radius * (1.84 + 1.94 * rng()) * (0.52 + 0.48 * amount),
        max(0.105 * radius, section.halfWidth * (0.53 + 0.19 * rng())),
        { kind: 'low', foot: 0, runner: true },
        true,
        index,
      )
      if (amount > 0.78 && rng() > 0.62 && fork.length > 4) {
        const k = Math.round(fork.length * (0.56 + 0.08 * rng()))
        const node = fork[k]
        const forkDir = fork[min(fork.length - 1, k + 1)].center
          .clone()
          .sub(fork[max(0, k - 1)].center)
          .normalize()
          .applyAxisAngle(up, (rng() < 0.5 ? -1 : 1) * (0.44 + 0.34 * rng()))
        trace(
          node.center.clone(),
          forkDir,
          radius * (0.86 + 0.58 * rng()),
          node.halfWidth * (0.49 + 0.11 * rng()),
          { kind: 'low', foot: 0, runner: true },
          true,
          index * 7,
        )
      }
      return
    }

    const direction = incoming.clone().applyAxisAngle(up, (rng() - 0.5) * 0.34)
    const collar = collarRadius(direction, rim, radius)
    const start = min(radius * 0.22, collar * 0.24)
    const foot = max(0.08 * radius, collar - start)
    const kind = pickKind(rng, habit)
    const major = rng() > (kind === 'low' ? 0.57 : 0.27)
    const runner = kind === 'low' && rng() < 0.72
    const reach = (major ? 0.92 + rng() * 0.63 : 0.53 + rng() * 0.55) * habit.reach
    const reachTerm = runner ? 3.45 + 1.72 * reach : major ? 1.78 + 0.91 * reach : 0.96 + 0.77 * reach
    const length = foot + radius * (0.33 + amount * reachTerm) * (0.84 + 0.065 * load)
    const width =
      radius *
      (major ? 0.33 + rng() * 0.15 : runner ? 0.11 + rng() * 0.055 : 0.19 + rng() * 0.11) *
      (0.79 + 0.23 * habit.buttress)
    const base = direction.clone().multiplyScalar(start)
    const main = trace(base, direction, length, width, { kind, foot, runner }, false, index)
    previousMain = { sections: main, outside: foot / length }
    if (amount > 0.27 && (major || index === 8) && !runner) {
      // A low secondary root forks to the other side of a raised shoulder.
      // Some dive almost immediately and expose only a short knuckle.
      const branch = rngFor(index, 0x3f2043f)
      const fraction = min(0.8, max(foot / length + 0.13, 0.53 + 0.18 * branch()))
      const i = Math.round((main.length - 1) * fraction),
        node = main[i]
      const dir = main[i + 1].center
        .clone()
        .sub(main[i - 1].center)
        .setY(0)
        .normalize()
        .applyAxisAngle(up, 0.52 + 0.61 * branch())
      trace(
        node.center.clone(),
        dir,
        radius * (1.07 + 1.94 * branch()) * (0.53 + 0.47 * amount),
        max(radius * 0.073, node.halfWidth * (0.39 + 0.32 * branch())),
        { kind: 'low', foot: 0, runner: true },
        true,
        index + 57,
      )
    }
  }
}
