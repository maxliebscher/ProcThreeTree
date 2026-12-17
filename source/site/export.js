import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { colony, growthField } from './culture.js'

const { abs, sin, floor, min, max, hypot, atan2, fround } = Math
const smooth = MathUtils.smoothstep
const clamp = (x) => MathUtils.clamp(x, 0, 1)
const mix = (a, b, t) => a + (b - a) * t
const fract = (v) => v - floor(v)
const byte = (v) => Math.round(255 * clamp(v))
const linear = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
})
const gamma = Uint8Array.from({ length: 4097 }, (_, i) => {
  const v = i / 4096
  return byte(v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
})
const encode = (x) => gamma[Math.round(4096 * clamp(x))]
// glTF COLOR_0 cannot carry the occasional highlight above 1 in the growth
// tints. Move this much gain into the sRGB albedo, keeping linear RGB in range.
const barkGain = 1.42
const chipGain = 1.48

function texture(data, width, height, name, srgb = false) {
  const t = new DataTexture(data, width, height)
  t.name = name
  if (srgb) t.colorSpace = SRGBColorSpace
  t.flipY = false
  t.wrapS = t.wrapT = RepeatWrapping
  t.generateMipmaps = true
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

// DataTextures work in Node. Browser image scans optionally use a bounded
// 2D readback. Decode the input orientation here, before writing glTF pixels.
function pixels(tex, size) {
  const img = tex?.image
  if (!img?.width || !img.height) return null
  const { width, height, data } = img
  if (data?.length === 4 * width * height) return { width, height, data, flip: tex.flipY }
  if (!size || typeof OffscreenCanvas === 'undefined') return null
  const w = min(width, size),
    h = min(height, size * 2)
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  if (tex.flipY) {
    ctx.translate(0, h)
    ctx.scale(1, -1)
  }
  ctx.drawImage(img, 0, 0, w, h)
  const read = ctx.getImageData(0, 0, w, h)
  canvas.width = canvas.height = 1
  return read
}
function address(img, u, v) {
  const row = floor(fract(v) * img.height)
  return 4 * (floor(fract(u) * img.width) + (img.flip ? img.height - 1 - row : row) * img.width)
}

// Downsample in linear space and renormalise the tangent normals. Averaging
// RGB bytes directly would darken the bark as the camera moves away.
function mip(rgb, normal, orm, width, height, level) {
  const limit = [1024, 512, 256, 128][level]
  if (!limit) throw RangeError('Expected oak level 0 to 3')
  if (width <= limit && height <= limit) return { rgb, normal, orm, width, height }
  const w = min(width, limit),
    h = min(height, limit)
  const albedo = new Uint8Array(4 * w * h),
    normals = new Uint8Array(4 * w * h),
    packed = new Uint8Array(4 * w * h)
  let k = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++, k += 4) {
      const x0 = floor((x * width) / w),
        x1 = floor(((x + 1) * width) / w)
      const y0 = floor((y * height) / h),
        y1 = floor(((y + 1) * height) / h)
      let r = 0,
        g = 0,
        b = 0,
        nx = 0,
        ny = 0,
        nz = 0,
        a = 0,
        s = 0,
        m = 0
      for (let j = y0; j < y1; j++)
        for (let i = x0; i < x1; i++) {
          const t = 4 * (i + j * width)
          r += linear[rgb[t]]
          g += linear[rgb[t + 1]]
          b += linear[rgb[t + 2]]
          nx += normal[t] - 127.5
          ny += normal[t + 1] - 127.5
          nz += normal[t + 2] - 127.5
          a += orm[t]
          s += orm[t + 1]
          m += orm[t + 2]
        }
      const f = 1 / ((x1 - x0) * (y1 - y0)),
        u = 0.5 / max(1, Math.sqrt(nx * nx + ny * ny + nz * nz))
      albedo[k] = encode(f * r)
      albedo[k + 1] = encode(f * g)
      albedo[k + 2] = encode(f * b)
      normals[k] = byte(0.5 + u * nx)
      normals[k + 1] = byte(0.5 + u * ny)
      normals[k + 2] = byte(0.5 + u * nz)
      packed[k] = Math.round(f * a)
      packed[k + 1] = Math.round(f * s)
      packed[k + 2] = Math.round(f * m)
      albedo[k + 3] = normals[k + 3] = packed[k + 3] = 255
    }
  return { rgb: albedo, normal: normals, orm: packed, width: w, height: h }
}

// One repeating tile covers the trunk, branches and root charts at every LOD.
// The scan is twice as tall as the source tile. Overlap the last strip with
// its successor so the scan's half-height repeat does not leave a horizontal seam.
function bakeBark(material, { enabled = true, maps = {}, scan = 0.79, level = 0 }) {
  const paint = pixels(material.map),
    relief = pixels(material.normalMap),
    orm = pixels(material.aoMap)
  if (!paint || !relief || !orm) throw Error('Oak export requires the original RGBA bark maps')
  const w = min(1024, paint.width),
    h = min(1024, paint.height)
  const rgb = new Uint8Array(w * h * 4),
    nor = new Uint8Array(rgb.length),
    packed = new Uint8Array(rgb.length)
  const keys = ['oak-Diffuse', 'oak-nor_gl', 'oak-arm']
  const scans =
    enabled && scan > 0 && keys.every((name) => maps[name]) ? keys.map((k) => pixels(maps[k], w)) : []
  const use = scans.length === 3 && scans.every(Boolean)
  const weight = use ? 0.34 * clamp(scan) : 0
  const [ink, grain, arm] = scans
  const patch = enabled ? growthField() : null
  let i = 0
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h
    const sv = 0.28 + 0.51 * v,
      blend = smooth(v, 0.79, 1)
    for (let x = 0; x < w; x++, i += 4) {
      const u = (x + 0.5) / w
      const a = address(paint, u, v),
        b = address(relief, u, v),
        c = address(orm, u, v)
      let r = linear[paint.data[a]],
        g = linear[paint.data[a + 1]],
        blue = linear[paint.data[a + 2]]
      let nx = relief.data[b] - 127.5,
        ny = relief.data[b + 1] - 127.5
      const nz = max(1, relief.data[b + 2] - 127.5)
      let occlusion = orm.data[c],
        roughness = orm.data[c + 1]
      if (use) {
        const su = u + 0.34
        const l = address(ink, su, sv),
          m = address(ink, su, sv - 0.51)
        let t = address(grain, su, sv),
          p = address(grain, su, sv - 0.51)
        r = mix(r, (0.63 + 1.55 * r) * mix(linear[ink.data[l]], linear[ink.data[m]], blend), weight)
        g = mix(g, (0.63 + 1.55 * g) * mix(linear[ink.data[l + 1]], linear[ink.data[m + 1]], blend), weight)
        blue = mix(
          blue,
          (0.63 + 1.55 * blue) * mix(linear[ink.data[l + 2]], linear[ink.data[m + 2]], blend),
          weight,
        )
        nx += (mix(grain.data[t], grain.data[p], blend) - 127.5) * weight
        ny += (mix(grain.data[t + 1], grain.data[p + 1], blend) - 127.5) * weight
        t = address(arm, su, sv)
        p = address(arm, su, sv - 0.51)
        occlusion = mix(occlusion, mix(arm.data[t], arm.data[p], blend), weight)
        roughness = mix(roughness, mix(arm.data[t + 1], arm.data[p + 1], blend), weight)
      }
      // Fold a subdued layer of the lichen shapes into the repeat. The
      // broader tint and moss vary across each tree's surface below.
      if (patch) {
        const q = address(patch, 3 * u, 3 * v)
        const crust = patch.data[q + 1] / 255
        if (crust > 0.195) {
          const density = patch.data[address(patch, u, v)] / 255
          const rim = patch.data[q] / 255
          const height = orm.data[c + 3] / 255
          const fleck =
            smooth(crust, 0.195, 0.71) * smooth(0.69 * density + 0.23 * rim + 0.17 * height, 0.448, 0.69)
          const pigment = 0.84 + 0.26 * rim + 0.12 * height
          const a = 0.73 * fleck
          r = mix(r, (0.091 + 0.303 * crust) * pigment, a)
          g = mix(g, (0.118 + 0.284 * crust) * pigment, a)
          blue = mix(blue, (0.074 + 0.195 * crust) * pigment, a)
          nx += (patch.data[q + 2] - 127.5) * a * 0.31
          ny += (patch.data[q + 3] - 127.5) * a * 0.31
          roughness = mix(roughness, 235, a)
        }
      }
      rgb[i] = encode(r * barkGain)
      rgb[i + 1] = encode(g * barkGain)
      rgb[i + 2] = encode(blue * barkGain)
      const n = 0.5 / Math.sqrt(nx * nx + ny * ny + nz * nz)
      nor[i] = byte(0.5 + nx * n)
      nor[i + 1] = byte(0.5 + ny * n)
      nor[i + 2] = byte(0.5 + nz * n)
      packed[i] = Math.round(occlusion)
      packed[i + 1] = Math.round(roughness)
      packed[i + 2] = orm.data[c + 2]
      // Height in the source alpha would premultiply the other channels
      // when the exporter encodes the PNG. The static shader needs only ORM.
      rgb[i + 3] = nor[i + 3] = packed[i + 3] = 255
    }
  }
  const tile = mip(rgb, nor, packed, w, h, level)
  const combined = texture(tile.orm, tile.width, tile.height, 'Oak ORM')
  return new MeshStandardMaterial({
    name: 'Oak bark',
    map: texture(tile.rgb, tile.width, tile.height, 'Oak albedo', true),
    normalMap: texture(tile.normal, tile.width, tile.height, 'Oak normal'),
    normalScale: material.normalScale.clone(),
    roughnessMap: combined,
    metalnessMap: combined,
    aoMap: combined,
    roughness: material.roughness,
    metalness: material.metalness,
    aoMapIntensity: material.aoMapIntensity,
    color: material.color.clone(),
    vertexColors: true,
    side: material.side,
  })
}

