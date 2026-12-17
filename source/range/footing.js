import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DynamicDrawUsage,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  SRGBColorSpace,ShaderChunk,
  Vector2,
} from 'three'
import { random } from '../src/rules.js'
import { treeSpecies } from '../world/layout.js'

const { abs, sin, cos, atan2, floor, max, min, sqrt } = Math
const { smoothstep: smooth, clamp } = MathUtils
const seats = 6,
  arms = 9
// Reach, basal width, flare, bark gain. Order follows the stand.
const habits = [
  [3.69, 0.29, 0.45, 0.196], // Silver birch
  [3.04, 0.39, 0.61, 0.151], // European beech
  [3.85, 0.34, 0.44, 0.302], // Norway spruce
  [3.35, 0.42, 0.67, 0.362], // English oak
]

// Read the actual stock anchors once so extensions follow their buttresses.
function templates(tree) {
  const g = tree.children[0].geometry,
    p = g.attributes.position
  const grid = g.lodGrids,
    links = g.rigLinks
  let first = (grid[0] + 1) * (grid[1] + 1)
  const axes = []
  for (let k = 3; k < grid.length && links[k] < 0 && axes.length < arms; k += 3) {
    const steps = grid[k],
      sides = grid[k + 1]
    function ring(row) {
      let x = 0,
        z = 0
      for (let j = 0; j < sides; j++) {
        const i = first + row * (sides + 1) + j
        x += p.getX(i)
        z += p.getZ(i)
      }
      return [x / sides, z / sides]
    }
    const [x, z] = ring(steps),
      [a, b] = ring(floor(0.5 * steps))
    axes.push({ x, z, bendX: a - 0.58 * x, bendZ: b - 0.58 * z })
    first += (steps + 1) * (sides + 1)
  }
  if (axes.length !== arms) throw Error('Expected nine original basal anchors')
  return { axes, radius: tree.parameters.radius }
}

