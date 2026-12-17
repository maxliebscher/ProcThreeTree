import { MathUtils, Quaternion, Vector3 } from 'three'
import { createPlantContacts } from '../weeds/src/contacts.js'

const { min, max, sqrt, cos, sin, exp, PI } = Math
const { smoothstep, clamp } = MathUtils
const identity = { q: new Quaternion(), t: new Vector3() }
const origin = new Vector3()
const normal = new Vector3(),
  v = new Vector3(),
  w = new Vector3(),
  point = new Vector3()
const contact = new Vector3(),
  wish = new Vector3(),
  omega = new Vector3()
const q = new Quaternion(),
  oldQ = new Quaternion(),
  rotation = new Quaternion()
const mount = { q: new Quaternion(), t: new Vector3() }

function turnQuaternion(vector, weight, out) {
  const size = vector.length()
  if (size === 0) return out.identity()
  const angle = size * weight * 0.5,
    factor = sin(angle) / size
  return out.set(vector.x * factor, vector.y * factor, vector.z * factor, cos(angle))
}

export function transform(joint, source, out) {
  return out.copy(source).applyQuaternion(joint.q).add(joint.t)
}

function basis(attachment, joints) {
  if (!attachment) return identity
  const { a, b, k, anchor } = attachment
  const p = joints[a.joint],
    n = joints[b.joint]
  if (p === n || k === 0) return p
  if (k === 1) return n
  mount.q.copy(p.q).slerp(n.q, k)
  transform(p, a.pos, mount.t).lerp(transform(n, b.pos, w), k)
  mount.t.sub(w.copy(anchor).applyQuaternion(mount.q))
  return mount
}

// Integrate the original curved centreline one rigid edge at a time. Even
// under pressure this preserves length and keeps forks on the parent curve.
function posePath(path, parent, joints, angle) {
  const { rings, pivot } = path
  const inherited = joints[rings[0].joint]
  if (inherited.id) {
    inherited.q.copy(parent.q)
    inherited.t.copy(parent.t)
  }
  if (!path.flex) return
  transform(parent, rings[pivot].pos, point)
  oldQ.copy(parent.q)
  for (let i = pivot + 1; i < rings.length; i++) {
    const r = rings[i],
      j = joints[r.joint]
    turnQuaternion(angle, r.weight, j.q).premultiply(parent.q)
    q.copy(oldQ).slerp(j.q, 0.5)
    point.add(v.subVectors(r.pos, rings[i - 1].pos).applyQuaternion(q))
    j.t.copy(point).sub(v.copy(r.pos).applyQuaternion(j.q))
    oldQ.copy(j.q)
  }
}

// Solve the damped angular spring exactly for each constant target interval.
// Incoming force is critically damped. Release allows a small overshoot.
function spring(item, target, dt, rate, release, maxRate) {
  const x = item.turn,
    u = item.velocity
  if (target.lengthSq() === 0 && x.lengthSq() === 0 && u.lengthSq() === 0) return false
  let a, b, c, d
  if (target.lengthSq() > 0) {
    const e = exp(-rate * dt)
    a = e * (1 + rate * dt)
    b = e * dt
    c = -rate * rate * b
    d = e * (1 - rate * dt)
  } else {
    const damping = 0.55
    const f = release * sqrt(1 - damping * damping),
      decay = exp(-damping * release * dt)
    const phase = cos(f * dt) * decay
    b = (sin(f * dt) * decay) / f
    a = phase + damping * release * b
    c = -release * release * b
    d = phase - damping * release * b
  }
  const px = x.x,
    py = x.y,
    pz = x.z
  omega.subVectors(x, target)
  x.copy(target).addScaledVector(omega, a).addScaledVector(u, b)
  u.multiplyScalar(d).addScaledVector(omega, c)
  const dx = x.x - px,
    dy = x.y - py,
    dz = x.z - pz
  const d2 = dx * dx + dy * dy + dz * dz,
    limit = dt * maxRate
  if (d2 > limit * limit) {
    const k = limit / sqrt(d2)
    x.set(px + dx * k, py + dy * k, pz + dz * k)
  }
  if (u.lengthSq() > maxRate * maxRate) u.setLength(maxRate)
  if (x.distanceToSquared(target) < 1e-8 && u.lengthSq() < 4e-6) {
    x.copy(target)
    u.setScalar(0)
    return false
  }
  return true
}