function tint(site, mesh) {
  const offset = (((site?.stats?.seed ?? 0) * 13) % 109) / 109
  const patch = growthField()
  const orm = pixels(mesh.material.aoMap)
  return (position, k0, f, i, u, v, rgb) => {
    const wet = f.getZ(i)
    if (!wet) return
    const x = position.getX(k0),
      y = position.getY(k0),
      z = position.getZ(k0)
    const macro = colony(x, y, z, offset)
    const high = clamp(0.19 + (1.23 * orm.data[address(orm, u, v) + 3]) / 255)
    const k = address(patch, u * (f.getW(i) ? 1 : 3), v * 2.6)
    const a = patch.data[k] / 255,
      lichen = patch.data[k + 1] / 255
    const low = 1 - smooth(y, 2.45, 3.8)
    const soak = smooth(wet + (0.5 - high) * 0.18 + 0.31 * (macro - 0.48), 0.04, 0.91) * low
    // Keep broad patches. A static vertex tint filters the fine rosettes
    // and the microrelief, which would otherwise alias on coarse root rings.
    const mask = f.getY(i) + 0.81 * (macro - 0.5) + 0.22 * (a - 0.5) + 0.12 * (0.5 - high)
    const cover = smooth(mask, 0.54, 0.79)
    const pale = low * smooth(lichen, 0.18, 0.77) * smooth(macro + 0.14 * high, 0.31, 0.75) * (1 - cover)
    rgb.x *= mix(mix(1.03, 0.58, soak) + 0.27 * pale, 0.335, cover)
    rgb.y *= mix(mix(1, 0.65, soak) + 0.43 * pale, 0.458, cover)
    rgb.z *= mix(mix(0.96, 0.59, soak) + 0.29 * pale, 0.215, cover)
  }
}

