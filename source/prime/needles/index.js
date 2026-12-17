import { BufferAttribute, BufferGeometry, Color, DoubleSide, Quaternion, Vector3 } from 'three'
import { copyMesh, disposeCopy } from '../../near/index.js'
import { stockLeafSources } from '../../motion/structure.js'
import { coniferShoot } from '../../src/conifer.js'
import { foliageProfile } from '../../src/foliage.js'

const FRAME_STRIDE = 11
const DEFAULT_BUDGET = 40_000
const MAX_BUDGET = 110_000
const WHITE_UV = [0.875, 0.875]
const { abs, max, min, sqrt } = Math

const clamp01 = (value) => max(0, min(1, value))
const srgbToLinear = (value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)

function readBudget(value) {
  if (value === undefined) return DEFAULT_BUDGET
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError('Needle triangle budget must be a finite nonnegative number.')
  return min(MAX_BUDGET, Math.floor(value))
}

function textureLinearAt(texture, u, v) {
  const { image } = texture ?? {}
  if (!image?.data || !image.width || !image.height) return [1, 1, 1]
  const x = min(image.width - 1, max(0, Math.floor(u * image.width)))
  const y = min(image.height - 1, max(0, Math.floor(v * image.height)))
  const i = (y * image.width + x) * 4
  const data = image.data
  const colorSpace = texture.colorSpace
  return [0, 1, 2].map((k) => {
    const channel = data[i + k] / 255
    return colorSpace === 'srgb' ? srgbToLinear(channel) : channel
  })
}

function readSeededRandom(seed, id, index) {
  let value = Math.imul(id + 1, 0x9e3779b1) ^ Math.imul(seed + index + 347, 0x85ebca6b)
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d)
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b)
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296
}

function sourceTile(geometry, id, stride) {
  const uv = geometry.attributes.uv
  const vertex = id * stride + min(1, stride - 1)
  if (!uv || vertex >= uv.count) return 0
  return min(3, Math.floor(uv.getX(vertex) * 2) + 2 * Math.floor(uv.getY(vertex) * 2))
}

function shootCost(shoot) {
  return shoot.stems.length * 12 + shoot.buds.length * 4 + shoot.needles.length * 4
}

function makeShootCache(tree, profile) {
  const shoots = new Array(4)
  // Keep the true twig axis for each spiral. A neighbouring sprig can
  // be closer to a terminal needle than the next point on its own twig.
  function make(tile) {
    const shoot = coniferShoot(tree.parameters, profile, tile)
    const offset = new Vector3()
    let index = 0
    for (const stem of shoot.stems) {
      const along = stem.b.clone().sub(stem.a)
      const length = along.length()
      if (length < 1e-8) continue
      along.divideScalar(length)
      while (index < shoot.needles.length) {
        const needle = shoot.needles[index]
        const d = offset.subVectors(needle.a, stem.a).dot(along)
        if (d < 0 || d > length || offset.addScaledVector(along, -d).lengthSq() > 1e-12) break
        needle.along = along
        needle.step = Math.min(0.00076, (length - d) * 0.48)
        index++
      }
    }
    return shoot
  }
  return (tile) => (shoots[tile] ??= make(tile))
}

function candidatesFor(tree, geometry, frames, stride, getShoot) {
  const total = tree.stats.leaves
  const heightLimit = min(5.2, tree.parameters.height * 0.29)
  const links = geometry.rigLinks
  const candidates = []
  for (let id = 0; id < total; id++) {
    const frame = id * FRAME_STRIDE
    const y = frames[frame + 2]
    const width = frames[frame + 8]
    const length = frames[frame + 9]
    if (!Number.isFinite(y + width + length) || y < 1.2 || y > heightLimit || width < 0.08 || length < 0.12)
      continue
    const tile = sourceTile(geometry, id, stride)
    const shoot = getShoot(tile)
    candidates.push({
      id,
      y,
      x: frames[frame + 1],
      z: frames[frame + 3],
      width,
      length,
      host: links?.[id * 2] ?? -1,
      tile,
      cost: shootCost(shoot),
    })
  }
  candidates.sort((a, b) => a.y - b.y || b.width * b.length - a.width * a.length || a.id - b.id)
  return { candidates, heightLimit }
}