function controlPoints(path) {
  const cloud = new Map()
  const span = 0.072 + 0.058 * min(1, path.length)
  function add(pos, anchor, radius, importance) {
    const key =
      Math.round(pos.x / span) * 1048576 + Math.round(pos.y / span) * 1024 + Math.round(pos.z / span)
    const prev = cloud.get(key)
    if (!prev || prev.importance < importance) cloud.set(key, { pos, anchor, radius, importance })
  }
  function visit(host, base) {
    const r = host.rings
    for (let i = 0; i < r.length; i++) {
      if (!base && i <= host.pivot) continue
      add(r[i].pos, base || { a: r[i], b: r[i], k: 0 }, r[i].radius + 0.012, 2.5)
    }
    for (const leaf of host.leaves) {
      if (base || leaf.anchor.weight > 0) for (const p of leaf.samples) add(p, base || leaf.anchor, 0.043, 1)
    }
    for (const child of host.children) visit(child, base || child.parentMount)
  }
  visit(path, null)
  return [...cloud.values()]
}

// Cache candidate poses during binding. A broad swept test wakes a limb.
// Precise contact only scores poses for a chain in reach, then that chain's
// children see the residual contact in its new coordinate frame.
function buildCandidates(path, joints) {
  const { rings, pivot } = path
  const probes = controlPoints(path)
  path.samples = probes
  path.range = 0
  path.center = new Vector3()
  for (const p of probes) path.center.add(p.pos)
  path.center.multiplyScalar(1 / max(1, probes.length))
  for (const p of probes) path.range = max(path.range, path.center.distanceTo(p.pos) + p.radius)
  const heading = new Vector3().subVectors(rings.at(-1).pos, rings[pivot].pos).normalize()
  if (heading.lengthSq() < 0.5) heading.set(0, 0, 1)
  const lift = new Vector3().crossVectors(heading, new Vector3(0, 1, 0))
  if (lift.lengthSq() < 1e-5) lift.set(1, 0, 0)
  lift.normalize()
  const lateral = new Vector3().crossVectors(lift, heading).normalize()
  const poses = []
  for (let sector = 0; sector < 8; sector++) {
    const theta = (sector * PI) / 4
    const axis = lateral.clone().multiplyScalar(cos(theta)).addScaledVector(lift, sin(theta))
    // A hanging bough can slide over a shoulder, including a change
    // of direction mid-stride. Allow extra travel only along the lift
    // axis of the primary bend. Grazes still scale by penetration.
    const overhead = sector === 2 && !path.parentMount
    const limit = overhead ? max(path.limit, min(path.limit * 1.45, 0.65, 1.6 / path.length)) : path.limit
    const turn = axis.multiplyScalar(limit)
    posePath(path, identity, joints, turn)
    const xyz = new Float32Array(3 * probes.length)
    for (let i = 0; i < probes.length; i++) {
      const { pos, anchor } = probes[i]
      transform(basis(anchor, joints), pos, v).toArray(xyz, 3 * i)
    }
    poses.push({ turn, xyz, energy: 1 - 0.16 * sin(theta) })
  }
  posePath(path, identity, joints, origin)
  path.poses = poses
  path.pose = null
}

function swept(body, x, y, z, look) {
  const a = x - body.x,
    b = z - body.z
  const k = clamp((a * body.dx + b * body.dz) * body.inv, -0.65, look)
  const h = y - body.y - k * body.dy
  const u = a - k * body.dx,
    w = b - k * body.dz
  const v = max(0, body.radius - h, h - body.height + body.radius)
  return u * u + v * v + w * w
}

function bodyPath(body) {
  body.dx = body.x - body.fromX
  body.dy = body.y - body.fromY
  body.dz = body.z - body.fromZ
  const d2 = body.dx * body.dx + body.dz * body.dz
  const speed = sqrt(d2)
  body.inv = d2 > 1e-9 ? 1 / d2 : 0
  // Give the spring about 150 ms to respond, capped at 70 cm during
  // a sprint. The longer segment only informs the escape direction.
  body.lead = min(1.05, 0.7 / max(speed, 0.001))
  body.route = min(15, 2.05 / max(speed, 0.001))
}