function geometryOf(source, bands) {
  const { position, normal, uv, color } = source.attributes
  const g = new BufferGeometry()
  if (!bands) {
    for (const [name, a] of Object.entries({ position, normal, uv, color })) g.setAttribute(name, a.clone())
    g.setIndex(source.index.clone())
    return { g }
  }
  // Details are appended in complete groups. Remap their indices so dropping
  // floor litter also removes its vertices, while leaving any moss intact.
  const index = [],
    ids = [],
    remap = new Uint32Array(position.count)
  for (const [first, last] of bands)
    for (let i = first; i < last; i++) {
      const id = source.index.getX(i)
      if (!remap[id]) remap[id] = ids.push(id)
      index.push(remap[id] - 1)
    }
  g.setIndex(index)
  for (const [name, a] of Object.entries({ position, normal, uv, color })) {
    const out = new BufferAttribute(new Float32Array(ids.length * a.itemSize), a.itemSize)
    for (let i = 0; i < ids.length; i++) out.copyAt(i, a, ids[i])
    g.setAttribute(name, out)
  }
  return { g, ids }
}

function finish(g, m, name) {
  g.normalizeNormals()
  g.computeBoundingSphere()
  g.computeBoundingBox()
  const out = new Mesh(g, m)
  out.name = name
  out.castShadow = out.receiveShadow = true
  return out
}

