import * as T from 'three'
import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js'
import { copyMesh, disposeCopy } from '../near/index.js'
import { createMeshLOD } from '../src/lod.js'
import { createTreeColliders } from '../src/colliders.js'
import { seatSprays } from './sprays.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

export const creditText =
  'Tree Lab by Blendi (@blendi) · https://patch.gg/blendi/tree-lab · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/ · Maple artwork was repacked and recoloured, with derived relief and thickness. Original code is MIT. Third-party scans retain CC0.'
export function specimenName(input) {
  return input.species.replaceAll(' ', '') + '-' + input.seed + '-' + input.heartwood.grade
}
export function recipeJSON(input) {
  return JSON.stringify(
    { format: 'heartwood/1', units: 'metres', recipe: input, credits: creditText },
    null,
    2,
  )
}
export function saveLocal(blob, name) {
  const u = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.download = name
  link.href = u
  link.click()
  setTimeout(() => URL.revokeObjectURL(u), 60000)
}

const byte = (x) => Math.round(T.MathUtils.clamp(x * 255, 0, 255))
function portable(mesh, src, wood, c) {
  const a = mesh.geometry.attributes
  const p = a.position
  const g = new T.BufferGeometry()
  const n = new T.Vector3(),
    v = new T.Vector3()
  const normals = new Float32Array(p.count * 3)
  const spruce = !wood && c.grade === 'ultra' && c.species === 'Norway Spruce'
  const uv = new Float32Array(p.count * 2),
    colors = new Uint8Array(p.count * 4)
  for (let i = 0; i < p.count; i++) {
    n.fromBufferAttribute(a.normal, i).normalize()
    if (!n.lengthSq()) n.set(0, 1, 0)
    n.toArray(normals, 3 * i)
    uv[i * 2] = a.uv.getX(i)
    uv[i * 2 + 1] = a.uv.getY(i)
    // Only solid parts use the white quadrant of the spruce atlas.
    // Contract their UVs into the central patch retained by smallMaps.
    if (spruce && uv[i * 2] > 0.5 && uv[i * 2 + 1] > 0.5) {
      uv[i * 2] = 0.75 + 0.14 * (uv[i * 2] - 0.75)
      uv[i * 2 + 1] = 0.75 + 0.14 * (uv[i * 2 + 1] - 0.75)
    }
    v.fromBufferAttribute(a.color, i)
    if (wood && a.heart) {
      // A low-frequency stain survives without the live lichen shaders.
      const wet = c.moisture ?? 0.53
      const shade = a.heart.getZ(i)
      const foot = 1 - T.MathUtils.smoothstep(p.getY(i), 0.01, 1.3)
      const weight = T.MathUtils.clamp(wet * (0.74 * foot + 0.4 * Math.max(n.y, 0)) * shade, 0, 0.7)
      v.x *= 1 - weight * 0.51
      v.y *= 1 + weight * 0.18
      v.z *= 1 - weight * 0.53
    }
    if (!wood && a.oakLight && a.oakLight.getY(i) > 0.05) {
      const light = Math.sqrt(a.oakLight.getX(i))
      v.multiplyScalar(0.899 + 0.32 * light)
      if (c.species === 'Japanese Maple') v.y *= 1.127
    }
    for (let k = 0; k < 3; k++) colors[4 * i + k] = byte(v.getComponent(k))
    colors[4 * i + 3] = 255
  }
  g.setIndex(mesh.geometry.index.clone())
  g.setAttribute('position', p.clone())
  g.setAttribute('normal', new T.BufferAttribute(normals, 3))
  g.setAttribute('uv', new T.BufferAttribute(uv, 2))
  g.setAttribute('color', new T.BufferAttribute(colors, 4, true))
  // Three's exporter writes the four packed bytes as the application
  // attribute _WIND. Readers without a wind adapter render the rest pose.
  if (!wood && a.wind) g.setAttribute('wind', a.wind.clone())
  g.computeTangents()
  const tangents = g.attributes.tangent
  for (let i = 0; i < tangents.count; i++) {
    n.fromBufferAttribute(g.attributes.normal, i)
    v.fromBufferAttribute(tangents, i)
    v.addScaledVector(n, -n.dot(v))
    if (!(v.lengthSq() > 0.0001)) {
      if (Math.abs(n.y) < 0.96) v.set(-n.z, 0, n.x)
      else v.set(n.y, -n.x, 0)
    }
    v.normalize()
    tangents.setXYZW(i, v.x, v.y, v.z, tangents.getW(i) < 0 ? -1 : 1)
  }
  const Surface = wood ? T.MeshStandardMaterial : T.MeshPhysicalMaterial
  const m = new Surface({
    name: wood ? 'Bark and wood' : 'Foliage',
    side: T.DoubleSide,
    vertexColors: true,
    color: src.color,
    alphaTest: wood ? 0 : 0.43,
    metalness: 0,
    roughness: src.roughness,
    normalScale: src.normalScale,
    map: src.map,
    normalMap: src.normalMap,
    aoMap: src.aoMap,
    roughnessMap: src.roughnessMap,
    metalnessMap: src.roughnessMap,
  })
  if (!wood) {
    // Guard the thin leaf edges at grazing angles in ordinary glTF viewers.
    // These are optional Khronos material extensions. The base material
    // remains metallic-roughness for readers without physical extensions.
    m.ior = 1.38
    m.specularIntensity = 0.185
    m.specularColor.set(0xddedb1)
  }
  const object = new T.Mesh(g, m)
  object.name = m.name
  return object
}
// Plain glTF readers regenerate mipmaps from the first image. They do
// not carry the viewer's per-cell coverage correction. Keep the masked
// silhouettes continuous as small shoots become wider clusters. These
// cutoff values are specific to the five atlases and the four kit levels.
// Check the adjacent levels under both lighting setups in test/levels.mjs.
const leafCutoff = {
  'Japanese Maple': [0.22, 0.235, 0.245, 0.19],
  'English Oak': [0.37, 0.37, 0.38, 0.33],
  'European Beech': [0.35, 0.4, 0.4, 0.32],
  'Silver Birch': [0.3, 0.31, 0.32, 0.26],
  'Norway Spruce': [0.36, 0.37, 0.4, 0.29],
}
function matchCrown(material, input, level) {
  const cutoff = leafCutoff[input.species]
  if (!cutoff || input.heartwood.grade !== 'ultra') return
  material.alphaTest = cutoff[level]
  // Reduce the excess light when inner leaves and their shadows disappear.
  const gain =
    input.species === 'Norway Spruce'
      ? [1, 1, 0.9, 0.9]
      : input.species === 'Japanese Maple'
        ? [1, 0.74, 0.625, 0.6]
        : [1, 0.79, 0.69, 0.66]
  material.color.multiplyScalar(gain[level])
}

