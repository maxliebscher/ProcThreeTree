import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import { LinearFilter, Mesh, MeshDepthMaterial, MeshDistanceMaterial, RGFormat, ShaderLib, UnsignedByteType } from 'three'
import { createSpecimen } from '../prime/create.js'
import { seatTrees } from '../world/terrain.js'
import { layoutFor, treeSpecies } from '../world/layout.js'
import { standRecipe } from '../range/specimens.js'
import { createSpecimenGround } from '../range/specimen-ground.js'

const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const blend = (a, b, t) => a + (b - a) * t

function specimen(type) {
  return createSpecimen({...standRecipe(type,'specimen'),resolution:256,barkResolution:256})
}

function choosePlant(layout, type) {
  const plants = layout.plots[type].filter((plant) => Math.hypot(plant.x, plant.z) < 20)
  assert.ok(plants.length, `No nearby ${treeSpecies[type]} plants`)
  return plants.reduce((best, plant) => {
    const grade =
      Math.abs(layout.surface(plant.x + 0.75, plant.z) - layout.surface(plant.x - 0.75, plant.z)) +
      Math.abs(layout.surface(plant.x, plant.z + 0.75) - layout.surface(plant.x, plant.z - 0.75))
    return !best || grade > best.grade ? { plant, grade } : best
  }, null).plant
}

function textureSample(shader, worldX, worldZ) {
  const uniforms = shader.uniforms
  const rect = uniforms.specimenGroundRect.value
  const tile = uniforms.specimenGroundTile.value
  const size = uniforms.specimenGroundMap.value.image
  const height = uniforms.specimenGroundHeight.value
  const qx = clamp((worldX - rect.x) / rect.z, 0, 1)
  const qz = clamp((worldZ - rect.y) / rect.w, 0, 1)
  const u = tile.x + qx * tile.z
  const v = tile.y + qz * tile.w
  const px = u * size.width - 0.5
  const py = v * size.height - 0.5
  const x0 = clamp(Math.floor(px), 0, size.width - 1)
  const y0 = clamp(Math.floor(py), 0, size.height - 1)
  const x1 = Math.min(size.width - 1, x0 + 1)
  const y1 = Math.min(size.height - 1, y0 + 1)
  const tx = clamp(px - Math.floor(px), 0, 1)
  const ty = clamp(py - Math.floor(py), 0, 1)
  const data = size.data
  const at = (x, y, channel) => data[2 * (y * size.width + x) + channel] / 255
  const channel = (i) => {
    const a = blend(at(x0, y0, i), at(x1, y0, i), tx)
    const b = blend(at(x0, y1, i), at(x1, y1, i), tx)
    return blend(a, b, ty)
  }
  const normalized = (channel(0) * 65280 + channel(1) * 255) / 65535
  return height.x + normalized * height.y
}

function fitWeight(kind, y) {
  if (kind > 0.5) return 1
  if (kind > -0.5) return 0
  const t = clamp((y - 0.38) / (1.72 - 0.38), 0, 1)
  return 1 - t * t * (3 - 2 * t)
}