function chooseSources(candidates, frames, budget) {
  const selected = []
  const usedHosts = new Set()
  let triangles = 0
  let first = true
  const pool = candidates.slice()
  while (pool.length) {
    let bestIndex = -1
    let bestScore = -Infinity
    for (let i = 0; i < pool.length; i++) {
      const item = pool[i]
      if (item.cost + triangles > budget) continue
      let score
      if (first) {
        score = -abs(item.y - 2.65) * 0.08 + item.width * item.length * 0.04
      } else {
        let spread = Infinity
        for (const prior of selected) {
          const dx = item.x - prior.x
          const dy = (item.y - prior.y) * 0.56
          const dz = item.z - prior.z
          spread = min(spread, sqrt(dx * dx + dy * dy + dz * dz))
        }
        const sameHost = usedHosts.has(item.host) ? 0.58 : 1
        score = (spread + item.width * item.length * 0.08) * sameHost - max(0, item.y - 4.25) * 0.06
      }
      if (score > bestScore) {
        bestScore = score
        bestIndex = i
      }
    }
    if (bestIndex < 0) break
    const [item] = pool.splice(bestIndex, 1)
    selected.push(item)
    usedHosts.add(item.host)
    triangles += item.cost
    first = false
  }
  return { selected, triangles }
}