// Find the smallest excursion along the chosen pose that clears each
// actor. A light graze should flex just the tips, while a deep pass can
// recruit the full bough. The local spring smooths changes in pressure.
function amount(path, parent, bodies, pose) {
  let result = 0
  for (let i = 0; i < path.samples.length; i++) {
    const p = path.samples[i]
    transform(parent, p.pos, v)
    for (const body of bodies) {
      const px = v.x - body.x,
        pz = v.z - body.z
      const k = clamp((px * body.dx + pz * body.dz) * body.inv, -0.65, body.lead)
      const y = body.y + body.dy * k
      const x = px - body.dx * k,
        z = pz - body.dz * k
      const h = v.y - clamp(v.y, y + body.radius, y + body.height - body.radius)
      const d2 = x * x + h * h + z * z
      const r = body.radius + p.radius + 0.055
      if (d2 >= r * r) continue
      w.fromArray(pose.xyz, i * 3)
        .applyQuaternion(parent.q)
        .add(parent.t)
        .sub(v)
      const envelope = smoothstep(r - sqrt(d2), 0, 0.155)
      if (envelope <= result || w.lengthSq() < 1e-6) continue
      // The nearest point moves along both the trail and the upright body
      // as a branch rises. A single sphere test would stop at waist height.
      let lo = result / envelope,
        hi = 1
      if (swept(body, v.x + w.x, v.y + w.y, v.z + w.z, body.lead) > r * r) {
        if (swept(body, v.x + lo * w.x, v.y + lo * w.y, v.z + lo * w.z, body.lead) >= r * r) continue
        for (let j = 0; j < 5; j++) {
          const m = 0.5 * (lo + hi)
          if (swept(body, v.x + m * w.x, v.y + m * w.y, v.z + m * w.z, body.lead) < r * r) lo = m
          else hi = m
        }
      }
      result = max(result, hi * envelope)
      if (result > 0.999) return 1
    }
  }
  return result
}

// Reject entire static subtrees before touching their rings or petioles.
function broadBounds(path) {
  const lo = new Vector3(Infinity, Infinity, Infinity)
  const hi = new Vector3(-Infinity, -Infinity, -Infinity)
  for (const sample of path.samples) {
    lo.min(sample.pos)
    hi.max(sample.pos)
  }
  for (const leaf of path.leaves)
    for (const p of leaf.samples) {
      lo.min(p)
      hi.max(p)
    }
  path.lo = lo
  path.hi = hi
}

function nearAny(path, bodies) {
  const { lo, hi } = path
  for (const b of bodies) {
    const reach = b.radius + 0.26
    if (b.y + b.height + 0.26 < lo.y || b.y - 0.26 > hi.y) continue
    const px = b.x + b.dx * b.lead,
      pz = b.z + b.dz * b.lead
    if (
      max(b.fromX, px) + reach < lo.x ||
      min(b.fromX, px) - reach > hi.x ||
      max(b.fromZ, pz) + reach < lo.z ||
      min(b.fromZ, pz) - reach > hi.z
    )
      continue
    return true
  }
  return false
}

function chooseTarget(path, parent, bodies) {
  transform(parent, path.center, point)
  let contacts = 0
  for (const body of bodies) {
    const reach = path.range + body.radius + 0.055
    if (swept(body, point.x, point.y, point.z, body.lead) > reach * reach) continue
    for (const p of path.samples) {
      transform(parent, p.pos, v)
      const radius = body.radius + p.radius + 0.055
      if (swept(body, v.x, v.y, v.z, body.lead) < radius * radius) contacts++
    }
  }
  path.target.setScalar(0)
  if (!contacts) return 0
  const locked = !path.parentMount && path.pose && path.turn.lengthSq() > 0.012 * path.limit * path.limit
  let winner = locked ? path.pose : null,
    best = Infinity
  if (!locked)
    for (const pose of path.poses) {
      const { turn, xyz } = pose
      let loss = 0
      // A weak direction prior prevents a directly centred pass from
      // switching sides on successive frames. A fresh event has no prior.
      if (path.turn.lengthSq() > 0.0004)
        loss += (max(0, -turn.dot(path.turn)) * 0.026) / (path.limit * path.limit)
      for (let i = 0; i < path.samples.length; i++) {
        const p = path.samples[i]
        v.fromArray(xyz, 3 * i)
          .applyQuaternion(parent.q)
          .add(parent.t)
        for (const body of bodies) {
          const d2 = swept(body, v.x, v.y, v.z, body.route)
          const r = body.radius + p.radius + 0.085
          if (d2 < r * r) loss += (r - sqrt(d2)) ** 2 * p.importance
        }
        if (loss > best) break
      }
      loss += pose.energy * path.samples.length * 0.00012
      if (loss < best) {
        winner = pose
        best = loss
      }
    }
  path.pose = winner
  const depth = amount(path, parent, bodies, winner)
  path.target.copy(winner.turn).multiplyScalar(depth)
  return contacts
}

