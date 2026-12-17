import { BufferAttribute, BufferGeometry } from 'three'
import { encodeNormal, woodMorph } from './geometry.js'
import { ownMaterials } from './shaders.js'

// One extra geometry descriptor shares the authored arrays. The additional
// transition attributes belong solely to this controller.
function view(mesh) {
  const g = mesh.geometry,
    alias = new BufferGeometry()
  for (const [key, a] of Object.entries(g.attributes)) alias.setAttribute(key, a)
  alias.setIndex(g.index)
  alias.setDrawRange(g.drawRange.start, g.drawRange.count)
  if (g.boundingSphere) alias.boundingSphere = g.boundingSphere.clone()
  else alias.computeBoundingSphere()
  alias.boundingSphere.radius += 0.7
  mesh.geometry = alias
  return alias
}

function sourceRings(source) {
  const result = []
  for (let i = 0, start = 0; i < source.lodGrids.length; i += 3) {
    const height = source.lodGrids[i],
      stride = source.lodGrids[i + 1] + 1
    result.push({ start, stride, height, cap: false })
    start += (height + 1) * stride
  }
  return result
}

function regularSlots(source, shape, ids) {
  const count = source.leafFrames.length / 11
  const slots = new Int32Array(count).fill(-1)
  if (ids) {
    if (ids.length !== shape.attributes.position.count) throw Error('Expected one source id per near vertex')
    for (let j = 0; j < ids.length;) {
      const start = j,
        id = ids[j++]
      if (id >= count || (start > 0 && id <= ids[start - 1])) throw Error('Unexpected near attachment order')
      while (j < ids.length && ids[j] === id) j++
      // Folded two-panel cards can morph directly. The newly modelled shoots
      // have several blades and a stem, with a different atlas arrangement.
      if (j - start === 6) slots[id] = start
    }
    return { slots, stride: 6 }
  }
  const stride = source.userData.bladeStride ?? source.attributes.position.count / count
  if (![6, 9].includes(stride) || source.attributes.position.count !== shape.attributes.position.count)
    return null
  for (let i = 0; i < count; i++) slots[i] = i * stride
  for (let i = 1; i < (source.rigDetails?.length ?? 0); i += 2) slots[source.rigDetails[i]] = -1
  return { slots, stride }
}

function alignProxies(near, lower, slots) {
  const a = near.attributes,
    b = lower.attributes
  const p = a.position,
    q = b.position
  const axes = ['getX', 'getY', 'getZ']
  for (let j = 0; j < lower.leafFrames.length; j += 11) {
    const i = slots[lower.leafFrames[j]]
    if (i < 0) continue
    const k = (j / 11) * 4
    let dot = 0
    for (const key of axes) dot += (p[key](i + 2) - p[key](i)) * (q[key](k + 1) - q[key](k))
    // The oak's artist-facing canopy chooses an upward-facing blade. Keep
    // that winding, texture orientation and flutter phase across all levels.
    if (dot < 0)
      for (const start of [k, k + 2]) {
        for (let axis = 0; axis < 3; axis++) {
          const index = start * 3 + axis,
            tmp = q.array[index]
          q.array[index] = q.array[index + 3]
          q.array[index + 3] = tmp
        }
      }
    for (let v = 0; v < 4; v++) {
      const from = i + (v >> 1) * 3 + (v & 1) * 2
      b.normal.setXYZ(k + v, a.normal.getX(from), a.normal.getY(from), a.normal.getZ(from))
      b.color.setXYZ(k + v, a.color.getX(from), a.color.getY(from), a.color.getZ(from))
      b.wind.setXYZW(k + v, a.wind.getX(from), a.wind.getY(from), a.wind.getZ(from), a.wind.getW(from))
      if (a.oakLight && b.oakLight) {
        b.oakLight.setXY(k + v, a.oakLight.getX(from), a.oakLight.getY(from))
      }
    }
  }
}

// Only the carriers replacing multi-leaf shoots need a temporary draw.
// Each grows at its original attachment while the detailed shoot contracts.
function incoming(mesh, list) {
  if (!list.length) return null
  const source = mesh.geometry
  const geometry = new BufferGeometry()
  const roots = new Float32Array(list.length * 12)
  const Index = list.length * 4 < 65535 ? Uint16Array : Uint32Array
  const indices = new Index(list.length * 6)
  for (const [name, attr] of Object.entries(source.attributes)) {
    const size = attr.itemSize * 4,
      values = new attr.array.constructor(size * list.length)
    for (let i = 0; i < list.length; i++) {
      const start = list[i] * size
      values.set(attr.array.subarray(start, start + size), i * size)
    }
    geometry.setAttribute(name, new BufferAttribute(values, attr.itemSize, attr.normalized))
  }
  for (let i = 0; i < list.length; i++) {
    const j = list[i] * 11
    for (let v = 0; v < 4; v++) {
      const k = 12 * i + v * 3
      roots[k] = source.leafFrames[j + 1]
      roots[k + 1] = source.leafFrames[j + 2]
      roots[k + 2] = source.leafFrames[j + 3]
    }
    const a = i * 4
    indices.set([a, a + 1, a + 3, a, a + 3, a + 2], i * 6)
  }
  geometry.setIndex(new BufferAttribute(indices, 1))
  geometry.setAttribute('lodOrigin', new BufferAttribute(roots, 3))
  geometry.computeBoundingSphere()
  geometry.boundingSphere.radius += 0.7
  const part = mesh.clone(false)
  ownMaterials(part, mesh)
  part.geometry = geometry
  part.name = 'Replacement shoots'
  return part
}