function makeEmitter(capacity, materialColor, mapColor, tree) {
  const position = new Float32Array(capacity * 3)
  const normal = new Float32Array(capacity * 3)
  const color = new Float32Array(capacity * 3)
  const uv = new Float32Array(capacity * 2)
  const wind = new Uint8Array(capacity * 4)
  const fresh = new Float32Array(capacity)
  const indices = new Uint32Array(capacity)
  let vertexCount = 0
  let indexCount = 0,
    secondaryCount = 0
  let focalPoint,
    bestFocus = -Infinity
  const p = new Vector3()
  const q = new Vector3()
  const r = new Vector3()
  const s = new Vector3()
  const tmp = new Vector3()
  const faceNormal = new Vector3()
  const colorBase = new Color()
  const colorTip = new Color()
  const matureNeedle = new Color(tree.parameters.leaf ?? '#30583a').lerp(new Color('#3b6843'), 0.72)
  const freshNeedle = new Color(tree.parameters.tips ?? '#8eaf5e').lerp(new Color('#b9d985'), 0.48)

  function pushVertex(point, n, shade, sourceId, sourceWind, sourceRoot, sourceLength, freshness) {
    const i = vertexCount++
    point.toArray(position, i * 3)
    n.toArray(normal, i * 3)
    const mapR = max(0.18, mapColor[0] * materialColor.r)
    const mapG = max(0.18, mapColor[1] * materialColor.g)
    const mapB = max(0.18, mapColor[2] * materialColor.b)
    color[i * 3] = min(1.7, shade.r / mapR)
    color[i * 3 + 1] = min(1.7, shade.g / mapG)
    color[i * 3 + 2] = min(1.7, shade.b / mapB)
    uv[i * 2] = WHITE_UV[0]
    uv[i * 2 + 1] = WHITE_UV[1]
    const wi = i * 4
    const offset = sourceWind ? sourceWind.array : null
    if (offset) {
      const base = sourceWind.index * 4
      const distance = point.distanceTo(sourceRoot)
      wind[wi] = Math.round(255 * clamp01(distance / max(0.02, sourceLength)))
      wind[wi + 1] = offset[base + 1]
      wind[wi + 2] = offset[base + 2]
      wind[wi + 3] = Math.max(1, Math.round(255 * sourceLength))
    }
    fresh[i] = freshness
    return i
  }

  function pushTriangle(a, b, c, sourceId, sourceWind, sourceRoot, sourceLength, shades, freshness, rounded) {
    tmp.subVectors(b, a)
    faceNormal.crossVectors(tmp, q.subVectors(c, a)).normalize()
    const first = pushVertex(
      a,
      rounded?.[0] ?? faceNormal,
      shades[0],
      sourceId,
      sourceWind,
      sourceRoot,
      sourceLength,
      freshness[0],
    )
    const second = pushVertex(
      b,
      rounded?.[1] ?? faceNormal,
      shades[1],
      sourceId,
      sourceWind,
      sourceRoot,
      sourceLength,
      freshness[1],
    )
    const third = pushVertex(
      c,
      rounded?.[2] ?? faceNormal,
      shades[2],
      sourceId,
      sourceWind,
      sourceRoot,
      sourceLength,
      freshness[2],
    )
    indices[indexCount++] = first
    indices[indexCount++] = second
    indices[indexCount++] = third
  }

  function frameAt(axis, reference, u, v) {
    u.crossVectors(axis, reference)
    if (u.lengthSq() < 1e-10) {
      tmp.set(Math.abs(axis.x) < 0.8 ? 1 : 0, 0, Math.abs(axis.x) < 0.8 ? 0 : 1)
      u.crossVectors(axis, tmp)
    }
    u.normalize()
    v.crossVectors(axis, u).normalize()
  }

  function emitStem(from, to, radius, basis, sourceId, sourceWind, sourceRoot, sourceLength, shade) {
    const axis = q.subVectors(to, from)
    const length = axis.length()
    if (length < 1e-6) return
    axis.multiplyScalar(1 / length)
    frameAt(axis, basis.dir, r, s)
    const sides = 6
    const start = [],
      end = [],
      radial = []
    for (let i = 0; i < sides; i++) {
      const a = (i * Math.PI * 2) / sides + 0.17
      radial.push(r.clone().multiplyScalar(Math.cos(a)).addScaledVector(s, Math.sin(a)))
      start.push(
        p
          .copy(from)
          .addScaledVector(r, Math.cos(a) * radius)
          .addScaledVector(s, Math.sin(a) * radius)
          .clone(),
      )
      end.push(
        p
          .copy(to)
          .addScaledVector(r, Math.cos(a) * radius * 0.82)
          .addScaledVector(s, Math.sin(a) * radius * 0.82)
          .clone(),
      )
    }
    const endShade = shade.clone().multiplyScalar(1.09)
    const noFresh = [0, 0, 0]
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      pushTriangle(
        start[i],
        start[j],
        end[j],
        sourceId,
        sourceWind,
        sourceRoot,
        sourceLength,
        [shade, shade, endShade],
        noFresh,
        [radial[i], radial[j], radial[j]],
      )
      pushTriangle(
        start[i],
        end[j],
        end[i],
        sourceId,
        sourceWind,
        sourceRoot,
        sourceLength,
        [shade, endShade, endShade],
        noFresh,
        [radial[i], radial[j], radial[i]],
      )
    }
  }

  function emitBud(center, direction, radius, basis, sourceId, sourceWind, sourceRoot, sourceLength, shade) {
    const length = max(0.0045, radius * 2.65)
    const axis = tmp.copy(direction).normalize()
    frameAt(axis, basis.side, r, s)
    const root = center.clone().addScaledVector(axis, -radius * 0.16)
    const tip = center.clone().addScaledVector(axis, length)
    const ring = []
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI * 2) / 4 + 0.27
      ring.push(
        root
          .clone()
          .addScaledVector(r, Math.cos(a) * radius)
          .addScaledVector(s, Math.sin(a) * radius),
      )
    }
    const budTip = shade.clone().lerp(new Color('#b6ce81'), 0.35)
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4
      pushTriangle(
        ring[i],
        ring[j],
        tip,
        sourceId,
        sourceWind,
        sourceRoot,
        sourceLength,
        [shade, shade, budTip],
        [0.45, 0.45, 0.9],
      )
    }
  }

  const radial = new Vector3(),
    along = new Vector3(),
    second = new Vector3(),
    wing = new Vector3()
  function emitNeedle(
    root,
    tip,
    light,
    age,
    basis,
    sourceId,
    sourceWind,
    sourceRoot,
    sourceLength,
    salt,
    needle,
    scale,
    rotation,
  ) {
    const axis = q.subVectors(tip, root)
    const length = axis.length()
    if (length < 0.001) return
    axis.multiplyScalar(1 / length)
    const reference = abs(axis.dot(basis.dir)) < 0.91 ? basis.dir : basis.side
    frameAt(axis, reference, r, s)
    const radius = 0.00091 + 0.00029 * (0.35 + light * 0.65) * (0.82 + salt * 0.36)
    const variation = 0.86 + 0.27 * clamp01(light) + (salt - 0.5) * 0.1
    colorBase.copy(matureNeedle).multiplyScalar(variation)
    colorBase.r *= 0.88 + salt * 0.14
    colorBase.g *= 0.91 + light * 0.13
    colorBase.b *= 0.94 + salt * 0.1
    colorTip.copy(colorBase).lerp(freshNeedle, 0.16 + age * 0.57)
    const tipFresh = clamp01(0.1 + age * 0.83)
    const baseFresh = tipFresh * 0.48
    // A solid tapered needle and a narrower second insertion use the
    // same four triangles as a single diamond. Share the base vertices so
    // the normals turn continuously and the exported mesh stays small.
    const extra = needle.along && needle.step > 0
    const sides = extra ? 3 : 4
    const first = vertexCount
    for (let i = 0; i < sides; i++) {
      const a = (i * 2 * Math.PI) / sides + 0.34 * salt
      radial.copy(r).multiplyScalar(Math.cos(a)).addScaledVector(s, Math.sin(a))
      p.copy(root).addScaledVector(radial, radius)
      radial.addScaledVector(axis, radius / length).normalize()
      pushVertex(p, radial, colorBase, sourceId, sourceWind, sourceRoot, sourceLength, baseFresh)
    }
    const last = pushVertex(tip, axis, colorTip, sourceId, sourceWind, sourceRoot, sourceLength, tipFresh)
    for (let i = 0; i < sides; i++) {
      indices[indexCount++] = first + i
      indices[indexCount++] = first + ((i + 1) % sides)
      indices[indexCount++] = last
    }
    if (!extra) return
    along.copy(needle.along).applyQuaternion(rotation)
    p.copy(root).addScaledVector(along, needle.step * scale)
    second.copy(axis).applyAxisAngle(along, 1.73 + 0.54 * salt)
    wing
      .crossVectors(second, along)
      .normalize()
      .applyAxisAngle(second, salt * 1.94 - 0.97)
    radial.crossVectors(wing, second).normalize()
    wing.multiplyScalar(radius * (0.78 + 0.21 * salt))
    tmp.copy(p).sub(wing)
    indices[indexCount++] = pushVertex(
      tmp,
      radial,
      colorBase,
      sourceId,
      sourceWind,
      sourceRoot,
      sourceLength,
      baseFresh,
    )
    tmp.copy(p).add(wing)
    indices[indexCount++] = pushVertex(
      tmp,
      radial,
      colorBase,
      sourceId,
      sourceWind,
      sourceRoot,
      sourceLength,
      baseFresh,
    )
    tmp.copy(p).addScaledVector(second, length * (0.8 + 0.28 * salt))
    indices[indexCount++] = pushVertex(
      tmp,
      radial,
      colorTip,
      sourceId,
      sourceWind,
      sourceRoot,
      sourceLength,
      tipFresh,
    )
    secondaryCount++
  }

  return {
    get vertexCount() {
      return vertexCount
    },
    get secondaryCount() {
      return secondaryCount
    },
    get indexCount() {
      return indexCount
    },
    get position() {
      return position.subarray(0, vertexCount * 3)
    },
    get focalPoint() {
      return focalPoint
    },
    get normal() {
      return normal.subarray(0, vertexCount * 3)
    },
    get color() {
      return color.subarray(0, vertexCount * 3)
    },
    get uv() {
      return uv.subarray(0, vertexCount * 2)
    },
    get wind() {
      return wind.subarray(0, vertexCount * 4)
    },
    get fresh() {
      return fresh.subarray(0, vertexCount)
    },
    get indices() {
      return indices.subarray(0, indexCount)
    },
    emitSource(shoot, frame, id, originalGeometry) {
      const row = id * FRAME_STRIDE
      const sourceRoot = new Vector3().fromArray(frame, row + 1)
      const rotation = new Quaternion().fromArray(frame, row + 4).normalize()
      const dir = new Vector3(0, 1, 0).applyQuaternion(rotation).normalize()
      const side = new Vector3(1, 0, 0).applyQuaternion(rotation).normalize()
      const axis = new Vector3(0, 0, 1).applyQuaternion(rotation).normalize()
      const frameLength = frame[row + 9]
      const scale = frameLength / max(1e-4, shoot.length)
      const basis = { dir, side, axis }
      const world = (point) =>
        sourceRoot
          .clone()
          .addScaledVector(dir, point.y * scale)
          .addScaledVector(side, point.x * scale)
          .addScaledVector(axis, point.z * scale)
      const attrs = originalGeometry.attributes
      const windAttr = attrs.wind
      const cardStride =
        originalGeometry.userData.bladeStride ??
        originalGeometry.attributes.position.count / tree.stats.leaves
      const windIndex = id * cardStride
      const sourceWind = windAttr ? { array: windAttr.array, index: windIndex } : null
      const seedColor = new Color().fromBufferAttribute(attrs.color, windIndex + min(1, cardStride - 1))
      const matureWood = new Color('#655037')
        .lerp(new Color('#52613a'), 0.24)
        .multiplyScalar(0.88 + 0.12 * seedColor.g)
      const budTone = new Color('#8e7042').lerp(freshNeedle, 0.22)
      const budPoints = shoot.buds.map((bud) => world(bud.b))
      for (let needleIndex = 0; needleIndex < shoot.needles.length; needleIndex++) {
        const needle = shoot.needles[needleIndex]
        const start = world(needle.a)
        const end = world(needle.b)
        end
          .sub(start)
          .multiplyScalar(shoot.needleScale / max(1e-4, scale))
          .add(start)
        let distance = Infinity
        for (const bud of budPoints) distance = min(distance, start.distanceTo(bud))
        const age = clamp01((0.045 - distance) / 0.035) * clamp01(needle.light * 1.2 + 0.26)
        emitNeedle(
          start,
          end,
          needle.light,
          age,
          basis,
          id,
          sourceWind,
          sourceRoot,
          frameLength,
          readSeededRandom(tree.parameters.seed, id, needleIndex),
          needle,
          scale,
          rotation,
        )
      }
      for (const stem of shoot.stems) {
        const start = world(stem.a)
        const end = world(stem.b)
        emitStem(start, end, stem.radius * scale, basis, id, sourceWind, sourceRoot, frameLength, matureWood)
      }
      for (const bud of shoot.buds) {
        const center = world(bud.b)
        const direction = world(bud.b.clone().add(bud.dir)).sub(center).normalize()
        // Frame a terminal spray rather than its partly bare attachment.
        const reach = Math.hypot(center.x, center.z)
        const sideView = 1 - abs(direction.x * center.x + direction.z * center.z) / Math.max(0.05, reach)
        const score =
          0.68 * reach + 0.28 * center.z + 0.18 * center.x + 0.31 * sideView - 0.19 * abs(center.y - 1.64)
        if (score > bestFocus) {
          bestFocus = score
          focalPoint = center.clone().addScaledVector(direction, -0.034)
        }
        emitBud(
          center,
          direction,
          bud.radius * scale * 0.86,
          basis,
          id,
          sourceWind,
          sourceRoot,
          frameLength,
          budTone,
        )
      }
      return this.vertexCount
    },
  }
}

