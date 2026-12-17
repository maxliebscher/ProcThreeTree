import {
  BufferAttribute,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  MathUtils,
  RGFormat,
  UnsignedByteType,
  Vector2,
  Vector4,
} from 'three'
import { treeSpecies } from '../world/layout.js'
import { batchedGround } from './ground-batch.js'

const resolution = 64
const fitAttribute = 'specimenGroundFit'
const stemFadeStart = 0.38
const stemFadeEnd = 1.72
const clamp = MathUtils.clamp
const smooth = MathUtils.smoothstep

function treeType(plant) {
  return Number.isInteger(plant.type) ? plant.type : treeSpecies.indexOf(plant.species)
}

function gridRecords(geometry) {
  const grids = geometry.lodGrids
  if (!grids?.length) return []
  const links = geometry.rigLinks ?? []
  const records = []
  let first = 0
  for (let k = 0; k < grids.length; k += 3) {
    const rows = grids[k]
    const sides = grids[k + 1]
    const level = grids[k + 2]
    const count = (rows + 1) * (sides + 1)
    records.push({ k, first, count, rows, sides, level, parent: links[k] ?? 0 })
    first += count
  }
  return records
}

function fitAttributeFor(geometry) {
  const previous = geometry.getAttribute(fitAttribute)
  if (previous) {
    if (previous.count !== geometry.attributes.position.count)
      throw Error('Incompatible specimen terrain vertex attribute')
    return { attribute: previous, previous, added: false }
  }

  const position = geometry.attributes.position
  if (!position) throw Error('Specimen wood is missing positions')
  const values = new Float32Array(position.count)
  const hasSurfaceRoots = Boolean(geometry.userData?.rootFocus)
  for (const grid of gridRecords(geometry)) {
    let code = 0
    if (!grid.k) code = -1
    else if (hasSurfaceRoots && grid.level > 0 && grid.parent < 0) code = 1
    if (!code) continue
    const end = Math.min(position.count, grid.first + grid.count)
    values.fill(code, grid.first, end)
  }
  const attribute = new BufferAttribute(values, 1)
  geometry.setAttribute(fitAttribute, attribute)
  return { attribute, previous: null, added: true }
}

function rootRadius(tree) {
  const geometry = tree?.children?.[0]?.geometry
  if (!geometry?.attributes?.position) return 0.7
  const position = geometry.attributes.position
  const values = position.array
  const records = gridRecords(geometry)
  let extent = 0
  for (const grid of records) {
    if (!grid.k || !geometry.userData?.rootFocus || grid.level <= 0 || grid.parent >= 0) continue
    const end = Math.min(position.count, grid.first + grid.count)
    for (let vertex = grid.first; vertex < end; vertex++) {
      const i = vertex * 3
      extent = Math.max(extent, Math.hypot(values[i], values[i + 2]))
    }
  }
  if (!(extent > 0)) extent = Math.max(0.7, geometry.userData?.rootFocus?.[3] || tree.parameters?.radius * 4 || 0)
  return extent
}

function makeAtlas(layout, stand) {
  const plants = layout.trees ?? []
  if (!plants.length) throw Error('Specimen ground requires planted trees')
  if (typeof layout.surface !== 'function') throw Error('Specimen ground requires layout.surface')

  const columns = Math.ceil(Math.sqrt(plants.length))
  const rows = Math.ceil(plants.length / columns)
  const width = columns * resolution
  const height = rows * resolution
  // RG8 is core WebGL2 and always linearly filterable. The two bytes encode
  // one normalized 16-bit height; bilinear filtering each byte separately
  // and combining them in the shader preserves interpolation precision.
  const pixels = new Uint8Array(width * height * 2)
  const metadata = new WeakMap()
  const byIndex = new Map()
  const sample = new Float32Array(resolution * resolution)
  let rootExtent = 0
  let lowest = Infinity
  let highest = -Infinity
  const radii = stand.map(rootRadius)

  plants.forEach((plant, index) => {
    const type = treeType(plant)
    const tree = stand[type]
    if (!tree) throw Error(`Missing specimen template for ${plant.species}`)
    const rootReach = radii[type] ?? rootRadius(tree)
    const half = rootReach * plant.w + Math.max(0.2, rootReach * plant.w * 0.06)
    rootExtent = Math.max(rootExtent, half)
    const span = 2 * half
    let minY = Infinity
    let maxY = -Infinity
    for (let y = 0, p = 0; y < resolution; y++) {
      const z = plant.z - half + (span * y) / (resolution - 1)
      for (let x = 0; x < resolution; x++, p++) {
        const worldX = plant.x - half + (span * x) / (resolution - 1)
        const value = layout.surface(worldX, z)
        if (!Number.isFinite(value)) throw Error('layout.surface returned a non-finite height')
        sample[p] = value
        minY = Math.min(minY, value)
        maxY = Math.max(maxY, value)
      }
    }
    const heightRange = Math.max(maxY - minY, 1e-5)
    lowest = Math.min(lowest, minY)
    highest = Math.max(highest, maxY)
    const column = index % columns
    const row = Math.floor(index / columns)
    const baseX = column * resolution
    const baseY = row * resolution
    for (let y = 0, p = 0; y < resolution; y++)
      for (let x = 0; x < resolution; x++, p++) {
        const index = ((baseY + y) * width + baseX + x) * 2
        const encoded = Math.round(clamp((sample[p] - minY) / heightRange, 0, 1) * 65535)
        pixels[index] = encoded >>> 8
        pixels[index + 1] = encoded & 255
      }

    const info = {
      plant,
      type,
      row,
      column,
      minX: plant.x - half,
      minZ: plant.z - half,
      span,
      minY,
      heightRange,
      step: span / (resolution - 1),
      tileX: (baseX + 0.5) / width,
      tileY: (baseY + 0.5) / height,
      tileWidth: (resolution - 1) / width,
      tileHeight: (resolution - 1) / height,
    }
    metadata.set(plant, info)
    const plotIndex = layout.plots?.[type]?.indexOf(plant) ?? -1
    if (plotIndex >= 0) byIndex.set(`${type}:${plotIndex}`, info)
  })

  const texture = new DataTexture(pixels, width, height, RGFormat, UnsignedByteType)
  texture.name = 'Static specimen ground heights'
  texture.wrapS = ClampToEdgeWrapping
  texture.wrapT = ClampToEdgeWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  return {
    texture,
    metadata,
    byIndex,
    pixels,
    width,
    height,
    columns,
    rows,
    rootExtent,
    lowest,
    highest,
  }
}

