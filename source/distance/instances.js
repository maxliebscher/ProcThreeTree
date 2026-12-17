import {
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Sphere,
  Vector3,
} from 'three'
import { reduce, linkLevels } from './geometry.js'
import { bindLevel, ownMaterials, freeMaterials } from './shaders.js'
import { hardLevel, spatialLevel, validateThresholds } from './selection.js'
import { balanceCoverage } from './coverage.js'
import { attachSprays } from './support.js'
import { followGap } from '../range/light-gaps.js'
import { batchFade } from '../range/blend.js'

const forestFactors = [0.055, 0.019, 0.003]
const forestThresholds = [0.64, 0.27]

function prepareBatch(level, count, tint, castShadow, morph, swapping, bending, terrain) {
  const { model } = level
  const parts = new Group()
  const channels=bending?4:swapping?2:1
  const amount = new InstancedBufferAttribute(new Float32Array(count*channels), channels)
  amount.setUsage(DynamicDrawUsage)
  for (const source of model.children) {
    const mesh = new InstancedMesh(source.geometry, source.material, count)
    if(swapping)mesh.geometry.setAttribute('standLevel',amount)
    else if (morph) mesh.geometry.setAttribute('lodAmount', amount)
    ownMaterials(mesh, source)
    mesh.name = source.name
    mesh.castShadow = castShadow
    mesh.receiveShadow = source.receiveShadow
    // Visible instances are culled individually. A requested shadow pass
    // must keep potential off-screen casters, including in the sun's view.
    mesh.frustumCulled = false
    mesh.count = 0
    if (parts.children.length) {
      mesh.instanceMatrix = parts.children[0].instanceMatrix
      mesh.instanceColor = parts.children[0].instanceColor
    } else {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      if (tint) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(count * 3), 3)
      mesh.instanceColor?.setUsage(DynamicDrawUsage)
    }
    parts.add(mesh)
  }
  bindLevel(parts, { morph, gate: false, instanced: true })
  if(swapping)for(const mesh of parts.children){
    batchFade(mesh,morph,!!terrain)
    if(bending)followGap(mesh.material,model.recipe.height,'batch')
    if(terrain && mesh===parts.children[0])terrain.bind(mesh.material)
  }
  return {
    parts,
    amount,
    morph,
    count: 0,
    ids: new Int32Array(count).fill(-1),
    layoutChanged: false,
    amountChanged: false,
  }
}

/**
 * Rigid local planting transforms are baked once. Each instance occupies one
 * level only, including mid-transition. Both draws share the instance stream.
 */