function appendGeometry(sourceGeometry, emitter, selectedIds, sourceIds) {
  const sourceCount = sourceGeometry.attributes.position.count
  const totalVertices = sourceCount + emitter.vertexCount
  const geometry = new BufferGeometry()
  for (const [name, attribute] of Object.entries(sourceGeometry.attributes)) {
    const size = attribute.itemSize
    const ArrayType = attribute.array.constructor
    const values = new ArrayType(totalVertices * size)
    values.set(attribute.array)
    if (name === 'position') values.set(emitter.position, sourceCount * size)
    else if (name === 'normal') values.set(emitter.normal, sourceCount * size)
    else if (name === 'color') values.set(emitter.color, sourceCount * size)
    else if (name === 'uv') values.set(emitter.uv, sourceCount * size)
    else if (name === 'wind') values.set(emitter.wind, sourceCount * size)
    else {
      const fallback = attribute.array.subarray(0, size)
      for (let i = sourceCount; i < totalVertices; i++) values.set(fallback, i * size)
    }
    geometry.setAttribute(name, new BufferAttribute(values, size, attribute.normalized))
  }
  geometry.setAttribute('needleFresh', new BufferAttribute(new Float32Array(totalVertices), 1))
  geometry.attributes.needleFresh.array.set(emitter.fresh, sourceCount)

  const kept = []
  const index = sourceGeometry.index.array
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i],
      b = index[i + 1],
      c = index[i + 2]
    const id = sourceIds[a]
    if (selectedIds.has(id) && sourceIds[b] === id && sourceIds[c] === id) continue
    kept.push(a, b, c)
  }
  const finalIndex = new Uint32Array(kept.length + emitter.indexCount)
  finalIndex.set(kept)
  for (let i = 0; i < emitter.indexCount; i++) finalIndex[kept.length + i] = sourceCount + emitter.indices[i]
  geometry.setIndex(new BufferAttribute(finalIndex, 1))
  geometry.userData = { ...sourceGeometry.userData, needleEnhancement: true }
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  const allSources = new Uint32Array(totalVertices)
  allSources.set(sourceIds)
  let cursor = sourceCount
  for (const id of selectedIds) {
    const emitted = emitter.sourceEnds.get(id)
    allSources.fill(id, cursor, emitted)
    cursor = emitted
  }
  return { geometry, sources: allSources, trianglesRemoved: (index.length - kept.length) / 3 }
}