function installMaterial(material, texture) {
  if (!material) return null
  const oldCompile = material.onBeforeCompile
  const oldKey = material.customProgramCacheKey
  const uniforms = {
    specimenGroundMap: { value: texture },
    specimenGroundTile: { value: new Vector4() },
    specimenGroundRect: { value: new Vector4(0, 0, 1, 1) },
    specimenGroundHeight: { value: new Vector2(0, 1) },
    specimenGroundTexel: { value: new Vector2(1, 1) },
    specimenGroundAtlasTexel: { value: new Vector2(1, 1) },
    specimenGroundPlantY: { value: 0 },
    specimenGroundEnabled: { value: 0 },
  }
  const state = { material, oldCompile, oldKey, uniforms }

  const hookedKey = function () {
    return `${typeof oldKey === 'function' ? oldKey.call(this) : ''}-specimen-ground-v1`
  }
  const hookedCompile = function (shader, renderer) {
    if (typeof oldCompile === 'function') oldCompile.call(this, shader, renderer)
    if (!shader.vertexShader.includes('#include <begin_vertex>'))
      throw Error('Specimen ground requires the begin_vertex shader chunk')

    Object.assign(shader.uniforms, uniforms)
    const declarations = `
      uniform sampler2D specimenGroundMap;
      uniform vec4 specimenGroundTile;
      uniform vec4 specimenGroundRect;
      uniform vec2 specimenGroundHeight;
      uniform vec2 specimenGroundTexel;
      uniform vec2 specimenGroundAtlasTexel;
      uniform float specimenGroundPlantY;
      uniform float specimenGroundEnabled;
      attribute float ${fitAttribute};
      float specimenGroundRead(vec2 uv) {
        vec2 lo = specimenGroundTile.xy;
        vec2 hi = lo + specimenGroundTile.zw;
        vec2 encoded = texture2D(specimenGroundMap, clamp(uv, lo, hi)).rg;
        float normalizedHeight = (encoded.r * 65280.0 + encoded.g * 255.0) / 65535.0;
        return specimenGroundHeight.x + normalizedHeight * specimenGroundHeight.y;
      }
      void specimenGroundOffset(vec3 p, out float delta, out float blend, out float fadeSlope, out vec2 uv) {
        delta = 0.0;
        blend = 0.0;
        fadeSlope = 0.0;
        uv = specimenGroundTile.xy;
        if (specimenGroundEnabled > 0.5 && abs(${fitAttribute}) > 0.5) {
          vec3 world = (modelMatrix * vec4(p, 1.0)).xyz;
          vec2 q = clamp((world.xz - specimenGroundRect.xy) / specimenGroundRect.zw, 0.0, 1.0);
          uv += q * specimenGroundTile.zw;
          delta = specimenGroundRead(uv) - specimenGroundPlantY;
          if (${fitAttribute} > 0.5) blend = 1.0;
          else {
            float t = clamp((p.y - ${stemFadeStart.toFixed(2)}) / ${(stemFadeEnd - stemFadeStart).toFixed(2)}, 0.0, 1.0);
            blend = 1.0 - t * t * (3.0 - 2.0 * t);
            fadeSlope = (t > 0.0 && t < 1.0) ? -6.0 * t * (1.0 - t) / ${(stemFadeEnd - stemFadeStart).toFixed(2)} : 0.0;
          }
          blend *= specimenGroundEnabled;
          fadeSlope *= specimenGroundEnabled;
        }
      }
      vec2 specimenGroundGradient(vec2 uv) {
        float left = specimenGroundRead(uv - vec2(specimenGroundAtlasTexel.x, 0.0));
        float right = specimenGroundRead(uv + vec2(specimenGroundAtlasTexel.x, 0.0));
        float back = specimenGroundRead(uv - vec2(0.0, specimenGroundAtlasTexel.y));
        float front = specimenGroundRead(uv + vec2(0.0, specimenGroundAtlasTexel.y));
        return vec2((right - left) / (2.0 * specimenGroundTexel.x), (front - back) / (2.0 * specimenGroundTexel.y));
      }
    `
    let vertex = declarations + shader.vertexShader
    if (vertex.includes('#include <defaultnormal_vertex>')) {
      vertex = vertex.replace(
        '#include <defaultnormal_vertex>',
        `
          float specimenGroundDelta;
          float specimenGroundBlend;
          float specimenGroundFadeSlope;
          vec2 specimenGroundUv;
          float specimenGroundYScale = max(0.0001, modelMatrix[1].y);
          specimenGroundOffset(position, specimenGroundDelta, specimenGroundBlend, specimenGroundFadeSlope, specimenGroundUv);
          vec2 specimenGroundWorldSlope = vec2(0.0);
          if (specimenGroundBlend > 0.0) specimenGroundWorldSlope = specimenGroundGradient(specimenGroundUv);
          vec2 specimenGroundLocalSlope = vec2(
            dot(specimenGroundWorldSlope, vec2(modelMatrix[0].x, modelMatrix[0].z)),
            dot(specimenGroundWorldSlope, vec2(modelMatrix[2].x, modelMatrix[2].z))
          ) / specimenGroundYScale;
          float specimenGroundNormalY = max(0.2, 1.0 + specimenGroundDelta * specimenGroundFadeSlope / specimenGroundYScale);
          objectNormal.x -= specimenGroundLocalSlope.x * specimenGroundBlend * objectNormal.y / specimenGroundNormalY;
          objectNormal.z -= specimenGroundLocalSlope.y * specimenGroundBlend * objectNormal.y / specimenGroundNormalY;
          objectNormal.y /= specimenGroundNormalY;
          #include <defaultnormal_vertex>` ,
      )
      vertex = vertex.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.y += specimenGroundDelta * specimenGroundBlend / specimenGroundYScale;',
      )
    } else {
      vertex = vertex.replace(
        '#include <begin_vertex>',
        `float specimenGroundDelta; float specimenGroundBlend; float specimenGroundFadeSlope; vec2 specimenGroundUv;
         float specimenGroundYScale = max(0.0001, modelMatrix[1].y);
         specimenGroundOffset(position, specimenGroundDelta, specimenGroundBlend, specimenGroundFadeSlope, specimenGroundUv);
         #include <begin_vertex>
         transformed.y += specimenGroundDelta * specimenGroundBlend / specimenGroundYScale;`,
      )
    }
    shader.vertexShader = vertex
  }
  material.customProgramCacheKey = hookedKey
  material.onBeforeCompile = hookedCompile
  state.hookedKey = hookedKey
  state.hookedCompile = hookedCompile
  return state
}