function checkFiniteDifferenceNormal() {
  const n = [0.31, 0.87, -0.38]
  const length = Math.hypot(...n)
  for (let i = 0; i < 3; i++) n[i] /= length
  const helper = Math.abs(n[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0]
  let t1 = [n[1] * helper[2] - n[2] * helper[1], n[2] * helper[0] - n[0] * helper[2], n[0] * helper[1] - n[1] * helper[0]]
  const tLength = Math.hypot(...t1)
  t1 = t1.map((v) => v / tLength)
  const t2 = [
    n[1] * t1[2] - n[2] * t1[1],
    n[2] * t1[0] - n[0] * t1[2],
    n[0] * t1[1] - n[1] * t1[0],
  ]
  const dx = 0.24,
    dz = -0.17
  const adjusted = [n[0] - dx * n[1], n[1], n[2] - dz * n[1]]
  const l = Math.hypot(...adjusted)
  for (let i = 0; i < 3; i++) adjusted[i] /= l
  for (const t of [t1, t2]) {
    const deformed = [t[0], t[1] + dx * t[0] + dz * t[2], t[2]]
    assert.ok(Math.abs(adjusted.reduce((sum, v, i) => sum + v * deformed[i], 0)) < 1e-12)
  }
}

function evaluatePlant(shader, layout, mesh, binding, plant, type) {
  const geometry = mesh.geometry
  const position = geometry.attributes.position
  const fit = geometry.attributes.specimenGroundFit
  const normal = geometry.attributes.normal
  binding.set(plant)
  mesh.onBeforeRender({}, {}, {}, geometry, mesh.material, null)

  const cos = Math.cos(plant.angle)
  const sin = Math.sin(plant.angle)
  let maxError = 0
  let fitted = 0
  let slope = 0
  for (let i = 0; i < position.count; i++) {
    const kind = fit.getX(i)
    if (kind < 0.5) continue
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const worldX = plant.x + plant.w * (cos * x + sin * z)
    const worldZ = plant.z + plant.w * (cos * z - sin * x)
    const fittedHeight = textureSample(shader, worldX, worldZ)
    const exactHeight = layout.surface(worldX, worldZ)
    const localWeight = fitWeight(kind, y)
    const error = fittedHeight - exactHeight
    maxError = Math.max(maxError, Math.abs(error))
    fitted++
    if (kind > 0.5) {
      const outY = plant.y + y * plant.h + (fittedHeight - plant.y) * localWeight
      assert.ok(Math.abs(outY - (exactHeight + y * plant.h)) < 0.04)
      if (slope < 1e-8 && normal) {
        const n = Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))
        slope = n
      }
    }
  }
  assert.ok(fitted > 1000, `${treeSpecies[type]} should have many full-detail root vertices`)
  assert.ok(maxError < 0.04, `${treeSpecies[type]} atlas fit error ${maxError.toFixed(4)} m`)
  assert.ok(slope > 0.99 && slope < 1.01, 'Source normals remain finite and unit length')

  const grids = geometry.lodGrids
  const links = geometry.rigLinks
  let first = 0
  let hasRoots = false
  let trunkBottom = false
  let trunkFade = false
  for (let k = 0; k < grids.length; k += 3) {
    const rows = grids[k]
    const sides = grids[k + 1]
    const level = grids[k + 2]
    const count = (rows + 1) * (sides + 1)
    if (k && level > 0 && links[k] < 0) {
      hasRoots = true
      assert.equal(fit.getX(first), 1)
    }
    if (!k) {
      for (let i = first; i < first + count; i++) {
        const y = position.getY(i)
        if (y < 0.02) trunkBottom ||= fitWeight(fit.getX(i), y) > 0.99
        if (y > 1.9) trunkFade ||= fitWeight(fit.getX(i), y) === 0
      }
    }
    first += count
  }
  assert.ok(hasRoots, `${treeSpecies[type]} should retain marked Ultra root grids`)
  assert.ok(trunkBottom && trunkFade, 'Trunk fit must fade out above the basal stem')

  return { maxError, fitted, plantY: plant.y, groundY: layout.surface(plant.x, plant.z) }
}