// One UV set must serve both sides of each material junction in glTF.
// Follow the bark projection at the root collar, then continue its grain
// along the exposed axis. The neighbouring UV seam stays under the root.
// Fit on the unreduced mesh so the surviving samples agree across LODs.
const fits = new WeakMap()
const key = (uv, i) => uv.getX(i) + ',' + uv.getY(i)
function rootCharts(full) {
  if (!full?.lodGrids) return null
  if (fits.has(full)) return fits.get(full)
  const result = new Map(),
    grid = full.lodGrids
  const { siteForm, uv, joint } = full.attributes
  let first = 0
  for (let n = 0; n < grid.length; n += 3) {
    const start = first,
      steps = grid[n],
      sides = grid[n + 1],
      stride = sides + 1
    first += (steps + 1) * stride
    if (grid[n + 2] !== 1 || !siteForm.getW(start)) continue
    function lip(col) {
      let id = start + col
      for (let j = 1; j <= steps; j++) {
        const k = start + col + j * stride
        if (joint.getZ(k) > joint.getZ(id)) id = k
      }
      return id
    }
    const middle = Math.round(sides * 0.5)
    const top = lip(middle)
    if (joint.getZ(top) < 0.4) continue
    // Fit a monotone U from the top down each flank. A direct projection
    // of the underside would fold at grazing angles and smear the grain.
    const profile = new Float32Array(stride)
    profile[middle] = joint.getX(top)
    for (const dir of [-1, 1])
      for (let i = middle + dir; i >= 0 && i <= sides; i += dir) {
        const base = lip(i),
          d = abs(i - middle) / sides
        const centre = joint.getX(top) - dir * d
        const goal = mix(centre, joint.getX(base), (1 - smooth(d, 0.13, 0.33)) * 0.83)
        const prev = profile[i - dir]
        const slope = MathUtils.clamp((prev - goal) * dir * sides, 0.65, 1.42)
        profile[i] = d > 0.385 ? centre : prev - (dir * slope) / sides
      }
    for (let i = 0; i <= sides; i++) {
      const base = lip(i)
      const edge = 1 - smooth(abs(i - middle) / sides, 0.135, 0.32)
      const rootV = joint.getY(top) - 0.52 * (uv.getY(base) - uv.getY(top))
      const entryV = rootV + edge * MathUtils.clamp(joint.getY(base) - rootV, -0.131, 0.11)
      for (let j = 0; j <= steps; j++) {
        const slot = start + i + j * stride
        const travel = uv.getY(slot) - uv.getY(base)
        const slope = 0.48 + 0.34 * smooth(abs(travel), 0.11, 0.58)
        const v = mix(entryV, rootV, smooth(travel, 0.12, 1.64)) - slope * travel
        result.set(key(uv, slot), [profile[i], v])
      }
    }
  }
  fits.set(full, result)
  return result
}

