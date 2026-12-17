import * as T from 'three'

// One indexed attachment mesh shares bark and wind with the main tree.
// Small pieces use a second batch, with a separate UV chart for end grain,
// exposed fibres, curled leaves and low tufts.
export class Batch {
  constructor(wood = false) {
    this.wood = wood
    this.pos = []
    this.uv = []
    this.colors = []
    this.index = []
    this.params = []
    this.pins = []
    this.joints = []
    this.welds = []
    this.collapse = []
    this.bands = []
    this.joins = new Map()
  }
  vertex(p, u, v, c, tag = 0, pin = 1, info = [0, 0, 0]) {
    const id = this.pos.length / 3
    this.pos.push(p.x, p.y, p.z)
    this.uv.push(u, v)
    this.colors.push(c.r, c.g, c.b)
    this.params.push(tag)
    this.pins.push(pin)
    if (this.wood) this.joints.push(...info)
    return id
  }
  point(i, p = new T.Vector3()) {
    return p.fromArray(this.pos, 3 * i)
  }
  face(a, b, c, flip = false) {
    if (flip) this.index.push(a, c, b)
    else this.index.push(a, b, c)
  }
  quad(a, b, c, d, flip = false) {
    this.face(a, b, c, flip)
    this.face(a, c, d, flip)
  }
  // Emit a closed sequence of rings with a UV seam. Positive winding is
  // cross(tangent around the ring, longitudinal tangent).
  append(row, prev, flip = false) {
    this.welds.push(row[0], row.at(-1))
    if (prev)
      for (let i = 1; i < row.length; i++) {
        this.quad(prev[i - 1], prev[i], row[i], row[i - 1], flip)
      }
    return row
  }
  // Remember where each attachment should retract as it becomes subpixel.
  // x/y/z are metre offsets in signed 16-bit. The fourth channel is the
  // projected-height threshold. Complete bands share an index prefix.
  anchor(point, threshold) {
    const first = this.collapse.length / 4
    for (let i = first; i < this.pos.length / 3; i++) {
      const n = i * 3,
        x = this.pos[n],
        y = this.pos[n + 1],
        z = this.pos[n + 2]
      const dx = typeof point === 'function' ? 0 : point.x - x
      const dy = typeof point === 'function' ? point(x, z) - 0.018 - y : point.y - y
      const dz = typeof point === 'function' ? 0 : point.z - z
      this.collapse.push(
        Math.round(dx * 16383),
        Math.round(dy * 16383),
        Math.round(dz * 16383),
        Math.round(threshold * 32767),
      )
    }
  }
  band(start) {
    const count = this.index.length
    if (!count || count === this.bands.at(-1)?.count) return
    this.bands.push({ start, count })
  }
  build(site) {
    const g = new T.BufferGeometry(),
      attr = (k, a, m) => g.setAttribute(k, new T.Float32BufferAttribute(a, m))
    g.setIndex(this.index)
    attr('position', this.pos, 3)
    attr('color', this.colors, 3)
    attr('uv', this.uv, 2)
    attr('rootPin', this.pins, 1)
    if (this.collapse.length !== (this.pos.length / 3) * 4) throw Error('Missing site attachment anchor')
    g.setAttribute('siteRetire', new T.Int16BufferAttribute(this.collapse, 4, true))
    g.userData.siteBands = this.bands
    g.computeVertexNormals()
    const n = g.attributes.normal
    const a = new T.Vector3(),
      b = new T.Vector3()
    for (let i = 0; i < this.welds.length; i += 2) {
      const x = this.welds[i],
        y = this.welds[i + 1]
      a.fromBufferAttribute(n, x).add(b.fromBufferAttribute(n, y)).normalize()
      n.setXYZ(x, a.x, a.y, a.z)
      n.setXYZ(y, a.x, a.y, a.z)
    }
    if (this.wood) {
      attr('joint', this.joints, 3)
      attr('youngSkin', new Float32Array(this.params.length), 1)
      const form = new Float32Array(this.params.length * 4)
      for (let i = 0; i < this.params.length; i++) {
        this.point(i, a)
        b.fromBufferAttribute(n, i)
        let { potential, wet } = site.climate(a, b, this.params[i] > 0.5)
        const host = this.joins.get(i)
        if (host) {
          const weight = this.joints[3 * i + 2]
          b.lerp(host.normal, weight).normalize()
          n.setXYZ(i, b.x, b.y, b.z)
          potential += (host.potential - potential) * weight
          wet += (host.wet - wet) * weight
        }
        form[i * 4 + 1] = potential
        form[i * 4 + 2] = wet
        form[i * 4 + 3] = this.params[i]
      }
      attr('siteForm', form, 4)
      g.setAttribute('siteNormal', n)
    } else {
      attr('sitePiece', this.params, 1)
    }
    g.computeBoundingSphere()
    g.computeBoundingBox()
    return g
  }
}