checkFiniteDifferenceNormal()
const stand = treeSpecies.map((_, type) => specimen(type))
const reports = []
const hooks = []
try {
  for (const site of ['edge', 'grove', 'bank', 'walk']) {
    const layout = layoutFor(site)
    seatTrees(layout, stand)
    const ground = createSpecimenGround(layout, stand)
    assert.equal(ground.stats.trees, layout.trees.length)
    assert.equal(ground.stats.textureUpdates, 1)
    assert.ok(ground.stats.atlasWidth <= 2048 && ground.stats.atlasHeight <= 2048)
    assert.ok(ground.stats.rootVertices > 10000)

    const local = []
    const siteHooks = []
    for (let type = 0; type < stand.length; type++) {
      const source = stand[type].children[0]
      const geometry = source.geometry
      const material = source.material
      const originalCompile = material.onBeforeCompile
      const originalKey = material.customProgramCacheKey
      const marker = `// preserved pre-existing hook ${type}`
      material.onBeforeCompile = function (shader, renderer) {
        originalCompile.call(this, shader, renderer)
        shader.vertexShader += `\n${marker}`
      }
      material.customProgramCacheKey = function () {
        return `${originalKey.call(this)}-prior-ground-test`
      }
      const hook = { material, originalCompile, originalKey }
      hooks.push(hook)
      siteHooks.push(hook)
      const mesh = new Mesh(geometry, material)
      mesh.matrixAutoUpdate = false
      mesh.customDepthMaterial = new MeshDepthMaterial()
      mesh.customDistanceMaterial = new MeshDistanceMaterial()
      const binding = ground.bind(mesh)
      const plant = choosePlant(layout, type)
      const matrix = new mesh.matrix.constructor()
        .makeRotationY(plant.angle)
        .scale(new mesh.scale.constructor(plant.w, plant.h, plant.w))
        .setPosition(plant.x, plant.y, plant.z)
      mesh.matrix.copy(matrix)
      mesh.matrixWorld.copy(matrix)
      binding.set(plant)

      const standard = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: '' }
      material.onBeforeCompile(standard)
      assert.ok(standard.vertexShader.includes(marker), 'Earlier wood hook remains in the shader')
      assert.ok(standard.vertexShader.includes('specimenGroundGradient'))
      assert.ok(standard.vertexShader.includes('if (specimenGroundBlend > 0.0)'))
      assert.ok(standard.vertexShader.includes('specimenGroundLocalSlope'))
      assert.ok(standard.vertexShader.includes(') / specimenGroundYScale;'))
      assert.ok(standard.vertexShader.includes('transformed.y += specimenGroundDelta'))
      assert.ok(material.customProgramCacheKey().includes('prior-ground-test-specimen-ground-v1'))

      const depth = { uniforms: {}, vertexShader: ShaderLib.depth.vertexShader, fragmentShader: '' }
      mesh.customDepthMaterial.onBeforeCompile(depth)
      assert.ok(depth.vertexShader.includes('specimenGroundOffset'))
      assert.ok(depth.vertexShader.includes('transformed.y += specimenGroundDelta'))
      const distance = { uniforms: {}, vertexShader: ShaderLib.distance.vertexShader, fragmentShader: '' }
      mesh.customDistanceMaterial.onBeforeCompile(distance)
      assert.ok(distance.vertexShader.includes('specimenGroundOffset'))

      if (site === 'edge' && type === 0) {
        const peer = layout.plots[type].find((candidate) => candidate !== plant)
        const peerMesh = new Mesh(geometry, material)
        const peerBinding = ground.bind(peerMesh)
        peerBinding.set(peer)
        mesh.onBeforeRender({}, {}, {}, geometry, material, null)
        assert.equal(standard.uniforms.specimenGroundPlantY.value, plant.y)
        peerMesh.onBeforeRender({}, {}, {}, geometry, material, null)
        assert.equal(standard.uniforms.specimenGroundPlantY.value, peer.y)
        peerBinding.dispose()
      }

      const version = standard.uniforms.specimenGroundMap.value.version
      assert.equal(standard.uniforms.specimenGroundMap.value.format, RGFormat)
      assert.equal(standard.uniforms.specimenGroundMap.value.type, UnsignedByteType)
      assert.equal(standard.uniforms.specimenGroundMap.value.magFilter, LinearFilter)
      assert.equal(standard.uniforms.specimenGroundMap.value.minFilter, LinearFilter)
      const plants=process.argv.includes('--every')?layout.plots[type]:[plant]
      const entry={maxError:0,fitted:0,placements:0}
      for(const tree of plants){
        const index=ground.batch.index(tree)
        assert.equal(layout.trees[index],tree)
        const fit=evaluatePlant(standard,layout,mesh,binding,tree,type)
        if(fit.maxError>=entry.maxError){
           entry.maxError=fit.maxError
           entry.plantY=fit.plantY;entry.groundY=fit.groundY;entry.index=index
        }
        entry.fitted+=fit.fitted
        entry.placements++
      }
      binding.set(choosePlant(layout, type))
      assert.equal(standard.uniforms.specimenGroundMap.value.version, version, 'Plant changes do not upload the atlas')
      assert.equal(ground.stats.textureUpdates, 1)
      local.push({type,...entry})
      mesh.customDepthMaterial.dispose()
      mesh.customDistanceMaterial.dispose()
      binding.dispose()
    }

    assert.equal(ground.stats.bindings, 0)
    reports.push({ site, ...ground.stats, fits: local })
    ground.dispose()
    assert.equal(ground.stats.disposed, true)
    for (const { material, originalCompile, originalKey } of siteHooks) {
      material.onBeforeCompile = originalCompile
      material.customProgramCacheKey = originalKey
    }
  }
} finally {
  for (const { material, originalCompile, originalKey } of hooks) {
    material.onBeforeCompile = originalCompile
    material.customProgramCacheKey = originalKey
  }
  for (const tree of stand) tree.dispose()
}

if(process.argv.includes('--every'))writeFileSync('qa/terrain-fit.json',JSON.stringify(reports,null,2))
console.log(JSON.stringify(reports.map(({ site, trees, atlasWidth, atlasHeight, atlasBytes, samples, maxRootExtent, rootVertices, trunkVertices, fits }) => ({
  site,
  trees,
  atlas: `${atlasWidth}x${atlasHeight}`,
  atlasMiB: +(atlasBytes / 1024 / 1024).toFixed(2),
  samples,
  maxRootExtent: +maxRootExtent.toFixed(2),
  rootVertices,
  trunkVertices,
  fits: fits.map(({ type, maxError, fitted, plantY, groundY }) => ({
    species: treeSpecies[type],
    maxError: +maxError.toFixed(4),
    fitted,
    plantY: +plantY.toFixed(3),
    groundY: +groundY.toFixed(3),
  })),
})), null, 2))