export function createDistanceBatch(
  tree,
  {
    matrices,
    colors,
    enabled = true,
    thresholds = forestThresholds,
    castShadow = false,
    factors = forestFactors,
    coverage = true,
    support = false,
    weights = null,
    gaps = null,
    terrain = null,
  } = {},
) {
  validateThresholds(thresholds, 2)
  if(gaps && (!weights || gaps.length!==matrices.length))throw Error('Expected one light gap per fading tree')
  if (!Array.isArray(matrices) || matrices.some((m) => !m?.isMatrix4)) throw TypeError('Expected Matrix4[]')
  if (colors && (colors.length !== matrices.length || colors.some((c) => !c?.isColor)))
    throw TypeError('Expected one Color per tree')
  if (
    !Array.isArray(factors) ||
    factors.length !== 3 ||
    factors.some((f, i) => !Number.isFinite(f) || f < 0.001 || f > 0.3 || (i && f >= factors[i - 1]))
  ) {
    throw RangeError('Expected three descending mesh factors from 0.3 to 0.001')
  }
  const count = matrices.length
  const group = new Group()
  const levels = reduce(tree, factors, false, support && !!tree.children[0].geometry.attributes.heart)
  if (support) attachSprays(tree, levels)
  const apply = coverage ? balanceCoverage(tree, levels) : null
  for (let i = 0; i < levels.length - 1; i++) linkLevels(levels[i], levels[i + 1])
  apply?.(enabled)
  const batches = levels.map((level, i) => prepareBatch(level, count, Boolean(colors), castShadow, i < 2, !!weights, !!gaps, terrain))
  for (const batch of batches) group.add(batch.parts)
  const frustum = new Frustum(),
    vp = new Matrix4(),
    sphere = new Sphere()
  const center = tree.bounds.getCenter(new Vector3())
  const height = tree.bounds.max.y - tree.bounds.min.y
  const radius = tree.bounds.getBoundingSphere(new Sphere()).radius + Math.max(0.45, height * 0.09)
  const locations = matrices.map((matrix) => {
    const m = matrix.elements
    return {
      center: center.clone().applyMatrix4(matrix),
      height: height * Math.hypot(m[4], m[5], m[6]),
      radius: radius * matrix.getMaxScaleOnAxis(),
      previous: 0,
    }
  })
  const eye = new Vector3()
  const status = {
    enabled,
    animating: false,
    visibleCount: 0,
    culled: 0,
    transitions: 0,
    counts: [0, 0, 0],
    triangles: 0,
    calls: 0,
  }
  let foliage = true

  function update(camera) {
    camera.updateWorldMatrix(true, false)
    group.updateWorldMatrix(true, false)
    eye.setFromMatrixPosition(camera.matrixWorld)
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    frustum.setFromProjectionMatrix(vp, camera.coordinateSystem, camera.reversedDepth)
    const m = group.matrixWorld.elements
    const px = 0.5 * Math.abs(camera.projectionMatrix.elements[5]) * Math.hypot(m[4], m[5], m[6])
    const scale = group.matrixWorld.getMaxScaleOnAxis()
    status.visibleCount = status.triangles = status.calls = status.transitions = 0
    for (const b of batches) {
      b.count = 0
      b.layoutChanged = b.amountChanged = false
    }
    for (let i = 0; i < count; i++) {
      const share=weights ? weights[i] : 0
      if(share>=1)continue
      const location = locations[i]
      sphere.center.copy(location.center).applyMatrix4(group.matrixWorld)
      sphere.radius = scale * location.radius
      if (!castShadow && !frustum.intersectsSphere(sphere)) continue
      const distance = camera.isOrthographicCamera ? 1 : Math.max(0.0001, sphere.center.distanceTo(eye))
      const size = (location.height * px) / distance
      const phase = status.enabled
        ? spatialLevel(size, thresholds)
        : hardLevel(size, thresholds, location.previous)
      const level = Math.floor(phase)
      const b = batches[level],
        slot = b.count++
      location.previous = Math.round(phase)
      if (b.ids[slot] !== i) {
        b.ids[slot] = i
        b.parts.children[0].setMatrixAt(slot, matrices[i])
        if (colors) b.parts.children[0].setColorAt(slot, colors[i])
        if(gaps){
          b.amount.setZ(slot,gaps[i].x)
          b.amount.setW(slot,gaps[i].y)
          b.amountChanged=true
        }
        b.layoutChanged = true
      }
      const key=slot*b.amount.itemSize
      const packed=terrain?2*terrain.indices[i]+Math.round(share*16384)/16384:share
      if(weights && b.amount.array[key+1]!==packed){
        b.amount.array[key+1]=packed
        b.amountChanged=true
      }
      if (b.morph) {
        const weight = Math.fround(phase - level)
        if (b.amount.array[key] !== weight) {
          b.amount.array[key] = weight
          b.amountChanged = true
        }
        if (weight > 0) status.transitions++
      }
      status.visibleCount++
    }
    status.culled = count - status.visibleCount
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i]
      status.counts[i] = b.count
      b.parts.visible = b.count !== 0
      if (b.layoutChanged) {
        const mesh = b.parts.children[0]
        mesh.instanceMatrix.needsUpdate = true
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      }
      if (b.amountChanged) b.amount.needsUpdate = true
      for (let j = 0; j < b.parts.children.length; j++) {
        const mesh = b.parts.children[j]
        mesh.count = b.count
        mesh.visible = b.count > 0 && (j !== 1 || foliage) && mesh.geometry.index.count > 0
        if (mesh.visible && mesh.material.visible) {
          status.triangles += (mesh.geometry.index.count / 3) * b.count
          status.calls++
        }
      }
    }
    return status
  }

  function dispose() {
    group.clear()
    for (const { parts } of batches)
      for (const mesh of parts.children) {
        mesh.dispose()
        freeMaterials(mesh)
        mesh.geometry.dispose()
      }
  }
  return {
    group,
    update,
    status,
    dispose,
    thresholds: [...thresholds],
    setEnabled(on) {
      status.enabled = Boolean(on)
      apply?.(status.enabled)
    },
    setFoliage(on) {
      foliage = Boolean(on)
    },
  }
}