function setUniforms(state, info, atlas) {
  const u = state.uniforms
  if (!info) {
    u.specimenGroundEnabled.value = 0
    return
  }
  u.specimenGroundTile.value.set(info.tileX, info.tileY, info.tileWidth, info.tileHeight)
  u.specimenGroundRect.value.set(info.minX, info.minZ, info.span, info.span)
  u.specimenGroundHeight.value.set(info.minY, info.heightRange)
  u.specimenGroundTexel.value.set(info.step, info.step)
  u.specimenGroundAtlasTexel.value.set(1 / atlas.width, 1 / atlas.height)
  u.specimenGroundPlantY.value = info.plant.y
  u.specimenGroundEnabled.value = 1
}

/**
 * Precompute a static height atlas for planted trees and bind its shader fit
 * to resident full wood meshes. set() only changes uniforms; it never rebuilds
 * geometry or uploads texture data.
 */
export function createSpecimenGround(layout, stand) {
  if (!Array.isArray(stand) || !stand.length) throw Error('Specimen ground requires stand templates')
  const atlas = makeAtlas(layout, stand)
  const batch = batchedGround(layout.trees, atlas, resolution, stemFadeStart, stemFadeEnd)
  const geometryStates = new Map()
  const materialStates = new Map()
  const materialStateList = []
  const bindings = new Set()
  let disposed = false

  const stats = {
    trees: layout.trees.length,
    resolution,
    atlasWidth: atlas.width,
    atlasHeight: atlas.height,
    atlasBytes: atlas.pixels.byteLength,
    samples: layout.trees.length * resolution * resolution,
    maxRootExtent: atlas.rootExtent,
    groundMin: atlas.lowest,
    groundMax: atlas.highest,
    templateGeometries: 0,
    rootVertices: 0,
    trunkVertices: 0,
    textureUpdates: 1,
    uniformSets: 0,
    bindings: 0,
    disposed: false,
  }

  function prepareGeometry(geometry) {
    if (geometryStates.has(geometry)) return geometryStates.get(geometry)
    const state = fitAttributeFor(geometry)
    geometryStates.set(geometry, state)
    if (state.added) {
      stats.templateGeometries++
      const values = state.attribute.array
      for (let i = 0; i < values.length; i++) {
        if (values[i] > 0.5) stats.rootVertices++
        else if (values[i] < -0.5) stats.trunkVertices++
      }
    }
    return state
  }

  for (const tree of stand.slice(0,treeSpecies.length)) {
    const geometry = tree?.children?.[0]?.geometry
    if (geometry) prepareGeometry(geometry)
  }

  function resolvePlant(plant) {
    if (!plant) return null
    let info = atlas.metadata.get(plant)
    if (info) return info
    const type = treeType(plant)
    const index = Number.isInteger(plant.index) ? plant.index : layout.plots?.[type]?.indexOf(plant)
    if (index >= 0) info = atlas.byIndex.get(`${type}:${index}`)
    if (!info) throw Error('Plant is not part of this specimen ground layout')
    return info
  }

  function bind(mesh) {
    if (disposed) throw Error('Specimen ground has been disposed')
    if (!mesh?.isMesh || !mesh.geometry) throw TypeError('bind expects a Three.js mesh')
    if (mesh.userData?.specimenGroundBinding) throw Error('Mesh already has a specimen ground binding')
    prepareGeometry(mesh.geometry)
    const materials = [mesh.material, mesh.customDepthMaterial, mesh.customDistanceMaterial]
      .flatMap((material) => (Array.isArray(material) ? material : [material]))
      .filter(Boolean)
    const states = []
    for (const material of materials) {
      let state = materialStates.get(material)
      if (!state) {
        state = installMaterial(material, atlas.texture)
        if (state) {
          materialStates.set(material, state)
          materialStateList.push(state)
        }
      }
      if (state && !states.includes(state)) states.push(state)
    }
    const previousBeforeRender = mesh.onBeforeRender
    let info = null
    let bindingDisposed = false
    function update() {
      for (const state of states) setUniforms(state, info, atlas)
      stats.uniformSets++
    }
    mesh.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
      if (typeof previousBeforeRender === 'function')
        previousBeforeRender.call(this, renderer, scene, camera, geometry, material, group)
      update()
    }
    const binding = {
      set(plant) {
        if (disposed || bindingDisposed) throw Error('Specimen ground binding has been disposed')
        info = resolvePlant(plant)
        update()
        return binding
      },
      dispose() {
        if (bindingDisposed) return
        bindingDisposed = true
        if (mesh.onBeforeRender !== previousBeforeRender && mesh.onBeforeRender) {
          // Keep a hook installed by a later caller and remove only ours.
          if (mesh.onBeforeRender._specimenGroundUpdate === update) mesh.onBeforeRender = previousBeforeRender
        }
        if (mesh.userData?.specimenGroundBinding === binding) delete mesh.userData.specimenGroundBinding
        bindings.delete(binding)
        stats.bindings = bindings.size
        info = null
        update()
      },
    }
    mesh.onBeforeRender._specimenGroundUpdate = update
    mesh.userData ??= {}
    mesh.userData.specimenGroundBinding = binding
    bindings.add(binding)
    stats.bindings = bindings.size
    return binding
  }

  return {
    bind,
    batch,
    stats,
    dispose() {
      if (disposed) return
      disposed = true
      for (const binding of [...bindings]) binding.dispose()
      for (const state of materialStateList) {
        if (state.material.onBeforeCompile === state.hookedCompile) state.material.onBeforeCompile = state.oldCompile
        if (state.material.customProgramCacheKey === state.hookedKey)
          state.material.customProgramCacheKey = state.oldKey
      }
      for (const [geometry, state] of geometryStates) {
        if (!state.added) continue
        if (state.previous) geometry.setAttribute(fitAttribute, state.previous)
        else geometry.deleteAttribute(fitAttribute)
      }
      batch.dispose()
      atlas.texture.dispose()
      stats.disposed = true
    },
  }
}
