import {
  Box3,
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MathUtils,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  Vector2,
} from 'three'
import { random } from '../src/rules.js'
import { habitat } from '../world/floor.js'
import { treeSpecies } from '../world/layout.js'

const { min, max, sin, cos, floor, ceil, sqrt, abs, round, PI } = Math
const width = 5.7 / 2,
  half = width * 0.5
const columns = 58,
  rows = 68
const unit = (x) => round(MathUtils.clamp(x, 0, 1) * 255)
const smooth = MathUtils.smoothstep
// Instances per storage block, full-size distance and retirement distance.
const bands = [
  [24, 19, 28],
  [24, 8.5, 13],
  [4, 9, 14],
]

// Curved blades and folded herb leaves share a tuft origin. The very narrow
// root and blade margins stay in metres even on the shortest plants.
function model(type) {
  const g = new InstancedBufferGeometry(),
    p = [],
    n = [],
    c = [],
    uv = [],
    wing = [],
    index = []
  const rng = random(0xff920 + type * 377)
  function vertex(x, y, z, nx, ny, nz, phase, t, R, G, B, u = 0, v = 0) {
    const inverse = 1 / sqrt(nx * nx + ny * ny + nz * nz)
    p.push(x + u, y, z + v)
    n.push(nx * inverse, ny * inverse, nz * inverse)
    c.push(R, G, B)
    wing.push(u, v)
    uv.push(phase, t)
    return p.length / 3 - 1
  }
  if (type < 2) {
    for (let b = 0; b < 5; b++) {
      const a = 2.4 * b + 0.41 * rng(),
        dx = cos(a),
        dz = sin(a)
      const span = 0.94 + 0.2 * rng() - 0.094 * b,
        turn = 0.38 + 0.25 * b + 0.55 * rng()
      const bias = 0.04 + 0.17 * rng(),
        tilt = (rng() - 0.5) * 1.23
      const breadth = (0.0062 + 0.0042 * rng()) * (type === 0 ? 1.18 : 0.94)
      const steps = type === 0 && b >= 2 ? 1 : 2
      const phase = rng(),
        shade = 0.79 + 0.35 * rng(),
        start = p.length / 3
      for (let j = 0; j <= steps; j++) {
        const t = j / steps,
          q = t * turn
        const reach = span * ((1 - cos(q)) / turn + bias * t),
          y = (span * sin(q)) / turn
        const cs = cos(a + t * tilt),
          sn = sin(a + t * tilt)
        const lift = shade * (0.36 + 0.99 * t)
        for (let side = -1; side <= 1; side += 2) {
          const w = j === steps ? 0 : side * breadth * (1 - 0.76 * t * t)
          vertex(
            dx * reach,
            y,
            dz * reach,
            -cs * cos(q) * 0.76 + 0.05 * dx,
            sin(q) * 0.75 + 0.48,
            -sn * cos(q) * 0.76 + 0.02 * dz,
            phase,
            t,
            lift * (0.74 + 0.44 * t),
            lift,
            lift * (0.81 + 0.41 * t),
            -sn * w,
            cs * w,
          )
          if (j === steps) break
        }
        if (j) {
          const i = start + 2 * j
          index.push(i - 2, i - 1, i)
          if (j < steps) index.push(i - 1, i + 1, i)
        }
      }
    }
  } else {
    // Five pointed leaves around a common crown. The brighter centre
    // vertex and lower outer margin keep the fold visible in grazing light.
    for (let b = 0; b < 5; b++) {
      const a = b * 2.4 + 0.22 * rng(),
        dx = cos(a),
        dz = sin(a),
        L = 0.68 + 0.48 * rng()
      const h = 0.24 + 0.37 * rng(),
        w = 0.091 + 0.134 * rng(),
        phase = rng(),
        green = 0.125 + 0.096 * rng()
      const base = vertex(0, 0, 0, -dx * 0.7, 1, -dz * 0.7, phase, 0, 0.026, 0.067, 0.017)
      let prior = base
      for (let j = 1; j <= 2; j++) {
        const t = j * 0.36
        const row = p.length / 3
        for (let k = -1; k <= 1; k++) {
          const side = w * k * (j === 1 ? 0.92 : 1),
            v = green * (0.5 + 0.72 * t) * (k === 0 ? 1.31 : k > 0 ? 0.89 : 1)
          vertex(
            dx * t * L - dz * side,
            L * (h * t + 0.31 * sin(PI * t)) - 0.34 * abs(side),
            dz * t * L + dx * side,
            -dx * (0.8 - t) - dz * k * 0.29,
            1,
            -dz * (0.8 - t) + dx * k * 0.29,
            phase,
            t,
            0.53 * v,
            v,
            0.16 * v,
          )
        }
        for (let k = 0; k < 2; k++) {
          if (j === 1) index.push(base, row + k, row + k + 1)
          else index.push(prior + k, row + k, row + k + 1, prior + k, row + k + 1, prior + k + 1)
        }
        prior = row
      }
      const end = vertex(
        dx * L,
        L * h,
        dz * L,
        0.21 * dx,
        1,
        0.21 * dz,
        phase,
        1,
        0.64 * green,
        1.22 * green,
        0.29 * green,
      )
      index.push(prior, end, prior + 1, prior + 1, end, prior + 2)
    }
  }
  for (const [name, arr, size] of [
    ['position', p, 3],
    ['normal', n, 3],
    ['uv', uv, 2],
    ['color', c, 3],
    ['bladeWing', wing, 2],
  ])
    g.setAttribute(name, new BufferAttribute(new Float32Array(arr), size))
  g.setIndex(index)
  return g
}

