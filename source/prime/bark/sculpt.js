import { Vector3, MathUtils, Uint8BufferAttribute } from 'three'
import { random } from '../../src/rules.js'
import { newStructure, stemFrames } from '../form.js'
import { surfaceRootsUltra } from '../roots/index.js'
import { leaders } from '../leaders.js'
import { healForks } from './unions.js'
import { growthRelief } from './plates.js'

const { min, max, abs, sin, cos, exp, hypot, PI, atan2 } = Math
const tau = PI * 2,
  smooth = MathUtils.smoothstep
const clamp = (x) => MathUtils.clamp(x, 0, 1)
const bell = (x) => exp(-x * x)

// Each wound starts from a former shoot. Closure advances from the sides,
// so the last exposed strip is narrow even when the roll is quite broad.
function oldCuts(style, c, distance) {
  const { level, radius: r, seed, height: h } = style
  const veteran = smooth(style.strength, 0.21, 0.86)
  if (!veteran || !c.woundsEnabled || style.stub || level > 1 || r < 0.085) return []
  const rng = random((seed ^ Math.imul(style.serial + 17, 536351)) >>> 0)
  const l = distance.at(-1),
    scars = []
  function add(y, angle, scale, aspect, kind = 'cut') {
    const w = scale * r * c.wounds * (0.74 + 0.26 * veteran),
      tall = w * aspect
    if (y < tall || y + tall > l || w < 0.035 || (tall * distance.length) / l < 1.6) return
    scars.push({
      y,
      angle,
      w,
      tall,
      slant: (rng() - 0.5) * 0.51,
      phase: rng() * tau,
      close: rng(),
      kind,
      veteran,
    })
  }
  if (!level) {
    // A former limb may have grown on any side. Keep the oldest
    // wound below the living crown, at a different height on each stem.
    const facing = -1.08 + (rng() - 0.5) * tau + 0.27 * c.pressure
    const y = min(0.178 * h, 1.39 * r + 0.037 * h + (0.117 * h - 0.32 * r) * rng())
    const aspect = c.maple ? 1.06 : c.oak ? 1.23 : c.beech ? 1.1 : c.spruce ? 1.28 : 0.95
    add(y, facing + 0.13, 0.285 + 0.205 * rng(), aspect + 0.39 * rng())
    if (rng() < veteran * 0.96)
      add(
        (0.31 + 0.073 * sin(style.phase)) * l,
        facing + 2.35 + rng(),
        0.25 + 0.14 * rng(),
        1.7 + 0.67 * rng(),
      )
    if (c.oak || c.maple || (c.beech && rng() < 0.35))
      add(
        y * (0.58 + rng() * 0.52),
        facing - 1.42 - 0.7 * rng(),
        0.65 + 0.21 * rng(),
        1.27 + 0.26 * rng(),
        'burl',
      )
  } else if (rng() < veteran * 0.34 && l > r * 10) {
    add(l * (0.36 + 0.19 * rng()), rng() * tau, 0.46, 1.81)
  }
  return scars
}

