import { MathUtils, Quaternion, Vector3 } from 'three'
import { createTreeColliders } from '../src/colliders.js'

const { clamp, smoothstep } = MathUtils

function readRing(attr, start, sides, point) {
  const pos = new Vector3()
  for (let j = 0; j < sides; j++) pos.add(point.fromBufferAttribute(attr, start + j))
  pos.divideScalar(sides)
  let radius = 0
  for (let j = 0; j < sides; j++) radius += pos.distanceTo(point.fromBufferAttribute(attr, start + j))
  return { pos, radius: radius / sides, start, length: 0, weight: 0, joint: 0 }
}

// Interpolate centreline positions as well as orientations. Interpolating two
// matrix translations directly would pull the branch away from its parent.
export function attachment(path, t) {
  const r = path.rings,
    row = path.extra + clamp(t, 0, 1) * (r.length - 1 - path.extra)
  const i = Math.floor(row),
    k = row - i
  const a = r[i],
    b = r[Math.min(i + 1, r.length - 1)]
  return { a, b, k, weight: a.weight + (b.weight - a.weight) * k, anchor: a.pos.clone().lerp(b.pos, k) }
}

function liveRing(pos, maxHeight, ground) {
  return pos.y < ground(pos.x, pos.z) + maxHeight
}

// Build the skeleton on the unreduced growth mesh. Each flexible ring and
// reachable leaf source owns one rigid transform, shared by every draw pass.
// Branch collars and tip-cap duplicates follow their original ring.
export function structure(tree, { ground, maxHeight, solidRadius }) {
  const wood = tree.children[0].geometry,
    leaves = tree.children[1].geometry
  const { lodGrids, rigLinks: links } = wood
  if (!lodGrids || !links || !leaves.rigLinks || !leaves.leafFrames)
    throw Error('Contact needs an unreduced tree with wood grids and leaf anchors.')
  const vertexJoint = new Uint16Array(wood.attributes.position.count)
  const leafJoint = new Uint16Array(tree.stats.leaves)
  const paths = [],
    active = [],
    point = new Vector3()
  const capsules = createTreeColliders(tree, 'trunk')?.capsules ?? []
  const joints = [{ id: 0, q: new Quaternion(), t: new Vector3() }]
  let start = 0
  function newJoint() {
    if (joints.length > 65535) throw RangeError('Too many reachable joints. Reduce the contact height.')
    const j = { id: joints.length, q: new Quaternion(), t: new Vector3() }
    joints.push(j)
    return j.id
  }
  for (let i = 0; i < lodGrids.length; i += 3) {
    const id = i / 3,
      rows = lodGrids[i],
      sides = lodGrids[i + 1],
      level = lodGrids[i + 2]
    const extra = links[i + 2],
      parent = id ? paths[links[i]] : null,
      t = links[i + 1]
    const path = {
      id,
      level,
      parent,
      extra,
      t,
      rings: [],
      leaves: [],
      children: [],
      active: false,
      flex: false,
    }
    paths.push(path)
    if (!parent || (!parent.rings.length && parent.id !== 0) || !rows || !sides) {
      // The trunk, disconnected roots and pinned descendants stay immovable.
      start += (rows + 1) * (sides + 1)
      continue
    }
    const inherit = parent.active ? attachment(parent, t) : null
    path.parentMount = inherit && (inherit.a.joint || inherit.b.joint) ? inherit : null
    const rings = path.rings
    let pivot = extra
    for (let row = 0; row <= rows; row++, start += sides + 1) {
      const r = readRing(wood.attributes.position, start, sides, point)
      const prev = rings.at(-1)
      if (row > extra) r.length = prev.length + r.pos.distanceTo(prev.pos)
      rings.push(r)
      if (row < extra || level === 4) continue
      if (r.radius >= solidRadius) pivot = row
      if (
        row > extra &&
        prev.radius >= solidRadius &&
        r.radius >= solidRadius &&
        (liveRing(prev.pos, maxHeight + 0.3, ground) || liveRing(r.pos, maxHeight + 0.3, ground))
      ) {
        capsules.push({
          start: prev.pos.toArray(),
          end: r.pos.toArray(),
          radius: (prev.radius + r.radius) * 0.5,
          part: 'branch',
        })
      }
    }
    path.pivot = pivot
    path.length = rings.at(-1).length - rings[pivot].length
    path.flex =
      level !== 4 && path.length > 0.018 && rings.slice(pivot).some((r) => liveRing(r.pos, maxHeight, ground))
    if (!path.flex && !path.parentMount) continue
    path.active = true
    if (path.parentMount) parent.children.push(path)
    active.push(path)
    const radius = rings[pivot].radius
    const thick = smoothstep(radius, 0.002, solidRadius)
    // Keep an unyielding collar at the joint. On stout wood, distribute
    // curvature over the rootward half instead of breaking at a single hinge.
    const transition = Math.max(0.06, path.length * (0.28 + 0.12 * thick))
    path.limit = Math.min(1.05 - 0.65 * thick, 1.1 / Math.max(0.5, path.length))
    path.frequency = 44 - 26 * thick
    path.turn = new Vector3()
    path.velocity = new Vector3()
    path.target = new Vector3()
    path.pose = null
    path.radius = radius
    path.samples = []
    const inherited = path.parentMount ? newJoint() : 0
    for (let j = 0; j <= rows; j++) {
      const r = rings[j]
      if (path.flex && j > pivot) {
        r.weight = smoothstep(r.length - rings[pivot].length, 0, transition)
        r.joint = newJoint()
      } else r.joint = inherited
      vertexJoint.fill(r.joint, r.start, r.start + sides + 1)
    }
  }
  const cap = wood.tipSources
  if (cap?.length) {
    const first = vertexJoint.length - cap.length
    for (let i = 0; i < cap.length; i++) vertexJoint[first + i] = vertexJoint[cap[i]]
  }
  const sources = new Array(tree.stats.leaves)
  for (let i = 0; i < tree.stats.leaves; i++) {
    const host = paths[leaves.rigLinks[2 * i]]
    const base = i * 11
    if (!host?.active) continue
    const anchor = attachment(host, leaves.rigLinks[2 * i + 1])
    const root = new Vector3().fromArray(leaves.leafFrames, base + 1)
    // On a stiff inner section individual petioles can still part.
    const reachable = liveRing(root, maxHeight + 0.12, ground)
    if (!reachable && !anchor.a.joint && !anchor.b.joint) continue
    const leaf = {
      source: i,
      host,
      anchor,
      root,
      joint: newJoint(),
      reachable,
      samples: [],
      turn: new Vector3(),
      velocity: new Vector3(),
    }
    sources[i] = leaf
    host.leaves.push(leaf)
    leafJoint[i] = leaf.joint
  }
  return { paths, active, sources, joints, vertexJoint, leafJoint, capsules }
}

export function stockLeafSources(tree) {
  const geo = tree.children[1].geometry,
    n = geo.attributes.position.count
  const stride = geo.userData.bladeStride ?? n / tree.stats.leaves
  const ids = new Uint32Array(n)
  for (let i = 0; i < tree.stats.leaves; i++) ids.fill(i, i * stride, (i + 1) * stride)
  const details = geo.rigDetails
  for (let i = 0; i < (details?.length ?? 0); i += 2)
    ids.fill(details[i + 1], details[i], details[i + 2] ?? geo.userData.hostVertices ?? n)
  return ids
}

export function stockLeafCenters(tree, sources) {
  const f = tree.children[1].geometry.leafFrames,
    q = new Quaternion(),
    samples = []
  for (const leaf of sources) {
    if (!leaf?.reachable) continue
    const i = leaf.source * 11
    q.fromArray(f, i + 4)
    const center = new Vector3(0, 0.56 * f[i + 9], 0).applyQuaternion(q).add(leaf.root)
    samples.push({ source: leaf.source, center })
  }
  return samples
}