function localTarget(leaf, base, bodies) {
  let deepest = 0
  wish.setScalar(0)
  for (const p of leaf.samples) {
    transform(base, p, point)
    for (const actor of bodies) {
      const r = actor.radius + 0.048
      const u = point.x - actor.x,
        v = point.z - actor.z
      if (u > r || u < -r || v > r || v < -r) continue
      const h = point.y - clamp(point.y, actor.y + actor.radius, actor.y + actor.height - actor.radius)
      const d2 = u * u + v * v + h * h
      if (d2 >= r * r) continue
      const depth = r - sqrt(d2)
      if (depth <= deepest) continue
      normal.set(u, h + 0.015, v).normalize()
      w.subVectors(p, leaf.root).applyQuaternion(base.q)
      contact.crossVectors(w, normal)
      if (contact.lengthSq() < 1e-8) continue
      const bend = min(0.91, depth / max(0.048, w.length() * 0.8))
      wish.copy(contact).normalize().multiplyScalar(bend)
      deepest = depth
    }
  }
  return wish
}

function poseLeaf(leaf, base, joints) {
  const j = joints[leaf.joint]
  if (leaf.turn.lengthSq() === 0) {
    j.q.copy(base.q)
    j.t.copy(base.t)
  } else {
    turnQuaternion(leaf.turn, 1, rotation)
    j.q.multiplyQuaternions(rotation, base.q)
    transform(base, leaf.root, j.t).sub(v.copy(leaf.root).applyQuaternion(j.q))
  }
}