// The relief is evaluated while the branch is still in the generator's
// growing buffer. Later roots and children then see the real parent surface.
export function woodProfile(c) {
  const ranges = new Map(),
    marks = []
  const work = new Vector3(),
    radial = new Vector3(),
    bend = new Vector3(),
    next = new Vector3()
  function dress(st, { start, sides, points, extra, join, wood, tileHeight, loops }) {
    const stride = sides + 1,
      rows = points.length + extra,
      last = points.length - 1
    const { pos, tint, uv } = wood
    const parent = st.link && ranges.get(st.link.id + 1)
    const at = parent ? parent.extra + st.link.t * (parent.rows - parent.extra - 1) : 0
    const trunk = st.level === 0,
      phase = st.phase,
      R = st.radius
    const radii = new Float32Array(rows),
      distance = new Float32Array(points.length)
    const path = extra
      ? Array.from({ length: rows }, (_, j) => {
          const end = join.k + extra
          return j >= end ? points[j - extra] : points[0].clone().lerp(points[join.k], j / end)
        })
      : points
    const paint = new Uint8Array(rows * stride * 4)
    const range = {
      base: start,
      rows,
      stride,
      extra,
      sub: 1,
      paint,
      joinRows: join ? join.k + extra : 0,
      axis: {
        kind: trunk ? 'trunk' : 'branch',
        points: path,
        radii,
        cut: st.stub,
        parentId: parent ? st.link.id + 1 : 0,
        at,
      },
    }
    ranges.set(st.id + 1, range)
    for (let j = 1; j <= last; j++) distance[j] = distance[j - 1] + points[j].distanceTo(points[j - 1])
    const cuts = oldCuts(st, c, distance)
    const k = st.strength * (trunk ? 1 : 0.74)
    const relief = (trunk ? 1 : smooth(R, 0.028, 0.095)) * c.relief
    const hf = trunk ? 16 : sides > 28 ? 9 : 5
    const raised=growthRelief(st,c,sides)
    radii.fill(R)
    for (let j = join ? join.k : 0; j <= last; j++) {
      const row = j + extra,
        offset = start + row * stride,
        p = points[j]
      const prev = points[max(0, j - 1)],
        fwd = points[min(last, j + 1)]
      const t = j / last,
        d = distance[j],
        u = d / max(0.13, R),
        arc = max(0.00001, (p.distanceTo(prev) + p.distanceTo(fwd)) * 0.5)
      bend.subVectors(fwd, p).normalize().sub(next.subVectors(p, prev).normalize())
      if (j === 0 || j === last) bend.set(0, 0, 0)
      bend.multiplyScalar((R * (1 - 0.82 * t)) / arc).clampLength(0, 0.84)
      const fade = join ? smooth(j, join.k, join.k + max(2, last * 0.052)) : 1
      const power = fade * k * (1 - 0.8 * smooth(t, 0.54, 1)) * (trunk ? smooth(d, 0, 0.66 * R) : 1)
      const foot = trunk ? exp(-u * 0.54) : 0
      const roll =
        c.flow *
        ((0.12 + 0.05 * sin(phase)) * sin(u * 0.52 + phase) +
          ((0.055 + 0.055 * cos(phase)) * u) / (1 + u * 0.056))
      let rowR = 0
      for (let s = 0; s <= sides; s++) {
        const a = (tau * s) / sides,
          index = offset + s,
          i = index * 3
        const base = radial.fromArray(pos, i).sub(p).length()
        radial.multiplyScalar(1 / max(0.000001, base))
        const stress = bend.dot(radial),
          outside = max(0, -stress),
          inside = max(0, stress)
        const az = a + roll + 0.031 * sin(4 * a + u * 0.95 + phase)
        const seam = sin(az * 5 + phase + sin(2 * az + u * 0.59)) * 0.57 + cos(3 * az + u * 0.32) * 0.43
        const strut = (0.5 + 0.5 * cos(a * 9 + phase * 0.18 + u * 0.67 + sin(3 * a + phase) * 0.7)) ** 3
        const shoulder = foot * c.flare * (0.22 * strut - 0.047 + 0.064 * cos(a * 4 + phase))
        const split = hf * az + phase + 1.06 * sin(3 * az - 0.77 * u + phase) + 0.46 * sin(2.6 * u + 4 * az)
        const fissure = (0.5 + 0.5 * cos(split)) ** (trunk ? 4 : 2)
        const folds = inside * (0.089 * sin(6.7 * u + sin(3 * az) + phase) + 0.042 * cos(10 * u - az))
        let shift =
          shoulder +
          (0.075 + 0.03 * c.flow) * seam +
          0.145 * outside +
          0.073 * inside +
          folds +
          relief * (0.019 - 0.051 * fissure + 0.017 * sin(7 * az + 0.5 * u + phase))
        let shade = 1,
          rim = 0,
          hole = 0,
          warp = 0,
          grain = 0
        for (const cut of cuts) {
          if (abs(d - cut.y) > cut.tall * 2.3) continue
          const da = a - cut.angle,
            v = (d - cut.y) / cut.tall
          const x = (atan2(sin(da), cos(da)) * R) / cut.w + v * (cut.slant + 0.125 * sin(3 * v + cut.phase))
          if (abs(x) > 2.38) continue
          const y = v + 0.058 * sin(x * 3 + cut.phase)
          const shape = atan2(y, x),
            scale =
              1 +
              0.145 * sin(3 * shape + cut.phase) +
              0.068 * cos(7 * shape - cut.phase) +
              0.08 * y +
              0.077 * cos(2 * shape + cut.phase * 0.27)
          const r = hypot(x, y) / scale
          const q = cut.veteran
          if (cut.kind === 'burl') {
            if (!cut.hit || cut.hit.distance > r) cut.hit = { distance: r, index, out: radial.toArray() }
            const b = q * bell(1.11 * r)
            shift += b * (0.36 + 0.051 * sin(6 * x + y) * cos(7 * y - x) + 0.03 * sin(14 * y + cut.phase))
            warp -= 0.25 * b * x * cut.w
            shade *= 1 + b * (0.09 * sin(11 * x + 2 * y) + 0.055 * cos(9 * y))
            continue
          }
          const healed = c.birch || c.beech || cut.close > 0.78
          const ex = x + 0.083 * cos(y * 5 + cut.phase) + 0.122 * sin(cut.phase)
          const ey = y + 0.14 * sin(x * 3 + cut.phase * 0.13) + 0.078
          const elliptical =
            hypot(
              ex * (healed ? 1.7 + 0.23 * cut.close : 1.04 + 0.08 * cut.close),
              ey * (healed ? 1.27 : 1.11),
            ) / scale
          const lip = q * bell((r - 0.884) * 3.65) * (0.79 - 0.21 * sin(shape + cut.phase))
          const core = (1 - smooth(elliptical, 0.43, 0.873)) * q * (healed ? 0.59 : 1)
          const trench = q * bell((r - 1.26) * 7.8)
          const swell = bell(0.86 * r) * q
          const tear = q * bell((x + 0.1 * sin(4 * y + cut.phase)) * 11) * bell((y + 0.76) * 1.57)
          const scar = q * bell((r - 0.654) * 9.4)
          shift +=
            lip * (0.148 + 0.034 * cos(shape * 2) - 0.031 * y) +
            0.093 * swell -
            0.019 * trench -
            0.037 * scar -
            core * (0.296 + 0.093 * cut.close + 0.05 * cos(17 * x + cut.phase)) -
            0.057 * tear
          shade *= 1 - 0.26 * trench + 0.13 * lip - 0.199 * scar - 0.39 * tear
          hole = max(hole, max(0.4 * tear, core))
          rim = max(rim, lip)
          warp -= x * cut.w * swell * 0.68
          grain += y * cut.tall * swell * 0.31
          if (!cut.hit || cut.hit.distance > r) cut.hit = { distance: r, index, out: radial.toArray() }
        }
        if(raised){
          const pattern=raised(a,az,d,base,foot)
          const exposed=(1-.92*hole)*(1-.64*rim)
          shift+=exposed*pattern.shift/max(.001,base)
          shade*=1+exposed*power*(.093-.235*pattern.cut+.126*(pattern.plate-.5))
          warp+=.016*pattern.warp*exposed
        }
        let displacement = base * power * MathUtils.clamp(shift, -0.43, 0.57)
        if (trunk && j === 0) displacement = 0
        work.fromArray(pos, i).addScaledVector(radial, displacement)
        if (!trunk || pos[i + 1] >= 0) work.y = max(0, work.y)
        work.toArray(pos, i)
        rowR += base + displacement
        const col =
          power * (relief * (0.108 * seam - (raised?.23:.36) * fissure + 0.073) + 0.106 * strut * foot + 0.092 * outside)
        shade = (1 + col) * shade * (1 - 0.942 * hole)
        tint[i] *= shade * (1 + 0.18 * rim + 0.42 * hole)
        tint[i + 1] *= shade * (1 - 0.09 * hole)
        tint[i + 2] *= shade * (1 - 0.13 * rim - 0.31 * hole)
        uv[2 * index] += power * ((loops * (0.71 * roll + 0.021 * seam)) / tau + (warp * loops) / (tau * R))
        uv[2 * index + 1] += (power * (grain + 0.05 * min(R, 0.38) * sin(3 * az + u))) / tileHeight
        const k4 = 4 * (index - start)
        paint[k4] = Math.round(255 * clamp(hole))
        paint[k4 + 1] = Math.round(255 * clamp(rim))
        paint[k4 + 2] = Math.round(255 * clamp(0.3 + 0.59 * foot + 0.32 * fissure - 0.24 * seam))
        paint[k4 + 3] = Math.round(255 * clamp((base - 0.012) / 0.14))
      }
      radii[row] = rowR / stride
    }
    for (const cut of cuts)
      if (cut.hit && cut.hit.distance < 0.66) {
        marks.push({
          kind: cut.kind,
          axis: st.id,
          index: cut.hit.index,
          normal: cut.hit.out,
          width: cut.w,
          height: cut.tall,
        })
      }
  }

  function finish(g) {
    if (!ranges.size) return
    const { position, normal, color } = g.attributes
    const pos = position.array,
      nor = normal.array,
      tint = color.array
    const bark = new Float32Array(position.count * 4)
    const skin = new Uint8Array(position.count * 4)
    for (const { base, stride, rows, axis, paint } of ranges.values()) {
      skin.set(paint, 4 * base)
      for (let r = 0; r < rows; r++) {
        for (let s = 0; s < stride; s++) {
          const i = 4 * (base + r * stride + s)
          bark[i] = axis.radii[r]
          bark[i + 1] = 1
          bark[i + 2] = skin[i] / 255
        }
      }
    }
    // Root bark keeps collecting soil where it meets the ground.
    let first = 0
    for (let grid = 0; grid < g.lodGrids.length; grid += 3) {
      const end = first + (g.lodGrids[grid] + 1) * (g.lodGrids[grid + 1] + 1)
      if (g.rigLinks[grid] === -1) {
        const h0 = Math.min(0.178, (ranges.get(1)?.axis.radii[0] ?? 0.36) * 0.42)
        for (let i = first; i < end; i++) {
          const dirt = 1 - smooth(pos[3 * i + 1], -0.009, h0)
          const wash = (c.beech || c.birch ? 0.69 : 0.36) * dirt
          tint[i * 3] *= 1 - wash * 0.97
          tint[i * 3 + 1] *= 1 - wash * 0.93
          tint[i * 3 + 2] *= 1 - wash
          skin[4 * i + 2] = Math.round(152 + 89 * dirt)
          skin[4 * i + 3] = 255
        }
      }
      first = end
    }
    healForks(ranges, pos, nor, bark, c.maple)
    // Keep the native cap and root normals. On sculpted axes use geometric
    // normals, then soften the contact strip with the shared normal field.
    const native = nor.slice()
    g.computeVertexNormals()
    const detail = nor.slice()
    nor.set(native)
    let unions = 0
    for (const { base, stride, rows, axis, joinRows } of ranges.values()) {
      if (axis.parentId) unions++
      for (let r = 0; r < rows; r++) {
        const a = base + stride * r,
          end = a + stride - 1
        const seam = work
          .fromArray(detail, 3 * a)
          .add(next.fromArray(detail, 3 * end))
          .normalize()
        seam.toArray(detail, 3 * a)
        seam.toArray(detail, 3 * end)
        for (let i = a; i <= end; i++) {
          const ao = max(0.29, bark[4 * i + 1])
          const weight = max(bark[4 * i + 3] * 0.73, joinRows ? 0.78 * (1 - smooth(r, 0, joinRows)) : 0)
          radial.fromArray(detail, i * 3)
          next.fromArray(native, i * 3)
          if (radial.dot(next) < 0.07) radial.copy(next)
          radial
            .lerp(next, weight)
            .normalize()
            .toArray(nor, i * 3)
          for (let j = 0; j < 3; j++) tint[3 * i + j] *= ao
        }
        for (const v of [pos, nor, tint]) v.copyWithin(3 * end, 3 * a, 3 * a + 3)
        skin.copyWithin(4 * end, 4 * a, 4 * a + 4)
      }
    }
    for (let i = 0; i < (g.tipSources?.length ?? 0); i++) {
      const a = g.tipSources[i],
        b = position.count - g.tipSources.length + i
      pos.copyWithin(3 * b, 3 * a, 3 * a + 3)
      skin.copyWithin(4 * b, 4 * a, 4 * a + 4)
    }
    for (const mark of marks) mark.point = work.fromArray(pos, mark.index * 3).toArray()
    if (c.skin) g.setAttribute('heart', new Uint8BufferAttribute(skin, 4, true))
    // The oak scan covers one metre around by two metres along.
    // Keep parent and child coordinates together when stretching the chart.
    if(c.skin&&!c.forest&&!g.userData.rootSite&&c.oak){
      for(const chart of [g.attributes.uv,g.attributes.joint])if(chart){
        for(let i=0;i<chart.count;i++)chart.setY(i,chart.getY(i)*.63)
      }
    }
    g.userData.heartwood = { axes: ranges.size, unions, marks }
    g.computeBoundingSphere()
    g.computeBoundingBox()
  }
  const rootSystem = c.forest ? null : (...params) => surfaceRootsUltra(...params, c)
  return { axis: newStructure(c), dress, finish, stemFrames, rootSystem, ...leaders(c) }
}