// Match the central field's world phase and underlighting. The contact
// controller rotates a world-space lever about the same meadowRoot.
function makeBatch(type, capacity, rig, time, gust) {
  const [, near, far] = bands[type]
  const g = model(type),
    m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  const roots = new InstancedBufferAttribute(new Float32Array(3 * capacity), 3).setUsage(
    DynamicDrawUsage,
  )
  const shape = new InstancedBufferAttribute(new Uint8Array(4 * capacity), 4, true).setUsage(
    DynamicDrawUsage,
  )
  g.setAttribute('meadowRoot', roots)
  g.setAttribute('fringeShape', shape)
  g.instanceCount = 0
  const mesh = new Mesh(g, m)
  mesh.name = ['Outer turf', 'Close meadow blades', 'Woodland herbs'][type]
  m.name = mesh.name
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.receiveShadow = true
  const release = rig?.bindGrass?.(mesh, { rootAttribute: 'meadowRoot' })
  const previous = m.onBeforeCompile,
    key = m.customProgramCacheKey()
  m.customProgramCacheKey = () => key + '-fringe'
  m.onBeforeCompile = function (s, r) {
    s.vertexShader =
      'attribute vec3 meadowRoot; attribute vec4 fringeShape; attribute vec2 bladeWing; uniform float meadowTime,meadowGust,herb; uniform vec2 grassFalloff; varying float meadowTip;\n' +
      s.vertexShader
    previous.call(this, s, r)
    Object.assign(s.uniforms, {
      meadowTime: time,
      meadowGust: gust,
      herb: { value: +(type === 2) },
      grassFalloff: { value: new Vector2(near, far) },
    })
    s.vertexShader = s.vertexShader
      .replace(
        '#include <beginnormal_vertex>',
        `
        #include <beginnormal_vertex>
        float aFringe=6.2831853*fringeShape.x;
        vec2 turnCS=vec2(cos(aFringe),sin(aFringe));
        mat2 tuftTurn=mat2(turnCS,vec2(-turnCS.y,turnCS.x));
        objectNormal.xz=tuftTurn*objectNormal.xz;
      `,
      )
      .replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float dFringe=length(meadowRoot.xz-cameraPosition.xz);
        float fadeFringe=(1.-smoothstep(grassFalloff.x,grassFalloff.y,dFringe))*step(.001,fringeShape.y);
        float bladeLength=fringeShape.y*.82*(.83+.34*fract(fringeShape.w*7.3+uv.x*2.7));
        vec3 localFringe=position*bladeLength;
        float spread=.74+.48*fract(fringeShape.x*7.7+uv.x*.71);
        localFringe.xz=tuftTurn*((localFringe.xz-bladeWing*bladeLength)*spread+bladeWing);
        meadowTip=uv.y;
        float f=1.72*meadowTime+dot(meadowRoot.xz,vec2(.35,.22));
        float wave=sin(f)+.38*sin(2.42*f+6.283*uv.x);
        float lengthScale=clamp(3.4*length(localFringe),0.,1.);
        localFringe.xz+=meadowGust*lengthScale*uv.y*uv.y*vec2(.046+.039*wave,.012+.024*sin(f+1.3));
        transformed=meadowRoot+localFringe*fadeFringe;
        vec3 pigment=vec3(.0925,.156,.0285)+vec3(.19,.121,.056)*fringeShape.z;
        vColor.rgb*=mix(pigment,vec3(1.),herb)*fringeShape.w*1.35;
      `,
      )
    s.fragmentShader =
      'varying float meadowTip;\n' +
      s.fragmentShader
        .replace(
          '#include <normal_fragment_begin>',
          '#include <normal_fragment_begin>\nif(!gl_FrontFacing)normal=-normal;',
        )
        .replace(
          '#include <opaque_fragment>',
          `
        outgoingLight*=mix(vec3(1.),vec3(.99,1.,.84),.57*meadowTip);
        outgoingLight+=diffuseColor.rgb*(.033+.139*meadowTip);
        #include <opaque_fragment>
      `,
        )
  }
  return {
    mesh,
    roots,
    shape,
    dispose() {
      release?.()
      g.dispose()
      m.dispose()
    },
  }
}

function area(quality) {
  const tiles = [],
    density = quality === 'balanced' ? 0.56 : 1
  // Use exactly the same 5.7 m boundary as the existing meadow strips.
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const x = (i - 29 + 0.5) * width,
        z = (j - 27 + 0.5) * width
      const gap = max(abs(x) - 14.25, -14.25 - z, z - 76.95)
      if (gap < 0) continue
      const edge = gap <= 4.75 + half
      const densityAtEdge = z < 19.95 ? 68 : abs(x) < 8.55 ? 39 : 19
      const boost = edge ? densityAtEdge : 0
      const rates = [max(12, boost * 0.35), max(13, boost * 0.65), 2.6]
      const counts = rates.map((v) => ceil(v * density * width * width))
      tiles.push({ i, j, x, z, boost, rates, counts, start: [], end: [], bounds: new Box3() })
    }
  return tiles
}

// A root and four packed bytes are all that is stored per instance. Records
// are grouped in small blocks so a camera turn can reuse the retained cells.
function storage(tiles, type) {
  const [block] = bands[type]
  const blocks = tiles.reduce((n, t) => n + ceil(t.counts[type] / block), 0)
  return {
    block,
    roots: new Float32Array(blocks * block * 3),
    shape: new Uint8Array(blocks * block * 4),
    blocks,
    cursor: 0,
    total: 0,
  }
}

// Sample the shared habitat on a 47.5 cm grid. The layers take the same
// colour and height envelope while each root still gets an exact surface.
const segments = 6,
  stride = 6,
  rowSize = (segments + 1) * stride
function climate(values, x, z, relief) {
  for (let j = 0, k = 0; j <= segments; j++)
    for (let i = 0; i <= segments; i++) {
      const X = x - half + (i * width) / segments,
        Z = z - half + (j * width) / segments
      const f = habitat(X, Z, relief)
      const patch =
        sin(X * 2.15 + 0.45 * Z) + 0.64 * cos(X * 1.76 - Z * 2.82) + 0.7 * sin(X * 0.48 + 0.73 * Z)
      const tangle =
        (0.53 + f.cover * 0.66) * Math.pow(f.mix, 0.78) * (0.57 + 0.62 * smooth(patch, -1.7, 1.22))
      const weather = MathUtils.clamp(
        0.45 * sin(0.47 * Z + 1.31 * X) + 0.24 * sin(X * 5.49 - Z * 0.59) + 0.38 + 0.28 * f.light,
        0,
        1,
      )
      values[k++] = f.mix < 0.035 ? 0 : 0.59 + 0.66 * f.cover
      values[k++] = (0.152 + f.moisture * 0.098) * tangle
      values[k++] = 0.259 * tangle
      values[k++] = 0.41 * weather + 0.23 * f.light + 0.23 - 0.34 * f.moisture
      values[k++] = 0.96 + 0.24 * f.light
      values[k++] = 0.58 * (f.moisture - 0.5)
    }
}
function sample(values, k, u, v) {
  const a = values[k] + u * (values[k + stride] - values[k])
  k += rowSize
  return a + v * (values[k] + u * (values[k + stride] - values[k]) - a)
}

function scatter(layout, tiles, fields) {
  const values = new Float32Array((segments + 1) * rowSize)
  const obstacles = layout.trees.map((t) => [
    t.x,
    t.z,
    ([0.29, 0.75, 0.68, 0.59][treeSpecies.indexOf(t.species)] * t.w) ** 2,
    (t.w * 1.54) ** 2,
  ])
  for (const t of tiles) {
    const { x, z, boost, rates, counts } = t
    climate(values, x, z, layout.relief)
    const near = obstacles.filter((o) => abs(o[0] - x) < half + 2.6 && abs(o[1] - z) < half + 2.6)
    const rng = random(Math.imul(t.i + 97, 25165843) ^ Math.imul(t.j + 23, 6211))
    let low = Infinity,
      high = -Infinity
    for (let type = 0; type < 3; type++) {
      const b = fields[type]
      t.start[type] = b.cursor / b.block
      for (let j = 0; j < counts[type]; j++) {
        const aX = rng(),
          aZ = rng(),
          X = x + (aX - 0.5) * width,
          Z = z + (aZ - 0.5) * width
        if (Z > 114.85) continue
        if (boost && type < 2) {
          const d = max(0, abs(X) - 14.25, -14.25 - Z, Z - 76.95)
          const f = 1 - smooth(d, 0.21, 4.75)
          const rate = type === 0 ? 12 * (1 - f) + boost * 0.35 * f : 13 * (1 - f) + boost * 0.65 * f
          if (rng() * rates[type] > rate) continue
        }
        const i = floor(aX * segments),
          k = floor(aZ * segments),
          id = k * rowSize + i * stride
        const u = aX * segments - i,
          v = aZ * segments - k
        if (rng() > sample(values, id, u, v)) continue
        let clearance =
          layout.pathWeight && abs(X) < 23.8 && abs(Z) < 23.8 ? layout.pathWeight(X, Z) : 1
        for (let l = 0; l < near.length; l++) {
          const a = near[l]
          const d2 = (X - a[0]) ** 2 + (Z - a[1]) ** 2
          if (d2 < a[2]) {
            clearance = 0
            break
          }
          if (d2 < a[3]) clearance = min(clearance, smooth(sqrt(d2 / a[3]), 0.23, 1))
        }
        if (clearance < 0.99) clearance = smooth(clearance + 0.08 * sin(147 * X + 129 * Z), 0.16, 0.85)
        if (!clearance) continue
        let length =
          clearance *
          (sample(values, id + 1, u, v) + Math.pow(rng(), 1.72) * sample(values, id + 2, u, v))
        if (length < 0.032) continue
        if (type === 2) {
          const herb =
            sin(X * 2.43 + Z * 4.21) + sin(X * 3.13 - Z * 1.68) + sample(values, id + 5, u, v)
          if (herb < 0.48 || length < 0.095) continue
          length = min(0.18, 0.059 + length * 0.49) * (0.72 + 0.47 * rng())
        }
        const dry = smooth(sample(values, id + 3, u, v) + 0.41 * rng(), 0.21, 0.86)
        const shade = (0.53 + 0.56 * rng()) * sample(values, id + 4, u, v)
        const n = b.cursor++,
          Y = layout.surface(X, Z) - 0.016
        low = min(low, Y)
        high = max(high, Y)
        b.roots[3 * n] = X
        b.roots[3 * n + 1] = Y
        b.roots[3 * n + 2] = Z
        b.shape[4 * n] = unit(rng())
        b.shape[4 * n + 1] = unit(length / 0.82)
        b.shape[4 * n + 2] = unit(dry)
        b.shape[4 * n + 3] = unit(shade / 1.35)
        b.total++
      }
      // The last (partial) page is padded with zero-height plants at
      // its final root. The shader collapses these to the same point.
      const end = ceil(b.cursor / b.block) * b.block
      for (; b.cursor < end; b.cursor++) {
        const k = b.cursor * 3
        b.roots[k] = b.roots[k - 3]
        b.roots[k + 1] = b.roots[k - 2]
        b.roots[k + 2] = b.roots[k - 1]
      }
      t.end[type] = b.cursor / b.block
    }
    if (low <= high) {
      t.bounds.min.set(x - half - 1, low - 0.04, z - half - 1)
      t.bounds.max.set(x + half + 1, high + 1.1, z + half + 1)
    }
  }
}

// The largest square containing the complete fade circle gives a deterministic
// upper bound, even for an overhead camera. There is no density cut by rank.
function capacity(tiles, type) {
  const radius = ceil(bands[type][2] / width)
  const stride = columns + 1,
    prefix = new Int32Array((rows + 1) * stride)
  for (const t of tiles) prefix[(t.j + 1) * stride + t.i + 1] = t.end[type] - t.start[type]
  for (let j = 1; j <= rows; j++)
    for (let i = 1; i <= columns; i++) {
      const k = j * stride + i
      prefix[k] += prefix[k - 1] + prefix[k - stride] - prefix[k - stride - 1]
    }
  let maximum = 0
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < columns; i++) {
      const k = max(0, j - radius) * stride,
        b = min(rows, j + radius + 1) * stride
      const l = max(0, i - radius),
        r = min(columns, i + radius + 1)
      maximum = max(maximum, prefix[b + r] - prefix[k + r] - prefix[b + l] + prefix[k + l])
    }
  return maximum
}
function stream(tiles, b, type, rig, time, gust) {
  const limit = capacity(tiles, type)
  const draw = makeBatch(type, b.block * limit, rig, time, gust)
  const { mesh, roots, shape } = draw
  const at = new Int32Array(b.blocks).fill(-1),
    slots = new Int32Array(limit)
  const seen = new Uint32Array(b.blocks),
    incoming = new Int32Array(limit)
  let resident = 0,
    waiting = 0,
    first = limit,
    last = 0
  function select(tile, stamp) {
    for (let i = tile.start[type]; i < tile.end[type]; i++) {
      seen[i] = stamp
      if (at[i] < 0) incoming[waiting++] = i
    }
  }
  function place(slot, id) {
    at[id] = slot
    slots[slot] = id
    const src = id * b.block,
      to = slot * b.block
    roots.array.set(b.roots.subarray(3 * src, 3 * (src + b.block)), 3 * to)
    shape.array.set(b.shape.subarray(4 * src, 4 * (src + b.block)), 4 * to)
    first = min(first, slot)
    last = max(last, slot + 1)
  }
  function commit(stamp) {
    // Fill vacated slots first. A retained instance never needs to move
    // unless removing a cell leaves a hole below the end of the draw.
    for (let s = resident - 1; s >= 0; s--) {
      const id = slots[s]
      if (seen[id] === stamp) continue
      at[id] = -1
      if (waiting) place(s, incoming[--waiting])
      else if (--resident !== s) place(s, slots[resident])
    }
    while (waiting) place(resident++, incoming[--waiting])
    let bytes = 0
    if (last) {
      for (const attr of [roots, shape]) {
        const stride = b.block * attr.itemSize
        const prior = attr.updateRanges[0]
        if (prior) {
          const start = min(first * stride, prior.start)
          prior.count = max(last * stride, prior.start + prior.count) - start
          prior.start = start
        } else attr.addUpdateRange(first * stride, (last - first) * stride)
        attr.needsUpdate = true
      }
      bytes = (last - first) * b.block * 16
      first = limit
      last = 0
    }
    mesh.visible = resident > 0
    mesh.geometry.instanceCount = resident * b.block
    return bytes
  }
  const memory = 16 * b.block * limit
  const cache = b.roots.byteLength + b.shape.byteLength
  return { mesh, select, commit, memory, cache, dispose: draw.dispose }
}

/** Outer ground cover for the walkable terrain. Add beside the original
 * grass at identity, then update after the camera world matrix is current. */
export function createFringe({ layout, quality = 'high', rig }) {
  const group = new Group(),
    time = { value: 0 },
    gust = { value: 0 }
  group.name = 'Woodland fringe'
  const tiles = area(quality),
    fields = bands.map((_, i) => storage(tiles, i))
  scatter(layout, tiles, fields)
  const cells = new Array(rows * columns)
  for (const t of tiles) if (!t.bounds.isEmpty()) cells[t.i + t.j * columns] = t
  const radius = ceil(bands[0][2] / width)
  const streams = fields.map((b, i) => stream(tiles, b, i, rig, time, gust))
  for (const s of streams) group.add(s.mesh)
  const stats = {
    blades: 5 * (fields[0].total + fields[1].total),
    rosettes: fields[2].total,
    cacheBytes: streams.reduce((n, s) => n + s.cache, 0),
    poolBytes: streams.reduce((n, s) => n + s.memory, 0),
    triangles: 0,
    calls: 0,
    uploadBytes: 0,
    tiles: 0,
  }
  const matrix = new Matrix4(),
    prior = new Matrix4(),
    frustum = new Frustum()
  let stamp = 0,
    disposed = false
  function update(camera, seconds, wind) {
    if (disposed) return stats
    time.value = seconds
    gust.value = wind
    stats.uploadBytes = 0
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    if (stamp && matrix.equals(prior)) return stats
    prior.copy(matrix)
    frustum.setFromProjectionMatrix(matrix)
    stamp++
    stats.tiles = 0
    stats.calls = 0
    stats.triangles = 0
    const x = camera.matrixWorld.elements[12],
      z = camera.matrixWorld.elements[14]
    const col = floor(x / width) + 29,
      row = floor(z / width) + 27
    for (let j = max(0, row - radius); j <= min(rows - 1, row + radius); j++)
      for (let i = max(0, col - radius); i <= min(columns - 1, col + radius); i++) {
        const t = cells[i + j * columns]
        if (!t) continue
        const dx = max(0, abs(t.x - x) - half),
          dz = max(0, abs(t.z - z) - half)
        const d2 = dx * dx + dz * dz
        if (d2 >= 28 * 28 || !frustum.intersectsBox(t.bounds)) continue
        stats.tiles++
        for (let i = 0; i < 3; i++) if (d2 < bands[i][2] ** 2) streams[i].select(t, stamp)
      }
    for (const s of streams) {
      stats.uploadBytes += s.commit(stamp)
      if (s.mesh.visible) {
        stats.calls++
        stats.triangles += (s.mesh.geometry.index.count / 3) * s.mesh.geometry.instanceCount
      }
    }
    return stats
  }
  return {
    group,
    stats,
    update,
    dispose() {
      if (disposed) return
      disposed = true
      group.removeFromParent()
      group.clear()
      for (const s of streams) s.dispose()
    },
  }
}
