import * as T from 'three'
import { random } from '../src/rules.js'
import { crownLight } from './sky.js'
import { leafSpace } from './spacing.js'
const V = T.Vector3,
  up = new V(0, 1, 0),
  { clamp, smoothstep } = T.MathUtils
const { abs, min, max, cos, sin, PI, floor, round, sqrt } = Math
const TAU = PI * 2
const sat = (v) => clamp(v, 0, 1)
const byte = (v) => round(255 * sat(v))
export function floatAt(id, seed) {
  let a = Math.imul(id + 1, 1580030173) ^ Math.imul(seed + 342, 3812015801)
  a = Math.imul(a ^ (a >>> 13), 0x7feb352d)
  return ((a ^ (a >>> 15)) >>> 0) / 4294967296
}
export function clusterTile(id, seed, large = false) {
  return 12 + 2 * Number(large) + Number(floatAt(id, seed + 548) > 0.5)
}
// Each source is an attachment on a persistent growth axis. Budget by physical
// reach at all azimuths. A player's camera never has to regenerate a crown.
export function buildShoots(
  tree,
  { ground = () => 0, neighbours = [], quality = 'high', light, seed = tree.recipe.seed, stand = false } = {},
) {
  const g = tree.children[1].geometry,
    frames = g.leafFrames,
    orig = g.attributes
  const stride = g.userData.bladeStride ?? orig.position.count / tree.stats.leaves
  if (!frames || !g.rigLinks || ![6, 9].includes(stride) || !['English Oak','Silver Birch','European Beech','Japanese Maple'].includes(tree.recipe.species))
    throw new Error('Expected original broadleaf geometry')
  const offsetID=tree.children[0].geometry.userData.heartwood?
    (tree.children[0].geometry.branchLayout?.first??10)-10:0
  const total = frames.length / 11,
    lighting = light ?? crownLight(tree, { neighbours })
  const space = leafSpace(),
    samples = [],
    lengths = []
  const birch=tree.recipe.species==='Silver Birch', beech=tree.recipe.species==='European Beech'
  const maple=tree.recipe.species==='Japanese Maple'
  const compact = quality === 'balanced'
  let reach=compact?2.89:3.26
  if(!stand && total){
    let bottom=Infinity
    for(let k=2;k<frames.length;k+=11) bottom=min(bottom,frames[k])
    reach=max(reach,bottom+1.68)
  }
  const potential = []
  const costs = new Uint8Array(total)
  const stats = {
    sources: total,
    upper: 0,
    expanded: 0,
    shoots: 0,
    blades: 0,
    foldedBlades: 0,
    discarded: 0,
    air: lighting.stats,
  }
  for (let id = 0; id < total; id++) {
    const k = id * 11,
      h = frames[k + 2] - ground(frames[k + 1], frames[k + 3])
    const jitter = floatAt(id, seed)
    const priority = h + (jitter - 0.5) * 0.49
    if (priority < reach) potential.push({ id, priority })
  }
  potential.sort((a, b) => a.priority - b.priority || a.id - b.id)
  // On broad or low specimens, never let one seed consume the entire forest budget.
  const cap = stand ? (compact ? 540:1320) : compact ? 1090 : 2100,
    full = stand ? (compact ? 144:364):compact ? 224 : 600
  for (let j = 0; j < min(cap, potential.length); j++) costs[potential[j].id] = j < full ? 2 : 1
  const capV = total * 6 + min(cap, potential.length) * 110 + min(full, potential.length) * 126
  const points = new Float32Array(3 * capV),
    normals = new Int16Array(3 * capV),
    uv = new Uint16Array(2 * capV)
  const colors = new Uint8Array(3 * capV),
    wind = new Uint8Array(4 * capV),
    exposure = new Uint8Array(2 * capV)
  const sources = new Uint32Array(capV),
    indices = new Uint32Array(capV * 6)
  let vCount = 0,
    iCount = 0,
    source = 0,
    sky = 0,
    phase = 0,
    flex = 0,
    span = 0,
    kind = 0
  const P = new V(),
    D = new V(),
    side = new V(),
    normal = new V(),
    open = new V(),
    nearNormal = new V(),
    rotation = new T.Quaternion()
  const col = new V(),
    tint = new V(),
    emitColor = new V()
  const Q = new V(),
    T0 = new V(),
    axis = new V(),
    upNormal = new V(),
    tmp = new V(),
    N = new V(),
    across = new V(),
    along = new V()
  const from = new V(),
    twig = new V(),
    twigSide = new V(),
    twigFace = new V(),
    offset = new V(),
    aim = new V(),
    lateral = new V(),
    face = new V()
  function vertex(p, n, u, v, f) {
    const j = vCount++
    p.toArray(points, j * 3)
    normals[3 * j] = round(32767 * n.x)
    normals[3 * j + 1] = round(32767 * n.y)
    normals[3 * j + 2] = round(32767 * n.z)
    uv[2 * j] = round(u * 65535)
    uv[2 * j + 1] = round(v * 65535)
    colors[3 * j] = byte(emitColor.x)
    colors[3 * j + 1] = byte(emitColor.y)
    colors[3 * j + 2] = byte(emitColor.z)
    wind[4 * j] = byte(f)
    wind[4 * j + 1] = phase
    wind[4 * j + 2] = flex
    wind[4 * j + 3] = span
    sources[j] = source
    exposure[2 * j] = byte(sky)
    exposure[2 * j + 1] = kind
  }
  function quad(a, b, c, d) {
    indices[iCount++] = a
    indices[iCount++] = b
    indices[iCount++] = c
    indices[iCount++] = a
    indices[iCount++] = c
    indices[iCount++] = d
  }
  // A real small supporting stem. The three sides share their vertices and the
  // grain is taken from the petiole swatch, above the transparent root margin.
  function stem(origin, d, side, face, length, radius) {
    const start = vCount
    phase = flex = span = kind = 0
    emitColor.set(0.46, 0.29, 0.118)
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 3; i++) {
        const a = (i * TAU) / 3
        N.copy(side).multiplyScalar(cos(a)).addScaledVector(face, sin(a))
        Q.copy(origin)
          .addScaledVector(d, length * j)
          .addScaledVector(N, radius * (1 - 0.59 * j))
        vertex(Q, N, 0.125 + (i - 1) * 0.0004, 0.007 + 0.005 * j, 0)
      }
    for (let i = 0; i < 3; i++)
      quad(start + i, start + i + 3, start + ((i + 1) % 3) + 3, start + ((i + 1) % 3))
  }
  function blade(origin, d, s, n, length, width, rows, cols, tile, base, rng) {
    const proxy = tile >= 12,
      stemId = vCount
    kind = proxy ? 131 : 255
    phase = rng() * 255
    flex = round(69 + 147 * rng())
    span = byte(proxy ? length * 0.6 : length)
    const fold = proxy ? 0.15 : 0.105 + 0.18 * rng()
    const droop = proxy ? 0.12 : 0.079 + 0.18 * rng()
    const roll = proxy ? 0.11 : (rng() - 0.5) * 0.95,
      drift = (rng() - 0.5) * (proxy ? 0.047 : 0.128)
    const ripple = rng() * TAU
    const loft = 0.054 + rng() * 0.078
    const sx = tile % 4,
      sy = tile >> 2
    for (let j = 0; j <= rows; j++) {
      const t = j / rows
      T0.copy(origin)
        .addScaledVector(d, length * t)
        .addScaledVector(n, length * (loft * t - droop * t * t))
        .addScaledVector(s, drift * t * t * length)
      along
        .copy(d)
        .addScaledVector(n, loft - 2 * droop * t)
        .addScaledVector(s, 2 * drift * t)
        .normalize()
      across
        .copy(s)
        .multiplyScalar(cos(t * roll))
        .addScaledVector(n, sin(t * roll))
      across.addScaledVector(along, -across.dot(along)).normalize()
      upNormal.crossVectors(across, along)
      const edgeWave = proxy ? 0 : 0.028 * sin(ripple + t * 12) + 0.026 * cos(8 * t + ripple * 0.5)
      const Vv = (sy + 0.001 + 0.998 * t) * 0.25
      emitColor.copy(base).multiplyScalar(0.82 + 0.168 * t + 0.045 * sky)
      for (let i = 0; i <= cols; i++) {
        const q = (i * 2) / cols - 1,
          magnitude = abs(q)
        const arch = fold * (0.46 + 0.47 * t) + edgeWave
        Q.copy(T0)
          .addScaledVector(across, width * q)
          .addScaledVector(upNormal, width * arch * magnitude * (0.61 + 0.39 * magnitude))
        N.copy(upNormal)
          .addScaledVector(across, -q * (1.22 * arch))
          .normalize()
        if (proxy) {
          N.lerp(nearNormal, 0.39).normalize()
        }
        vertex(Q, N, (sx + 0.5 + 0.499 * q) * 0.25, Vv, t)
        if (i && j) {
          const k = vCount - 1
          quad(k - cols - 2, k - cols - 1, k, k - 1)
        }
      }
    }
    if (!proxy) {
      lengths.push(length)
      if (!stand || origin.y < 2.8)
        samples.push({
          source,
          center: origin
            .clone()
            .addScaledVector(d, 0.57 * length)
            .addScaledVector(n, length * (loft * 0.57 - droop * 0.325)),
        })
      if (cols === 4) stats.foldedBlades++
      stats.blades++
    }
  }
  for (let id = 0; id < total; id++) {
    source = id
    const k = id * 11,
      host = g.rigLinks[2 * id],
      length = frames[k + 9],
      tier = costs[id]
    const rng = random((Math.imul(id + 1, 43879) + seed * 259) | 0)
    P.fromArray(frames, k + 1)
    rotation.fromArray(frames, k + 4)
    D.set(0, 1, 0).applyQuaternion(rotation)
    side.set(1, 0, 0).applyQuaternion(rotation)
    normal.crossVectors(side, D).normalize()
    if (normal.y < 0) {
      normal.negate()
      side.negate()
    }
    sky = lighting.get(P, open)
    nearNormal.fromBufferAttribute(orig.normal, id * stride + Math.floor(stride / 2))
    if (nearNormal.dot(normal) < 0) nearNormal.negate()
    const hue = 0.54 + 0.29 * sin((host-offsetID) * 22.16 + 0.63 * P.x + 1.15 * P.y) + 0.17 * floatAt(id, seed + 7)
    col.fromBufferAttribute(orig.color, id * stride + 1)
    col.x = sqrt(max(col.x, 0.07)) * (0.926 + 0.17 * hue + 0.078 * sky)
    col.y = sqrt(max(col.y, 0.06)) * (0.99 + 0.11 * hue)
    col.z = sqrt(max(col.z, 0.07)) * (1.12 - 0.13 * hue)
    if(maple){
      // A shoot colours together, while exposed tips retain more yellow.
      const gold=.51+.36*sin(.73*host+seed+P.y*.55)+.13*sin(2*P.x+3*P.z)
      const exposure=.69+.27*sky
      col.set(exposure,.32+.43*gold+.29*sky,.48+.34*sky)
    }
    if (!tier) {
      // A cutout carrying several smaller leaves, matching the same slot at the next level.
      const L = length * (maple ? 1.43 : birch ? 1.16 : beech ? 1.06 : 1.11)
      blade(P, D, side, normal, L, L * (maple ? .492 : .434), 1, 2, clusterTile(id, seed), col, rng)
      stats.upper++
      continue
    }
    stats.expanded++
    // In dense whorls reserve a gap for light, rather than stacking multiple
    // woody secondary stems on precisely the same node.
    if (rng() < 0.08 + 0.25 * (1 - sky)) continue
    const count = 3 + Number(rng() < 0.63) + Number(rng() < 0.18)
    const R = TAU * rng()
    const twigLength = clamp(length * (0.46 + 0.33 * rng()), 0.06, 0.169)
    twig
      .copy(D)
      .addScaledVector(open, 0.078 + 0.18 * (1 - sky))
      .normalize()
    twigSide.copy(side).addScaledVector(twig, -side.dot(twig)).normalize()
    twigFace.crossVectors(twigSide, twig)
    let bare = true
    for (let j = 0; j < count; j++) {
      const tip = j === 0,
        place = tip ? 1 : maple ? .34 + .41 * Math.floor((j-1)/2) : 0.19 + (0.736 * (j - 1 + rng() * 0.51)) / (count - 1)
      from.copy(P).addScaledVector(twig, place * twigLength)
      const juvenile = tip && rng() < 0.28
      const aged = !tip && rng() < 0.105
      const L = clamp((0.078 + 0.048 * rng()) * (juvenile ? 0.82 : 1) * (1.07 - 0.14 * sky), 0.062, 0.137) * (maple ? .96 : birch ? .67 : beech ? .865 : 1)
      const width = L * ((maple ? .461 : birch ? .428 : beech ? .32 : .282) + .085 * rng())
      const len = maple ? R+Math.PI*(j%2)+Math.floor(j/2)*1.571 : 2.39996323 * j + R
      let ok = false
      for (let attempt = 0; attempt < 6; attempt++) {
        const angle = len + [0, 0.49, -0.53, 1.14, -1.06, 1.69][attempt]
        offset.copy(twigSide).multiplyScalar(cos(angle)).addScaledVector(twigFace, sin(angle))
        aim
          .copy(twig)
          .multiplyScalar(tip ? 1 : 0.37 + 0.33 * place)
          .addScaledVector(offset, tip ? 0.19 + 0.08 * attempt : 0.85)
          .addScaledVector(open, 0.08 + 0.26 * rng())
          .normalize()
        lateral.crossVectors(aim, up)
        if (lateral.lengthSq() < 0.0025) lateral.copy(twigSide).addScaledVector(aim, -twigSide.dot(aim))
        lateral.normalize().applyAxisAngle(aim, (rng() - 0.5) * (1.03 + 0.94 * sky))
        face.crossVectors(lateral, aim).normalize()
        if (space.accept(from, aim, lateral, face, L, width, attempt)) {
          ok = true
          break
        }
      }
      if (!ok) {
        stats.discarded++
        continue
      }
      if (bare) {
        stats.shoots++
        stem(P, twig, twigSide, twigFace, twigLength, 0.00106 + 0.00062 * rng())
        bare = false
      }
      const tile = juvenile ? 8 + floor(rng() * 2) : aged ? 10 + floor(rng() * 2) : floor(rng() * 8)
      tint.copy(col).multiplyScalar((tip ? 1.08 : 0.95) * (0.91 + 0.14 * rng()))
      const rows = tier === 2 ? (compact ? 4 : 6) : compact ? 2 : 3,
        cols = tier === 2 && !compact ? 4 : 2
      blade(from, aim, lateral, face, L, width, rows, cols, tile, tint, rng)
    }
  }
  if (vCount > capV || iCount > indices.length) throw Error('Oak leaf budget overflow')
  const geometry = new T.BufferGeometry()
  for (const [name, arr, size] of [
    ['position', points, 3],
    ['normal', normals, 3],
    ['color', colors, 3],
    ['uv', uv, 2],
    ['wind', wind, 4],
    ['oakLight', exposure, 2],
  ]) {
    geometry.setAttribute(
      name,
      new T.BufferAttribute(arr.slice(0, vCount * size), size, !(arr instanceof Float32Array)),
    )
  }
  geometry.setIndex(new T.BufferAttribute(indices.slice(0, iCount), 1))
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += 0.77
  lengths.sort((a, b) => a - b)
  Object.assign(stats, space.info, {
    triangles: iCount / 3,
    vertices: vCount,
    medianLength: lengths[floor(lengths.length * 0.5)] ?? 0,
    reachable: samples.length,
    capacity: capV,
  })
  geometry.userData.oak = true
  geometry.oakSources = sources.slice(0, vCount)
  return { geometry, sources: geometry.oakSources, samples, stats, light: lighting }
}