// Sweep a bent axis with tangent transport. A specified upward vector flattens
// the section against the floor. Closing each tip duplicates its cap normals.
export function sweep(batch, path, widths, options) {
  const {
    sides,
    shade,
    ground,
    flatten = 0.85,
    isRoot = false,
    grain = 0,
    barkScale = 0.84,
    field,
    measure,
  } = options
  const p = new T.Vector3(),
    up = new T.Vector3(0, 1, 0),
    tangent = new T.Vector3()
  let previous = null,
    side = new T.Vector3(),
    height = new T.Vector3(),
    distance = 0
  const A = new T.Vector3(),
    B = A.clone(),
    C = A.clone(),
    D = A.clone()
  for (let i = 0; i < path.length; i++) {
    const point = path[i]
    if (i > 0) distance += point.distanceTo(path[i - 1])
    tangent.subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]).normalize()
    if (!previous) {
      side.crossVectors(up, tangent)
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0)
    }
    side.addScaledVector(tangent, -tangent.dot(side)).normalize()
    height.crossVectors(tangent, side).normalize()
    const row = []
    const fraction = i / (path.length - 1)
    let minHeight = Infinity,
      maxHeight = -Infinity
    for (let j = 0; j <= sides; j++) {
      const angle = (Math.PI * 2 * j) / sides
      const gain =
        1 +
        0.064 * Math.sin(3 * angle + fraction * 7 + grain) +
        0.043 * Math.sin(5 * angle - fraction * 11 + grain)
      const x = Math.cos(angle) * gain * widths[i],
        y = Math.sin(angle) * gain * widths[i]
      p.copy(point)
        .addScaledVector(side, x)
        .addScaledVector(height, y * flatten)
      if (ground) {
        // Cross-section tilts with the grade. A projection of the width
        // alone avoids counting the longitudinal slope twice.
        p.y += ground(point.x + side.x * x, point.z + side.z * x) - ground(point.x, point.z)
        const h = p.y - ground(p.x, p.z)
        minHeight = Math.min(minHeight, h)
        maxHeight = Math.max(maxHeight, h)
      }
      const c = shade.clone().multiplyScalar((0.76 + 0.22 * Math.sin(angle)) * (1 - 0.18 * fraction))
      row.push(batch.vertex(p, j / sides + grain, distance / barkScale + grain, c, 1))
    }
    if (measure) measure(i, path.length - 1, minHeight, maxHeight)
    batch.append(row, previous)
    if (field && previous) {
      for (let j = 1; j <= sides; j++) {
        batch.point(previous[j - 1], A)
        batch.point(previous[j], B)
        batch.point(row[j], C)
        batch.point(row[j - 1], D)
        field.triangle(A, B, C)
        field.triangle(A, C, D)
      }
    }
    if (i === 0 || i === path.length - 1) {
      const cap = row.slice(0, -1).map((id, j) => {
        const angle = (Math.PI * 2 * j) / sides
        const pigment = isRoot ? shade : shade.clone().multiplyScalar(1.81)
        return batch.vertex(
          batch.point(id),
          0.5 + 0.47 * Math.cos(angle),
          0.5 + 0.47 * Math.sin(angle),
          pigment,
          isRoot ? 1 : 2,
        )
      })
      for (let j = 2; j < cap.length; j++) batch.face(cap[0], cap[j - 1], cap[j], i === 0)
    }
    previous = row
  }
}