export async function exportTree(model, withLeaves = true, level = 0) {
  const root = new T.Group()
  const { input, wood, leaf, barkMat } = model
  root.name = specimenName(input)
  root.add(portable(wood, barkMat, true, input.heartwood))
  if (withLeaves) {
    const crown = portable(leaf, leaf.material, false, { ...input.heartwood, species: input.species })
    matchCrown(crown.material, input, level)
    root.add(crown)
  }
  const temporary = []
  for (const item of root.children) smallMaps(item.material, level, temporary, input)
  const extra = {
    ...JSON.parse(recipeJSON(input)),
    level,
    pose: 'rest',
    foliage: withLeaves,
    triangles: root.children.reduce((s, m) => s + m.geometry.index.count / 3, 0),
  }
  if (input.species !== 'Japanese Maple' || !withLeaves || input.heartwood.grade === 'native')
    extra.credits =
      'ProcThreeTree by SamG-Coder and contributors. Fork shaping adapted from Tree Lab by Blendi (@blendi). CC0 source scans from Poly Haven.'
  root.userData = extra
  const exporter = new GLTFExporter()
  exporter.register((writer) => ({
    afterParse() {
      writer.json.asset.copyright = extra.credits
    },
  }))
  try {
    const bytes = await exporter.parseAsync(root, { binary: true, onlyVisible: false })
    return new Blob([bytes], { type: 'model/gltf-binary' })
  } finally {
    for (const item of root.children) {
      item.geometry.dispose()
      item.material.dispose()
    }
    for (const t of temporary) t.dispose()
  }
}