// Four small tileable skins share one opaque material. UVs stay inside the
// gutter in each quadrant. The source remains owned by the nursery.
function tile(stand, key) {
  const n = Math.min(768,stand[0].maps.bark[key].image.width)>=512?512:256,
    w = n * 2,
    data = new Uint8Array(w * w * 4)
  const paint = key === 'albedo',
    normal = key === 'normal'
  const linear = paint
    ? Float32Array.from({ length: 256 }, (_, i) => {
        const c = i / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
    : null
  const srgb = paint
    ? Uint8Array.from({ length: 4097 }, (_, i) => {
        const c = i / 4096
        return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
      })
    : null
  for (let type = 0; type < 4; type++) {
    const source = stand[type].maps.bark[key].image
    const pixels = source.data,
      step = source.width / n,
      inv = 1 / (step * step)
    const left = (type % 2) * n,
      top = (type >> 1) * n
    for (let j = 0; j < n; j++) {
      const y = j * step
      let k = 4 * ((j + top) * w + left)
      if (source.width === n) {
        data.set(pixels.subarray(4 * n * y, 4 * n * (y + 1)), k)
      } else
        for (let i = 0; i < n; i++, k += 4) {
          let r = 0,
            g = 0,
            b = 0
          for (let v = 0; v < step; v++) {
            let s = 4 * ((y + v) * source.width + i * step)
            for (let u = 0; u < step; u++, s += 4) {
              r += paint ? linear[pixels[s]] : pixels[s]
              g += paint ? linear[pixels[s + 1]] : pixels[s + 1]
              b += paint ? linear[pixels[s + 2]] : pixels[s + 2]
            }
          }
          r *= inv
          g *= inv
          b *= inv
          if (normal) {
            r -= 127.5
            g -= 127.5
            b -= 127.5
            const gain = 127.5 / max(1, sqrt(r * r + g * g + b * b))
            r = 127.5 + r * gain
            g = 127.5 + g * gain
            b = 127.5 + b * gain
          }
          data[k] = paint ? srgb[Math.round(4096 * r)] : Math.round(r)
          data[k + 1] = paint ? srgb[Math.round(4096 * g)] : Math.round(g)
          data[k + 2] = paint ? srgb[Math.round(4096 * b)] : Math.round(b)
          data[k + 3] = 255
        }
    }
  }
  const map = new DataTexture(data, w, w)
  map.name = 'Forest root ' + key
  if (key === 'albedo') map.colorSpace = SRGBColorSpace
  map.generateMipmaps = true
  map.minFilter = LinearMipmapLinearFilter
  map.magFilter = LinearFilter
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

function plan(balanced) {
  const runs = []
  let count = 0
  const triangles = []
  // The cut edges sit below grade. The underside is never submitted.
  function grid(steps, cols) {
    const offsets = Float64Array.from({ length: cols }, (_, i) => (2 * i) / (cols - 1) - 1)
    const profile = offsets.map((s) => max(0, 1 - s * s) ** 1.39)
    runs.push({ steps, cols, first: count, offsets, profile })
    for (let j = 0; j < steps; j++)
      for (let i = 0; i < cols - 1; i++) {
        const k = count + j * cols + i
        triangles.push(k, k + 1, k + cols + 1, k, k + cols + 1, k + cols)
      }
    count += (steps + 1) * cols
  }
  for (let i = 0; i < arms; i++) grid(balanced ? 9 : 12, balanced ? 5 : 7)
  for (let i = 0; i < (balanced ? 3 : 5); i++) grid(balanced ? 5 : 7, 5)
  return { runs, count, triangles }
}

function channels(n) {
  return {
    position: new Float32Array(3 * n),
    normal: new Int16Array(3 * n),
    color: new Uint8Array(3 * n),
    uv: new Uint16Array(2 * n),
    rootRise: new Uint16Array(n),
  }
}

// Tangents across the arch and along the axis include the actual terrain
// slope. Quantising their cross product keeps the local stream compact.
function normals({ position: p, normal: n }, start, steps, cols) {
  for (let j = 0, k = start * 3; j <= steps; j++)
    for (let i = 0; i < cols; i++, k += 3) {
      const a = i ? k - 3 : k,
        b = i + 1 < cols ? k + 3 : k,
        c = j ? k - cols * 3 : k,
        d = j < steps ? k + cols * 3 : k
      const x = p[b] - p[a],
        y = p[b + 1] - p[a + 1],
        z = p[b + 2] - p[a + 2]
      const u = p[d] - p[c],
        v = p[d + 1] - p[c + 1],
        w = p[d + 2] - p[c + 2]
      const dx = y * w - z * v,
        dy = z * u - x * w,
        dz = x * v - y * u
      const f = 32767 / max(1e-14, sqrt(dx * dx + dy * dy + dz * dz))
      n[k] = Math.round(dx * f)
      n[k + 1] = Math.round(dy * f)
      n[k + 2] = Math.round(dz * f)
    }
}

function grow(cache, pattern, shape, layout, plant, type, id) {
  const { runs, count } = pattern
  const { position: p, color, uv, rootRise } = cache
  const { x, z, w, angle, tint } = plant
  const { surface } = layout
  const r = shape.radius * w
  const [reach, girth, flare, albedo] = habits[type]
  const rng = random((layout.site.seed * 4129) ^ Math.imul(id + 1, 0x269ec3))
  const ca = cos(angle) * w,
    sa = sin(angle) * w
  const gx = (surface(x + r, z) - surface(x - r, z)) / (2 * r)
  const gz = (surface(x, z + r) - surface(x, z - r)) / (2 * r)
  const damp = clamp(
    0.19 + 0.53 * layout.site.moisture + 0.16 * sin(0.77 * x + 0.39 * z) - 0.15 * layout.site.exposure,
    0,
    1,
  )
  const gain = tint * albedo * 255,
    red = gain * (1 + 0.11 * cos(angle * 2)),
    blue = gain * (0.87 + 0.16 * sin(angle))
  const start = id * count
  const centres = new Float64Array(arms * 5)
  const first = floor(rng() * arms)
  for (let run = 0; run < runs.length; run++) {
    const strip = runs[run],
      { cols, steps, offsets, profile } = strip,
      base = start + strip.first
    const fork = run >= arms
    const split = 4 + floor(rng() * (steps - 4) * 0.56)
    const phase = rng() * 6.2831853,
      grain = 0.31 + rng() * 0.38
    const strength = 0.48 + 0.59 * rng()
    let px, pz, heading, length, width, taper, tx, tz, bx, bz
    if (fork) {
      const idx = 5 * ((first + 2 * (run - arms)) % arms)
      px = centres[idx]
      pz = centres[idx + 1]
      heading = centres[idx + 2] + (rng() < 0.5 ? 1 : -1) * (0.48 + 0.58 * rng())
      width = centres[idx + 3] * (0.36 + 0.25 * rng())
      length = centres[idx + 4] * (0.35 + 0.37 * rng())
      taper = 0.68 + 0.16 * rng()
    } else {
      const a = shape.axes[run]
      tx = ca * a.x + sa * a.z
      tz = ca * a.z - sa * a.x
      bx = 0.44 * (ca * a.bendX + sa * a.bendZ)
      bz = 0.44 * (ca * a.bendZ - sa * a.bendX)
      px = x + 0.32 * tx
      pz = z + 0.32 * tz
      heading = atan2(tz, tx)
      width = girth * r * strength
      length = reach * r * (0.45 + 0.84 * rng()) * (0.63 + 0.48 * strength)
      taper = 0.56 + 0.25 * rng()
    }
    const stride = length / (fork ? steps : steps - 3)
    const initial = heading
    // Long segments need a little more burial to cover the chord where two
    // sloping ground triangles share a shallow valley.
    const edgeDepth = 0.012 + min(0.011, 0.043 * stride)
    let along = 0
    for (let j = 0; j <= steps; j++) {
      const q = j / steps
      const t = fork ? q : max(0, (j - 3) / (steps - 3))
      const half = width * (1 - 0.79 * q) * (1 + 0.11 * sin(13 * q + phase)) * (1 - 0.55 * q ** 5)
      const prevX = px,
        prevZ = pz
      if (!fork && j <= 3) {
        const progress = 0.32 + (0.68 * j) / 3,
          bend = sin((j * Math.PI) / 3)
        px = x + tx * progress + bx * bend
        pz = z + tz * progress + bz * bend
        if (j) heading = atan2(pz - prevZ, px - prevX)
      } else if (j) {
        const dx = cos(heading),
          dz = sin(heading)
        const grade = (gx * dx + gz * dz) * (gz * dx - gx * dz)
        const target =
          initial + 0.48 * sin(6 * t + phase) + 0.17 * sin(15 * t + 2 * phase) - 0.72 * grade
        const turn = min(0.4, (0.36 * stride) / half)
        heading += clamp(0.43 * (target - heading), -turn, turn)
        px += stride * cos(heading)
        pz += stride * sin(heading)
      }
      if (j) along += sqrt((px - prevX) ** 2 + (pz - prevZ) ** 2)
      if (!fork && j === split) {
        const k = 5 * run
        centres[k] = px
        centres[k + 1] = pz
        centres[k + 2] = heading
        centres[k + 3] = half
        centres[k + 4] = length
      }
      const dx = cos(heading),
        dz = sin(heading)
      const collar = fork ? 0 : r * flare * strength * (1 - smooth(j, 0.48, 4.93))
      const wave = sin(11 * t + phase)
      const high = collar + half * (0.65 + 0.25 * wave - 0.11 * layout.site.exposure)
      const sink = (high + 0.02) * (fork && !j ? 1 : smooth(t, taper, 1))
      const span = min(0.48, half * (type === 0 ? 2.2 : 1.55) + 0.095)
      const V = 0.065 + 0.86 * min(1, along / (length + (fork ? 0 : 0.65 * sqrt(tx * tx + tz * tz))))
      for (let i = 0; i < cols; i++) {
        const k = base + j * cols + i
        const s = offsets[i]
        const offset = s * half * (1 + 0.08 * wave * s)
        const X = px - dz * offset,
          Z = pz + dx * offset
        const arch = profile[i]
        const crest = high * arch * (1 + 0.095 * sin(7 * s + phase + 5 * q))
        const lift = crest - sink - (1 - arch) * (edgeDepth + half * 0.14)
        p[k * 3] = X
        p[k * 3 + 1] = surface(X, Z) + lift
        p[k * 3 + 2] = Z
        rootRise[k] = Math.round(32767 * max(0, lift + 0.035))
        const wet = smooth(
          damp + 0.22 * arch + 0.16 * wave + 0.095 * sin(8 * s + phase + 9 * q),
          0.43,
          0.88,
        )
        const tone = (0.47 + 0.61 * arch) * (0.84 + 0.15 * strength + 0.07 * wave) * (1 - 0.18 * t)
        color[k * 3] = Math.round(red * tone * (1 - 0.45 * wet))
        color[k * 3 + 1] = Math.round(gain * tone * (1 - 0.13 * wet))
        color[k * 3 + 2] = Math.round(blue * tone * (1 - 0.59 * wet))
        uv[k * 2] = Math.round(32767.5 * ((type % 2) + grain + 0.5 * s * span))
        uv[k * 2 + 1] = Math.round(32767.5 * ((type >> 1) + V))
      }
    }
    normals(cache, base, steps, cols)
  }
}

/**
 * Precompute grounded extensions in world metres. Six near slots share one
 * indexed draw. Only a change in membership uploads geometry. Reordering
 * the active list, wind and fades need no geometry changes.
 */
export function createFooting({ layout, stand, maps: surfaces, quality = 'high' }) {
  const pattern = plan(quality === 'balanced')
  const { count, triangles } = pattern
  const n = layout.trees.length
  const cache = channels(count * n)
  const templatesByType = stand.slice(0, 4).map(templates)
  for (let id = 0; id < n; id++) {
    const plant = layout.trees[id],
      type = treeSpecies.indexOf(plant.species)
    grow(cache, pattern, templatesByType[type], layout, plant, type, id)
  }
  const group = new Group(),
    g = new BufferGeometry()
  group.name = 'Near forest roots'
  const pool = channels(count * seats)
  const attributes = []
  for (const [name, array] of Object.entries(pool)) {
    const size = array.length / (count * seats)
    const attr = new BufferAttribute(array, size, name !== 'position').setUsage(DynamicDrawUsage)
    g.setAttribute(name, attr)
    attributes.push({ attr, source: cache[name], span: size * count })
  }
  const slot = new Uint8Array(seats * count),
    index = new Uint16Array(seats * triangles.length)
  for (let s = 0; s < seats; s++) {
    slot.fill(s, s * count, (s + 1) * count)
    for (let i = 0; i < triangles.length; i++)
      index[s * triangles.length + i] = triangles[i] + s * count
  }
  g.setAttribute('rootSlot', new BufferAttribute(slot, 1))
  g.setIndex(new BufferAttribute(index, 1))
  g.setDrawRange(0, 0)
  const maps = ['albedo', 'normal', 'orm'].map((k) => tile(stand, k))
  const material = new MeshStandardMaterial({
    name: 'Forest root grain',
    map: maps[0],
    normalMap: maps[1],
    aoMap: maps[2],
    roughnessMap: maps[2],
    normalScale: new Vector2(0.79, 0.79),
    vertexColors: true,
    metalness: 0,
  })
  const weights = new Float32Array(seats)
  material.customProgramCacheKey = () => 'forest-root-fit'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.rootWeights = { value: weights }
    if(surfaces?.['oak-Diffuse']){
      shader.uniforms.rootBarkDetail={value:surfaces['oak-Diffuse']}
      shader.uniforms.rootNormalDetail={value:surfaces['oak-nor_gl']}
      shader.fragmentShader='uniform sampler2D rootBarkDetail,rootNormalDetail;\n'+shader.fragmentShader
        .replace('#include <map_fragment>',`
          #include <map_fragment>
          vec2 crossCut=vMapUv*vec2(2.62,2.4);
          float detail=dot(texture2D(rootBarkDetail,crossCut).rgb,vec3(.23,.66,.11));
          diffuseColor.rgb*=clamp(.65+detail*2.7,.58,1.52);
        `)
        .replace('#include <normal_fragment_maps>',ShaderChunk.normal_fragment_maps.replace(
          'texture2D( normalMap, vNormalMapUv ).xyz',
          'mix(texture2D(normalMap,vNormalMapUv).xyz,texture2D(rootNormalDetail,crossCut).xyz,.39)'))
    }
    shader.vertexShader =
      'uniform float rootWeights[6]; attribute float rootSlot,rootRise;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.y-=2.*rootRise*(1.-rootWeights[int(rootSlot)]);',
      )
  }
  const mesh = new Mesh(g, material)
  mesh.name = 'Forest buttresses and runners'
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  group.add(mesh)
  group.visible = false
  const bytes = (b) => Object.values(b).reduce((sum, array) => sum + array.byteLength, 0)
  const stats = {
    trees: n,
    roots: n * arms,
    forks: n * (pattern.runs.length - arms),
    verticesPerTree: count,
    trianglesPerTree: triangles.length / 3,
    cacheBytes: bytes(cache),
    poolBytes: bytes(pool) + index.byteLength + slot.byteLength,
    atlasBytes: maps.reduce((sum, t) => sum + t.image.data.byteLength, 0),
    active: 0,
    triangles: 0,
    calls: 0,
    uploads: 0,
  }
  const prior = new Int32Array(seats).fill(-1)
  const wanted = new Int32Array(seats),
    assigned = new Int32Array(seats)
  const amounts = new Float32Array(seats)
  let disposed = false
  function update(active, enabled = true) {
    if (disposed) return stats
    let size = 0
    if (enabled)
      for (let i = 0; i < active.length && size < seats; i++) {
        const { id, weight } = active[i]
        if (!(weight > 0) || !Number.isInteger(id) || id < 0 || id >= n) continue
        wanted[size] = id
        amounts[size] = min(1, weight)
        size++
      }
    if (size > 0) {
      assigned.fill(-1)
      for (let i = 0; i < size; i++) {
        const s = prior.indexOf(wanted[i])
        if (s >= 0 && s < size) assigned[s] = i
      }
      for (let i = 0; i < size; i++) if (assigned.indexOf(i) < 0) assigned[assigned.indexOf(-1)] = i
      let first = seats,
        end = 0
      for (let s = 0; s < size; s++) {
        const i = assigned[s],
          id = wanted[i]
        weights[s] = amounts[i]
        if (prior[s] === id) continue
        for (const { attr, source, span } of attributes) {
          attr.array.set(source.subarray(id * span, (id + 1) * span), s * span)
        }
        prior[s] = id
        first = min(first, s)
        end = s + 1
        stats.uploads++
      }
      if (end)
        for (const { attr, span } of attributes) {
          // Keep a single contiguous dirty range even when the renderer skips
          // a frame. A one-tree replacement uploads just that slot.
          const pending = attr.updateRanges[0]
          if (pending) {
            const begin = min(pending.start, first * span)
            pending.count = max(pending.start + pending.count, end * span) - begin
            pending.start = begin
          } else attr.addUpdateRange(first * span, (end - first) * span)
          attr.needsUpdate = true
        }
    }
    group.visible = size > 0
    g.setDrawRange(0, size * triangles.length)
    stats.calls = Number(group.visible)
    stats.triangles = size * stats.trianglesPerTree
    stats.active = size
    return stats
  }
  return {
    group,
    update,
    stats,
    dispose() {
      if (disposed) return
      update([], false)
      disposed = true
      attributes.length = 0
      group.removeFromParent()
      group.clear()
      g.dispose()
      material.dispose()
      for (const map of maps) map.dispose()
    },
  }
}