function installNeedleLighting(material) {
  const original = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '-spruce-needles-v1'
  material.onBeforeCompile = function (shader, renderer) {
    original.call(this, shader, renderer)
    shader.vertexShader =
      'attribute float needleFresh; varying float vNeedleFresh;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vNeedleFresh = needleFresh;',
      )
    shader.fragmentShader =
      'varying float vNeedleFresh;\n' +
      shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float spruceFresh = smoothstep(.08,.92,vNeedleFresh);
        float spruceFacing=smoothstep(.04,.61,dot(geometryNormal,geometryViewDir));
        reflectedLight.indirectSpecular*=mix(.022,.14,spruceFacing);
        reflectedLight.directSpecular*=mix(.066,.44,spruceFacing);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.143,.118,.074);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(.048,.086,.038) * spruceFresh;`,
      )
  }
  material.needsUpdate = true
}

/**
 * Replace a small, deterministic set of lower Norway spruce spray cards with
 * solid needles and fine interleaved tips. The mesh keeps one draw and accepts
 * the original source-ID array in `rig.bindLeaves(leaf, { sources })`.
 */
export function createNeedles(tree, options = {}) {
  if (tree?.recipe?.species !== 'Norway Spruce' || !tree.children?.[1]?.geometry?.leafFrames)
    throw new TypeError('Expected a native Norway spruce createTree result.')
  const sourceMesh = tree.children[1]
  const sourceGeometry = sourceMesh.geometry
  const frames = sourceGeometry.leafFrames
  const stride =
    sourceGeometry.userData.bladeStride ?? sourceGeometry.attributes.position.count / tree.stats.leaves
  if (
    !Number.isInteger(stride) ||
    stride < 3 ||
    sourceGeometry.attributes.position.count < tree.stats.leaves * stride
  )
    throw new RangeError('Norway spruce needles require the original, unreduced leaf geometry.')

  const budget = readBudget(options.budget)
  const sourceIds = stockLeafSources(tree)
  const profile = foliageProfile(tree.parameters)
  const getShoot = makeShootCache(tree, profile)
  const { candidates, heightLimit } = candidatesFor(tree, sourceGeometry, frames, stride, getShoot)
  const picked = chooseSources(candidates, frames, budget)
  const selectedIds = new Set(picked.selected.map(({ id }) => id))
  const materialColor = sourceMesh.material.color ?? new Color(0xffffff)
  const mapColor = textureLinearAt(sourceMesh.material.map, WHITE_UV[0], WHITE_UV[1])
  const emitterCapacity = picked.triangles * 3
  const emitter = makeEmitter(emitterCapacity, materialColor, mapColor, tree)
  emitter.sourceEnds = new Map()
  for (const item of picked.selected) {
    const before = emitter.indexCount
    emitter.emitSource(getShoot(item.tile), frames, item.id, sourceGeometry)
    if (emitter.indexCount - before !== item.cost * 3)
      throw new Error(`Unexpected spruce shoot geometry cost for source ${item.id}.`)
    emitter.sourceEnds.set(item.id, sourceGeometry.attributes.position.count + emitter.vertexCount)
  }

  let leaf
  let ownsGeometry = false
  let sources = sourceIds
  let stats = {
    budget,
    heightLimit,
    addedTriangles: 0,
    removedTriangles: 0,
    sources: 0,
    needles: 0,
    stems: 0,
    buds: 0,
    drawCalls: 1,
    verticesAdded: 0,
    triangles: sourceGeometry.index.count / 3,
  }
  if (picked.selected.length) {
    const merged = appendGeometry(sourceGeometry, emitter, selectedIds, sourceIds)
    leaf = copyMesh(sourceMesh, merged.geometry)
    ownsGeometry = true
    sources = merged.sources
    stats = {
      budget,
      heightLimit,
      addedTriangles: emitter.indexCount / 3,
      removedTriangles: merged.trianglesRemoved,
      sources: picked.selected.length,
      fineNeedles: emitter.secondaryCount,
      needles:
        emitter.secondaryCount +
        picked.selected.reduce((sum, item) => sum + getShoot(item.tile).needles.length, 0),
      stems: picked.selected.reduce((sum, item) => sum + getShoot(item.tile).stems.length, 0),
      buds: picked.selected.reduce((sum, item) => sum + getShoot(item.tile).buds.length, 0),
      drawCalls: 1,
      verticesAdded: emitter.vertexCount,
      triangles: merged.geometry.index.count / 3,
      sourceIds: picked.selected.map(({ id }) => id),
    }
    const map = leaf.material.map
    leaf.material.color.set(0xffffff)
    leaf.material.metalness = 0
    leaf.material.metalnessMap = null
    leaf.material.roughness = max(0.72, leaf.material.roughness)
    leaf.material.side = DoubleSide
    leaf.material.alphaToCoverage = true
    leaf.material.needsUpdate = true
    installNeedleLighting(leaf.material)
    stats.whiteTileLinear = mapColor
    stats.materialType = leaf.material.type
    stats.hasPbrMap = !!map
    stats.hasDepthPass = !!leaf.customDepthMaterial
    stats.hasDistancePass = !!leaf.customDistanceMaterial
  } else {
    leaf = copyMesh(sourceMesh)
    stats.materialType = leaf.material.type
    stats.hasDepthPass = !!leaf.customDepthMaterial
    stats.hasDistancePass = !!leaf.customDistanceMaterial
  }

  return {
    leaf,
    sources,
    focalPoint: emitter.focalPoint,
    // Omit custom samples so bindLeaves can add the stock leaf-centre samples.
    samples: undefined,
    stats,
    dispose() {
      if (ownsGeometry) leaf.geometry.dispose()
      disposeCopy(leaf)
    },
  }
}