export function createDrive(structure, { capacity }) {
  const { active, joints, sources } = structure
  const recovery = 0.14
  const controller = createPlantContacts({ capacity, recovery, maxTrail: 0.76 })
  const packet = () => ({ count: 0, list: Array.from({ length: capacity }, () => ({})) })
  let last = packet(),
    current = packet(),
    remainder = 0,
    rendered = false,
    started = false,
    pending = false
  const cache = packet().list,
    bodies = []
  const tick = 1 / 60
  const status = {
    active: false,
    changed: false,
    angle: 0,
    joints: active.filter((p) => p.flex).length,
    samples: 0,
    actors: 0,
    deflected: 0,
    contacts: 0,
    textureRows: joints.length,
  }
  let prepared = false,
    live = false
  function addSamples(samples) {
    for (const { source, center } of samples) {
      const leaf = sources[source]
      if (!leaf?.reachable || !center) continue
      if (leaf.samples.some((p) => p.distanceToSquared(center) < 0.0004)) continue
      leaf.samples.push(center.clone())
      status.samples++
    }
    prepared = false
  }
  function prepare() {
    if (prepared) return
    for (const path of active) {
      if (path.flex) buildCandidates(path, joints)
      broadBounds(path)
    }
    prepared = true
  }
  function reset() {
    controller.clear()
    current.count = last.count = 0
    remainder = 0
    started = rendered = live = pending = false
    for (const path of active) {
      path.turn.setScalar(0)
      path.velocity.setScalar(0)
      path.pose = null
      path.awake = false
      for (const f of path.leaves) {
        f.turn.setScalar(0)
        f.velocity.setScalar(0)
      }
    }
    for (const j of joints) {
      j.q.identity()
      j.t.setScalar(0)
    }
    Object.assign(status, { active: false, changed: false, angle: 0, actors: 0, deflected: 0, contacts: 0 })
  }
  function advance(dt, trail) {
    if (!live && !bodies.length) return false
    prepare()
    let moving = false,
      bent = false,
      peak = 0,
      count = 0,
      pressed = 0
    // A fast approach can move the limb faster. Each twig has a smaller
    // local speed budget because it also inherits its parent's motion.
    let speed = 0
    for (const body of bodies)
      speed = max(speed, min(4.5, sqrt(body.dx * body.dx + body.dz * body.dz) / recovery))
    const pace = 0.5 + 0.36 * speed
    const anticipate = clamp(1.13 - 0.16 * speed, 0.38, 1)
    for (const path of active) {
      const inherited = !!path.parentMount && !!path.parent.awake
      path.process = path.awake || inherited || nearAny(path, bodies)
      if (!path.process) continue
      const parent = basis(path.parentMount, joints)
      let awake = inherited
      if (path.flex) {
        pressed += chooseTarget(path, parent, bodies)
        const cap = ((path.parentMount ? 1.65 : 6) * pace) / (path.length + 0.2)
        const pending = spring(path, path.target, dt, path.frequency, path.frequency * 0.56, cap)
        awake = awake || pending
        moving = moving || pending
        if (path.turn.lengthSq() > 0) {
          peak = max(peak, path.turn.lengthSq())
          count++
          bent = true
          awake = true
        } else path.pose = null
      }
      // Let children anticipate the yielding parent before solving their
      // own contact. Otherwise the entire chain can lunge in one tick.
      posePath(path, parent, joints, wish.copy(path.turn).lerp(path.target, anticipate))
      path.awake = awake
    }
    // Publish only the integrated pose to the geometry and petioles.
    for (const path of active) {
      if (!path.process) continue
      const parent = basis(path.parentMount, joints)
      posePath(path, parent, joints, path.turn)
      let awake = path.awake
      for (const f of path.leaves) {
        const anchor = basis(f.anchor, joints)
        const aim = f.reachable ? localTarget(f, anchor, bodies) : origin
        const pending = spring(f, aim, dt, 63, 29, 14 * pace)
        awake = awake || pending
        moving = moving || pending
        if (f.turn.lengthSq() > 0) {
          bent = true
          awake = true
        }
        poseLeaf(f, anchor, joints)
      }
      path.awake = awake
    }
    pending = moving || (trail && (bent || pressed > 0))
    status.active = pending
    status.angle = MathUtils.radToDeg(sqrt(peak))
    status.contacts = pressed
    status.deflected = count
    live = bent || moving
    return bent
  }
  // Evaluate moving contact at 60 Hz. Sample the swept WeedsJS paths
  // between host timestamps, without drawing or uploading substeps.
  // Never interpolate across a teleport or a missing actor.
  function update(seconds, actors = []) {
    controller.advance(seconds, actors)
    const swap = last
    last = current
    current = swap
    current.count = status.actors = controller.count
    let changed = current.count !== last.count
    for (let i = 0; i < current.count; i++) {
      const now = controller.sample(i, current.list[i]),
        old = last.list[i]
      changed =
        changed ||
        now.id !== old.id ||
        now.x !== old.x ||
        now.y !== old.y ||
        now.z !== old.z ||
        now.fromX !== old.fromX ||
        now.fromY !== old.fromY ||
        now.fromZ !== old.fromZ ||
        now.radius !== old.radius ||
        now.height !== old.height
    }
    // A settled actor can stay in a bush while the rest of the scene
    // animates. Preserve the last palette instead of uploading it again.
    status.changed = false
    if (!changed && started && !pending && prepared) {
      status.active = false
      return rendered
    }
    if (!live && !current.count) {
      status.active = pending = false
      status.contacts = 0
      started = false
      return (rendered = false)
    }
    const dt = min(seconds, 0.1)
    const total = remainder + dt
    const frames = started ? Math.floor(total / tick + 1e-8) : Number(dt > 0)
    const first = started ? tick - remainder : dt
    remainder = started ? max(0, total - frames * tick) : 0
    if (!frames) {
      status.active = pending = true
      return rendered
    }
    started = true
    status.changed = true
    bodies.length = current.count
    for (let step = 0; step < frames; step++) {
      const k = clamp((first + step * tick) / dt, 0, 1)
      let trail = false
      for (let i = 0; i < current.count; i++) {
        const a = current.list[i],
          b = (bodies[i] = cache[i])
        let prev = a
        if (k < 1 && seconds <= 0.16 && (a.x !== a.fromX || a.y !== a.fromY || a.z !== a.fromZ)) {
          for (let j = 0; j < last.count; j++)
            if (last.list[j].id === a.id) {
              prev = last.list[j]
              break
            }
        }
        b.radius = a.radius
        b.height = a.height
        b.x = prev.x + (a.x - prev.x) * k
        b.y = prev.y + (a.y - prev.y) * k
        b.z = prev.z + (a.z - prev.z) * k
        b.fromX = prev.fromX + (a.fromX - prev.fromX) * k
        b.fromY = prev.fromY + (a.fromY - prev.fromY) * k
        b.fromZ = prev.fromZ + (a.fromZ - prev.fromZ) * k
        bodyPath(b)
        trail = trail || !!b.inv
      }
      rendered = advance(tick, trail)
    }
    return rendered
  }
  return { addSamples, prepare, update, reset, status, controller }
}