// For a game engine, ship the full tree and three independent fallback
// meshes at the very same origin. Collision stays tied to the full tree.
function smallMaps(material, level, temporary, input) {
  const { species } = input
  const limit = [2048, 1024, 512, 256][level]
  const reduced = new Map()
  for (const key of ['map', 'normalMap', 'aoMap', 'roughnessMap', 'metalnessMap']) {
    const t = material[key]
    if (!t) continue
    if (reduced.has(t)) {
      material[key] = reduced.get(t)
      continue
    }
    const src = t.image.data,
      w = t.image.width
    const n = Math.min(w, limit),
      binary = new Uint8Array(4 * n * n)
    const mip = t.mipmaps?.find((level) => level.width === n)?.data
    if (w === n) binary.set(src)
    else if (mip) binary.set(mip)
    else
      for (let y = 0; y < n; y++) {
        const lo = Math.floor((y * w) / n),
          hi = Math.floor(((y + 1) * w) / n)
        for (let x = 0; x < n; x++) {
          const left = Math.floor((x * w) / n),
            right = Math.floor(((x + 1) * w) / n)
          let r = 0,
            g = 0,
            b = 0,
            a = 0
          for (let v = lo; v < hi; v++)
            for (let u = left; u < right; u++) {
              const i = 4 * (u + v * w)
              r += src[i]
              g += src[i + 1]
              b += src[i + 2]
              a += src[i + 3]
            }
          const total = (hi - lo) * (right - left),
            j = 4 * (y * n + x)
          binary[j] = Math.round(r / total)
          binary[j + 1] = Math.round(g / total)
          binary[j + 2] = Math.round(b / total)
          binary[j + 3] = Math.round(a / total)
        }
      }
    if (key !== 'map') {
      // Height and transmission live in alpha only in the live shader.
      // Keep RGB intact through premultiplying image decoders.
      for (let i = 0; i < binary.length; i += 4) {
        binary[i + 3] = 255
        if (key === 'normalMap') {
          const x = binary[i] - 127.5,
            y = binary[i + 1] - 127.5,
            z = binary[i + 2] - 127.5
          const unit = 127.5 / Math.max(1, Math.sqrt(x * x + y * y + z * z))
          binary[i] = Math.round(127.5 + unit * x)
          binary[i + 1] = Math.round(127.5 + unit * y)
          binary[i + 2] = Math.round(127.5 + unit * z)
        } else if (material.alphaTest) {
          binary[i + 1] = Math.max(144, binary[i + 1])
          binary[i + 2] = 0
        }
      }
    } else if (material.alphaTest) {
      // A modest diffuse lift stands in for missing backlighting. No
      // emissive term, so a dark woodland still gives dark foliage.
      const maple = species === 'Japanese Maple',
        spruce = species === 'Norway Spruce'
      const red = maple ? 1.186 : spruce ? 1.424 : 1.324
      const green = maple ? 1.364 : spruce ? 1.34 : 1.303
      const blue = maple ? 1.18 : spruce ? 1.19 : 1.213
      for (let i = 0; i < binary.length; i += 4) {
        binary[i] = Math.min(255, binary[i] * red)
        binary[i + 1] = Math.min(255, binary[i + 1] * green)
        binary[i + 2] = Math.min(255, binary[i + 2] * blue)
      }
      // A full white cell bleeds into neighbouring sprays at the bottom
      // of the mip chain. Retain its alpha coverage and tint the padding
      // green. Only the full resolution mesh has vertex-coloured solids.
      if (spruce && input.heartwood.grade === 'ultra') {
        for (let y = n / 2; y < n; y++)
          for (let x = n / 2; x < n; x++) {
            if (!level && Math.max(Math.abs(x / n - 0.75), Math.abs(y / n - 0.75)) < 0.07) continue
            const i = 4 * (y * n + x)
            binary[i] = 115
            binary[i + 1] = 148
            binary[i + 2] = 95
          }
      }
    }
    const scaled = new T.DataTexture(binary, n, n)
    scaled.name = t.name
    scaled.wrapS = t.wrapS
    scaled.wrapT = t.wrapT
    scaled.colorSpace = t.colorSpace
    scaled.minFilter = T.LinearMipmapLinearFilter
    scaled.magFilter = T.LinearFilter
    scaled.generateMipmaps = true
    scaled.needsUpdate = true
    temporary.push(scaled)
    reduced.set(t, scaled)
    material[key] = scaled
  }
}
function simplified(model, factor) {
  const group = createMeshLOD(model.tree, factor)
  const source = group.children[1]
  const leaf = copyMesh(source)
  group.remove(source)
  group.add(leaf)
  try {
    if (model.input.species === 'Norway Spruce') seatSprays(leaf.geometry)
    model.crown.prepare?.(group, { near: model.crown.group })
    return {
      wood: group.children[0],
      leaf,
      barkMat: model.barkMat,
      input: model.input,
      dispose() {
        disposeCopy(leaf)
        group.dispose()
      },
    }
  } catch (error) {
    disposeCopy(leaf)
    group.dispose()
    throw error
  }
}
export async function exportKit(model, withLeaves, progress = () => {}) {
  const files = {},
    levels = [],
    name = specimenName(model.input)
  const factors = [1, 0.177, 0.045, 0.009]
  const [notices, wind] = await Promise.all([fetch('credits.txt'), fetch('tree-wind.js')])
  if (!wind.ok) throw Error('Missing wind adapter')
  files['tree-wind.js'] = strToU8(await wind.text())
  if (!notices.ok) throw Error('Missing credit notices')
  files['Credits.txt'] = strToU8(await notices.text())
  const collision = createTreeColliders(model.tree, 'branches')
  files['Collision.json'] = strToU8(JSON.stringify(collision, null, 2))
  files['Recipe.json'] = strToU8(recipeJSON(model.input))
  for (const [level, factor] of factors.entries()) {
    progress('Preparing level ' + (level + 1) + ' of ' + factors.length + '…')
    await new Promise((resolve) => requestAnimationFrame(resolve))
    const part = level ? simplified(model, factor) : model
    try {
      const file = name + '-LOD' + level + '.glb'
      const glb = await exportTree(part, withLeaves, level)
      const tris = part.wood.geometry.index.count / 3 + (withLeaves ? part.leaf.geometry.index.count / 3 : 0)
      levels.push({ file, level, triangles: tris, bytes: glb.size })
      files[file] = new Uint8Array(await glb.arrayBuffer())
    } finally {
      if (level) part.dispose()
    }
  }
  files['Levels.json'] = strToU8(
    JSON.stringify(
      {
        species: model.input.species,
        seed: model.input.seed,
        units: 'metres',
        up: 'Y',
        pose: 'rest',
        foliage: withLeaves,
        levels,
      },
      null,
      2,
    ),
  )
  files['README.txt'] = strToU8(
    [
      'Heartwood  /  ' + model.input.species + '  /  Seed ' + model.input.seed,
      '',
      'Place all four meshes at one origin. Draw one level at a time.',
      'LOD0 is the full tree. LOD1, LOD2 and LOD3 are progressively lighter.',
      'Pick switch distances for your camera and your frame budget.',
      'Keep the exported alpha cutoff for each level when importing masked foliage.',
      'A single cutoff for every atlas can thin out distant crowns.',
      'All files use metres and local Y up. Textures are embedded in each GLB.',
      'Collision.json contains rest-pose capsules. Endpoints are hemisphere centres.',
      'Keep that collision set active through all level changes.',
      'Recipe.json replays the tree in the Heartwood viewer. Levels.json lists triangle counts.',
      'Meshes use metallic-roughness materials with optional IOR and specular extensions.',
      'The GLBs open at rest. The interaction rig belongs to the viewer.',
      'Optional Three.js WebGL wind uses the _WIND attribute on foliage.',
      'With Three.js available to your ES module loader, import attachTreeWind',
      'from ./tree-wind.js. After loading a GLB, call',
      'const wind = attachTreeWind(gltf.scene)',
      'wind.update(elapsedSeconds, 0.4) before each frame, then wind.dispose() on removal.',
      'See Credits.txt for source, licence and attribution details.',
    ].join('\n'),
  )
  return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' })
}
