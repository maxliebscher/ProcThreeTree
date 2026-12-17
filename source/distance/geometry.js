import { BufferAttribute } from 'three'
import { createMeshLOD } from '../src/lod.js'

// The upstream reducer already knows which carved roots, collars and drawn
// branches must survive. Pass it one temporary CPU-only source index. It gives
// us correspondence without cloning, changing or guessing the original mesh.
export function reduce(tree, factors, retainSourceIndex = false, resampleTrunk = false) {
  const wood = tree.children[0]
  const source = wood.geometry
  const original = new Uint32Array(source.attributes.position.count)
  for (let i = 0; i < original.length; i++) original[i] = i
  const geometry = Object.create(source)
  geometry.attributes = { ...source.attributes, sourceIndex: new BufferAttribute(original, 1) }
  const view = Object.create(wood)
  view.geometry = geometry
  const proxy = Object.create(tree)
  proxy.children = [view, tree.children[1]]
  // Hand-drawn limbs normally lock every row of their host, even a
  // 288-ring trunk in the last forest batch. Only relax that constraint
  // for direct trunk grafts when attachSprays will re-seat each limb.
  // Keep the stroke table so the arched grafts keep their own bends.
  const strokes = source.branchLayout?.stems
  if (resampleTrunk && strokes && !tree.recipe.branchSketch?.trunk &&
      Object.keys(strokes).every(id => source.rigLinks[3 * id] === 0)) {
    Object.defineProperty(proxy, 'recipe', {value: {...tree.recipe, branchSketch: null}})
  }
  return factors.map((factor) => {
    const model = createMeshLOD(proxy, factor)
    model.recipe = tree.recipe
    const bark = model.children[0].geometry
    const rings = readRings(source, bark.attributes.sourceIndex.array)
    if (!retainSourceIndex) bark.deleteAttribute('sourceIndex')
    return { model, rings, factor }
  })
}

function readRings(source, ids) {
  const list = []
  let head = 0,
    first = 0
  for (let i = 0; i < source.lodGrids.length; i += 3) {
    const rows = source.lodGrids[i]
    const columns = source.lodGrids[i + 1]
    const end = first + (rows + 1) * (columns + 1)
    if (ids[head] === first) {
      const start = head
      while (ids[head] < first + columns + 1) head++
      const stride = head - start
      while (ids[head] < end) head += stride
      const height = (head - start) / stride - 1
      if (stride < 2 || height < 1 || ids[head - 1] !== end - 1) {
        throw new Error('Unsupported LOD ring layout')
      }
      const cap = ids[head] >= source.attributes.position.count - (source.tipSources?.length ?? 0)
      // Surface roots can use irregularly spaced rows around forks.
      const pins = source.rootBuds?.[i / 3]
        ? Array.from({ length: height + 1 }, (_, row) => ids[start + row * stride])
        : null
      list.push({ start, stride, height, cap, pins })
      if (cap) head += stride
    } else list.push(null)
    first = end
  }
  if (head !== ids.length) throw new Error('Unmatched LOD ring vertices')
  return list
}

// Every surviving grid line maps monotonically to its counterpart on the
// simpler grid. Adjacent samples may coalesce but never skip a destination.
// Thus all remaining triangles at t=1 are exactly the next mesh's triangles.
function rowMap(a, b) {
  const target = new Uint16Array(a.height + 1)
  if (a.pins && b.pins) {
    for (let i = 0, j = 0; i <= a.height; i++) {
      if (j < b.height && (a.height - i < b.height - j || 2 * a.pins[i] >= b.pins[j] + b.pins[j + 1])) j++
      target[i] = j
    }
  } else {
    for (let i = 0; i <= a.height; i++) target[i] = Math.round((i * b.height) / a.height)
  }
  return target
}

// Pack the target tint into one exact 24-bit integer. The remaining three
// components carry the parent-branch UV and junction blend amount, leaving
// enough vertex slots for ground deformation, pose data and instancing.
function barkFrame(frame, i, attributes, j) {
  const c = attributes.color
  const r = Math.min(255, Math.round(127.5 * c.getX(j)))
  const g = Math.min(255, Math.round(127.5 * c.getY(j)))
  const b = Math.min(255, Math.round(127.5 * c.getZ(j)))
  frame[i] = r + 256 * g + 65536 * b
  frame[i + 1] = attributes.joint.getX(j)
  frame[i + 2] = attributes.joint.getY(j)
  frame[i + 3] = attributes.joint.getZ(j)
}

export function encodeNormal(target, i, normals, j) {
  const x = normals.getX(j),
    y = normals.getY(j),
    z = normals.getZ(j)
  const k = 1 / Math.max(1e-8, Math.abs(x) + Math.abs(y) + Math.abs(z))
  target[i + 2] = z >= 0 ? x * k : Math.sign(x || 1) * (1 - Math.abs(y * k))
  target[i + 3] = z >= 0 ? y * k : Math.sign(y || 1) * (1 - Math.abs(x * k))
}