function scarProjection(source, id) {
  const joint = source.attributes.joint
  for (const { first, sides, rows, centre } of source.scarCharts ?? []) {
    const offset = id - first,
      stride = sides + 1
    if (offset < 0 || offset >= rows * stride) continue
    const row = floor(offset / stride)
    if (row <= 2) break
    const base = first + 2 * stride + (offset % stride)
    const f = (0.84 * (row - 2)) / (rows - 3)
    return [mix(joint.getX(base), centre[0], f), mix(joint.getY(base), centre[1], f)]
  }
  return [joint.getX(id), joint.getY(id)]
}

function wood(source, options, bands) {
  const { enabled = true, site, woodMaterial } = options
  const { g, ids } = geometryOf(source.geometry, bands)
  const { siteForm, siteNormal } = source.geometry.attributes
  const { position, normal, uv, color } = g.attributes
  const shade = enabled && siteForm ? tint(site, source) : null
  const charts = shade && !ids ? rootCharts(site?.fullWood ?? source.geometry) : null
  const rgb = new Vector3()
  for (let i = 0; i < position.count; i++) {
    const id = ids ? ids[i] : i
    rgb.fromBufferAttribute(color, i)
    if (shade) {
      // The scar's projected chart is continuous all the way to its rim.
      // It follows the host bark where the collar touches the trunk.
      if (ids && !siteForm.getW(id)) uv.setXY(i, ...scarProjection(source.geometry, id))
      else if (charts && siteForm.getW(id)) {
        const fit = charts.get(key(uv, i))
        if (fit) uv.setXY(i, fit[0], fit[1])
      }
      position.setY(i, fround(position.getY(i) + siteForm.getX(id)))
      if (siteNormal) {
        const x = siteNormal.getX(id),
          y = siteNormal.getY(id),
          z = siteNormal.getZ(id)
        if (x * x + y * y + z * z > 0.49) normal.setXYZ(i, x, y, z)
      }
      shade(position, i, siteForm, id, uv.getX(i), uv.getY(i), rgb)
    }
    color.setXYZ(i, clamp(rgb.x / barkGain), clamp(rgb.y / barkGain), clamp(rgb.z / barkGain))
  }
  return finish(g, woodMaterial ?? bakeBark(source.material, options), source.name || 'Oak wood')
}

/** Bake a single selected LOD, independent of the current camera or animation. */
export function exportSiteWood(mesh, options = {}) {
  return wood(mesh, options)
}