function connectLeaves(geometry, source, ids, next, slots, stride) {
  const count = geometry.attributes.position.count
  const dest = new Float32Array(count * 4)
  const surface = new Uint16Array(count * 4)
  const tint = !ids ? new Uint8Array(count * 3) : null
  const oct = new Float32Array(4)
  const frames = source.leafFrames
  const lower = next.geometry,
    low = lower.leafFrames,
    attr = lower.attributes
  const extra = []
  let detail = 0
  const grid = stride * slots.length
  for (let vertex = 0; vertex < count; vertex++) {
    let id
    if (ids) id = ids[vertex]
    else if (vertex < grid) id = Math.floor(vertex / stride)
    else {
      while (source.rigDetails[detail + 2] <= vertex) detail += 2
      id = source.rigDetails[detail + 1]
    }
    const i = vertex * 4,
      j = id * 11
    dest[i] = frames[j + 1]
    dest[i + 1] = frames[j + 2]
    dest[i + 2] = frames[j + 3]
    // A disappearing leaf keeps its UVs and normal. Only matched vertices
    // receive a target surface and an explicit destination root/tip flag.
  }
  for (let j = 0; j < low.length; j += 11) {
    const id = low[j],
      start = slots[id]
    if (start < 0) {
      extra.push(j / 11)
      continue
    }
    const ratio = low[j + 9] / Math.max(1e-6, frames[id * 11 + 9])
    for (let v = 0; v < stride; v++) {
      const i = (start + v) * 4,
        y = Number(v >= 3)
      const index = 4 * (j / 11) + 2 * y + Number(v % 3 > 0)
      dest[i] = attr.position.getX(index)
      dest[i + 1] = attr.position.getY(index)
      dest[i + 2] = attr.position.getZ(index)
      dest[i + 3] = y ? ratio : -ratio
      if (tint) {
        const k = (start + v) * 3
        tint[k] = Math.min(255, Math.round(attr.color.getX(index) * 127.5))
        tint[k + 1] = Math.min(255, Math.round(attr.color.getY(index) * 127.5))
        tint[k + 2] = Math.min(255, Math.round(attr.color.getZ(index) * 127.5))
      }
      surface[i] = Math.round(65535 * attr.uv.getX(index))
      surface[i + 1] = Math.round(65535 * attr.uv.getY(index))
      encodeNormal(oct, 0, attr.normal, index)
      surface[i + 2] = Math.round((0.5 + 0.5 * oct[2]) * 65535)
      surface[i + 3] = Math.round((0.5 + 0.5 * oct[3]) * 65535)
    }
  }
  geometry.setAttribute('lodDestination', new BufferAttribute(dest, 4))
  geometry.setAttribute('lodSurface', new BufferAttribute(surface, 4, true))
  if (tint) geometry.setAttribute('lodTint', new BufferAttribute(tint, 3, true))
  return incoming(next, extra)
}

export function bridgeNear(source, levels, sources, tune) {
  const near = levels[0]
  const [bark, leaf] = near.model.children
  const src = source.children[1].geometry,
    wood = source.children[0].geometry
  const ids = sources ?? leaf.geometry.oakSources
  const native =
    leaf.geometry.attributes.position === src.attributes.position && leaf.geometry.index === src.index
  if (
    !src.leafFrames ||
    wood.tipSources?.length ||
    (!ids && !native) ||
    bark.geometry.attributes.position.count !== wood.attributes.position.count
  )
    return false
  const layout = regularSlots(src, leaf.geometry, ids)
  if (!layout) return false
  const { slots, stride } = layout
  if (ids) {
    for (const { model } of levels.slice(1)) alignProxies(leaf.geometry, model.children[1].geometry, slots)
  }
  tune()
  near.rings = sourceRings(wood)
  view(bark)
  const geometry = view(leaf)
  near.owned = true
  woodMorph(near, levels[1])
  const extra = connectLeaves(geometry, src, ids, levels[1].model.children[1], slots, stride)
  if (extra) near.model.add(extra)
  return true
}