export function woodMorph(upper, lower) {
  const g = upper.model.children[0].geometry
  const origin = g.attributes
  const next = lower.model.children[0].geometry.attributes
  const dest = new Float32Array(origin.position.count * 4)
  const surface = new Float32Array(dest.length)
  const site = origin.siteForm && next.siteForm ? new Float32Array(dest.length) : null
  const bend = origin.tgBendJoint && next.tgBendJoint ? new Uint16Array(origin.position.count) : null
  const frame =
    origin.joint && next.joint && origin.color && next.color ? new Float32Array(dest.length) : null
  for (let k = 0; k < upper.rings.length; k++) {
    const a = upper.rings[k],
      b = lower.rings[k]
    if (!a && !b) continue
    if (!a || (b && (b.stride > a.stride || b.height > a.height || a.cap !== b.cap))) {
      throw new Error('Distance levels require a nested branch hierarchy')
    }
    const rows = b ? rowMap(a, b) : null
    for (let y = 0; y <= a.height + Number(a.cap); y++) {
      const first = a.start + y * a.stride
      if (b) {
        const start = b.start + (y > a.height ? b.height + 1 : rows[y]) * b.stride
        for (let x = 0; x < a.stride; x++) {
          const i = 4 * (first + x)
          const j = start + Math.round((x * (b.stride - 1)) / (a.stride - 1))
          dest[i] = next.position.getX(j)
          dest[i + 1] = next.position.getY(j)
          dest[i + 2] = next.position.getZ(j)
          dest[i + 3] = next.rootPin?.getX(j) ?? 0
          surface[i] = next.uv.getX(j)
          surface[i + 1] = next.uv.getY(j)
          encodeNormal(surface, i, next.normal, j)
          if (bend) bend[first + x] = next.tgBendJoint.getX(j)
          if (frame) barkFrame(frame, i, next, j)
          if (site) {
            site[i] = next.siteForm.getX(j)
            site[i + 1] = next.siteForm.getY(j)
            site[i + 2] = next.siteForm.getZ(j)
            site[i + 3] = next.siteForm.getW(j)
          }
        }
      } else {
        // A twig that vanishes shrinks towards its own centreline. Using a
        // single distant target would whip the tip through adjacent branches.
        let px = 0,
          py = 0,
          pz = 0
        for (let x = 0; x < a.stride - 1; x++) {
          px += origin.position.getX(first + x)
          py += origin.position.getY(first + x)
          pz += origin.position.getZ(first + x)
        }
        // A pruned spray can move with the branch's new point of attachment.
        px = px / (a.stride - 1) + (a.shift?.x ?? 0)
        py = py / (a.stride - 1) + (a.shift?.y ?? 0)
        pz = pz / (a.stride - 1) + (a.shift?.z ?? 0)
        if (a.fold) {
          // At t=.5 a shrinking blade covers 1-sqrt(.5) of the way to
          // the fork. The branch contracts linearly at the matched rate.
          const scale = 2 * (1 - Math.SQRT1_2)
          px += scale * (a.foot.x + a.shift.x - px)
          py += scale * (a.foot.y + a.shift.y - py)
          pz += scale * (a.foot.z + a.shift.z - pz)
        }
        for (let x = 0; x < a.stride; x++) {
          const j = first + x,
            i = j * 4
          dest[i] = px
          dest[i + 1] = py
          dest[i + 2] = pz
          surface[i] = origin.uv.getX(j)
          surface[i + 1] = origin.uv.getY(j)
          encodeNormal(surface, i, origin.normal, j)
          if (bend) bend[j] = origin.tgBendJoint.getX(first)
          if (frame) barkFrame(frame, i, origin, j)
          if (site) {
            // All corners converge to one terrain offset for the ring.
            site[i] = origin.siteForm.getX(first)
            site[i + 1] = origin.siteForm.getY(j)
            site[i + 2] = origin.siteForm.getZ(j)
            site[i + 3] = origin.siteForm.getW(j)
          }
        }
      }
    }
  }
  g.setAttribute('lodDestination', new BufferAttribute(dest, 4))
  g.setAttribute('lodSurface', new BufferAttribute(surface, 4))
  if (site) g.setAttribute('lodSite', new BufferAttribute(site, 4))
  if (bend) g.setAttribute('tgBendTarget', new BufferAttribute(bend, 1))
  if (frame) g.setAttribute('lodBark', new BufferAttribute(frame, 4))
}

// Leaf ids are stable within the original tree. A disappearing card closes
// at its attachment. Surviving leaves use the positions,
// winding, UV orientation and original wind phase of the destination level.
function leafMorph(upper, lower) {
  const g = upper.model.children[1].geometry
  const target = lower.model.children[1].geometry
  const a = g.leafFrames,
    b = target.leafFrames
  const next = target.attributes.position
  if (!a || !b || a.length * 4 !== g.attributes.position.count * 11 || b.length * 4 !== next.count * 11)
    throw new Error('Expected single-card foliage and original attachment ids')
  const dest = new Float32Array(g.attributes.position.count * 4)
  const anchors = upper.anchors ?? a
  let j = 0
  for (let i = 0; i < a.length; i += 11) {
    const keep = j < b.length && b[j] === a[i]
    const ratio = keep ? b[j + 9] / Math.max(1e-6, a[i + 9]) : 0
    const pivot = upper.anchors ? (3 * i) / 11 : i + 1
    for (let vertex = 0; vertex < 4; vertex++) {
      const k = 4 * ((i / 11) * 4 + vertex)
      const index = (j / 11) * 4 + vertex
      dest[k] = keep ? next.getX(index) : anchors[pivot]
      dest[k + 1] = keep ? next.getY(index) : anchors[pivot + 1]
      dest[k + 2] = keep ? next.getZ(index) : anchors[pivot + 2]
      dest[k + 3] = ratio
    }
    if (keep) j += 11
  }
  if (j !== b.length) throw new Error('Unmatched leaf anchors at the next level')
  g.setAttribute('lodDestination', new BufferAttribute(dest, 4))
}

export function linkLevels(upper, lower) {
  woodMorph(upper, lower)
  leafMorph(upper, lower)
}