// Three small charts share a 512 x 256 grey albedo. Neutral texels preserve
// the original vertex colours of the acorns and moss.
function bakePieces() {
  const w = 512,
    h = 256
  const data = new Uint8Array(w * h * 4)
  const noise = growthField()
  let k = 0
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++, k += 4) {
      let value = 1
      if (i < 256) {
        const x = (i - 128) / 120,
          y = (j - 128) / 120
        const p = address(noise, x * 0.82, y * 0.79)
        const chip = noise.data[p] / 255
        const d = hypot(0.813 * x + 0.161, 1.09 * y - 0.113) + 0.043 * (chip - 0.5)
        const a = atan2(y, x + 0.00001) + 0.047 * chip
        const lines = max(0, sin(d * 89 + 0.39 * sin(a * 7) + 0.81 * sin(d * 31))) ** 5
        const across = x + 0.051 * sin(y * 9) + 0.078 * chip
        const tear = abs(across - 0.52 * y - 0.23)
        const rip = abs(y + 0.21 * across + 0.08 * sin(4 * x) - 0.24 + 0.043 * chip)
        const crack = max(
          (1 - smooth(tear, 0.002, 0.026)) * smooth(y, -0.18, 0.59),
          (1 - smooth(rip, 0.001, 0.013)) * (1 - smooth(x, -0.63, 0.18)),
        )
        const pore = noise.data[address(noise, 3.2 * x + 0.16, 3.2 * y + 0.27)] / 255
        value = (0.64 + 0.47 * chip - 0.44 * lines - 0.73 * crack) * (0.86 + 0.34 * pore)
      } else if (j < 192) {
        const x = abs((i - 384) / 120),
          y = (j - 8) / 176
        const p = address(noise, x * 0.82, y * 0.79),
          chip = noise.data[p] / 255
        const rib = abs(fract(y * 6.28 - 0.59 * x + 0.11 * chip) - 0.5)
        const vein =
          (1 - smooth(x, 0.012, 0.058)) * (1 - 0.62 * y) + 0.45 * (1 - smooth(rib, 0.012, 0.069)) * (1 - x)
        const fleck = smooth(noise.data[p + 1] / 255 + 0.43 * chip, 0.45, 0.87)
        value = 0.71 + 0.42 * chip + 0.36 * vein - 0.28 * fleck
      } else if (i < 448) {
        const p = address(noise, (i - 260) / 184, (j - 196) / 22)
        value =
          0.58 +
          0.56 * smooth((noise.data[p] + 0.19 * noise.data[p + 1]) / 255, 0.3, 0.73) +
          (0.17 * noise.data[p + 3]) / 255
      }
      data[k] = data[k + 1] = data[k + 2] = encode(value / chipGain)
      data[k + 3] = 255
    }
  return new MeshStandardMaterial({
    name: 'Oak detail',
    vertexColors: true,
    side: DoubleSide,
    roughness: 0.91,
    metalness: 0,
    map: texture(data, w, h, 'Oak end grain and litter', true),
  })
}

function pieces(source, options, bands) {
  const { g, ids } = geometryOf(source.geometry, bands)
  const { uv, color } = g.attributes
  const tag = source.geometry.attributes.sitePiece
  for (let i = 0; i < ids.length; i++) {
    const kind = tag.getX(ids[i]),
      u = uv.getX(i),
      v = uv.getY(i)
    if (kind === 1) uv.setXY(i, (260 + 184 * u) / 512, (196 + 56 * clamp(v * 0.27)) / 256)
    else if (kind === 2 || kind === 3) uv.setXY(i, (128 + 120 * u) / 512, (128 + 120 * v) / 256)
    else if (kind === 4) uv.setXY(i, (384 + 120 * u) / 512, (8 + 176 * v) / 256)
    else uv.setXY(i, 480 / 512, 224 / 256)
    const gain = chipGain * (kind === 3 ? 1.18 : 1)
    color.setXYZ(i, clamp(color.getX(i) * gain), clamp(color.getY(i) * gain), clamp(color.getZ(i) * gain))
  }
  return finish(g, options.detailMaterial ?? bakePieces(), source.name)
}

/** Optional local-space attachments. Coverage is a fixed projected height.
 * Pass the exported woodMaterial to share the same bark textures. */
export function exportSiteDetails(site, options = {}) {
  const group = new Group()
  group.name = 'Oak site details'
  const { enabled = true, coverage = Infinity, litter = true } = options
  if (!enabled || !site) return group
  for (const source of site.group.children) {
    const bands = []
    let first = 0
    for (const { start, count } of source.geometry.userData.siteBands) {
      if (coverage <= start) break
      if (litter || start !== 0.451) bands.push([first, count])
      first = count
    }
    if (!bands.length) continue
    group.add(
      source.geometry.attributes.sitePiece
        ? pieces(source, options, bands)
        : wood(source, { ...options, site }, bands),
    )
  }
  return group
}
