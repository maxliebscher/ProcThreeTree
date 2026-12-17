import { Vector3 } from 'three'

// The reducer samples each axis and leaf independently. Its straight chords
// often pass well inside a curved source branch. A folded card also loses
// its center vertex, so the bottom edge can miss even a surviving stem.
export function attachSprays(tree, levels) {
  for (let i = 0; i < levels.length; i++) attach(tree, levels[i], levels[i - 1])
}

function attach(tree, level, previous) {
  const [wood, crown] = level.model.children
  const source = tree.children[0].geometry
  const links = source.rigLinks
  const hosts = tree.children[1].geometry.rigLinks
  const frames = crown.geometry.leafFrames
  if (!links || !hosts || !frames) return
  const paths = [],
    sockets = []
  const p = wood.geometry.attributes.position
  const q = crown.geometry.attributes.position
  const height = tree.bounds.max.y - tree.bounds.min.y
  const v = new Vector3(),
    step = new Vector3(),
    toPoint = new Vector3(),
    contact = new Vector3(),
    delta = new Vector3()
  function project(path, point) {
    let best = Infinity,
      radius = 0
    for (let j = 1; j < path.length; j++) {
      const a = path[j - 1],
        b = path[j]
      step.subVectors(b, a)
      const t = Math.max(
        0,
        Math.min(1, toPoint.subVectors(point, a).dot(step) / Math.max(1e-14, step.lengthSq())),
      )
      const dist = toPoint.addScaledVector(step, -t).lengthSq()
      if (dist < best) {
        best = dist
        contact.copy(a).addScaledVector(step, t)
        radius = a.radius + (b.radius - a.radius) * t
      }
    }
    return radius
  }
  // The source is in growth order. Re-seat the foot of each twig before
  // attaching anything to it. Keep the outer end of the original branch.
  let cursor = 0
  for (let id = 0; id < level.rings.length; id++) {
    const first = cursor,
      sides = source.lodGrids[3 * id + 1]
    cursor += (sides + 1) * (source.lodGrids[3 * id] + 1)
    const parentId = links[3 * id]
    const parent = paths[parentId]
    const grid = level.rings[id]
    if (!grid) {
      // Every spray on a pruned shoot moves down that shoot to its old
      // fork, so it remains on the stem while the latter is fading.
      if (parent) {
        const anchor = new Vector3()
        const original = source.attributes.position
        for (let i = 0; i < sides; i++) anchor.add(v.fromBufferAttribute(original, first + i))
        project(parent, anchor.divideScalar(sides))
        sockets[id] = contact.clone()
      } else sockets[id] = sockets[parentId]
      const old = previous?.rings[id]
      if (old?.foot && sockets[id]) {
        old.shift = sockets[id].clone().sub(old.foot)
        // A straight shoot can slide along its axis. Keep the elbow of a
        // long arched shoot under the blades as they move toward its fork.
        old.fold = old.height > 1
      }
      continue
    }
    const { height: rows, stride, start } = grid
    const path = (paths[id] = [])
    const depth = source.lodGrids[3 * id + 2]
    delta.setScalar(0)
    for (let y = 0; y <= rows; y++) {
      const first = start + y * stride
      const center = (path[y] = new Vector3())
      for (let i = 0; i < stride - 1; i++) center.add(v.fromBufferAttribute(p, first + i))
      center.divideScalar(stride - 1)
      let radius = 0
      for (let i = 0; i < stride - 1; i++) radius += v.fromBufferAttribute(p, first + i).distanceTo(center)
      radius /= stride - 1
      if (!y && parent?.length > 1) {
        const r = project(parent, center)
        delta.subVectors(contact, center)
        // Preserve the outer collar where it already overlaps a wide trunk.
        const inset = depth === 1 ? 0.7 : 0.18
        delta.setLength(Math.max(0, delta.length() - inset * r))
      }
      // Keep a subpixel core on the few remaining visible terminal shoots.
      const core = depth >= 2 && parentId >= 0 ? height * 0.00088 * (1 - (0.48 * y) / rows) : 0
      center.radius = Math.hypot(radius, core)
      const scale = radius > 1e-7 ? center.radius / radius : 1
      const weight = (1 - y / rows) ** 2
      for (let i = first; i < first + stride; i++) {
        v.fromBufferAttribute(p, i)
          .sub(center)
          .multiplyScalar(scale)
          .add(center)
          .addScaledVector(delta, weight)
        p.setXYZ(i, v.x, v.y, v.z)
      }
      center.addScaledVector(delta, weight)
    }
    grid.foot = path[0]
  }
  const base = new Vector3(),
    tip = new Vector3()
  for (let j = 0; j < frames.length; j += 11) {
    const k = (j / 11) * 4,
      id = hosts[2 * frames[j]]
    if (paths[id]) project(paths[id], v.fromArray(frames, j + 1))
    else if (sockets[id]) contact.copy(sockets[id])
    else continue
    base.fromBufferAttribute(q, k).lerp(v.fromBufferAttribute(q, k + 1), 0.5)
    tip.fromBufferAttribute(q, k + 2).lerp(v.fromBufferAttribute(q, k + 3), 0.5)
    // Keep the tip near its original position, but limit stretching when
    // this spray now stands in for a much longer, omitted shoot.
    delta.subVectors(contact, base)
    const limit = paths[id] ? 0.32 : 0.68
    const keep = Math.min(0.68, (limit * base.distanceTo(tip)) / Math.max(1e-7, delta.length()))
    for (let i = k; i < k + 4; i++) {
      v.fromBufferAttribute(q, i).addScaledVector(delta, i < k + 2 ? 1 : 1 - keep)
      q.setXYZ(i, v.x, v.y, v.z)
    }
    contact.toArray(frames, j + 1)
  }
  if (!previous) return
  // A contracting card still has area while the branch below it straightens.
  // Give its last vertex the new attachment instead of its old rest position.
  const old = previous.model.children[1].geometry.leafFrames
  const anchors = (previous.anchors = new Float32Array((3 * old.length) / 11))
  let k = 0
  for (let j = 0; j < old.length; j += 11) {
    if (old[j] === frames[k]) {
      k += 11
      continue
    }
    const id = hosts[2 * old[j]],
      shift = previous.rings[id]?.shift
    base.fromArray(old, j + 1)
    if (shift && !previous.rings[id].fold) contact.copy(base).add(shift)
    else if (paths[id]) project(paths[id], base)
    else contact.copy(sockets[id] ?? base)
    contact.toArray(anchors, (3 * j) / 11)
  }
}
